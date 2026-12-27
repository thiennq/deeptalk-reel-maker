#!/usr/bin/env node
/** Build a self-contained HyperFrames/seek2mp4 composition from an overlay-kit config. */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const KIT_ROOT = path.resolve(__dirname, "..");
export const DEFAULT_PRESETS_PATH = path.join(KIT_ROOT, "presets.json");
export const DEFAULT_TEMPLATE_PATH = path.join(KIT_ROOT, "templates", "composition.tpl.html");

const COMP_ID_RE = /^[a-zA-Z0-9_-]+$/;
const EPS = 1e-6;

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function deepMerge(base, override) {
  const out = structuredClone(base);
  for (const [key, val] of Object.entries(override || {})) {
    if (isPlainObject(val) && isPlainObject(out[key])) {
      out[key] = deepMerge(out[key], val);
    } else {
      out[key] = structuredClone(val);
    }
  }
  return out;
}

function round6(val) {
  return Math.round(Number(val) * 1e6) / 1e6;
}

function fmtNum(val) {
  const rounded = round6(val);
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}

function normalizeText(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function safeInlineJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function resolveConfig(rawConfig, presetsData, presetOverride = null) {
  const presets = presetsData.presets || {};
  const defaults = presetsData.defaults || {};
  const presetName = presetOverride || rawConfig.preset || "classic";
  if (!(presetName in presets)) {
    throw new Error(
      `Unknown preset '${presetName}'. Available presets: ${Object.keys(presets).sort().join(", ")}`
    );
  }

  const merged = deepMerge(deepMerge(defaults, presets[presetName]), rawConfig);
  merged.preset = presetName;

  // Normalize scenes
  if (!Array.isArray(rawConfig.scenes)) {
    merged.scenes = [];
  } else {
    let cursor = 0.0;
    merged.scenes = rawConfig.scenes.map((sc, idx) => {
      const scCopy = structuredClone(sc);
      const start = scCopy.start !== undefined && scCopy.start !== null ? Number(scCopy.start) : cursor;
      const dur = Number(scCopy.duration ?? 0);
      scCopy.id = scCopy.id || `scene-${pad2(idx + 1)}`;
      scCopy.imgId = scCopy.imgId || `img-${pad2(idx + 1)}`;
      scCopy.start = round6(start);
      scCopy.duration = round6(dur);
      scCopy.alt = scCopy.alt || `Scene ${idx + 1}`;
      cursor = start + Math.max(0.0, dur);
      return scCopy;
    });
  }

  // Normalize captions (explicit array or inherited 1:1 from scenes[].caption)
  if (rawConfig.captions !== undefined && rawConfig.captions !== null) {
    merged.captions = rawConfig.captions.map((cap, idx) => {
      const cCopy = structuredClone(cap);
      cCopy.id = cCopy.id || `cap-${pad2(idx + 1)}`;
      cCopy.innerId = cCopy.innerId || `cap-in-${pad2(idx + 1)}`;
      cCopy.text = normalizeText(cCopy.text || "");
      cCopy.start = round6(Number(cCopy.start ?? 0));
      cCopy.duration = round6(Number(cCopy.duration ?? 0));
      return cCopy;
    });
  } else {
    const normCaps = [];
    let capIdx = 0;
    for (const sc of merged.scenes) {
      if (typeof sc.caption === "string" && sc.caption.trim()) {
        capIdx += 1;
        normCaps.push({
          id: `cap-${pad2(capIdx)}`,
          innerId: `cap-in-${pad2(capIdx)}`,
          text: normalizeText(sc.caption),
          start: sc.start,
          duration: sc.duration,
        });
      }
    }
    merged.captions = normCaps;
  }

  // Resolve duration
  let inferredEnd = 0.0;
  for (const sc of merged.scenes) {
    inferredEnd = Math.max(inferredEnd, sc.start + sc.duration);
  }
  for (const cap of merged.captions) {
    inferredEnd = Math.max(inferredEnd, cap.start + cap.duration);
  }

  if (rawConfig.duration !== undefined && rawConfig.duration !== null) {
    merged.duration = round6(Number(rawConfig.duration));
  } else {
    merged.duration = round6(inferredEnd);
  }

  // Normalize optional audio
  if (merged.audio !== undefined && merged.audio !== null) {
    const aCopy = structuredClone(merged.audio);
    aCopy.id = aCopy.id || "bgm";
    aCopy.start = round6(Number(aCopy.start ?? 0.0));
    aCopy.duration = round6(
      aCopy.duration !== undefined && aCopy.duration !== null ? Number(aCopy.duration) : merged.duration
    );
    aCopy.volume = Number(aCopy.volume ?? 0.9);
    merged.audio = aCopy;
  } else {
    merged.audio = null;
  }

  return merged;
}

function resolveAssetPath(src, baseDir) {
  if (path.isAbsolute(src) || !baseDir) return path.resolve(src);
  return path.resolve(baseDir, src);
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function checkTrackClips(clips, trackName, totalDuration, errors) {
  const ordered = [...clips].sort(
    (a, b) => Number(a.start ?? 0) - Number(b.start ?? 0) || Number(a.duration ?? 0) - Number(b.duration ?? 0)
  );
  let prevEnd = null;
  let prevId = null;
  for (const clip of ordered) {
    const cid = clip.id || "?";
    const start = Number(clip.start ?? 0);
    const dur = Number(clip.duration ?? 0);
    const end = start + dur;
    if (start < -EPS) {
      errors.push(`${trackName} clip '${cid}' has negative start (${start}).`);
    }
    if (dur <= 0) {
      errors.push(`${trackName} clip '${cid}' must have duration > 0 (got ${dur}).`);
    }
    if (end > totalDuration + EPS) {
      errors.push(
        `${trackName} clip '${cid}' ends at ${end.toFixed(3)}s, past composition duration ${totalDuration.toFixed(3)}s.`
      );
    }
    if (prevEnd !== null && start < prevEnd - EPS) {
      errors.push(
        `${trackName} clip '${cid}' (start=${start.toFixed(3)}s) overlaps previous clip '${prevId}' (end=${prevEnd.toFixed(3)}s).`
      );
    }
    prevEnd = end;
    prevId = cid;
  }
}

export function validateResolvedConfig(cfg, baseDir = null) {
  const errors = [];

  if (typeof cfg.compositionId !== "string" || !COMP_ID_RE.test(cfg.compositionId)) {
    errors.push("compositionId must be a non-empty alphanumeric/dash/underscore string.");
  }
  if (typeof cfg.title !== "string" || !cfg.title.trim()) {
    errors.push("title must be a non-empty string.");
  }

  const { width, height, fps } = cfg;
  let duration = cfg.duration;
  if (!Number.isInteger(width) || width < 360) {
    errors.push(`width must be an integer >= 360 (got ${width}).`);
  }
  if (!Number.isInteger(height) || height < 640) {
    errors.push(`height must be an integer >= 640 (got ${height}).`);
  }
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) {
    errors.push(`fps must be an integer between 1 and 120 (got ${fps}).`);
  }
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) {
    errors.push(`duration must be > 0 (got ${duration}).`);
    duration = 0.0;
  }

  if (!Array.isArray(cfg.scenes) || cfg.scenes.length === 0) {
    errors.push("scenes must be a non-empty list.");
  } else {
    checkTrackClips(cfg.scenes, "scenes (track 1)", duration, errors);
    for (const sc of cfg.scenes) {
      if (typeof sc.src !== "string" || !sc.src.trim()) {
        errors.push(`scene '${sc.id || "?"}' is missing 'src'.`);
      } else if (baseDir) {
        const resolved = resolveAssetPath(sc.src, baseDir);
        if (!isFile(resolved)) {
          errors.push(`scene '${sc.id || "?"}' image not found: ${resolved}`);
        }
      }
    }
  }

  const captions = cfg.captions ?? [];
  if (!Array.isArray(captions)) {
    errors.push("captions must be a list.");
  } else {
    checkTrackClips(captions, "captions (track 2)", duration, errors);
    for (const cap of captions) {
      if (typeof cap.text !== "string" || !cap.text.trim()) {
        errors.push(`caption '${cap.id || "?"}' must have non-empty text.`);
      }
    }
  }

  const audio = cfg.audio;
  if (audio !== null && audio !== undefined) {
    if (!isPlainObject(audio)) {
      errors.push("audio must be an object or null.");
    } else {
      if (typeof audio.id !== "string" || !audio.id.trim()) {
        errors.push("audio.id must be a non-empty string.");
      }
      if (typeof audio.src !== "string" || !audio.src.trim()) {
        errors.push("audio.src must be a non-empty string.");
      } else if (baseDir) {
        const resolvedAudio = resolveAssetPath(audio.src, baseDir);
        if (!isFile(resolvedAudio)) {
          errors.push(`audio file not found: ${resolvedAudio}`);
        }
      }
      const aStart = Number(audio.start ?? 0);
      const aDur = Number(audio.duration ?? 0);
      const aVol = Number(audio.volume ?? 0.9);
      if (aStart < -EPS || aDur <= 0) {
        errors.push(`audio timing invalid: start=${aStart}, duration=${aDur}.`);
      }
      if (aStart + aDur > duration + EPS) {
        errors.push(
          `audio ends at ${(aStart + aDur).toFixed(3)}s, past composition duration ${duration.toFixed(3)}s.`
        );
      }
      if (aVol < 0 || aVol > 1) {
        errors.push(`audio.volume must be within [0, 1] (got ${aVol}).`);
      }
    }
  }

  const effects = cfg.effects || {};
  const grain = effects.grain || {};
  if (!["cadence", "static"].includes(grain.mode)) {
    errors.push(`effects.grain.mode must be 'cadence' or 'static' (got ${grain.mode}).`);
  }
  const grainAlpha = Number(grain.alpha ?? 12);
  if (grainAlpha < 0 || grainAlpha > 40) {
    errors.push(`effects.grain.alpha must be in [0, 40] (got ${grain.alpha}).`);
  }
  if (Number(grain.cadenceFps ?? 0) < 0) {
    errors.push("effects.grain.cadenceFps must be >= 0.");
  }

  const ff = effects.fireflies || {};
  if (Number(ff.count ?? 0) < 0) {
    errors.push("effects.fireflies.count must be >= 0.");
  }

  const dust = effects.dust || {};
  if (Number(dust.cadenceFps ?? 0) < 0) {
    errors.push("effects.dust.cadenceFps must be >= 0.");
  }

  const fade = effects.fadeOut || {};
  if (!["all", "background"].includes(fade.scope)) {
    errors.push(`effects.fadeOut.scope must be 'all' or 'background' (got ${fade.scope}).`);
  }
  if (Number(fade.duration ?? 0) < 0) {
    errors.push("effects.fadeOut.duration must be >= 0.");
  }

  const capStyle = (cfg.style && cfg.style.caption) || {};
  if (!["hard-cut", "soft-fade"].includes(capStyle.transition)) {
    errors.push(`style.caption.transition must be 'hard-cut' or 'soft-fade' (got ${capStyle.transition}).`);
  }

  return errors;
}

