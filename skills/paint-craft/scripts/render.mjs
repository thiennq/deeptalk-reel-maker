#!/usr/bin/env node
/**
 * scripts/render.mjs — Unified Multi-Engine Render & QA Orchestrator.
 *
 * Resolves engine entrypoint from engines/<id>/ENGINE.md, spawns the pure render driver,
 * parses its JSON output manifest, runs shared scripts/qa.mjs checks, and builds contact sheets.
 */

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { QA_PROFILES, analyzeImageQa, buildContactSheet } from "./qa.mjs";
import { parseFlatFrontmatter } from "./frontmatter.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SKILL_ROOT = path.resolve(__dirname, "..");

/** Output pixel size of each picture format. Every engine receives it as --width and --height. */
export const FORMATS = Object.freeze({
  "9:16": Object.freeze({ width: 1080, height: 1920 }),
  "16:9": Object.freeze({ width: 1920, height: 1080 }),
  "1:1": Object.freeze({ width: 1080, height: 1080 }),
});

/**
 * Resolve an engine's CLI entrypoint from engines/<id>/ENGINE.md frontmatter (`entrypoint: [...]`),
 * failing closed if ENGINE.md exists without a valid entrypoint array.
 */
export function resolveEngineEntrypoint(engineId, skillRoot = SKILL_ROOT) {
  const engineDir = path.join(skillRoot, "engines", engineId);
  const manifestPath = path.join(engineDir, "ENGINE.md");
  if (fs.existsSync(manifestPath)) {
    const { data } = parseFlatFrontmatter(fs.readFileSync(manifestPath, "utf8"), path.relative(skillRoot, manifestPath));
    if (!Array.isArray(data.entrypoint) || data.entrypoint.length === 0) {
      throw new Error(`Engine "${engineId}" ENGINE.md is missing entrypoint array`);
    }
    return data.entrypoint;
  }
  const fallbackScript = path.join(engineDir, "render.mjs");
  if (fs.existsSync(fallbackScript)) {
    return ["node", path.posix.join("engines", engineId, "render.mjs")];
  }
  throw new Error(`Engine "${engineId}" not found or missing entrypoint in ${engineDir}`);
}

export function formatQaStatusFlag(report, { mode = "art", strictSafeZone = false, allowLowContrast = false } = {}) {
  if (report.isBlank) return "FAIL(BLANK)";
  if (!report.dimensionsOk) return "FAIL(DIM)";
  if (report.brightnessOk === false) return "FAIL(TOO-DARK)";
  if (!report.contrastOk) return allowLowContrast ? "OK(LOW-CONTRAST)" : "FAIL(LOW-CONTRAST)";
  if ((strictSafeZone || mode === "reel") && !report.safeZone.ok) return "FAIL(SAFE-ZONE)";
  return "OK";
}

