import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fxPath = path.resolve(__dirname, "../src/fx-engine.js");
const presetsPath = path.resolve(__dirname, "../presets.json");

const fxMod = await import(fxPath);
const { createFxEngine } = fxMod.default || fxMod;

function deepMerge(base, override) {
  const out = { ...base };
  for (const [k, v] of Object.entries(override || {})) {
    if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function loadPresetConfig(name, overrides = {}) {
  const data = JSON.parse(fs.readFileSync(presetsPath, "utf8"));
  const base = deepMerge(data.defaults, data.presets[name]);
  return deepMerge(base, overrides);
}

function roundNum(v) {
  if (typeof v !== "number") return v;
  if (!Number.isFinite(v)) return v;
  return Math.round(v * 1000) / 1000;
}

function createMockCanvas(width = 1080, height = 1920) {
  const ops = [];
  let imageDataStore = null;

  const ctx = {
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
    save() {
      ops.push({ op: "save" });
    },
    restore() {
      ops.push({ op: "restore" });
    },
    clearRect(x, y, w, h) {
      ops.push({ op: "clearRect", args: [roundNum(x), roundNum(y), roundNum(w), roundNum(h)] });
    },
    translate(x, y) {
      ops.push({ op: "translate", args: [roundNum(x), roundNum(y)] });
    },
    beginPath() {
      ops.push({ op: "beginPath" });
    },
    arc(x, y, r, s, e) {
      ops.push({ op: "arc", args: [roundNum(x), roundNum(y), roundNum(r), roundNum(s), roundNum(e)] });
    },
    ellipse(x, y, rx, ry, rot, s, e) {
      ops.push({
        op: "ellipse",
        args: [roundNum(x), roundNum(y), roundNum(rx), roundNum(ry), roundNum(rot), roundNum(s), roundNum(e)],
      });
    },
    moveTo(x, y) {
      ops.push({ op: "moveTo", args: [roundNum(x), roundNum(y)] });
    },
    lineTo(x, y) {
      ops.push({ op: "lineTo", args: [roundNum(x), roundNum(y)] });
    },
    quadraticCurveTo(cpx, cpy, x, y) {
      ops.push({
        op: "quadraticCurveTo",
        args: [roundNum(cpx), roundNum(cpy), roundNum(x), roundNum(y)],
      });
    },
    fill() {
      ops.push({
        op: "fill",
        fillStyle: typeof this.fillStyle === "object" && this.fillStyle?.__stops
          ? { gradient: this.fillStyle.__stops }
          : this.fillStyle,
        gco: this.globalCompositeOperation,
      });
    },
    stroke() {
      ops.push({
        op: "stroke",
        strokeStyle: this.strokeStyle,
        lineWidth: roundNum(this.lineWidth),
      });
    },
    fillRect(x, y, w, h) {
      ops.push({
        op: "fillRect",
        args: [roundNum(x), roundNum(y), roundNum(w), roundNum(h)],
        fillStyle: typeof this.fillStyle === "object" && this.fillStyle?.__pattern
          ? { pattern: this.fillStyle.__pattern }
          : this.fillStyle,
      });
    },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      const stops = [];
      return {
        __stops: stops,
        __coords: [roundNum(x0), roundNum(y0), roundNum(r0), roundNum(x1), roundNum(y1), roundNum(r1)],
        addColorStop(offset, color) {
          stops.push([roundNum(offset), color]);
        },
      };
    },
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData(imgData) {
      imageDataStore = imgData;
    },
    createPattern(canvas, repeat) {
      return { __pattern: `${canvas.width}x${canvas.height}:${repeat}` };
    },
  };

  return {
    width,
    height,
    getContext() {
      return ctx;
    },
    getOps() {
      return ops;
    },
    resetOps() {
      ops.length = 0;
    },
    getImageData() {
      return imageDataStore;
    },
  };
}

test("seek-safety: non-sequential seek (15 -> 0 -> 7.33 -> 21.4 -> 15) returns identical draw log", () => {
  const cfg = loadPresetConfig("full-cinema");

  const coldEngine = createFxEngine(cfg, { createCanvas: createMockCanvas });
  const coldCanvas = createMockCanvas(cfg.width, cfg.height);
  coldEngine.draw(coldCanvas.getContext("2d"), 15.0);
  const coldOps = JSON.parse(JSON.stringify(coldCanvas.getOps()));

  const scrubEngine = createFxEngine(cfg, { createCanvas: createMockCanvas });
  const scrubCanvas = createMockCanvas(cfg.width, cfg.height);
  const sctx = scrubCanvas.getContext("2d");
  scrubEngine.draw(sctx, 15.0);
  scrubEngine.draw(sctx, 0.0);
  scrubEngine.draw(sctx, 7.33);
  scrubEngine.draw(sctx, 21.4);
  scrubCanvas.resetOps();
  scrubEngine.draw(sctx, 15.0);
  const scrubOps = JSON.parse(JSON.stringify(scrubCanvas.getOps()));

  assert.ok(coldOps.length > 10, "Expected non-trivial draw operations");
  assert.deepEqual(scrubOps, coldOps);
});

test("toggles isolate each layer cleanly", () => {
  // Classic: fireflies + dust specks + grain, zero scratches/hairs
  const classicCfg = loadPresetConfig("classic");
  const classicEngine = createFxEngine(classicCfg, { createCanvas: createMockCanvas });
  let classicLines = 0;
  let classicCurves = 0;
  let classicArcs = 0;
  let classicEllipses = 0;
  let classicGrain = 0;
  for (let tick = 0; tick < 20; tick++) {
    const c = createMockCanvas(classicCfg.width, classicCfg.height);
    classicEngine.draw(c.getContext("2d"), tick / 12 + 0.01);
    for (const op of c.getOps()) {
      if (op.op === "lineTo") classicLines++;
      if (op.op === "quadraticCurveTo") classicCurves++;
      if (op.op === "arc") classicArcs++;
      if (op.op === "ellipse") classicEllipses++;
      if (op.op === "fillRect" && op.fillStyle?.pattern) classicGrain++;
    }
  }
  assert.ok(classicArcs > 0, "classic should draw fireflies");
  assert.ok(classicEllipses > 0, "classic should draw dust specks");
  assert.ok(classicGrain > 0, "classic should draw grain");
  assert.equal(classicLines, 0, "classic must NOT draw scratches");
  assert.equal(classicCurves, 0, "classic must NOT draw hairs");

  // Full-cinema: scratches and hairs trigger across ticks
  const cinemaCfg = loadPresetConfig("full-cinema");
  const cinemaEngine = createFxEngine(cinemaCfg, { createCanvas: createMockCanvas });
  let cinemaLines = 0;
  let cinemaCurves = 0;
  for (let tick = 0; tick < 40; tick++) {
    const c = createMockCanvas(cinemaCfg.width, cinemaCfg.height);
    cinemaEngine.draw(c.getContext("2d"), tick / 12 + 0.01);
    for (const op of c.getOps()) {
      if (op.op === "lineTo") cinemaLines++;
      if (op.op === "quadraticCurveTo") cinemaCurves++;
    }
  }
  assert.ok(cinemaLines > 0, "full-cinema should draw occasional scratches");
  assert.ok(cinemaCurves > 0, "full-cinema should draw occasional curved hairs");

  // All 3 layers disabled -> only clearRect
  const noneCfg = loadPresetConfig("classic", {
    effects: {
      fireflies: { enabled: false },
      dust: { enabled: false },
      grain: { enabled: false },
    },
  });
  const noneEngine = createFxEngine(noneCfg, { createCanvas: createMockCanvas });
  const noneCanvas = createMockCanvas(noneCfg.width, noneCfg.height);
  noneEngine.draw(noneCanvas.getContext("2d"), 3.5);
  assert.deepEqual(noneCanvas.getOps(), [
    { op: "clearRect", args: [0, 0, 1080, 1920] },
  ]);
});

test("activeRanges gates fireflies to configured time windows", () => {
  const cfg = loadPresetConfig("soft-ending", {
    effects: {
      fireflies: {
        activeRanges: [{ start: 14.5, end: 21.0, opacity: 0.7 }],
      },
      dust: { enabled: false },
      grain: { enabled: false },
    },
  });
  const engine = createFxEngine(cfg, { createCanvas: createMockCanvas });

  const cEarly = createMockCanvas(cfg.width, cfg.height);
  engine.draw(cEarly.getContext("2d"), 5.0);
  const earlyArcs = cEarly.getOps().filter((o) => o.op === "arc").length;
  assert.equal(earlyArcs, 0, "Expected zero fireflies at t=5.0 outside activeRanges");

  const cLate = createMockCanvas(cfg.width, cfg.height);
  engine.draw(cLate.getContext("2d"), 18.0);
  const lateArcs = cLate.getOps().filter((o) => o.op === "arc").length;
  assert.ok(lateArcs > 0, "Expected active fireflies at t=18.0 inside activeRanges");
});

test("boundary config values never throw or emit NaN", () => {
  const cfg = loadPresetConfig("classic", {
    effects: {
      fireflies: { count: 0, opacityMin: 0, opacityMax: 0 },
      dust: { cadenceFps: 0, minSpecks: 0, maxSpecks: 0 },
      grain: { mode: "static", cadenceFps: 0, alpha: 0, pixelScale: 2 },
    },
  });
  const engine = createFxEngine(cfg, { createCanvas: createMockCanvas });
  const meta = engine.getMetadata();
  assert.equal(meta.fireflyCount, 0);
  assert.equal(meta.grainMode, "static");

  for (const t of [-5, -0.001, 0, NaN, Infinity, 12.5]) {
    const c = createMockCanvas(cfg.width, cfg.height);
    assert.doesNotThrow(() => engine.draw(c.getContext("2d"), t));
    const serialized = JSON.stringify(c.getOps());
    assert.ok(!serialized.includes("null") && !serialized.includes("NaN"), `Invalid numeric output at t=${t}: ${serialized}`);
  }
});

test("static determinism audit on src/fx-engine.js", () => {
  const src = fs.readFileSync(fxPath, "utf8");
  assert.doesNotMatch(
    src,
    /Math\.random|Date\.now|performance\.now|requestAnimationFrame|fetch\s*\(/,
    "Found forbidden nondeterministic/network API in src/fx-engine.js"
  );
});
