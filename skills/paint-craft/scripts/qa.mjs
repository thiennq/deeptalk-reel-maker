/**
 * paint-craft v3.0 — Engine-agnostic Image QA Gate & Contact Sheet Builder (0 npm deps).
 *
 * Shared by every engine (p5-nocturne today; rust-wgpu / GLSL / SVG in Phase 4+).
 * Uses ffprobe/ffmpeg for image probing and RGB24 luminance sampling.
 */

import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

export const QA_PROFILES = Object.freeze({
  nocturnal: Object.freeze({ minStdDev: 18.0, minP99: 140 }),
  balanced: Object.freeze({ minStdDev: 14.0, minP99: 130 }),
  "high-key": Object.freeze({ minStdDev: 10.0, minP99: 165, minMeanL: 125 }),
});

export const DETERMINISM_DEFAULTS = Object.freeze({
  exact: Object.freeze({ maxDiffPct: 0, maxChannelDelta: 0 }),
  webgl: Object.freeze({ maxDiffPct: 0.5, maxChannelDelta: 8 }),
});

export const SAFE_ZONE_THRESHOLDS = Object.freeze({
  yStartFrac: 680 / 1920,
  yEndFrac: 1220 / 1920,
  brightThreshold: 120,
  maxMeanL: 80.0,
  maxBrightPct: 15.0,
});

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

/**
 * Compute aspect-ratio-preserving probe dimensions capped at maxDim (even integers).
 */
export function computeProbeDimensions(width, height, maxDim = 200) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid dimensions: ${width}x${height}`);
  }
  if (!Number.isFinite(maxDim) || maxDim < 2) {
    throw new Error(`Invalid maxDim: ${maxDim}`);
  }
  const scale = maxDim / Math.max(width, height);
  const sw = Math.max(2, Math.round((width * scale) / 2) * 2);
  const sh = Math.max(2, Math.round((height * scale) / 2) * 2);
  return { sw, sh };
}

/**
 * Compute whole-image luminance stats (blank detection + contrast floor per QA profile)
 * and middle-third caption safe-zone stats (normalized y = 680/1920..1220/1920) from RGB24 buffer.
 */
export function computeQaMetricsFromRgb(
  rgbBuf,
  width,
  height,
  { brightThreshold = SAFE_ZONE_THRESHOLDS.brightThreshold, qaProfile = "nocturnal" } = {}
) {
  if (!(qaProfile in QA_PROFILES)) {
    throw new Error(`Unknown qaProfile "${qaProfile}". Expected one of: ${Object.keys(QA_PROFILES).join(", ")}`);
  }
  const profile = QA_PROFILES[qaProfile];
  const totalPixels = width * height;
  if (rgbBuf.length < totalPixels * 3 || totalPixels === 0) {
    throw new Error(`Invalid RGB buffer length ${rgbBuf.length} for ${width}x${height}`);
  }

  let sumL = 0;
  let sumL2 = 0;
  const hist = new Uint32Array(256);
  const yStart = Math.floor(height * SAFE_ZONE_THRESHOLDS.yStartFrac);
  const yEnd = Math.ceil(height * SAFE_ZONE_THRESHOLDS.yEndFrac);
  let midCount = 0;
  let midSumL = 0;
  let midSumL2 = 0;
  let midBright = 0;

  for (let y = 0; y < height; y++) {
    const inMid = y >= yStart && y < yEnd;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const lum = 0.2126 * rgbBuf[idx] + 0.7152 * rgbBuf[idx + 1] + 0.0722 * rgbBuf[idx + 2];
      sumL += lum;
      sumL2 += lum * lum;
      hist[Math.min(255, Math.max(0, Math.round(lum)))]++;
      if (inMid) {
        midCount++;
        midSumL += lum;
        midSumL2 += lum * lum;
        if (lum > brightThreshold) midBright++;
      }
    }
  }

  function percentile(p) {
    const target = Math.floor(totalPixels * p);
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 255;
  }

  const meanL = sumL / totalPixels;
  const variance = Math.max(0, sumL2 / totalPixels - meanL * meanL);
  const stdDev = Math.sqrt(variance);
  const p05 = percentile(0.05);
  const p99 = percentile(0.99);
  const contrastSpan = p99 - p05;
  const midMeanL = midCount > 0 ? midSumL / midCount : 0;
  const midStdDev = midCount > 0 ? Math.sqrt(Math.max(0, midSumL2 / midCount - midMeanL * midMeanL)) : 0;
  const midBrightPct = midCount > 0 ? (midBright / midCount) * 100 : 0;

  return {
    qaProfile,
    meanL: Math.round(meanL * 100) / 100,
    stdDev: Math.round(stdDev * 100) / 100,
    p05,
    p99,
    contrastSpan,
    isBlank: stdDev < 3.0,
    contrastOk: stdDev >= profile.minStdDev && p99 >= profile.minP99,
    brightnessOk: meanL >= (profile.minMeanL ?? 0),
    safeZone: {
      meanL: Math.round(midMeanL * 100) / 100,
      stdDev: Math.round(midStdDev * 100) / 100,
      brightPct: Math.round(midBrightPct * 100) / 100,
      ok: midBrightPct <= SAFE_ZONE_THRESHOLDS.maxBrightPct && midMeanL <= SAFE_ZONE_THRESHOLDS.maxMeanL,
      needsScrim: midMeanL > SAFE_ZONE_THRESHOLDS.maxMeanL,
    },
  };
}

export function analyzeImageQa(
  imagePath,
  expectedWidth = 1080,
  expectedHeight = 1920,
  { qaProfile = "nocturnal" } = {}
) {
  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", imagePath],
    { encoding: "utf8" }
  );
  if (probe.status !== 0) {
    throw new Error(`ffprobe failed on ${imagePath}: ${probe.stderr}`);
  }
  const stream = (JSON.parse(probe.stdout).streams || [])[0] || {};
  const width = Number(stream.width || 0);
  const height = Number(stream.height || 0);

  const { sw, sh } = computeProbeDimensions(width || expectedWidth, height || expectedHeight, 200);
  const raw = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", imagePath, "-vf", `scale=${sw}:${sh}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
    { maxBuffer: sw * sh * 4 }
  );
  if (raw.status !== 0) {
    throw new Error(`ffmpeg RGB probe failed on ${imagePath}`);
  }
  const metrics = computeQaMetricsFromRgb(raw.stdout, sw, sh, { qaProfile });
  return {
    file: imagePath,
    width,
    height,
    dimensionsOk: width === expectedWidth && height === expectedHeight,
    sizeBytes: fs.statSync(imagePath).size,
    ...metrics,
  };
}

