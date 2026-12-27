#!/usr/bin/env node
/**
 * engines/inkbone/render.mjs — Pure Render Driver (0 QA logic).
 *
 * Resolves the inkbone binary (INKBONE_BIN -> local build -> verified prebuilt cache/download -> cargo fallback),
 * validates canvas aspect ratio, renders .ink scenes to PNG/JPG, and prints a 1-line JSON manifest.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ENGINE_DIR = __dirname;
export const CRATE_DIR = path.join(ENGINE_DIR, "crate");

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function runAsync(cmd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd[0], cmd.slice(1), { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Command failed (${code}): ${cmd.join(" ")}\n${stderr || stdout}`.trim()));
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

function collectRustSources(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectRustSources(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".rs")) {
      out.push(full);
    }
  }
  return out;
}

function isBinaryStale(binPath, crateDir) {
  if (!fs.existsSync(binPath)) return true;
  const binMtime = fs.statSync(binPath).mtimeMs;
  const inputs = [
    path.join(crateDir, "Cargo.toml"),
    path.join(crateDir, "Cargo.lock"),
    path.join(crateDir, "SPEC.md"),
    ...collectRustSources(path.join(crateDir, "src")),
  ];
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).mtimeMs > binMtime) {
      return true;
    }
  }
  return false;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function getPrebuiltCacheDir(env = process.env, platform = process.platform, homeDir = os.homedir()) {
  if (env.PAINT_CRAFT_CACHE_DIR) {
    return path.resolve(env.PAINT_CRAFT_CACHE_DIR);
  }
  if (platform === "win32") {
    return env.LOCALAPPDATA
      ? path.join(env.LOCALAPPDATA, "paint-craft")
      : path.join(homeDir, ".cache", "paint-craft");
  }
  return env.XDG_CACHE_HOME
    ? path.join(env.XDG_CACHE_HOME, "paint-craft")
    : path.join(homeDir, ".cache", "paint-craft");
}

export function loadReleaseConfig(engineDir = ENGINE_DIR, env = process.env) {
  const releasePath = path.join(engineDir, "release.json");
  let config = null;
  if (fs.existsSync(releasePath)) {
    const parsed = JSON.parse(fs.readFileSync(releasePath, "utf8"));
    config = {
      tag: parsed.tag,
      baseUrl: typeof parsed.baseUrl === "string" ? parsed.baseUrl.replace(/\/+$/, "") : "",
      assets: parsed.assets || null,
    };
  }
  if (env.INKBONE_RELEASE_BASE) {
    const baseUrl = env.INKBONE_RELEASE_BASE.replace(/\/+$/, "");
    if (config) {
      return { ...config, baseUrl };
    }
    return { tag: env.INKBONE_RELEASE_TAG || "custom", baseUrl, assets: null };
  }
  return config;
}

export async function resolveInkboneBinary(crateDir = CRATE_DIR, options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const arch = options.arch || process.arch;
  const homeDir = options.homeDir || os.homedir();
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  // 1) Explicit INKBONE_BIN override
  const envBin = env.INKBONE_BIN;
  if (envBin) {
    const resolved = path.resolve(envBin);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      throw new Error(`INKBONE_BIN points to a missing file: ${envBin}`);
    }
    return resolved;
  }

  const binName = platform === "win32" ? "inkbone.exe" : "inkbone";
  const binPath = path.join(crateDir, "target", "release", binName);

  // 2) Fresh local compiled binary
  if (!isBinaryStale(binPath, crateDir)) {
    return binPath;
  }

  const baseCache = getPrebuiltCacheDir(env, platform, homeDir);
  const rel = options.releaseConfig !== undefined
    ? options.releaseConfig
    : loadReleaseConfig(path.dirname(crateDir), env);

  const platformKey = `${platform}-${arch}`;
  const asset = rel?.assets
    ? rel.assets[platformKey] || null
    : (rel?.baseUrl ? { file: `inkbone-${platform}-${arch}${platform === "win32" ? ".exe" : ""}`, sha256: null } : null);

  let downloadError = null;
  if (rel?.tag && rel?.baseUrl && asset?.file) {
    const cachedPath = path.join(baseCache, "inkbone", rel.tag, asset.file);
    const expectedSha = asset.sha256 ? asset.sha256.toLowerCase() : null;

    // 3) Cached prebuilt binary
    if (fs.existsSync(cachedPath)) {
      const valid = !expectedSha || sha256File(cachedPath) === expectedSha;
      if (valid) {
        if (platform !== "win32") fs.chmodSync(cachedPath, 0o755);
        return cachedPath;
      }
      fs.rmSync(cachedPath, { force: true });
    }

    // 4) Auto-download prebuilt binary (fail closed on checksum mismatch)
    if (env.INKBONE_NO_DOWNLOAD !== "1") {
      const url = `${rel.baseUrl.replace(/\/+$/, "")}/${asset.file}`;
      const tmpPath = `${cachedPath}.tmp-${process.pid}-${Date.now()}`;
      try {
        const res = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(60_000) });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText || ""}`.trim());
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0) {
          throw new Error("Downloaded binary is empty");
        }
        if (expectedSha) {
          const actualSha = sha256Buffer(buf);
          if (actualSha !== expectedSha) {
            throw new Error(`SHA-256 mismatch (expected ${expectedSha}, got ${actualSha})`);
          }
        }
        fs.mkdirSync(path.dirname(cachedPath), { recursive: true });
        fs.writeFileSync(tmpPath, buf);
        if (platform !== "win32") fs.chmodSync(tmpPath, 0o755);
        fs.renameSync(tmpPath, cachedPath);
        process.stderr.write(`[inkbone] downloaded ${asset.file}${expectedSha ? " (sha256 verified)" : ""} -> ${cachedPath}\n`);
        return cachedPath;
      } catch (err) {
        fs.rmSync(tmpPath, { force: true });
        downloadError = `${url}: ${err.message}`;
        process.stderr.write(`[inkbone] prebuilt download failed (${downloadError}); falling back to cargo build\n`);
      }
    }
  }

  // 5) Fallback to cargo build
  const cargoCheck = spawnSync("cargo", ["--version"], { stdio: "ignore", env });
  if (cargoCheck.error || cargoCheck.status !== 0) {
    const hints = [];
    if (downloadError) hints.push(`prebuilt download failed (${downloadError})`);
    if (rel?.baseUrl && asset?.file) hints.push(`release asset: ${rel.baseUrl.replace(/\/+$/, "")}/${asset.file}`);
    const detail = hints.length ? ` [${hints.join("; ")}]` : "";
    throw new Error(
      `Vendored inkbone binary is missing or outdated at ${binPath}, and \`cargo\` is not available.${detail} ` +
      `Install Rust >= 1.88 or set INKBONE_BIN to a prebuilt inkbone binary.`
    );
  }

  let crateWritable = true;
  try {
    fs.accessSync(crateDir, fs.constants.W_OK);
  } catch {
    crateWritable = false;
  }

  const manifestPath = path.join(crateDir, "Cargo.toml");
  const args = ["build", "--release", "--locked", "--manifest-path", manifestPath];
  let outBinPath = binPath;
  if (!crateWritable) {
    const targetDir = path.join(baseCache, "inkbone", "target");
    outBinPath = path.join(targetDir, "release", binName);
    if (!isBinaryStale(outBinPath, crateDir)) {
      return outBinPath;
    }
    fs.mkdirSync(targetDir, { recursive: true });
    args.push("--target-dir", targetDir);
  }

  const build = spawnSync("cargo", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env,
  });
  if (build.stdout) process.stderr.write(build.stdout);
  if (build.stderr) process.stderr.write(build.stderr);
  if (build.error) {
    throw new Error(`Failed to spawn cargo build: ${build.error.message}`);
  }
  if (build.status !== 0) {
    throw new Error(`cargo build failed (${build.status}) for ${manifestPath}`);
  }
  if (!fs.existsSync(outBinPath)) {
    throw new Error(`cargo build succeeded but binary was not found at ${outBinPath}`);
  }
  return outBinPath;
}

function stripHashComments(sourceText) {
  return String(sourceText)
    .split(/\r?\n/)
    .map((line) => {
      let inQuote = false;
      let escaped = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (inQuote) {
          if (escaped) {
            escaped = false;
          } else if (ch === "\\") {
            escaped = true;
          } else if (ch === '"') {
            inQuote = false;
          }
        } else if (ch === '"') {
          inQuote = true;
        } else if (ch === "#") {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join("\n");
}

export function parseCanvasSize(sourceText, filePath = "<input>") {
  const cleaned = stripHashComments(sourceText);
  const match = cleaned.match(/\bcanvas\s*\(\s*([0-9]+(?:\.[0-9]+)?)\s*,\s*([0-9]+(?:\.[0-9]+)?)/);
  if (!match) {
    throw new Error(`${path.basename(filePath)}: missing canvas(width, height) declaration`);
  }
  const width = Number.parseFloat(match[1]);
  const height = Number.parseFloat(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`${path.basename(filePath)}: invalid canvas(${match[1]}, ${match[2]}) dimensions`);
  }
  return { width, height };
}

export function readPngSize(pngPath) {
  const fd = fs.openSync(pngPath, "r");
  const buf = Buffer.alloc(24);
  try {
    const bytesRead = fs.readSync(fd, buf, 0, 24, 0);
    if (bytesRead < 24 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
      throw new Error(`${pngPath}: not a valid PNG file`);
    }
  } finally {
    fs.closeSync(fd);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

export function matchesOnlyFilter(filename, filterSet) {
  if (!filterSet) return true;
  const stem = filename.replace(/\.ink$/i, "");
  if (filterSet.has(stem) || filterSet.has(filename)) return true;
  for (const tok of filterSet) {
    if (stem.startsWith(`${tok}-`) || stem.startsWith(`${tok}_`)) return true;
  }
  return false;
}

async function renderSingle(bin, sourcePath, outPath, { width, height }) {
  const sourceText = fs.readFileSync(sourcePath, "utf8");
  const { width: cw, height: ch } = parseCanvasSize(sourceText, sourcePath);
  const scaleX = width / cw;
  const scaleY = height / ch;
  if (Math.abs(scaleX - scaleY) > 0.01) {
    throw new Error(`${path.basename(sourcePath)}: canvas(${cw}, ${ch}) does not match requested ${width}x${height}`);
  }

  const ext = path.extname(outPath).toLowerCase();
  const isJpeg = ext === ".jpg" || ext === ".jpeg";
  if (!isJpeg && ext !== ".png") {
    throw new Error(`${path.basename(outPath)}: unsupported output extension "${ext}" (expected .png, .jpg, or .jpeg)`);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const t0 = Date.now();

  if (!isJpeg) {
    await runAsync([bin, "eval", sourcePath, "--scale", String(scaleX), "--quick", "--out", outPath]);
    const actual = readPngSize(outPath);
    if (actual.width !== width || actual.height !== height) {
      throw new Error(
        `${path.basename(sourcePath)}: rendered PNG is ${actual.width}x${actual.height}, expected ${width}x${height}`
      );
    }
    return Date.now() - t0;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "inkbone-"));
  const tmpPng = path.join(tmpDir, "frame.png");
  try {
    await runAsync([bin, "eval", sourcePath, "--scale", String(scaleX), "--quick", "--out", tmpPng]);
    const actual = readPngSize(tmpPng);
    if (actual.width !== width || actual.height !== height) {
      throw new Error(
        `${path.basename(sourcePath)}: rendered PNG is ${actual.width}x${actual.height}, expected ${width}x${height}`
      );
    }
    await runAsync(["ffmpeg", "-y", "-v", "error", "-i", tmpPng, "-q:v", "2", outPath]);
    return Date.now() - t0;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function renderScenes({ input, out, width = 1080, height = 1920, only = null, waitMs: _waitMs = 4500 }) {
  if (!Number.isInteger(width) || width <= 0) {
    throw new Error(`Invalid width: ${width}`);
  }
  if (!Number.isInteger(height) || height <= 0) {
    throw new Error(`Invalid height: ${height}`);
  }

  const bin = await resolveInkboneBinary();
  const absInput = path.resolve(input);
  const stat = fs.statSync(absInput);
  const jobs = [];

  if (stat.isFile()) {
    const defaultOut = /\.ink$/i.test(absInput) ? absInput.replace(/\.ink$/i, ".png") : `${absInput}.png`;
    const outPath = path.resolve(out || defaultOut);
    jobs.push({ source: absInput, outPath });
  } else {
    const outDir = path.resolve(out || absInput);
    const filterSet = only
      ? new Set(String(only).split(",").map((s) => s.trim()).filter(Boolean))
      : null;
    const files = fs
      .readdirSync(absInput)
      .filter((f) => f.endsWith(".ink"))
      .sort();
    for (const f of files) {
      if (!matchesOnlyFilter(f, filterSet)) continue;
      const stem = f.replace(/\.ink$/i, "");
      jobs.push({ source: path.join(absInput, f), outPath: path.join(outDir, `${stem}.png`) });
    }
  }

  if (jobs.length === 0) {
    throw new Error(`No .ink scenes matched in ${absInput}`);
  }

  const outputs = [];
  for (const job of jobs) {
    const renderMs = await renderSingle(bin, job.source, job.outPath, { width, height });
    outputs.push({ source: job.source, image: job.outPath, width, height, renderMs });
  }

  return { ok: true, engine: "inkbone", outputs };
}

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      out: { type: "string" },
      only: { type: "string" },
      width: { type: "string", default: "1080" },
      height: { type: "string", default: "1920" },
      "wait-ms": { type: "string", default: "4500" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
  });

  if (values.help || !values.input) {
    console.error("Usage: node engines/inkbone/render.mjs --input <file|dir> [--out <file|dir>] [--width 1080] [--height 1920] [--only 01,03] [--wait-ms 4500]");
    process.exit(values.help ? 0 : 1);
  }

  const result = await renderScenes({
    input: values.input,
    out: values.out,
    width: Number.parseInt(values.width, 10),
    height: Number.parseInt(values.height, 10),
    only: values.only,
    waitMs: Number.parseInt(values["wait-ms"], 10),
  });
  console.log(JSON.stringify(result));
}

function isMainModule() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  main().catch((err) => {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  });
}
