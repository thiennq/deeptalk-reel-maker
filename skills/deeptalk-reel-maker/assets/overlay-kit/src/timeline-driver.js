(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.YourChannelTimeline = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (globalRoot) {
  "use strict";

  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo;
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }

  function safeNum(v, fallback) {
    return Number.isFinite(v) ? v : fallback;
  }

  function pad2(n) {
    return n < 10 ? "0" + String(n) : String(n);
  }

  function applyCssVariables(doc, config) {
    var rootEl = doc.getElementById("root");
    var effects = config.effects || {};
    var styleCfg = config.style || {};
    var capStyle = styleCfg.caption || {};
    var vig = effects.vignette || {};
    var wm = effects.watermark || {};
    var fade = effects.fadeOut || {};

    if (rootEl && rootEl.style && typeof rootEl.style.setProperty === "function") {
      rootEl.style.setProperty("--bg-color", styleCfg.background || "#07090d");

      // Caption styling
      rootEl.style.setProperty("--caption-top", String(safeNum(capStyle.topPct, 40)) + "%");
      rootEl.style.setProperty("--caption-height", String(safeNum(capStyle.heightPct, 20)) + "%");
      rootEl.style.setProperty("--caption-size", String(safeNum(capStyle.fontSize, 42)) + "px");
      rootEl.style.setProperty("--caption-lh", String(safeNum(capStyle.lineHeight, 1.3)));
      rootEl.style.setProperty("--caption-ls", capStyle.letterSpacing || "0.04em");
      rootEl.style.setProperty("--caption-oblique", String(safeNum(capStyle.obliqueDeg, 8)) + "deg");
      rootEl.style.setProperty("--caption-max-width", String(safeNum(capStyle.maxWidth, 460)) + "px");
      rootEl.style.setProperty("--caption-color", capStyle.color || "rgba(247, 245, 238, 0.96)");

      // Vignette styling
      var vigStrength = clamp(safeNum(vig.strength, 1.0), 0, 1);
      var midOp = clamp(safeNum(vig.midOpacity, 0.30) * vigStrength, 0, 1);
      var edgeOp = clamp(safeNum(vig.edgeOpacity, 0.62) * vigStrength, 0, 1);
      rootEl.style.setProperty("--vig-rgb", vig.rgb || "2, 3, 6");
      rootEl.style.setProperty("--vig-inner", String(clamp(safeNum(vig.innerStopPct, 38), 0, 100)) + "%");
      rootEl.style.setProperty("--vig-mid", String(clamp(safeNum(vig.midStopPct, 76), 0, 100)) + "%");
      rootEl.style.setProperty("--vig-mid-op", midOp.toFixed(3));
      rootEl.style.setProperty("--vig-edge-op", edgeOp.toFixed(3));

      // Watermark styling
      rootEl.style.setProperty("--wm-bottom", String(safeNum(wm.bottomPct, 20)) + "%");
      rootEl.style.setProperty("--wm-size", String(safeNum(wm.fontSize, 28)) + "px");
      rootEl.style.setProperty("--wm-opacity", clamp(safeNum(wm.opacity, 0.92), 0, 1).toFixed(3));

      // Fade-out z-index scope ("background" sits below captions/watermark; "all" covers entire frame)
      var fadeZ = fade.scope === "background" ? 15 : 30;
      rootEl.style.setProperty("--fade-z", String(fadeZ));
    }

    var vigEl = doc.getElementById("vignette");
    if (vigEl && typeof vigEl.setAttribute === "function") {
      vigEl.setAttribute("data-enabled", vig.enabled ? "true" : "false");
    }

    var wmEl = doc.getElementById("watermark");
    if (wmEl && typeof wmEl.setAttribute === "function") {
      wmEl.setAttribute("data-enabled", wm.enabled ? "true" : "false");
    }

    var fadeEl = doc.getElementById("fade-black");
    if (fadeEl && typeof fadeEl.setAttribute === "function") {
      fadeEl.setAttribute("data-enabled", fade.enabled ? "true" : "false");
    }
  }

  function mountComposition(config, deps) {
    var cfg = config || {};
    var d = deps || {};
    var doc = d.document || (typeof document !== "undefined" ? document : null);
    var win = d.window || (typeof window !== "undefined" ? window : globalRoot);
    var gsapLib = d.gsap || (win && win.gsap) || (globalRoot && globalRoot.gsap);
    var createFx =
      d.createFxEngine ||
      (win && win.YourChannelFxEngine && win.YourChannelFxEngine.createFxEngine) ||
      (globalRoot && globalRoot.YourChannelFxEngine && globalRoot.YourChannelFxEngine.createFxEngine);

    if (!doc) throw new Error("mountComposition requires a document");
    if (!gsapLib) throw new Error("mountComposition requires gsap");
    if (typeof createFx !== "function") throw new Error("mountComposition requires createFxEngine");

    applyCssVariables(doc, cfg);

    var duration = Math.max(0.01, safeNum(cfg.duration, 10));
    var canvas = doc.getElementById("fx-canvas");
    var ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    var fxEngine = createFx(cfg);

    if (ctx) {
      fxEngine.draw(ctx, 0);
    }

    var tl = gsapLib.timeline({ paused: true });

    // 1) Master deterministic clock driving the FX canvas
    var clock = { t: 0 };
    tl.to(
      clock,
      {
        t: duration,
        duration: duration,
        ease: "none",
        onUpdate: function () {
          if (ctx) {
            fxEngine.draw(ctx, clock.t);
          }
        },
      },
      0
    );

    var effects = cfg.effects || {};
    var styleCfg = cfg.style || {};
    var capStyle = styleCfg.caption || {};

    // 2) Optional Ken Burns on scene child images (.scene-img, NEVER .clip)
    var kb = effects.kenBurns || {};
    var scenes = Array.isArray(cfg.scenes) ? cfg.scenes : [];
    if (kb.enabled) {
      var scaleStart = safeNum(kb.scaleStart, 1.0);
      var scaleEnd = safeNum(kb.scaleEnd, 1.03);
      for (var i = 0; i < scenes.length; i++) {
        var sc = scenes[i];
        var imgId = sc.imgId || "img-" + pad2(i + 1);
        var scStart = Math.max(0, safeNum(sc.start, 0));
        var scDur = Math.max(0.01, safeNum(sc.duration, 1));
        tl.fromTo(
          "#" + imgId,
          { scale: scaleStart },
          { scale: scaleEnd, duration: scDur, ease: "none" },
          scStart
        );
      }
    }

    // 3) Caption animation on inner wrapper (#cap-in-NN, NEVER .clip)
    var transition = capStyle.transition === "soft-fade" ? "soft-fade" : "hard-cut";
    var captions = Array.isArray(cfg.captions) ? cfg.captions : [];
    if (transition === "soft-fade") {
      var reqFadeIn = Math.max(0, safeNum(capStyle.fadeIn, 0.28));
      var reqFadeOut = Math.max(0, safeNum(capStyle.fadeOut, 0.22));
      var liftPx = safeNum(capStyle.liftPx, 10);

      for (var c = 0; c < captions.length; c++) {
        var cap = captions[c];
        var innerId = cap.innerId || "cap-in-" + pad2(c + 1);
        var capStart = Math.max(0, safeNum(cap.start, 0));
        var capDur = Math.max(0.01, safeNum(cap.duration, 1));
        var inDelay = Math.min(0.04, capDur * 0.1);
        var inDur = Math.min(reqFadeIn, Math.max(0, (capDur - inDelay) * 0.45));
        var outDur = Math.min(reqFadeOut, Math.max(0, capDur * 0.45));

        if (inDur > 0.001) {
          tl.fromTo(
            "#" + innerId,
            { opacity: 0, y: liftPx },
            { opacity: 1, y: 0, duration: inDur, ease: "power2.out" },
            capStart + inDelay
          );
        }
        if (outDur > 0.001) {
          var outPos = Math.max(capStart + inDelay + inDur, capStart + capDur - outDur - 0.04);
          var clampedOutDur = Math.max(0.001, Math.min(outDur, capStart + capDur - outPos));
          if (outPos < capStart + capDur - 0.001) {
            tl.to(
              "#" + innerId,
              { opacity: 0, duration: clampedOutDur, ease: "power1.in" },
              outPos
            );
          }
        }
      }
    }

    // 4) Optional fade-to-black ending (clamped cleanly to [0, duration])
    var fade = effects.fadeOut || {};
    if (fade.enabled) {
      var fadeDur = Math.min(Math.max(0, safeNum(fade.duration, 0.65)), duration);
      if (fadeDur > 0.001) {
        var fadeStart = Math.max(0, duration - fadeDur);
        tl.fromTo(
          "#fade-black",
          { opacity: 0 },
          { opacity: 1, duration: fadeDur, ease: fade.ease || "power1.inOut" },
          fadeStart
        );
      }
    }

    var compId = cfg.compositionId || "main";
    if (!win.__timelines) {
      win.__timelines = {};
    }
    win.__timelines[compId] = tl;

    // Expose deterministic window.seek(t) for direct HTML-to-MP4 renderers (e.g. seek2mp4).
    // HyperFrames uses window.__timelines[compId] and manages .clip visibility itself, so
    // this function is only invoked by external seek-driven renderers.
    function setClipVisibility(list, tSec) {
      var eps = 1e-6;
      for (var j = 0; j < list.length; j++) {
        var item = list[j];
        var el = item && item.id ? doc.getElementById(item.id) : null;
        if (!el || !el.style) continue;
        var st = Math.max(0, safeNum(item.start, 0));
        var dur = Math.max(0, safeNum(item.duration, 0));
        var en = st + dur;
        var isLastAtEnd = tSec >= duration - eps && en >= duration - eps;
        var active = (tSec >= st - eps && tSec < en - eps) || isLastAtEnd;
        el.style.visibility = active ? "visible" : "hidden";
      }
    }

    win.seek = function seek(tSeconds) {
      var tClamped = clamp(safeNum(tSeconds, 0), 0, duration);
      setClipVisibility(scenes, tClamped);
      setClipVisibility(captions, tClamped);
      if (typeof tl.time === "function") {
        tl.time(tClamped, false);
      }
      if (ctx) {
        fxEngine.draw(ctx, tClamped);
      }
    };

    return tl;
  }

  return {
    mountComposition: mountComposition,
  };
});
