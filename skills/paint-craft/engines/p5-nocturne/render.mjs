#!/usr/bin/env node
/**
 * engines/p5-nocturne/render.mjs — Pure Render Driver (0 QA logic).
 *
 * Mounts pinned local vendors (/vendor/p5.min.js, /vendor/p5.brush.js, /vendor/nocturne-kit.js)
 * + scene HTMLs on 127.0.0.1:0, captures PNG/JPG via headless Chrome, and prints a JSON manifest.
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ENGINE_DIR = __dirname;
export const ASSETS_DIR = path.join(ENGINE_DIR, "assets");
export const VENDOR_DIR = path.join(ASSETS_DIR, "vendor");

function whichBinary(name) {
  const res = spawnSync(process.platform === "win32" ? "where" : "which", [name], { encoding: "utf8" });
  return res.status === 0 && res.stdout ? res.stdout.trim().split(/\r?\n/)[0] || null : null;
}

export function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    whichBinary("google-chrome"),
    whichBinary("chromium"),
    whichBinary("chromium-browser"),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}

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
        reject(new Error(`Command failed (${code}): ${cmd.join(" ")}\n${stderr || stdout}`));
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

export function startMountServer(sceneDir) {
  const absSceneDir = path.resolve(sceneDir);
  const vendorMap = {
    "/vendor/p5.min.js": path.join(VENDOR_DIR, "p5.min.js"),
    "/vendor/p5.brush.js": path.join(VENDOR_DIR, "p5.brush.js"),
    "/vendor/nocturne-kit.js": path.join(ASSETS_DIR, "nocturne-kit.js"),
  };

  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
      if (urlPath in vendorMap) {
        const f = vendorMap[urlPath];
        if (!fs.existsSync(f)) {
          res.writeHead(404);
          res.end("Vendor asset missing");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
        fs.createReadStream(f).pipe(res);
        return;
      }

      const target = path.resolve(absSceneDir, "." + urlPath);
      if (
        (target !== absSceneDir && !target.startsWith(absSceneDir + path.sep)) ||
        !fs.existsSync(target) ||
        !fs.statSync(target).isFile()
      ) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(target).toLowerCase();
      const mime =
        ext === ".html" ? "text/html; charset=utf-8" :
        ext === ".js" ? "application/javascript; charset=utf-8" :
        ext === ".css" ? "text/css; charset=utf-8" :
        "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
      fs.createReadStream(target).pipe(res);
    });

    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function captureSingleWithServer(chrome, port, htmlName, outPath, { width = 1080, height = 1920, waitMs = 4500 } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mypaint-"));
  const tmpPng = path.join(tmpDir, "shot.png");
  const url = `http://127.0.0.1:${port}/${encodeURIComponent(htmlName)}?width=${width}&height=${height}`;
  const t0 = Date.now();
  try {
    const { stderr } = await runAsync([
      chrome,
      "--headless=new",
      "--enable-logging=stderr",
      "--hide-scrollbars",
      `--window-size=${width},${height}`,
      `--virtual-time-budget=${waitMs}`,
      `--screenshot=${tmpPng}`,
      url,
    ]);
    // A scene that throws midway still screenshots what it painted so far, so fail on uncaught page errors.
    const pageError = findPageError(stderr);
    if (pageError) throw new Error(`${htmlName}: scene script failed: ${pageError}`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    if (path.extname(outPath).toLowerCase() === ".png") {
      fs.copyFileSync(tmpPng, outPath);
    } else {
      await runAsync(["ffmpeg", "-y", "-v", "error", "-i", tmpPng, "-q:v", "2", outPath]);
    }
    return Date.now() - t0;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/** First uncaught script error in Chrome's stderr log, or null. */
export function findPageError(stderr) {
  const m = String(stderr || "").match(/CONSOLE[^\n]*?"(Uncaught [^\n]*?)", source:/);
  return m ? m[1] : null;
}

export function matchesOnlyFilter(filename, filterSet) {
  if (!filterSet) return true;
  const stem = filename.replace(/\.html$/i, "");
  if (filterSet.has(stem) || filterSet.has(filename)) return true;
  for (const tok of filterSet) {
    if (stem.startsWith(`${tok}-`) || stem.startsWith(`${tok}_`)) return true;
  }
  return false;
}

export async function renderScenes({ input, out, width = 1080, height = 1920, only = null, waitMs = 4500 }) {
  const chrome = findChromeBinary();
  if (!chrome) {
    throw new Error("Chrome/Chromium binary not found. Set CHROME_PATH or install Google Chrome.");
  }

  const absInput = path.resolve(input);
  const stat = fs.statSync(absInput);
  const jobs = [];
  let sceneDir;

  if (stat.isFile()) {
    sceneDir = path.dirname(absInput);
    const outPath = path.resolve(out || absInput.replace(/\.html?$/i, ".jpg"));
    jobs.push({ source: absInput, htmlName: path.basename(absInput), outPath });
  } else {
    sceneDir = absInput;
    const outDir = path.resolve(out || sceneDir);
    const filterSet = only
      ? new Set(String(only).split(",").map((s) => s.trim()).filter(Boolean))
      : null;
    const files = fs
      .readdirSync(sceneDir)
      .filter((f) => f.endsWith(".html"))
      .sort();
    for (const f of files) {
      const stem = f.replace(/\.html$/i, "");
      if (!matchesOnlyFilter(f, filterSet)) continue;
      jobs.push({ source: path.join(sceneDir, f), htmlName: f, outPath: path.join(outDir, `${stem}.jpg`) });
    }
  }

  if (jobs.length === 0) {
    throw new Error(`No .html scenes matched in ${absInput}`);
  }

  const { server, port } = await startMountServer(sceneDir);
  const outputs = [];
  try {
    for (const job of jobs) {
      const renderMs = await captureSingleWithServer(chrome, port, job.htmlName, job.outPath, { width, height, waitMs });
      outputs.push({ source: job.source, image: job.outPath, width, height, renderMs });
    }
  } finally {
    await new Promise((r) => server.close(r));
  }

  return { ok: true, engine: "p5-nocturne", outputs };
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
    console.error("Usage: node engines/p5-nocturne/render.mjs --input <file|dir> [--out <file|dir>] [--width 1080] [--height 1920] [--only 01,03] [--wait-ms 4500]");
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