function copyKitRuntimeAssets(outDir) {
  const copies = [
    [path.join(KIT_ROOT, "assets/fonts/patrick-hand.ttf"), path.join(outDir, "assets/fonts/patrick-hand.ttf")],
    [path.join(KIT_ROOT, "assets/fonts/dancing-script.ttf"), path.join(outDir, "assets/fonts/dancing-script.ttf")],
    [path.join(KIT_ROOT, "assets/vendor/gsap.min.js"), path.join(outDir, "assets/vendor/gsap.min.js")],
    [path.join(KIT_ROOT, "src/overlay.css"), path.join(outDir, "assets/css/overlay.css")],
    [path.join(KIT_ROOT, "src/prng.js"), path.join(outDir, "assets/js/prng.js")],
    [path.join(KIT_ROOT, "src/fx-engine.js"), path.join(outDir, "assets/js/fx-engine.js")],
    [path.join(KIT_ROOT, "src/timeline-driver.js"), path.join(outDir, "assets/js/timeline-driver.js")],
  ];
  for (const [src, dst] of copies) {
    if (!isFile(src)) {
      throw new Error(`Required kit asset missing: ${src}`);
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

export function buildComposition(configPath, outDir, presetOverride = null) {
  const absConfig = path.resolve(configPath);
  const absOut = path.resolve(outDir);

  const rawConfig = JSON.parse(fs.readFileSync(absConfig, "utf8"));
  const presetsData = JSON.parse(fs.readFileSync(DEFAULT_PRESETS_PATH, "utf8"));
  const cfg = resolveConfig(rawConfig, presetsData, presetOverride);

  const errors = validateResolvedConfig(cfg, path.dirname(absConfig));
  if (errors.length > 0) {
    throw new Error(`Invalid overlay-kit configuration:\n- ${errors.join("\n- ")}`);
  }

  fs.mkdirSync(absOut, { recursive: true });
  copyKitRuntimeAssets(absOut);

  const scenesOut = path.join(absOut, "assets", "scenes");
  fs.mkdirSync(scenesOut, { recursive: true });
  const kbEnabled = Boolean(cfg.effects?.kenBurns?.enabled);
  const overflowAttr = kbEnabled ? " data-layout-allow-overflow" : "";

  const sceneLines = [];
  const runtimeScenes = [];
  cfg.scenes.forEach((sc, idx) => {
    const srcPath = resolveAssetPath(sc.src, path.dirname(absConfig));
    const ext = path.extname(srcPath).toLowerCase() || ".jpg";
    const relImg = `assets/scenes/${pad2(idx + 1)}${ext}`;
    fs.copyFileSync(srcPath, path.join(absOut, relImg));

    sceneLines.push(
      `    <div id="${escapeHtml(sc.id)}" class="clip scene-clip" data-start="${fmtNum(sc.start)}" ` +
        `data-duration="${fmtNum(sc.duration)}" data-track-index="1"${overflowAttr}>\n` +
        `      <img id="${escapeHtml(sc.imgId)}" class="scene-img" src="${relImg}" alt="${escapeHtml(normalizeText(sc.alt || `Scene ${idx + 1}`))}" />\n` +
        `    </div>`
    );
    runtimeScenes.push({
      id: sc.id,
      imgId: sc.imgId,
      src: relImg,
      start: sc.start,
      duration: sc.duration,
    });
  });

  let audioBlock = "";
  let runtimeAudio = null;
  if (cfg.audio) {
    const audio = cfg.audio;
    const audioSrc = resolveAssetPath(audio.src, path.dirname(absConfig));
    const audioExt = path.extname(audioSrc).toLowerCase() || ".m4a";
    const audioIdClean = String(audio.id).replace(/[^a-zA-Z0-9_-]/g, "_");
    const relAudio = `assets/audio/${audioIdClean}${audioExt}`;
    const audioDst = path.join(absOut, relAudio);
    fs.mkdirSync(path.dirname(audioDst), { recursive: true });
    fs.copyFileSync(audioSrc, audioDst);

    audioBlock =
      `    <audio id="${escapeHtml(audio.id)}" src="${relAudio}" ` +
      `data-start="${fmtNum(audio.start)}" data-duration="${fmtNum(audio.duration)}" ` +
      `data-volume="${fmtNum(audio.volume)}"></audio>`;
    runtimeAudio = {
      id: audio.id,
      src: relAudio,
      start: audio.start,
      duration: audio.duration,
      volume: audio.volume,
    };
  }

  const captionLines = [];
  const runtimeCaptions = [];
  for (const cap of cfg.captions) {
    captionLines.push(
      `    <div id="${escapeHtml(cap.id)}" class="clip caption-clip" data-start="${fmtNum(cap.start)}" ` +
        `data-duration="${fmtNum(cap.duration)}" data-track-index="2">\n` +
        `      <div id="${escapeHtml(cap.innerId)}" class="caption-inner">\n` +
        `        <div class="caption-text">${escapeHtml(normalizeText(cap.text))}</div>\n` +
        `      </div>\n` +
        `    </div>`
    );
    runtimeCaptions.push({
      id: cap.id,
      innerId: cap.innerId,
      text: cap.text,
      start: cap.start,
      duration: cap.duration,
    });
  }

  const runtimeCfg = {
    compositionId: cfg.compositionId,
    title: cfg.title,
    preset: cfg.preset,
    width: cfg.width,
    height: cfg.height,
    fps: cfg.fps,
    duration: cfg.duration,
    audio: runtimeAudio,
    scenes: runtimeScenes,
    captions: runtimeCaptions,
    effects: cfg.effects,
    style: cfg.style,
  };

  const wmCfg = cfg.effects.watermark || {};
  const template = fs.readFileSync(DEFAULT_TEMPLATE_PATH, "utf8");
  const replacements = {
    __TITLE__: escapeHtml(normalizeText(cfg.title)),
    __COMPOSITION_ID__: escapeHtml(cfg.compositionId),
    __WIDTH__: String(cfg.width),
    __HEIGHT__: String(cfg.height),
    __FPS__: String(cfg.fps),
    __DURATION__: fmtNum(cfg.duration),
    __AUDIO_BLOCK__: audioBlock,
    __SCENES_BLOCK__: sceneLines.join("\n"),
    __CAPTIONS_BLOCK__: captionLines.join("\n"),
    __VIGNETTE_ENABLED__: cfg.effects.vignette?.enabled ? "true" : "false",
    __WATERMARK_ENABLED__: wmCfg.enabled ? "true" : "false",
    __WATERMARK_TEXT__: escapeHtml(normalizeText(wmCfg.text || "")),
    __FADEOUT_ENABLED__: cfg.effects.fadeOut?.enabled ? "true" : "false",
    __CONFIG_JSON__: safeInlineJson(runtimeCfg),
  };

  let rendered = template;
  for (const [token, value] of Object.entries(replacements)) {
    rendered = rendered.split(token).join(value);
  }

  const indexPath = path.join(absOut, "index.html");
  fs.writeFileSync(indexPath, rendered, "utf8");
  fs.writeFileSync(
    path.join(absOut, "resolved-config.json"),
    JSON.stringify(runtimeCfg, null, 2) + "\n",
    "utf8"
  );
  return indexPath;
}

function main() {
  const { values } = parseArgs({
    options: {
      config: { type: "string" },
      out: { type: "string" },
      preset: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
  });

  if (values.help || !values.config || !values.out) {
    console.error("Usage: node build_composition.mjs --config <config.json> --out <dist_dir> [--preset classic|moody-vignette|soft-ending|full-cinema]");
    process.exit(values.help ? 0 : 1);
  }

  try {
    const indexPath = buildComposition(values.config, values.out, values.preset || null);
    console.log(`Built composition: ${indexPath}`);
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main();
}
