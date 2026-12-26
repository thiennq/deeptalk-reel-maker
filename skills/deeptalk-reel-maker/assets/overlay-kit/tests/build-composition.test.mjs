import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  KIT_ROOT,
  resolveConfig,
  buildComposition,
} from "../scripts/build_composition.mjs";

const presetsData = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, "presets.json"), "utf8"));

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "overlay-kit-test-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function makeDummyAsset(filePath, content = "fake-image-bytes") {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
  return filePath;
}

test("preset merge preserves unspecified defaults and applies overrides", () => {
  const raw = {
    compositionId: "test-merge",
    title: "Merge Test",
    preset: "moody-vignette",
    scenes: [{ src: "01.jpg", duration: 3.0, caption: "HELLO WORLD" }],
    effects: { fireflies: { colors: ["236, 206, 128"] } },
  };
  const resolved = resolveConfig(raw, presetsData);
  assert.equal(resolved.effects.vignette.enabled, true);
  assert.equal(resolved.effects.fadeOut.enabled, false);
  assert.deepEqual(resolved.effects.fireflies.colors, ["236, 206, 128"]);
  assert.equal(resolved.effects.fireflies.count, 18);
  assert.equal(resolved.duration, 3.0);
});

test("html escaping and no <br> in captions", () => {
  withTempDir((tmp) => {
    const img = makeDummyAsset(path.join(tmp, "01.jpg"));
    const cfgPath = path.join(tmp, "cfg.json");
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        compositionId: "escape-test",
        title: "Title </script><script>alert(1)</script>",
        preset: "classic",
        scenes: [
          {
            src: img,
            duration: 4.0,
            caption: 'DON\'T TRUST <FAKE> & "LOUD" PROMISES\nNEXT LINE',
          },
        ],
        effects: { watermark: { enabled: true, text: "@YourChannel <Official>" } },
      })
    );
    const indexPath = buildComposition(cfgPath, path.join(tmp, "out"));
    const htmlText = fs.readFileSync(indexPath, "utf8");

    assert.ok(htmlText.includes("&lt;FAKE&gt; &amp; &quot;LOUD&quot;"));
    assert.ok(!htmlText.toLowerCase().includes("<br"));
    assert.ok(!htmlText.includes("</script><script>alert(1)"));
    assert.ok(htmlText.includes("@YourChannel &lt;Official&gt;"));
  });
});

test("audio null omits audio tag and audio present includes it", () => {
  withTempDir((tmp) => {
    const img = makeDummyAsset(path.join(tmp, "01.jpg"));
    const bgm = makeDummyAsset(path.join(tmp, "bgm.m4a"), "fake-audio");

    const cfgSilent = path.join(tmp, "silent.json");
    fs.writeFileSync(
      cfgSilent,
      JSON.stringify({
        compositionId: "silent-test",
        title: "Silent",
        preset: "classic",
        audio: null,
        scenes: [{ src: img, duration: 3.0, caption: "QUIET" }],
      })
    );
    const silentHtml = fs.readFileSync(buildComposition(cfgSilent, path.join(tmp, "out-silent")), "utf8");
    assert.ok(!silentHtml.includes("<audio"));

    const cfgAudio = path.join(tmp, "audio.json");
    fs.writeFileSync(
      cfgAudio,
      JSON.stringify({
        compositionId: "audio-test",
        title: "With Audio",
        preset: "classic",
        duration: 3.0,
        audio: { src: bgm, volume: 0.85 },
        scenes: [{ src: img, duration: 3.0, caption: "SOUND" }],
      })
    );
    const audioHtml = fs.readFileSync(buildComposition(cfgAudio, path.join(tmp, "out-audio")), "utf8");
    assert.ok(audioHtml.includes('<audio id="bgm"'));
    assert.ok(audioHtml.includes('data-duration="3"'));
    assert.ok(!audioHtml.toLowerCase().includes("crossorigin"));
  });
});

test("multi caption per scene supported", () => {
  withTempDir((tmp) => {
    const img = makeDummyAsset(path.join(tmp, "01.jpg"));
    const cfgPath = path.join(tmp, "multi.json");
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        compositionId: "multi-cap",
        title: "Multi Cap",
        preset: "classic",
        duration: 6.0,
        scenes: [{ src: img, start: 0.0, duration: 6.0 }],
        captions: [
          { text: "FIRST HALF", start: 0.0, duration: 2.5 },
          { text: "SECOND HALF", start: 2.5, duration: 3.5 },
        ],
      })
    );
    const outHtml = fs.readFileSync(buildComposition(cfgPath, path.join(tmp, "out-multi")), "utf8");
    assert.equal(outHtml.split('class="clip scene-clip"').length - 1, 1);
    assert.equal(outHtml.split('data-track-index="1"').length - 1, 1);
    assert.equal(outHtml.split('class="clip caption-clip"').length - 1, 2);
    assert.equal(outHtml.split('data-track-index="2"').length - 1, 2);
  });
});

test("fail closed on clip past duration or overlap", () => {
  withTempDir((tmp) => {
    const img = makeDummyAsset(path.join(tmp, "01.jpg"));

    const cfgPast = path.join(tmp, "past.json");
    fs.writeFileSync(
      cfgPast,
      JSON.stringify({
        compositionId: "past-dur",
        title: "Past",
        duration: 5.0,
        scenes: [{ src: img, start: 0.0, duration: 6.0, caption: "TOO LONG" }],
      })
    );
    assert.throws(() => buildComposition(cfgPast, path.join(tmp, "out-past")));

    const cfgOverlap = path.join(tmp, "overlap.json");
    fs.writeFileSync(
      cfgOverlap,
      JSON.stringify({
        compositionId: "overlap-scenes",
        title: "Overlap",
        duration: 6.0,
        scenes: [
          { src: img, start: 0.0, duration: 3.0, caption: "A" },
          { src: img, start: 2.5, duration: 2.5, caption: "B" },
        ],
      })
    );
    assert.throws(() => buildComposition(cfgOverlap, path.join(tmp, "out-overlap")));
  });
});

test("generated html obeys hyperframes contract and bundles assets", () => {
  withTempDir((tmp) => {
    const img = makeDummyAsset(path.join(tmp, "01.jpg"));
    const cfgPath = path.join(tmp, "valid.json");
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        compositionId: "contract-check",
        title: "Contract Check",
        preset: "full-cinema",
        scenes: [{ src: img, duration: 3.5, caption: "HOLD FAST" }],
      })
    );
    const outDir = path.join(tmp, "out-contract");
    const indexPath = buildComposition(cfgPath, outDir);
    const htmlText = fs.readFileSync(indexPath, "utf8");

    assert.ok(!htmlText.toLowerCase().includes("<template"));
    assert.ok(htmlText.includes('data-composition-id="contract-check"'));
    assert.ok(htmlText.includes("data-layout-allow-overflow"));

    for (const rel of [
      "assets/js/prng.js",
      "assets/js/fx-engine.js",
      "assets/js/timeline-driver.js",
      "assets/css/overlay.css",
      "assets/vendor/gsap.min.js",
      "assets/fonts/patrick-hand.ttf",
      "assets/fonts/dancing-script.ttf",
    ]) {
      assert.ok(fs.statSync(path.join(outDir, rel)).isFile(), `Missing bundled asset: ${rel}`);
    }
  });
});
