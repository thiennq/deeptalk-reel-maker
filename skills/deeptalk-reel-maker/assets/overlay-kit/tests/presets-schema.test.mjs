import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { deepMerge } from "../scripts/build_composition.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KIT_ROOT = path.resolve(__dirname, "..");

test("required assets exist", () => {
  const assets = [
    path.join(KIT_ROOT, "assets/fonts/patrick-hand.ttf"),
    path.join(KIT_ROOT, "assets/fonts/dancing-script.ttf"),
    path.join(KIT_ROOT, "assets/vendor/gsap.min.js"),
  ];
  for (const p of assets) {
    const st = fs.statSync(p);
    assert.ok(st.isFile(), `Missing asset: ${p}`);
    assert.ok(st.size > 10_000, `Asset too small: ${p}`);
  }
});

test("four presets exist and match spec", () => {
  const data = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, "presets.json"), "utf8"));
  assert.equal(data.version, 1);
  assert.ok("defaults" in data);
  const presets = data.presets || {};
  assert.deepEqual(
    Object.keys(presets).sort(),
    ["classic", "full-cinema", "moody-vignette", "soft-ending"]
  );

  const resolved = Object.fromEntries(
    Object.entries(presets).map(([name, cfg]) => [name, deepMerge(data.defaults, cfg)])
  );

  const c = resolved.classic;
  assert.equal(c.effects.fireflies.enabled, true);
  assert.equal(c.effects.dust.enabled, true);
  assert.equal(c.effects.grain.enabled, true);
  assert.equal(c.effects.vignette.enabled, false);
  assert.equal(c.effects.fadeOut.enabled, false);
  assert.equal(c.effects.dust.scratches.enabled, false);
  assert.equal(c.effects.dust.hairs.enabled, false);
  assert.equal(c.effects.kenBurns.enabled, false);
  assert.equal(c.style.caption.transition, "hard-cut");

  const m = resolved["moody-vignette"];
  assert.equal(m.effects.vignette.enabled, true);
  assert.equal(m.effects.vignette.edgeOpacity, 0.58);
  assert.equal(m.effects.fadeOut.enabled, false);
  assert.equal(m.effects.dust.scratches.enabled, false);
  assert.equal(m.effects.dust.hairs.enabled, false);
  assert.equal(m.effects.kenBurns.enabled, false);
  assert.equal(m.style.caption.transition, "hard-cut");

  const s = resolved["soft-ending"];
  assert.equal(s.effects.vignette.enabled, false);
  assert.equal(s.effects.fadeOut.enabled, true);
  assert.equal(s.effects.fadeOut.scope, "background");
  assert.equal(s.effects.fadeOut.duration, 0.65);
  assert.equal(s.effects.dust.scratches.enabled, false);
  assert.equal(s.effects.dust.hairs.enabled, false);
  assert.equal(s.effects.kenBurns.enabled, false);
  assert.equal(s.style.caption.transition, "soft-fade");

  const f = resolved["full-cinema"];
  assert.equal(f.effects.vignette.enabled, true);
  assert.equal(f.effects.vignette.edgeOpacity, 0.65);
  assert.equal(f.effects.fadeOut.enabled, true);
  assert.equal(f.effects.fadeOut.scope, "all");
  assert.equal(f.effects.fadeOut.duration, 0.65);
  assert.equal(f.effects.dust.scratches.enabled, true);
  assert.equal(f.effects.dust.hairs.enabled, true);
  assert.equal(f.effects.kenBurns.enabled, true);
  assert.equal(f.style.caption.transition, "soft-fade");
});

test("grain bitrate defaults stay within safe bounds", () => {
  const data = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, "presets.json"), "utf8"));
  for (const [name, cfg] of Object.entries(data.presets)) {
    const resolved = deepMerge(data.defaults, cfg);
    const grain = resolved.effects.grain;
    assert.ok(grain.pixelScale >= 2, `${name}: pixelScale < 2`);
    assert.ok(grain.alpha <= 18, `${name}: grain.alpha > 18`);
    assert.ok(grain.cadenceFps <= 12, `${name}: grain.cadenceFps > 12`);
  }
});

test("schema declares core sections", () => {
  const schema = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, "schema.json"), "utf8"));
  const props = schema.properties || {};
  for (const key of [
    "compositionId",
    "title",
    "preset",
    "width",
    "height",
    "fps",
    "duration",
    "audio",
    "scenes",
    "captions",
    "effects",
    "style",
  ]) {
    assert.ok(key in props, `Missing top-level schema property: ${key}`);
  }
  assert.deepEqual(
    [...props.preset.enum].sort(),
    ["classic", "full-cinema", "moody-vignette", "soft-ending"]
  );
  assert.deepEqual(
    [...props.style.properties.caption.properties.transition.enum].sort(),
    ["hard-cut", "soft-fade"]
  );
  assert.deepEqual(
    [...props.effects.properties.fadeOut.properties.scope.enum].sort(),
    ["all", "background"]
  );
  assert.deepEqual(
    [...props.effects.properties.grain.properties.mode.enum].sort(),
    ["cadence", "static"]
  );
});
