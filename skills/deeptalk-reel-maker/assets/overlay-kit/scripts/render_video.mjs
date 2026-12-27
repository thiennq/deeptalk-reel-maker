#!/usr/bin/env node
/** Check, bitrate-capped render (seek2mp4 or HyperFrames), optional delivery transcode, ffprobe budget gate, and contact sheet. */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export function whichBinary(name) {
  const res = spawnSync(process.platform === "win32" ? "where" : "which", [name], {
    encoding: "utf8",
  });
  if (res.status === 0 && res.stdout) {
    return res.stdout.trim().split(/\r?\n/)[0] || null;
  }
  return null;
}

export function buildCheckCmd(projectDir, noCraft = false) {
  const cmd = ["npx", "hyperframes", "check", String(projectDir), "--json", "--no-cache"];
  if (noCraft) cmd.push("--no-craft");
  return cmd;
}

export function buildRenderCmd(
  projectDir,
  outputPath,
  { crf = 22, maxBitrate = "6M", bufferSize = "12M", fps = 30, keyframeInterval = 2 } = {}
) {
  return [
    "npx",
    "hyperframes",
    "render",
    String(projectDir),
    "--output",
    String(outputPath),
    "--fps",
    String(Math.trunc(fps)),
    "--crf",
    String(Math.trunc(crf)),
    "--max-bitrate",
    String(maxBitrate),
    "--buffer-size",
    String(bufferSize),
    "--keyframe-interval",
    String(Math.trunc(keyframeInterval)),
    "--strict",
  ];
}

export function buildSeek2mp4RenderCmd(
  projectDir,
  outputPath,
  {
    width = 1080,
    height = 1920,
    duration = 20.0,
    fps = 30,
    crf = 22,
    audioPath = null,
    seekMode = "custom",
  } = {}
) {
  const durStr = Number(duration).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  const cmd = [
    "seek2mp4",
    "render",
    path.join(String(projectDir), "index.html"),
    "-o",
    String(outputPath),
    "--width",
    String(Math.trunc(width)),
    "--height",
    String(Math.trunc(height)),
    "--fps",
    String(Math.trunc(fps)),
    "--duration",
    durStr,
    "--crf",
    String(Math.trunc(crf)),
    "--seek",
    String(seekMode),
  ];
  if (audioPath) {
    cmd.push("--audio", String(audioPath));
  }
  return cmd;
}

export function resolveRenderer(requested) {
  if (requested === "auto") {
    return whichBinary("seek2mp4") ? "seek2mp4" : "hyperframes";
  }
  return requested;
}

export function buildDeliverCmd(srcMp4, dstMp4, { crf = 22, maxrate = "5M", bufsize = "10M" } = {}) {
  return [
    "ffmpeg",
    "-y",
    "-i",
    String(srcMp4),
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    String(Math.trunc(crf)),
    "-tune",
    "film",
    "-maxrate",
    String(maxrate),
    "-bufsize",
    String(bufsize),
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    String(dstMp4),
  ];
}

export function buildContactSheetCmd(mp4Path, sheetPath, duration, { cols = 4, rows = 2 } = {}) {
  const totalFrames = Math.max(1, Math.trunc(cols) * Math.trunc(rows));
  const safeDur = Math.max(0.5, Number(duration));
  const sampleFps = totalFrames / safeDur;
  const vf = `fps=${sampleFps.toFixed(4)},scale=360:-1,tile=${cols}x${rows}`;
  return [
    "ffmpeg",
    "-y",
    "-i",
    String(mp4Path),
    "-vf",
    vf,
    "-frames:v",
    "1",
    "-q:v",
    "2",
    String(sheetPath),
  ];
}

function parseFps(rateStr) {
  if (!rateStr) return 0.0;
  if (String(rateStr).includes("/")) {
    const [num, den] = String(rateStr).split("/", 2);
    const d = Number(den);
    return d !== 0 && Number.isFinite(d) ? Number(num) / d : 0.0;
  }
  const v = Number(rateStr);
  return Number.isFinite(v) ? v : 0.0;
}

