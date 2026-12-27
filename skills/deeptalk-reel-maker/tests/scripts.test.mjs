import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createReviewServer, GATE1_TPL, GATE2_TPL } from "../scripts/review_server.mjs";
import { runChecks, OVERLAY_KIT_DEFAULT } from "../scripts/check_env.mjs";

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reel-maker-test-"));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

test("Gate 1 and Gate 2 templates exist as .tpl.html files without hardcoded INITIAL", () => {
  assert.ok(GATE1_TPL.endsWith("gate1_script.tpl.html"));
  assert.ok(GATE2_TPL.endsWith("gate2_slides.tpl.html"));
  const g1 = fs.readFileSync(GATE1_TPL, "utf8");
  const g2 = fs.readFileSync(GATE2_TPL, "utf8");
  assert.ok(g1.includes("/gate1.json"));
  assert.ok(g2.includes("/gate2.json"));
  assert.ok(!g1.includes("__INITIAL_JSON__"));
  assert.ok(!g2.includes("__INITIAL_JSON__"));
});

test("review_server serves gate1/gate2 HTML, JSON data, persists feedback, and blocks traversal", async () => {
  await withTempDir(async (tmp) => {
    const slugDir = path.join(tmp, "demo-reel");
    fs.mkdirSync(slugDir, { recursive: true });
    fs.writeFileSync(
      path.join(slugDir, "gate1.json"),
      JSON.stringify({ title: "Demo Reel", beats: [{ id: "01", text: "STAY QUIET", duration: 3.0 }] })
    );
    fs.writeFileSync(
      path.join(slugDir, "gate2.json"),
      JSON.stringify({ title: "Demo Reel", slides: [{ id: "01", image: "./01.jpg", text: "STAY QUIET" }], voices: [] })
    );

    const server = createReviewServer({ projectsDir: tmp });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // Index page lists project
      const idxRes = await fetch(`${base}/`);
      assert.equal(idxRes.status, 200);
      const idxHtml = await idxRes.text();
      assert.ok(idxHtml.includes("demo-reel"));

      // Gate 1 HTML + gate1.json
      const g1Res = await fetch(`${base}/projects/demo-reel/gate1`);
      assert.equal(g1Res.status, 200);
      assert.match(g1Res.headers.get("content-type"), /text\/html/);
      assert.ok((await g1Res.text()).includes("/gate1.json"));

      const g1JsonRes = await fetch(`${base}/projects/demo-reel/gate1.json`);
      assert.equal(g1JsonRes.status, 200);
      const g1Data = await g1JsonRes.json();
      assert.equal(g1Data.title, "Demo Reel");

      // Gate 2 HTML + gate2.json
      const g2Res = await fetch(`${base}/projects/demo-reel/gate2`);
      assert.equal(g2Res.status, 200);
      assert.ok((await g2Res.text()).includes("/gate2.json"));

      const g2JsonRes = await fetch(`${base}/projects/demo-reel/gate2.json`);
      assert.equal(g2JsonRes.status, 200);
      const g2Data = await g2JsonRes.json();
      assert.equal(g2Data.slides.length, 1);

      // POST gate1-feedback persists file
      const postRes = await fetch(`${base}/projects/demo-reel/gate1-feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gate: 1, ok: true }),
      });
      assert.equal(postRes.status, 200);
      const saved = JSON.parse(fs.readFileSync(path.join(slugDir, "gate1_feedback.json"), "utf8"));
      assert.equal(saved.ok, true);

      // Path traversal blocked
      const travRes = await fetch(`${base}/projects/demo-reel/%2e%2e/%2e%2e/etc/passwd`);
      assert.ok(travRes.status === 403 || travRes.status === 404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

test("review_server serves the bundled caption font that Gate 2 asks for", async () => {
  const server = createReviewServer({ projectsDir: os.tmpdir() });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const [, url] = fs.readFileSync(GATE2_TPL, "utf8").match(/src: url\("(\/fonts\/[^"]+)"\)/);
    const font = await fetch(base + url);
    assert.equal(font.status, 200);
    assert.equal(font.headers.get("content-type"), "font/ttf");
    assert.ok((await font.arrayBuffer()).byteLength > 10000);
    assert.equal((await fetch(`${base}/fonts/..%2F..%2Fschema.json`)).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("check_env locates bundled assets/overlay-kit and does not require python3", () => {
  assert.ok(OVERLAY_KIT_DEFAULT.endsWith(path.join("assets", "overlay-kit")));
  const report = runChecks(OVERLAY_KIT_DEFAULT, { checkHyperframesCli: false });
  const names = report.checks.map((c) => c.name);
  assert.ok(!names.includes("python3"));
  assert.ok(names.includes("node"));
  assert.ok(names.includes("seek2mp4"));
  const kitCheck = report.checks.find((c) => c.name === "overlay-kit");
  assert.equal(kitCheck.ok, true);
});

test("CLI scripts run when the skill folder is reached through a symlink", async () => {
  const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  await withTempDir((tmp) => {
    const link = path.join(tmp, "deeptalk-reel-maker");
    fs.symlinkSync(skillDir, link, "junction");
    for (const script of [
      "scripts/check_env.mjs",
      "scripts/review_server.mjs",
      "assets/overlay-kit/scripts/build_composition.mjs",
      "assets/overlay-kit/scripts/render_video.mjs",
    ]) {
      const res = spawnSync(process.execPath, [path.join(link, script), "--help"], { encoding: "utf8", timeout: 10000 });
      assert.equal(res.status, 0, `${script}: ${res.stderr}`);
      assert.match(res.stdout + res.stderr, /Usage:/, `${script} printed nothing through the symlink`);
    }
  });
});
