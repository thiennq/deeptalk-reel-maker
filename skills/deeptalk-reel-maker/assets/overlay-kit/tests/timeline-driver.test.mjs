import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const driverPath = path.resolve(__dirname, "../src/timeline-driver.js");
const cssPath = path.resolve(__dirname, "../src/overlay.css");
const presetsPath = path.resolve(__dirname, "../presets.json");

const driverMod = await import(driverPath);
const { mountComposition } = driverMod.default || driverMod;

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

function makeConfig(presetName, overrides = {}) {
  const data = JSON.parse(fs.readFileSync(presetsPath, "utf8"));
  const base = deepMerge(data.defaults, data.presets[presetName]);
  return deepMerge(
    {
      compositionId: "test-comp",
      title: "Test Comp",
      duration: 10.0,
      scenes: [
        { id: "scene-01", imgId: "img-01", start: 0, duration: 5.0 },
        { id: "scene-02", imgId: "img-02", start: 5.0, duration: 5.0 },
      ],
      captions: [
        { id: "cap-01", innerId: "cap-in-01", text: "LINE ONE", start: 0, duration: 5.0 },
        { id: "cap-02", innerId: "cap-in-02", text: "LINE TWO", start: 5.0, duration: 5.0 },
      ],
      ...base,
    },
    overrides
  );
}

function createFakeDom() {
  const styleVars = {};
  const attrs = {};
  const makeEl = (id) => ({
    id,
    style: {
      setProperty(k, v) {
        styleVars[`${id}:${k}`] = String(v);
      },
      getPropertyValue(k) {
        return styleVars[`${id}:${k}`] || "";
      },
    },
    setAttribute(k, v) {
      attrs[`${id}:${k}`] = String(v);
    },
    getAttribute(k) {
      return attrs[`${id}:${k}`];
    },
  });

  const rootEl = makeEl("root");
  const vignetteEl = makeEl("vignette");
  const watermarkEl = makeEl("watermark");
  const fadeEl = makeEl("fade-black");
  const drawCalls = [];
  const canvasEl = {
    id: "fx-canvas",
    width: 1080,
    height: 1920,
    getContext() {
      return { __isMockCtx: true };
    },
  };

  const els = {
    root: rootEl,
    vignette: vignetteEl,
    watermark: watermarkEl,
    "fade-black": fadeEl,
    "fx-canvas": canvasEl,
  };

  const doc = {
    getElementById(id) {
      return els[id] || null;
    },
  };

  const win = {
    __timelines: {},
  };

  const tweens = [];
  let createdTimelines = 0;
  const gsap = {
    timeline(opts) {
      createdTimelines++;
      const tl = {
        opts,
        tweens,
        to(target, vars, pos) {
          tweens.push({ method: "to", target, vars, pos });
          return tl;
        },
        fromTo(target, fromVars, toVars, pos) {
          tweens.push({ method: "fromTo", target, fromVars, toVars, pos });
          return tl;
        },
        set(target, vars, pos) {
          tweens.push({ method: "set", target, vars, pos });
          return tl;
        },
      };
      return tl;
    },
  };

  const createFxEngine = () => ({
    draw(_ctx, t) {
      drawCalls.push(t);
    },
  });

  return {
    doc,
    win,
    gsap,
    createFxEngine,
    styleVars,
    attrs,
    tweens,
    drawCalls,
    getCreatedTimelines: () => createdTimelines,
  };
}

test("registers exactly one paused timeline under window.__timelines[compositionId]", () => {
  const env = createFakeDom();
  const cfg = makeConfig("classic", { compositionId: "script1" });
  const tl = mountComposition(cfg, {
    document: env.doc,
    window: env.win,
    gsap: env.gsap,
    createFxEngine: env.createFxEngine,
  });

  assert.equal(env.getCreatedTimelines(), 1);
  assert.deepEqual(tl.opts, { paused: true });
  assert.equal(env.win.__timelines["script1"], tl);
  assert.deepEqual(Object.keys(env.win.__timelines), ["script1"]);
  assert.equal(env.drawCalls[0], 0, "Should render initial frame at t=0");
});