/**
 * Compare two full-resolution RGB24 buffers for determinism within pixel and channel tolerances.
 */
export function compareImageBuffersRgb(
  rgbA,
  rgbB,
  width,
  height,
  { maxDiffPct = 0, maxChannelDelta = 0 } = {}
) {
  const totalPixels = width * height;
  const expectedLen = totalPixels * 3;
  if (totalPixels === 0 || rgbA.length < expectedLen || rgbB.length < expectedLen) {
    throw new Error(`Invalid RGB buffer lengths (${rgbA.length}, ${rgbB.length}) for ${width}x${height}`);
  }
  let diffPixels = 0;
  let observedMaxDelta = 0;
  for (let i = 0; i < expectedLen; i += 3) {
    const dr = Math.abs(rgbA[i] - rgbB[i]);
    const dg = Math.abs(rgbA[i + 1] - rgbB[i + 1]);
    const db = Math.abs(rgbA[i + 2] - rgbB[i + 2]);
    const m = Math.max(dr, dg, db);
    if (m > 0) diffPixels++;
    if (m > observedMaxDelta) observedMaxDelta = m;
  }
  const diffPct = Math.round((diffPixels / totalPixels) * 10000) / 100;
  return {
    ok: diffPct <= maxDiffPct && observedMaxDelta <= maxChannelDelta,
    byteIdentical: diffPixels === 0,
    totalPixels,
    diffPixels,
    diffPct,
    maxChannelDelta: observedMaxDelta,
    thresholds: { maxDiffPct, maxChannelDelta },
  };
}

function probeImageSize(imagePath) {
  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", imagePath],
    { encoding: "utf8" }
  );
  if (probe.status !== 0) {
    throw new Error(`ffprobe failed on ${imagePath}: ${probe.stderr}`);
  }
  const stream = (JSON.parse(probe.stdout).streams || [])[0] || {};
  return { width: Number(stream.width || 0), height: Number(stream.height || 0) };
}

/**
 * Compare two rendered image files for determinism (fast-path raw byte match, else full RGB24 diff).
 */
export function compareImagesDeterminism(
  pathA,
  pathB,
  { maxDiffPct = 0, maxChannelDelta = 0 } = {}
) {
  const thresholds = { maxDiffPct, maxChannelDelta };
  if (Buffer.compare(fs.readFileSync(pathA), fs.readFileSync(pathB)) === 0) {
    return { ok: true, byteIdentical: true, diffPixels: 0, diffPct: 0, maxChannelDelta: 0, thresholds };
  }
  const sizeA = probeImageSize(pathA);
  const sizeB = probeImageSize(pathB);
  if (!sizeA.width || !sizeA.height || sizeA.width !== sizeB.width || sizeA.height !== sizeB.height) {
    return { ok: false, byteIdentical: false, reason: "dimension mismatch", thresholds };
  }
  const maxBuffer = sizeA.width * sizeA.height * 4;
  const decode = (p) => {
    const res = spawnSync(
      "ffmpeg",
      ["-v", "error", "-i", p, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
      { maxBuffer }
    );
    if (res.status !== 0) throw new Error(`ffmpeg RGB decode failed on ${p}`);
    return res.stdout;
  };
  return compareImageBuffersRgb(decode(pathA), decode(pathB), sizeA.width, sizeA.height, thresholds);
}

// Thumbnails share one area in every format: 320 px wide at 9:16, 569 px at 16:9.
const THUMB_SCALE = "scale='round(sqrt(182044*iw/ih)/2)*2':-1";

export async function buildContactSheet(imagePaths, sheetPath, { maxCols = 5 } = {}) {
  if (!imagePaths.length) return null;
  fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
  if (imagePaths.length === 1) {
    await runAsync(["ffmpeg", "-y", "-v", "error", "-i", imagePaths[0], "-vf", THUMB_SCALE, "-q:v", "2", sheetPath]);
    return sheetPath;
  }
  const cols = Math.min(maxCols, imagePaths.length);
  const inputs = [];
  for (const img of imagePaths) inputs.push("-i", img);
  const scales = imagePaths.map((_, i) => `[${i}:v]${THUMB_SCALE}[s${i}]`).join(";");
  const stackIn = imagePaths.map((_, i) => `[s${i}]`).join("");
  const fc = `${scales};${stackIn}xstack=inputs=${imagePaths.length}:layout=${imagePaths
    .map((_, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      return `${col === 0 ? "0" : Array(col).fill("w0").join("+")}_${row === 0 ? "0" : Array(row).fill("h0").join("+")}`;
    })
    .join("|")}:fill=0x090c14[out]`;

  await runAsync(["ffmpeg", "-y", "-v", "error", ...inputs, "-filter_complex", fc, "-map", "[out]", "-q:v", "2", sheetPath]);
  return sheetPath;
}