function runCommand(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Engine failed (${code}): ${stderr || stdout}`));
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

export async function runRenderCli(argv = process.argv.slice(2), skillRoot = SKILL_ROOT) {
  const { values } = parseArgs({
    args: argv,
    options: {
      engine: { type: "string", default: "p5-nocturne" },
      html: { type: "string" },
      out: { type: "string" },
      dir: { type: "string" },
      "out-dir": { type: "string" },
      only: { type: "string" },
      "contact-sheet": { type: "string" },
      format: { type: "string" },
      width: { type: "string" },
      height: { type: "string" },
      "wait-ms": { type: "string", default: "4500" },
      mode: { type: "string", default: "art" },
      "qa-profile": { type: "string", default: "nocturnal" },
      "allow-low-contrast": { type: "boolean", default: false },
      "strict-safe-zone": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
  });

  if (values.help || (!values.html && !values.dir)) {
    console.error(
      "Usage:\n" +
      "  Single: node render.mjs [--engine p5-nocturne] --html <scene.html> --out <scene.jpg> [--format 9:16|16:9|1:1] [--mode art|reel] [--qa-profile nocturnal|balanced|high-key] [--strict-safe-zone] [--json]\n" +
      "  Batch:  node render.mjs [--engine p5-nocturne] --dir <scenes_dir> [--out-dir <out>] [--only 01,03] [--format 9:16|16:9|1:1] [--mode art|reel] [--qa-profile nocturnal|balanced|high-key] [--contact-sheet <sheet.jpg>]"
    );
    return values.help ? 0 : 1;
  }

  if (values.mode !== "art" && values.mode !== "reel") {
    throw new Error(`Invalid --mode "${values.mode}". Expected: art, reel`);
  }
  const qaProfile = values["qa-profile"];
  if (!(qaProfile in QA_PROFILES)) {
    throw new Error(`Unknown --qa-profile "${qaProfile}". Expected: ${Object.keys(QA_PROFILES).join(", ")}`);
  }

  const format = values.format ?? "9:16";
  if (!Object.hasOwn(FORMATS, format)) {
    throw new Error(`Unknown --format "${format}". Expected: ${Object.keys(FORMATS).join(", ")}`);
  }
  if (values.format && (values.width || values.height)) {
    throw new Error("Use either --format or --width/--height, not both");
  }
  if (values.mode === "reel" && format !== "9:16") {
    throw new Error(`--mode reel is for 9:16 captions and cannot use --format ${format}`);
  }
  const width = values.width ? Number.parseInt(values.width, 10) : FORMATS[format].width;
  const height = values.height ? Number.parseInt(values.height, 10) : FORMATS[format].height;
  const waitMs = Number.parseInt(values["wait-ms"], 10);
  if (!Number.isFinite(width) || width <= 0) throw new Error(`Invalid --width "${values.width}"`);
  if (!Number.isFinite(height) || height <= 0) throw new Error(`Invalid --height "${values.height}"`);
  if (!Number.isFinite(waitMs) || waitMs <= 0) throw new Error(`Invalid --wait-ms "${values["wait-ms"]}"`);
  const entrypoint = resolveEngineEntrypoint(values.engine, skillRoot);
  const resolveEnginePath = (tok) => (tok.startsWith("engines/") ? path.join(skillRoot, tok) : tok);
  const cmd = entrypoint[0] === "node" ? process.execPath : resolveEnginePath(entrypoint[0]);
  const baseArgs = entrypoint.slice(1).map(resolveEnginePath);

  const inputPath = path.resolve(values.html || values.dir);
  const outPath = values.html
    ? path.resolve(values.out || inputPath.replace(/\.html?$/i, ".jpg"))
    : path.resolve(values["out-dir"] || inputPath);

  const engineArgs = [
    ...baseArgs,
    "--input", inputPath,
    "--out", outPath,
    "--width", String(width),
    "--height", String(height),
    "--wait-ms", String(values["wait-ms"]),
  ];
  if (values.only) engineArgs.push("--only", values.only);

  const { stdout } = await runCommand(cmd, engineArgs, skillRoot);
  const manifest = JSON.parse(stdout.trim());
  const outputs = manifest.outputs || [];

  const reports = [];
  let failed = false;
  for (const item of outputs) {
    const qa = analyzeImageQa(item.image, width, height, { qaProfile });
    reports.push({ ...qa, renderMs: item.renderMs });
    if (!qa.dimensionsOk || qa.isBlank) failed = true;
    if (!qa.brightnessOk) failed = true;
    if (!values["allow-low-contrast"] && !qa.contrastOk) failed = true;
    if ((values["strict-safe-zone"] || values.mode === "reel") && !qa.safeZone.ok) failed = true;
  }

  let contactSheet = null;
  if (values["contact-sheet"]) {
    contactSheet = await buildContactSheet(
      reports.map((r) => r.file),
      path.resolve(values["contact-sheet"]),
      { maxCols: width > height ? 3 : 5 }
    );
  }

  if (values.json) {
    console.log(JSON.stringify({ ok: !failed, engine: values.engine, mode: values.mode, qaProfile, contactSheet, results: reports }, null, 2));
  } else {
    for (const r of reports) {
      const flag = formatQaStatusFlag(r, {
        mode: values.mode,
        strictSafeZone: values["strict-safe-zone"],
        allowLowContrast: values["allow-low-contrast"],
      });
      console.log(
        `[${flag}] ${path.basename(r.file)} | ${r.width}x${r.height} | ${(r.sizeBytes / 1024).toFixed(0)} KB | std=${r.stdDev} p99=${r.p99} (span=${r.contrastSpan}) | midL=${r.safeZone.meanL} bright=${r.safeZone.brightPct}%`
      );
    }
    if (contactSheet) console.log(`CONTACT SHEET: ${contactSheet}`);
  }

  return failed ? 1 : 0;
}

function isMainModule() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  runRenderCli(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) process.exit(code);
    })
    .catch((err) => {
      console.error(`ERROR: ${err.message}`);
      process.exit(1);
    });
}
