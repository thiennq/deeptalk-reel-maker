import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prngPath = path.resolve(__dirname, "../src/prng.js");

const prngMod = await import(prngPath);
const { mulberry32, hashFloat, hash2D, triNoise } = prngMod.default || prngMod;

test("mulberry32 produces identical sequence for identical seed", () => {
  const a = mulberry32(20261225);
  const b = mulberry32(20261225);
  for (let i = 0; i < 1000; i++) {
    const va = a();
    const vb = b();
    assert.equal(va, vb, `Mismatch at index ${i}`);
    assert.ok(va >= 0 && va < 1, `Out of [0, 1): ${va}`);
  }
});

test("mulberry32 differs for distinct seeds", () => {
  const a = mulberry32(101);
  const b = mulberry32(202);
  let diffs = 0;
  for (let i = 0; i < 32; i++) {
    if (a() !== b()) diffs++;
  }
  assert.ok(diffs > 28, `Expected distinct sequences, got only ${diffs} diffs`);
});

test("hashFloat and hash2D are stateless and order-independent", () => {
  const target1 = hash2D(42, 3, 7);
  const targetFloat = hashFloat(999, 13);
  for (let i = -250; i < 250; i++) {
    const hf = hashFloat(i, 13);
    const h2 = hash2D(i, i * 3 + 1, 7);
    assert.ok(hf >= 0 && hf < 1, `hashFloat out of range: ${hf}`);
    assert.ok(h2 >= 0 && h2 < 1, `hash2D out of range: ${h2}`);
  }
  assert.equal(hash2D(42, 3, 7), target1);
  assert.equal(hashFloat(999, 13), targetFloat);

  // Edge values: 0, negative, large integers
  for (const val of [0, -1, -999999, 1_000_000_007]) {
    const v1 = hashFloat(val, 0);
    const v2 = hash2D(val, -val, 42);
    assert.ok(Number.isFinite(v1) && v1 >= 0 && v1 < 1);
    assert.ok(Number.isFinite(v2) && v2 >= 0 && v2 < 1);
  }
});

test("triNoise stays in [-1, 1] and peaks near 0", () => {
  const rng = mulberry32(55555);
  const N = 10000;
  let sum = 0;
  let sumSq = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < N; i++) {
    const v = triNoise(rng);
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sumSq += v * v;
  }
  const mean = sum / N;
  const variance = sumSq / N - mean * mean;
  const stdDev = Math.sqrt(variance);
  assert.ok(min >= -1, `min ${min} < -1`);
  assert.ok(max <= 1, `max ${max} > 1`);
  assert.ok(Math.abs(mean) < 0.03, `mean too far from 0: ${mean}`);
  assert.ok(stdDev < 0.45, `stdDev too wide for triangular noise: ${stdDev}`);
});

test("source contains zero nondeterministic APIs", () => {
  const src = fs.readFileSync(prngPath, "utf8");
  assert.doesNotMatch(
    src,
    /Math\.random|Date\.now|performance\.now|requestAnimationFrame/,
    "Found forbidden nondeterministic API in src/prng.js"
  );
});