test("never targets .clip selectors or animates visibility/autoAlpha/display", () => {
  const env = createFakeDom();
  const cfg = makeConfig("full-cinema");
  mountComposition(cfg, {
    document: env.doc,
    window: env.win,
    gsap: env.gsap,
    createFxEngine: env.createFxEngine,
  });

  for (const tw of env.tweens) {
    if (typeof tw.target === "string") {
      assert.doesNotMatch(tw.target, /\.clip|#scene-|#cap-\d+$/, `Forbidden clip selector: ${tw.target}`);
    }
    const allVars = { ...(tw.vars || {}), ...(tw.fromVars || {}), ...(tw.toVars || {}) };
    for (const forbidden of ["visibility", "autoAlpha", "display"]) {
      assert.equal(allVars[forbidden], undefined, `Forbidden animated property ${forbidden} on ${tw.target}`);
    }
  }
});

test("hard-cut caption transition adds zero caption opacity tweens; soft-fade targets #cap-in-NN only", () => {
  const envHard = createFakeDom();
  mountComposition(makeConfig("classic"), {
    document: envHard.doc,
    window: envHard.win,
    gsap: envHard.gsap,
    createFxEngine: envHard.createFxEngine,
  });
  const hardCapTweens = envHard.tweens.filter(
    (tw) => typeof tw.target === "string" && tw.target.startsWith("#cap")
  );
  assert.equal(hardCapTweens.length, 0, "hard-cut should not add GSAP caption tweens");

  const envSoft = createFakeDom();
  mountComposition(makeConfig("soft-ending"), {
    document: envSoft.doc,
    window: envSoft.win,
    gsap: envSoft.gsap,
    createFxEngine: envSoft.createFxEngine,
  });
  const softCapTweens = envSoft.tweens.filter(
    (tw) => typeof tw.target === "string" && tw.target.startsWith("#cap")
  );
  assert.ok(softCapTweens.length >= 2, "soft-fade should add caption tweens");
  for (const tw of softCapTweens) {
    assert.match(tw.target, /^#cap-in-\d+$/, `Caption tween must target #cap-in-NN, got ${tw.target}`);
  }
});

test("fadeOut.duration longer than composition duration clamps start to 0 and duration to config.duration", () => {
  const env = createFakeDom();
  const cfg = makeConfig("soft-ending", {
    duration: 3.0,
    scenes: [{ id: "scene-01", imgId: "img-01", start: 0, duration: 3.0 }],
    captions: [{ id: "cap-01", innerId: "cap-in-01", text: "SHORT", start: 0, duration: 3.0 }],
    effects: { fadeOut: { enabled: true, duration: 8.5, scope: "all" } },
  });
  mountComposition(cfg, {
    document: env.doc,
    window: env.win,
    gsap: env.gsap,
    createFxEngine: env.createFxEngine,
  });
  const fadeTweens = env.tweens.filter((tw) => tw.target === "#fade-black");
  assert.equal(fadeTweens.length, 1);
  assert.equal(fadeTweens[0].pos, 0);
  assert.equal(fadeTweens[0].toVars.duration, 3.0);
});

test('fadeOut.scope "background" sets --fade-z to 15; "all" sets --fade-z to 30', () => {
  const envBg = createFakeDom();
  mountComposition(
    makeConfig("soft-ending", { effects: { fadeOut: { enabled: true, scope: "background" } } }),
    {
      document: envBg.doc,
      window: envBg.win,
      gsap: envBg.gsap,
      createFxEngine: envBg.createFxEngine,
    }
  );
  assert.equal(envBg.styleVars["root:--fade-z"], "15");

  const envAll = createFakeDom();
  mountComposition(
    makeConfig("full-cinema", { effects: { fadeOut: { enabled: true, scope: "all" } } }),
    {
      document: envAll.doc,
      window: envAll.win,
      gsap: envAll.gsap,
      createFxEngine: envAll.createFxEngine,
    }
  );
  assert.equal(envAll.styleVars["root:--fade-z"], "30");
});

test("overlay.css defines both @font-face rules and zero transform properties on .scene-img or .caption-inner", () => {
  const css = fs.readFileSync(cssPath, "utf8");
  assert.match(css, /@font-face[\s\S]*font-family:\s*"CaptionHand"/);
  assert.match(css, /@font-face[\s\S]*font-family:\s*"ChannelScript"/);

  const sceneBlock = css.match(/\.scene-img\s*\{[^}]*\}/)?.[0] || "";
  const capInnerBlock = css.match(/\.caption-inner\s*\{[^}]*\}/)?.[0] || "";
  assert.ok(sceneBlock.length > 0, "Missing .scene-img rule");
  assert.ok(capInnerBlock.length > 0, "Missing .caption-inner rule");
  assert.doesNotMatch(sceneBlock, /(?:^|[;\s])transform\s*:/, ".scene-img must not set CSS transform");
  assert.doesNotMatch(capInnerBlock, /(?:^|[;\s])transform\s*:/, ".caption-inner must not set CSS transform");
});

test("exposes deterministic window.seek(t) that toggles clip visibility and redraws FX", () => {
  const env = createFakeDom();
  const clipEls = {
    "scene-01": { style: { visibility: "" } },
    "scene-02": { style: { visibility: "" } },
    "cap-01": { style: { visibility: "" } },
    "cap-02": { style: { visibility: "" } },
  };
  const origGet = env.doc.getElementById;
  env.doc.getElementById = (id) => clipEls[id] || origGet(id);

  let lastTime = null;
  const origTimeline = env.gsap.timeline;
  env.gsap.timeline = (opts) => {
    const tl = origTimeline(opts);
    tl.time = (t) => {
      lastTime = t;
      return tl;
    };
    return tl;
  };

  mountComposition(makeConfig("classic"), {
    document: env.doc,
    window: env.win,
    gsap: env.gsap,
    createFxEngine: env.createFxEngine,
  });

  assert.equal(typeof env.win.seek, "function");

  env.win.seek(1.5);
  assert.equal(lastTime, 1.5);
  assert.equal(clipEls["scene-01"].style.visibility, "visible");
  assert.equal(clipEls["scene-02"].style.visibility, "hidden");
  assert.equal(clipEls["cap-01"].style.visibility, "visible");
  assert.equal(clipEls["cap-02"].style.visibility, "hidden");

  env.win.seek(6.0);
  assert.equal(lastTime, 6.0);
  assert.equal(clipEls["scene-01"].style.visibility, "hidden");
  assert.equal(clipEls["scene-02"].style.visibility, "visible");
  assert.equal(clipEls["cap-01"].style.visibility, "hidden");
  assert.equal(clipEls["cap-02"].style.visibility, "visible");

  // Final frame at exact duration keeps final scene/caption visible
  env.win.seek(10.0);
  assert.equal(clipEls["scene-02"].style.visibility, "visible");
  assert.equal(clipEls["cap-02"].style.visibility, "visible");
});