export function verifyVideoBudget(probeJson, expectedDuration, maxSizeMb = 15.0) {
  const fmt = probeJson.format || {};
  const streams = probeJson.streams || [];
  const vstream = streams.find((s) => s.codec_type === "video");
  if (!vstream) {
    throw new Error("ffprobe output missing video stream.");
  }

  const sizeBytes = Number.parseInt(fmt.size ?? 0, 10);
  const duration = Number.parseFloat(fmt.duration ?? 0.0);
  let bitrateMbps = 0.0;
  if (fmt.bit_rate !== undefined && fmt.bit_rate !== null) {
    bitrateMbps = Number(fmt.bit_rate) / 1_000_000.0;
  } else if (duration > 0) {
    bitrateMbps = (sizeBytes * 8.0) / duration / 1_000_000.0;
  }

  const sizeMb = sizeBytes / (1024.0 * 1024.0);
  const width = Number.parseInt(vstream.width ?? 0, 10);
  const height = Number.parseInt(vstream.height ?? 0, 10);
  const pixFmt = String(vstream.pix_fmt ?? "");
  const fps = parseFps(vstream.r_frame_rate || vstream.avg_frame_rate);

  const failures = [];
  const maxBytes = Math.trunc(maxSizeMb * 1024 * 1024);
  if (sizeBytes <= 0) failures.push("file size is 0 bytes");
  if (sizeBytes > maxBytes) {
    failures.push(
      `size ${sizeMb.toFixed(2)} MB (${bitrateMbps.toFixed(2)} Mbps) exceeds budget ${maxSizeMb.toFixed(1)} MB`
    );
  }
  if (width !== 1080 || height !== 1920) {
    failures.push(`resolution ${width}x${height} != 1080x1920`);
  }
  if (pixFmt !== "yuv420p") {
    failures.push(`pix_fmt '${pixFmt}' != 'yuv420p'`);
  }
  if (expectedDuration > 0 && Math.abs(duration - expectedDuration) > 0.15) {
    failures.push(
      `duration ${duration.toFixed(3)}s differs from expected ${expectedDuration.toFixed(3)}s by >0.15s`
    );
  }

  if (failures.length > 0) {
    throw new Error(
      `Video budget verification failed: ${failures.join("; ")} ` +
        `[measured: ${sizeMb.toFixed(2)} MB, ${bitrateMbps.toFixed(2)} Mbps, ${width}x${height}, ${pixFmt}, ${duration.toFixed(3)}s]`
    );
  }

  return {
    ok: true,
    size_bytes: sizeBytes,
    size_mb: Math.round(sizeMb * 1000) / 1000,
    bitrate_mbps: Math.round(bitrateMbps * 1000) / 1000,
    width,
    height,
    pix_fmt: pixFmt,
    fps: Math.round(fps * 1000) / 1000,
    duration: Math.round(duration * 1000) / 1000,
  };
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function readCompositionMeta(projectDir) {
  const resolvedCfg = path.join(projectDir, "resolved-config.json");
  if (isFile(resolvedCfg)) {
    const data = JSON.parse(fs.readFileSync(resolvedCfg, "utf8"));
    const audioCfg = data.audio;
    let audioPath = null;
    if (audioCfg && typeof audioCfg === "object" && audioCfg.src) {
      const candidate = path.resolve(projectDir, String(audioCfg.src));
      if (isFile(candidate)) audioPath = candidate;
    }
    return {
      duration: Number(data.duration ?? 0.0),
      width: Number.parseInt(data.width ?? 1080, 10),
      height: Number.parseInt(data.height ?? 1920, 10),
      fps: Number.parseInt(data.fps ?? 30, 10),
      isSilent: !audioCfg,
      audioPath,
    };
  }

  const indexHtml = path.join(projectDir, "index.html");
  if (isFile(indexHtml)) {
    const txt = fs.readFileSync(indexHtml, "utf8");
    const mDur = txt.match(/data-duration="([0-9.]+)"/);
    const mW = txt.match(/data-width="([0-9]+)"/);
    const mH = txt.match(/data-height="([0-9]+)"/);
    const mFps = txt.match(/data-fps="([0-9]+)"/);
    const mAud = txt.match(/<audio[^>]+src="([^"]+)"/);
    let audioPath = null;
    if (mAud) {
      const candidate = path.resolve(projectDir, mAud[1]);
      if (isFile(candidate)) audioPath = candidate;
    }
    return {
      duration: mDur ? Number(mDur[1]) : 0.0,
      width: mW ? Number.parseInt(mW[1], 10) : 1080,
      height: mH ? Number.parseInt(mH[1], 10) : 1920,
      fps: mFps ? Number.parseInt(mFps[1], 10) : 30,
      isSilent: !txt.includes("<audio"),
      audioPath,
    };
  }
  return { duration: 0.0, width: 1080, height: 1920, fps: 30, isSilent: true, audioPath: null };
}

