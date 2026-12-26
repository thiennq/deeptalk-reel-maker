(function (root, factory) {
  var prng = null;
  if (typeof module === "object" && module.exports) {
    prng = require("./prng.js");
  } else if (root && root.YourChannelPRNG) {
    prng = root.YourChannelPRNG;
  }
  var api = factory(prng);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.YourChannelFxEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (PRNG) {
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

  function wrapCoord(val, span, pad) {
    var total = span + pad * 2;
    return (((val % total) + total) % total) - pad;
  }

  function computeRangeMultiplier(ranges, t) {
    if (!Array.isArray(ranges) || ranges.length === 0) {
      return 1.0;
    }
    var ramp = 0.35;
    var best = 0;
    for (var i = 0; i < ranges.length; i++) {
      var r = ranges[i];
      if (!r) continue;
      var start = safeNum(r.start, 0);
      var end = safeNum(r.end, start);
      if (end <= start) continue;
      var targetOp = clamp(safeNum(r.opacity, 1.0), 0, 1);
      if (t < start || t > end) continue;
      var span = end - start;
      var effRamp = Math.min(ramp, span * 0.5);
      var weight = 1.0;
      if (effRamp > 0) {
        if (t - start < effRamp) {
          weight = (t - start) / effRamp;
        } else if (end - t < effRamp) {
          weight = (end - t) / effRamp;
        }
      }
      var mult = targetOp * clamp(weight, 0, 1);
      if (mult > best) best = mult;
    }
    return best;
  }

  function defaultCreateCanvas(w, h) {
    if (typeof document !== "undefined" && typeof document.createElement === "function") {
      var c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    }
    return null;
  }

  function createFxEngine(config, options) {
    var cfg = config || {};
    var opts = options || {};
    var prng = opts.prng || PRNG;
    if (!prng) {
      throw new Error("YourChannelPRNG is required by createFxEngine");
    }

    var width = Math.max(1, Math.round(safeNum(cfg.width, 1080)));
    var height = Math.max(1, Math.round(safeNum(cfg.height, 1920)));
    var effects = cfg.effects || {};

    // --- 1) Pre-seed fireflies ---
    var ffCfg = effects.fireflies || {};
    var ffEnabled = ffCfg.enabled !== false;
    var ffCount = Math.max(0, Math.floor(safeNum(ffCfg.count, 18)));
    var ffSeed = Math.trunc(safeNum(ffCfg.seed, 20261225));
    var ffRadiusMin = Math.max(0.5, safeNum(ffCfg.radiusMin, 5));
    var ffRadiusMax = Math.max(ffRadiusMin, safeNum(ffCfg.radiusMax, 17));
    var ffOpMin = clamp(safeNum(ffCfg.opacityMin, 0.16), 0, 1);
    var ffOpMax = clamp(Math.max(ffOpMin, safeNum(ffCfg.opacityMax, 0.42)), 0, 1);
    var ffSpeedX = safeNum(ffCfg.speedX, 18);
    var ffSpeedY = safeNum(ffCfg.speedY, -16);
    var ffSwayAmp = Math.max(0, safeNum(ffCfg.swayAmp, 24));
    var ffSwayFreq = Math.max(0, safeNum(ffCfg.swayFreq, 0.55));
    var ffBlinkMin = Math.max(0, safeNum(ffCfg.blinkFreqMin, 0.55));
    var ffBlinkMax = Math.max(ffBlinkMin, safeNum(ffCfg.blinkFreqMax, 1.65));
    var ffColors =
      Array.isArray(ffCfg.colors) && ffCfg.colors.length > 0
        ? ffCfg.colors
        : ["214, 224, 132", "162, 206, 146"];
    var ffRanges = Array.isArray(ffCfg.activeRanges) ? ffCfg.activeRanges : [];

    var fireflies = [];
    var ffRand = prng.mulberry32(ffSeed);
    for (var i = 0; i < ffCount; i++) {
      var colorIdx = Math.floor(ffRand() * ffColors.length) % ffColors.length;
      fireflies.push({
        x0: ffRand() * width,
        y0: ffRand() * height,
        vx: (ffRand() - 0.5) * 2 * Math.abs(ffSpeedX),
        vy: ffSpeedY * (0.6 + ffRand() * 0.8),
        ampX: ffSwayAmp * (0.55 + ffRand() * 0.9),
        freqX: ffSwayFreq * (0.6 + ffRand() * 0.8),
        phase: ffRand() * Math.PI * 2,
        radius: ffRadiusMin + ffRand() * (ffRadiusMax - ffRadiusMin),
        baseAlpha: ffOpMin + ffRand() * (ffOpMax - ffOpMin),
        blinkFreq: ffBlinkMin + ffRand() * (ffBlinkMax - ffBlinkMin),
        rgb: ffColors[colorIdx],
      });
    }

    // --- 2) Dust config ---
    var dustCfg = effects.dust || {};
    var dustEnabled = dustCfg.enabled !== false;
    var dustSeed = Math.trunc(safeNum(dustCfg.seed, 77123));
    var dustCadence = Math.max(0, safeNum(dustCfg.cadenceFps, 12));
    var minSpecks = Math.max(0, Math.floor(safeNum(dustCfg.minSpecks, 2)));
    var maxSpecks = Math.max(minSpecks, Math.floor(safeNum(dustCfg.maxSpecks, 6)));
    var dustRMin = Math.max(0.2, safeNum(dustCfg.radiusMin, 1.2));
    var dustRMax = Math.max(dustRMin, safeNum(dustCfg.radiusMax, 4.0));
    var dustOpMin = clamp(safeNum(dustCfg.opacityMin, 0.14), 0, 1);
    var dustOpMax = clamp(Math.max(dustOpMin, safeNum(dustCfg.opacityMax, 0.36)), 0, 1);
    var organicBlobs = dustCfg.organicBlobs !== false;

    var scratchCfg = dustCfg.scratches || {};
    var scratchesEnabled = Boolean(scratchCfg.enabled);
    var scratchProb = clamp(safeNum(scratchCfg.probability, 0.22), 0, 1);
    var scratchOp = clamp(safeNum(scratchCfg.opacity, 0.18), 0, 1);
    var scratchMinLen = Math.max(1, safeNum(scratchCfg.minLen, 80));
    var scratchMaxLen = Math.max(scratchMinLen, safeNum(scratchCfg.maxLen, 260));
    var scratchLineW = Math.max(0.2, safeNum(scratchCfg.lineWidth, 1.2));

    var hairCfg = dustCfg.hairs || {};
    var hairsEnabled = Boolean(hairCfg.enabled);
    var hairProb = clamp(safeNum(hairCfg.probability, 0.18), 0, 1);
    var hairOp = clamp(safeNum(hairCfg.opacity, 0.20), 0, 1);
    var hairMinLen = Math.max(1, safeNum(hairCfg.minLen, 36));
    var hairMaxLen = Math.max(hairMinLen, safeNum(hairCfg.maxLen, 115));
    var hairCurveAmp = Math.max(0, safeNum(hairCfg.curveAmp, 22));
    var hairLineW = Math.max(0.2, safeNum(hairCfg.lineWidth, 1.1));

    // --- 3) Pre-build bitrate-friendly grain tile ---
    var grainCfg = effects.grain || {};
    var grainEnabled = grainCfg.enabled !== false;
    var grainSeed = Math.trunc(safeNum(grainCfg.seed, 99173));
    var grainMode = grainCfg.mode === "static" ? "static" : "cadence";
    var grainCadence = Math.max(0, safeNum(grainCfg.cadenceFps, 8));
    var tileSize = Math.max(32, Math.round(safeNum(grainCfg.tileSize, 256)));
    var pixelScale = Math.max(1, Math.round(safeNum(grainCfg.pixelScale, 2)));
    var grainAlpha = Math.round(clamp(safeNum(grainCfg.alpha, 12), 0, 40));
    var grainSpread = clamp(safeNum(grainCfg.spread, 55), 0, 127);

    var createCanvasFn = typeof opts.createCanvas === "function" ? opts.createCanvas : defaultCreateCanvas;
    var grainCanvas = null;
    var patternCache = typeof WeakMap !== "undefined" ? new WeakMap() : null;

    if (grainEnabled && grainAlpha > 0) {
      grainCanvas = createCanvasFn(tileSize, tileSize);
      if (grainCanvas && typeof grainCanvas.getContext === "function") {
        var gctx = grainCanvas.getContext("2d");
        var imgData = gctx.createImageData(tileSize, tileSize);
        var buf = imgData.data;
        var gRand = prng.mulberry32(grainSeed);

        for (var by = 0; by < tileSize; by += pixelScale) {
          for (var bx = 0; bx < tileSize; bx += pixelScale) {
            var v = Math.round(clamp(128 + prng.triNoise(gRand) * grainSpread, 0, 255));
            for (var dy = 0; dy < pixelScale && by + dy < tileSize; dy++) {
              for (var dx = 0; dx < pixelScale && bx + dx < tileSize; dx++) {
                var idx = ((by + dy) * tileSize + (bx + dx)) * 4;
                buf[idx] = v;
                buf[idx + 1] = v;
                buf[idx + 2] = v;
                buf[idx + 3] = grainAlpha;
              }
            }
          }
        }
        gctx.putImageData(imgData, 0, 0);
      }
    }

    function getGrainPattern(ctx) {
      if (!grainCanvas || !ctx || typeof ctx.createPattern !== "function") return null;
      if (patternCache && patternCache.has(ctx)) {
        return patternCache.get(ctx);
      }
      var pat = ctx.createPattern(grainCanvas, "repeat");
      if (patternCache && pat) {
        patternCache.set(ctx, pat);
      }
      return pat;
    }

    function draw(ctx, t) {
      var safeT = Number.isFinite(t) ? Math.max(0, t) : 0;
      ctx.clearRect(0, 0, width, height);

      // 1) Floating fireflies / soft bokeh
      if (ffEnabled && fireflies.length > 0) {
        var rangeMult = computeRangeMultiplier(ffRanges, safeT);
        if (rangeMult > 0.001) {
          ctx.save();
          ctx.globalCompositeOperation = "screen";
          for (var i = 0; i < fireflies.length; i++) {
            var p = fireflies[i];
            var rawX = p.x0 + p.vx * safeT + Math.sin(safeT * p.freqX + p.phase) * p.ampX;
            var rawY = p.y0 + p.vy * safeT;
            var x = wrapCoord(rawX, width, 40);
            var y = wrapCoord(rawY, height, 40);
            var pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(safeT * p.blinkFreq * Math.PI + p.phase));
            var alpha = p.baseAlpha * pulse * rangeMult;
            if (alpha <= 0.001) continue;

            var grad = ctx.createRadialGradient(x, y, 0, x, y, p.radius);
            grad.addColorStop(0, "rgba(" + p.rgb + "," + (alpha * 0.95).toFixed(3) + ")");
            grad.addColorStop(0.35, "rgba(" + p.rgb + "," + (alpha * 0.45).toFixed(3) + ")");
            grad.addColorStop(1, "rgba(" + p.rgb + ",0)");
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(x, y, p.radius, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 2) Vintage film dust, organic specks, optional scratches & curved hairs
      if (dustEnabled) {
        var tick = dustCadence > 0 ? Math.floor(safeT * dustCadence) : 0;
        var spanSpecks = maxSpecks - minSpecks;
        var speckCount =
          spanSpecks > 0
            ? minSpecks + Math.floor(prng.hash2D(tick, 0, dustSeed) * (spanSpecks + 1))
            : minSpecks;

        var drawScratch =
          scratchesEnabled && scratchOp > 0.001 && prng.hash2D(tick, 901, dustSeed) < scratchProb;
        var drawHair =
          hairsEnabled && hairOp > 0.001 && prng.hash2D(tick, 951, dustSeed) < hairProb;

        if (speckCount > 0 || drawScratch || drawHair) {
          ctx.save();
          for (var s = 0; s < speckCount; s++) {
            var base = (s + 1) * 16;
            var sx = prng.hash2D(tick, base + 1, dustSeed) * width;
            var sy = prng.hash2D(tick, base + 2, dustSeed) * height;
            var rx = dustRMin + prng.hash2D(tick, base + 3, dustSeed) * (dustRMax - dustRMin);
            var ry = rx * (0.65 + prng.hash2D(tick, base + 4, dustSeed) * 0.7);
            var rot = prng.hash2D(tick, base + 5, dustSeed) * Math.PI;
            var sa = dustOpMin + prng.hash2D(tick, base + 6, dustSeed) * (dustOpMax - dustOpMin);
            if (sa <= 0.001) continue;

            ctx.fillStyle = "rgba(18, 16, 14," + sa.toFixed(3) + ")";
            ctx.beginPath();
            ctx.ellipse(sx, sy, rx, ry, rot, 0, Math.PI * 2);
            ctx.fill();

            if (organicBlobs && prng.hash2D(tick, base + 7, dustSeed) > 0.45) {
              var bx = sx + (prng.hash2D(tick, base + 8, dustSeed) - 0.5) * rx * 1.4;
              var by = sy + (prng.hash2D(tick, base + 9, dustSeed) - 0.5) * ry * 1.4;
              ctx.beginPath();
              ctx.ellipse(bx, by, rx * 0.55, ry * 0.55, rot * 0.7, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          if (drawScratch) {
            var lx = prng.hash2D(tick, 902, dustSeed) * width;
            var ly = prng.hash2D(tick, 903, dustSeed) * (height * 0.72);
            var slen = scratchMinLen + prng.hash2D(tick, 904, dustSeed) * (scratchMaxLen - scratchMinLen);
            var drift = (prng.hash2D(tick, 905, dustSeed) - 0.5) * 14;
            ctx.strokeStyle = "rgba(22, 20, 18," + scratchOp.toFixed(3) + ")";
            ctx.lineWidth = scratchLineW;
            ctx.beginPath();
            ctx.moveTo(lx, ly);
            ctx.lineTo(lx + drift, ly + slen);
            ctx.stroke();
          }

          if (drawHair) {
            var hx = prng.hash2D(tick, 952, dustSeed) * width;
            var hy = prng.hash2D(tick, 953, dustSeed) * height;
            var hlen = hairMinLen + prng.hash2D(tick, 954, dustSeed) * (hairMaxLen - hairMinLen);
            var angle = prng.hash2D(tick, 955, dustSeed) * Math.PI * 2;
            var endX = hx + Math.cos(angle) * hlen;
            var endY = hy + Math.sin(angle) * hlen;
            var curveSign = prng.hash2D(tick, 956, dustSeed) > 0.5 ? 1 : -1;
            var curveMag = (0.4 + prng.hash2D(tick, 957, dustSeed) * 0.6) * hairCurveAmp * curveSign;
            var midX = (hx + endX) * 0.5 - Math.sin(angle) * curveMag;
            var midY = (hy + endY) * 0.5 + Math.cos(angle) * curveMag;
            ctx.strokeStyle = "rgba(20, 18, 16," + hairOp.toFixed(3) + ")";
            ctx.lineWidth = hairLineW;
            ctx.beginPath();
            ctx.moveTo(hx, hy);
            ctx.quadraticCurveTo(midX, midY, endX, endY);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 3) Bitrate-friendly monochrome analog film grain
      if (grainEnabled && grainAlpha > 0) {
        var pat = getGrainPattern(ctx);
        if (pat) {
          var ox = 0;
          var oy = 0;
          if (grainMode !== "static" && grainCadence > 0) {
            var gTick = Math.floor(safeT * grainCadence);
            ox = Math.floor(prng.hash2D(gTick, 1, grainSeed) * tileSize);
            oy = Math.floor(prng.hash2D(gTick, 2, grainSeed) * tileSize);
          }
          ctx.save();
          ctx.translate(-ox, -oy);
          ctx.fillStyle = pat;
          ctx.fillRect(ox, oy, width, height);
          ctx.restore();
        }
      }
    }

    function getMetadata() {
      return {
        fireflyCount: fireflies.length,
        grainTileSize: tileSize,
        grainMode: grainMode,
      };
    }

    return {
      draw: draw,
      getMetadata: getMetadata,
    };
  }

  return {
    createFxEngine: createFxEngine,
  };
});