function runChecked(cmd, { capture = false } = {}) {
  const res = spawnSync(cmd[0], cmd.slice(1), {
    encoding: "utf8",
    stdio: capture ? "pipe" : "inherit",
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    const detail = capture ? `\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}` : "";
    throw new Error(`Command failed (${res.status}): ${cmd.join(" ")}${detail}`);
  }
  return res;
}

function probeVideo(mp4Path) {
  const proc = runChecked(
    [
      "ffprobe",
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      String(mp4Path),
    ],
    { capture: true }
  );
  return JSON.parse(proc.stdout);
}

function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: "string" },
      output: { type: "string" },
      crf: { type: "string", default: "22" },
      "max-bitrate": { type: "string", default: "6M" },
      "buffer-size": { type: "string", default: "12M" },
      fps: { type: "string", default: "30" },
      "keyframe-interval": { type: "string", default: "2" },
      deliver: { type: "boolean", default: false },
      "max-size-mb": { type: "string", default: "15" },
      "contact-sheet": { type: "string" },
      "skip-check": { type: "boolean", default: false },
      renderer: { type: "string", default: "auto" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
  });

  if (values.help || !values.dir || !values.output) {
    console.error(
      "Usage: node render_video.mjs --dir <dist_dir> --output <out.mp4> [--renderer auto|seek2mp4|hyperframes] [--deliver] [--max-size-mb 15] [--contact-sheet <sheet.jpg>]"
    );
    process.exit(values.help ? 0 : 1);
  }

  if (!["auto", "seek2mp4", "hyperframes"].includes(values.renderer)) {
    console.error(`ERROR: invalid --renderer '${values.renderer}' (expected auto, seek2mp4, or hyperframes)`);
    process.exit(1);
  }

  try {
    const projectDir = path.resolve(values.dir);
    const outputPath = path.resolve(values.output);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });

    const crf = Number.parseInt(values.crf, 10);
    const fps = Number.parseInt(values.fps, 10);
    const keyframeInterval = Number.parseInt(values["keyframe-interval"], 10);
    const maxSizeMb = Number.parseFloat(values["max-size-mb"]);

    const meta = readCompositionMeta(projectDir);
    const expectedDur = meta.duration;
    const renderer = resolveRenderer(values.renderer);

    // 1) Pre-render verification gate
    if (!values["skip-check"]) {
      const checkCmd = buildCheckCmd(projectDir, meta.isSilent);
      console.log(`[1/4] Running check: ${checkCmd.join(" ")}`);
      const checkProc = runChecked(checkCmd, { capture: true });
      let checkJson;
      try {
        checkJson = JSON.parse(checkProc.stdout);
      } catch (err) {
        throw new Error(`Failed to parse hyperframes check JSON: ${err.message}\n${checkProc.stdout}`);
      }
      if (checkJson.ok === false) {
        throw new Error(`hyperframes check reported errors:\n${JSON.stringify(checkJson, null, 2)}`);
      }
    }

    // 2) Render via seek2mp4 or HyperFrames
    const ext = path.extname(outputPath) || ".mp4";
    const renderTarget = values.deliver
      ? path.join(path.dirname(outputPath), `${path.basename(outputPath, ext)}.raw.mp4`)
      : outputPath;

    const renderCmd =
      renderer === "seek2mp4"
        ? buildSeek2mp4RenderCmd(projectDir, renderTarget, {
            width: meta.width,
            height: meta.height,
            duration: expectedDur,
            fps,
            crf,
            audioPath: meta.audioPath,
            seekMode: "custom",
          })
        : buildRenderCmd(projectDir, renderTarget, {
            crf,
            maxBitrate: values["max-bitrate"],
            bufferSize: values["buffer-size"],
            fps,
            keyframeInterval,
          });

    console.log(`[2/4] Rendering (${renderer}): ${renderCmd.join(" ")}`);
    runChecked(renderCmd);

    // 3) Optional delivery optimization pass
    if (values.deliver) {
      const deliverCmd = buildDeliverCmd(renderTarget, outputPath, {
        crf,
        maxrate: "5M",
        bufsize: "10M",
      });
      console.log(`[3/4] Running delivery pass: ${deliverCmd.join(" ")}`);
      runChecked(deliverCmd);
      try {
        fs.unlinkSync(renderTarget);
      } catch {
        // ignore cleanup error
      }
    } else {
      console.log("[3/4] Skipping delivery pass (--deliver not set)");
    }

    // 4) ffprobe budget gate
    console.log(`[4/4] Verifying MP4 budget (< ${maxSizeMb.toFixed(1)} MB) via ffprobe...`);
    const probeJson = probeVideo(outputPath);
    const summary = verifyVideoBudget(probeJson, expectedDur, maxSizeMb);

    if (values["contact-sheet"]) {
      const sheetPath = path.resolve(values["contact-sheet"]);
      fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
      const sheetCmd = buildContactSheetCmd(outputPath, sheetPath, summary.duration);
      console.log(`[QA] Generating contact sheet: ${sheetCmd.join(" ")}`);
      runChecked(sheetCmd);
      summary.contact_sheet = sheetPath;
    }

    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  main();
}
