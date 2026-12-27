/**
 * paint-craft v2 — Hybrid 3-Layer Painterly Kit (Zero-Vite, 100% Offline, Deterministic)
 *
 * Logical canvas @ pixelDensity(2): 540x960 (9:16, default), 960x540 (16:9), 540x540 (1:1).
 * Supports BOTH nocturnal chiaroscuro AND luminous pale-slate / dawn / daylight palettes.
 *
 * 3-Layer Rendering Order:
 *   Layer 1 (BLEND) — Pure p5 WebGL forms, graded skies, 3D lathe shading, dryStroke, foamSpray,
 *                     cloudBank, silhouettes, contactShadow, and optional opaque-backed glazedForm.
 *   Layer 2 (ADD)   — Luminous optical lighting (lightSource, glowAdd, bokehAdd, shimmerAdd) with
 *                     generous caps that genuinely illuminate nearby surfaces; auto-restores BLEND.
 *   Layer 3 (FINAL) — Adaptive tactile paperTooth (2H micro-fibers + light/dark granulation).
 */
(function (root) {
  "use strict";

  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const h = String(hex).replace(/^#/, "");
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }

  function rgbToHex(r, g, b) {
    const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    return "#" + c(r) + c(g) + c(b);
  }

  function createNocturneKit(p, brush, opts = {}) {
    const W = opts.width || 540;
    const H = opts.height || 960;
    const seed = opts.seed ?? 42;
    const rand = mulberry32(seed);

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const R = (a, b) => {
      if (a === undefined) return rand();
      if (b === undefined) return rand() * a;
      return a + rand() * (b - a);
    };
    const G = (mean = 0, sd = 1) => {
      const u1 = Math.max(1e-7, rand());
      const u2 = rand();
      return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    };
    const chance = (prob) => rand() < prob;
    const mix = (hexA, hexB, t) => {
      const [r1, g1, b1] = hexToRgb(hexA);
      const [r2, g2, b2] = hexToRgb(hexB);
      const u = clamp(t, 0, 1);
      return rgbToHex(lerp(r1, r2, u), lerp(g1, g2, u), lerp(b1, b2, u));
    };

    function smooth(pts, curvature) {
      if (!curvature || pts.length < 3) return pts;
      const out = [];
      const n = pts.length;
      const m = curvature;
      for (let i = 0; i < n; i++) {
        const a = pts[(i + n - 1) % n];
        const b = pts[i];
        const c = pts[(i + 1) % n];
        const d = pts[(i + 2) % n];
        for (let j = 0; j < 4; j++) {
          const t = j / 4;
          const t2 = t * t;
          const t3 = t2 * t;
          out.push([
            (2 * t3 - 3 * t2 + 1) * b[0] + (t3 - 2 * t2 + t) * m * (c[0] - a[0]) + (3 * t2 - 2 * t3) * c[0] + (t3 - t2) * m * (d[0] - b[0]),
            (2 * t3 - 3 * t2 + 1) * b[1] + (t3 - 2 * t2 + t) * m * (c[1] - a[1]) + (3 * t2 - 2 * t3) * c[1] + (t3 - t2) * m * (d[1] - b[1]),
          ]);
        }
      }
      return out;
    }

    function strip(path, width, taper = 0.2) {
      if (path.length < 2) return path;
      const left = [];
      const right = [];
      for (let i = 0; i < path.length; i++) {
        const prev = path[Math.max(0, i - 1)];
        const next = path[Math.min(path.length - 1, i + 1)];
        const dx = next[0] - prev[0];
        const dy = next[1] - prev[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const u = i / (path.length - 1);
        const w = (width * 0.5) * lerp(1, taper, u);
        left.push([path[i][0] + nx * w, path[i][1] + ny * w]);
        right.push([path[i][0] - nx * w, path[i][1] - ny * w]);
      }
      return left.concat(right.reverse());
    }

    // ================= LAYER 1: PAINTERLY FORMS & ATMOSPHERE (BLEND) =================

    function wash(pts, color, alpha = 255, curvature = 0) {
      const [r, g, b] = hexToRgb(color);
      p.noStroke();
      p.fill(r, g, b, clamp(alpha, 0, 255));
      p.beginShape();
      for (const [x, y] of smooth(pts, curvature)) {
        if (Number.isFinite(x) && Number.isFinite(y)) p.vertex(x, y);
      }
      p.endShape(p.CLOSE);
    }

    function veil(at, alphaAt, color, nu = 16, nv = 16) {
      const [r, g, b] = hexToRgb(color);
      p.noStroke();
      p.beginShape(p.TRIANGLES);
      const grid = [];
      for (let i = 0; i <= nu; i++) {
        grid.push([]);
        for (let j = 0; j <= nv; j++) {
          const pt = at(i / nu, j / nv);
          grid[i].push([pt[0], pt[1], clamp(alphaAt(i / nu, j / nv), 0, 255)]);
        }
      }
      const put = ([x, y, a]) => {
        p.fill(r, g, b, a);
        p.vertex(x, y);
      };
      for (let i = 0; i < nu; i++) {
        for (let j = 0; j < nv; j++) {
          const A = grid[i][j], B = grid[i + 1][j], C = grid[i + 1][j + 1], D = grid[i][j + 1];
          put(A); put(B); put(C);
          put(A); put(C); put(D);
        }
      }
      p.endShape();
    }

    function radial(x, y, rx, ry, color, profile, irr = 0.06, rings = 12) {
      const n = 30;
      const p1 = R(6.283), p2 = R(6.283);
      const rim = (a) => 1 + irr * (Math.sin(a * 2 + p1) + 0.6 * Math.sin(a * 3 + p2));
      veil(
        (u, v) => {
          const a = u * 6.283185;
          const q = v * rim(a);
          return [x + Math.cos(a) * rx * q, y + Math.sin(a) * ry * q];
        },
        (_u, v) => profile(v),
        color,
        n,
        rings
      );
    }

    function soft(x, y, rx, ry, color, alpha, irr = 0.1) {
      radial(x, y, rx, ry, color, (q) => alpha * Math.pow(1 - q * q, 1.6), irr, 7);
    }

    function cone(tl, tr, bl, br, color, alpha = 68, fade = 0.45) {
      veil(
        (u, v) => [
          lerp(lerp(tl[0], tr[0], u), lerp(bl[0], br[0], u), v),
          lerp(lerp(tl[1], tr[1], u), lerp(bl[1], br[1], u), v),
        ],
        (u, v) => alpha * Math.pow(Math.sin(Math.PI * u), 1.45) * (1 - fade * v),
        color,
        24,
        14
      );
    }

    function wave(amp, len = 200) {
      const terms = [1, 0.5, 0.25].map((a, i) => [
        a * R(0.7, 1.3),
        (len / (1 + i * 1.3)) * R(0.8, 1.2),
        R(6.283),
      ]);
      return (x) =>
        (amp * terms.reduce((s, [a, l, ph]) => s + a * Math.sin((x / l) * 6.283 + ph), 0)) / 1.75;
    }

    function colorAt(stops, t) {
      if (t <= stops[0][0]) return stops[0][1];
      for (let i = 1; i < stops.length; i++) {
        if (t <= stops[i][0]) {
          return mix(stops[i - 1][1], stops[i][1], (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
        }
      }
      return stops[stops.length - 1][1];
    }

    function graded(stops, { bands = 70, amp = 14 } = {}) {
      const y0 = stops[0][0], y1 = stops[stops.length - 1][0];
      const w1 = wave(amp, 420), w2 = wave(amp * 0.5, 170);
      for (let i = 0; i < bands; i++) {
        const y = lerp(y0, y1, i / bands);
        const drift = Math.sin(i * 0.35);
        const pts = [];
        for (let x = -20; x <= W + 20; x += 28) {
          pts.push([x, i === 0 ? y : y + w1(x) + w2(x + i * 9) * drift]);
        }
        wash(pts.concat([[W + 20, H + 20], [-20, H + 20]]), colorAt(stops, y), 255);
      }
    }

    function blob(x, y, rx, ry, n = 14, irr = 0.06, rot = 0) {
      const pts = [];
      const off = R(6.283);
      const c = Math.cos(rot), s = Math.sin(rot);
      for (let i = 0; i < n; i++) {
        const a = off + (i / n) * 6.283185;
        const q = 1 + G(0, irr);
        const u = Math.cos(a) * rx * q;
        const v = Math.sin(a) * ry * q;
        pts.push([x + u * c - v * s, y + u * s + v * c]);
      }
      return pts;
    }

    function glow(x, y, r, color, { alpha = 12, steps = 26, sy = 1, power = 1.65, irr = 0.015 } = {}) {
      const prof = (q) =>
        255 * (1 - Math.pow(1 - alpha / 255, steps * Math.pow(1 - Math.pow(q, 1 / power), 1.2)));
      radial(x, y, r, r * sy, color, prof, irr, 24);
    }

    function mist(y, spread, color, { count = 24, alpha = 7, w = [120, 320], h = [8, 28], x = [-40, W + 40] } = {}) {
      for (let i = 0; i < count; i++) {
        soft(R(x[0], x[1]), y + G(0, spread), R(w[0], w[1]) * 1.1, R(h[0], h[1]) * 1.4, color, alpha * 4.2);
      }
    }

    function stroke(path, width, color, alpha = 255, taper = 0.2, curvature = 0) {
      wash(strip(path, width, taper), color, alpha, curvature);
    }

    /** Multi-fiber broken dry-brush stroke (bark, rock edges, wood grain, wave crests) in strict z-order. */
    function dryStroke(path, width, color, alpha = 180, { fibers = 5, jitter = 1.6, taper = 0.25 } = {}) {
      for (let f = 0; f < fibers; f++) {
        const off = ((f / Math.max(1, fibers - 1)) - 0.5) * width * 0.7;
        const fPath = path.map(([x, y]) => [x + G(off * 0.4, jitter), y + G(off, jitter)]);
        stroke(fPath, width * R(0.22, 0.48), color, alpha * R(0.45, 0.95), taper);
      }
    }

    /** Parametric 3D revolved shading (coffee cup, candle, lighthouse tower) using vertical lit slices. */
    function lathe(cx, y0, y1, radiusFn, lightHex, darkHex, { slices = 22, lightSide = -1, specHex = null, specAlpha = 110 } = {}) {
      const rows = 14;
      for (let s = 0; s < slices; s++) {
        const u0 = -1 + (2 * s) / slices;
        const u1 = -1 + (2 * (s + 1)) / slices;
        const uMid = (u0 + u1) * 0.5;
        const shade = clamp(0.5 + lightSide * uMid * 0.52, 0, 1);
        const col = mix(darkHex, lightHex, Math.pow(shade, 0.85));
        const pts = [];
        for (let r = 0; r <= rows; r++) {
          const t = r / rows;
          const y = lerp(y0, y1, t);
          pts.push([cx + u0 * radiusFn(t), y]);
        }
        for (let r = rows; r >= 0; r--) {
          const t = r / rows;
          const y = lerp(y0, y1, t);
          pts.push([cx + u1 * radiusFn(t), y]);
        }
        wash(pts, col, 255);
      }
      if (specHex) {
        const sx = lightSide * 0.42;
        const pts = [];
        for (let r = 0; r <= rows; r++) {
          const t = r / rows;
          pts.push([cx + sx * radiusFn(t), lerp(y0, y1, t)]);
        }
        stroke(pts, Math.max(2, radiusFn(0.5) * 0.14), specHex, specAlpha, 0.7);
      }
    }

    /** Organic crashing sea-spray / mist droplets (replaces both spider-leg arcs and cotton-ball soft()). */
    function foamSpray(x, y, rx, ry, color = "#dce6f2", { count = 95, alpha = 190, lift = 1.0 } = {}) {
      for (let i = 0; i < count; i++) {
        const a = R(Math.PI, Math.PI * 2);
        const dist = Math.pow(R(), 0.72);
        const px = x + Math.cos(a) * rx * dist + G(0, rx * 0.12);
        const py = y + Math.sin(a) * ry * dist * lift + G(0, ry * 0.1);
        const size = lerp(3.4, 0.9, dist) * R(0.6, 1.45);
        const op = alpha * (1 - dist * 0.65) * R(0.45, 1.0);
        wash(blob(px, py, size * R(0.9, 1.8), size * R(0.6, 1.1), 6, 0.18, R(6.28)), color, op);
      }
    }

    /** Volumetric painterly cloud bank with lit top rim and dark underside. */
    function cloudBank(x, y, rx, ry, topHex, botHex, alpha = 155, { puffs = 9 } = {}) {
      for (let i = 0; i < puffs; i++) {
        const u = puffs > 1 ? (i / (puffs - 1)) * 2 - 1 : 0;
        const px = x + u * rx * 0.78 + G(0, rx * 0.08);
        const py = y + Math.abs(u) * ry * 0.35 + G(0, ry * 0.12);
        const prx = rx * R(0.28, 0.48) * (1 - Math.abs(u) * 0.25);
        const pry = ry * R(0.45, 0.78);
        soft(px, py + pry * 0.22, prx * 1.05, pry * 0.85, botHex, alpha * 0.85, 0.14);
        soft(px, py - pry * 0.16, prx * 0.92, pry * 0.65, topHex, alpha * 0.75, 0.14);
      }
    }

    /** Opaque-backed painterly form (with optional subtle p5.brush watercolor bleed safe on dark OR light grounds). */
    function glazedForm(pts, baseHex, glazeHex = null, { alpha = 255, curvature = 0.25, bleed = 0.18 } = {}) {
      wash(pts, baseHex, alpha, curvature);
      if (glazeHex) {
        const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length;
        const cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
        const inset = pts.map(([x, y]) => [lerp(cx, x, 0.88), lerp(cy, y, 0.88)]);
        wash(inset, glazeHex, clamp(alpha * (0.45 + bleed), 40, 210), curvature);
        if (brush && typeof brush.fill === "function" && typeof brush.beginShape === "function") {
          brush.noStroke();
          brush.fill(glazeHex, clamp(Math.round(alpha * 0.16), 12, 42));
          if (typeof brush.fillBleed === "function") brush.fillBleed(clamp(bleed, 0.05, 0.35), "out");
          brush.beginShape(curvature);
          for (const [x, y] of inset) brush.vertex(x, y);
          brush.endShape(p.CLOSE);
          brush.noFill();
        }
      }
    }

    function dab(x, y, w, h, color, alpha) {
      wash(
        [
          [x - w / 2, y + G(0, h * 0.2)],
          [x - w * 0.2, y - h / 2],
          [x + w * 0.25, y - h * 0.45],
          [x + w / 2, y + G(0, h * 0.2)],
          [x + w * 0.2, y + h / 2],
          [x - w * 0.25, y + h * 0.4],
        ],
        color,
        alpha,
        0.35
      );
    }

    /**
     * Opt-in broken-light painterly dabs & dry-brush strokes (for impressionist skies,
     * pre-dawn horizons, dappled light, and hand-drawn misty slopes).
     */
    function brokenLight(x, y, rx, ry, color, { count = 42, alpha = 65, angle = 0, dabW = [14, 46], dabH = [3, 9] } = {}) {
      const ca = Math.cos(angle), sa = Math.sin(angle);
      for (let i = 0; i < count; i++) {
        const u = G(0, 0.52);
        const v = G(0, 0.45);
        if (u * u + v * v > 1.4) continue;
        const px = x + (u * rx * ca - v * ry * sa);
        const py = y + (u * rx * sa + v * ry * ca);
        const fall = Math.exp(-1.6 * (u * u + v * v));
        const w = R(dabW[0], dabW[1]) * (0.65 + 0.55 * fall);
        const h = R(dabH[0], dabH[1]) * (0.7 + 0.4 * fall);
        dab(px, py, w, h, color, clamp(alpha * fall * R(0.5, 1.15), 8, 190));
      }
    }

    /**
     * Clean 3D-perspective open journal/notebook on a tabletop (curved spine, foreshortened
     * receding top edge, visible page-stack thickness, optional subtle ruled lines & resting pen).
     */
    function openBook(cx, cy, w = 138, h = 76, {
      pageLight = "#e6dbc4",
      pageMid = "#c9bca2",
      pageEdge = "#8c7c63",
      spineColor = "#4e3e2f",
      coverColor = "#2a2018",
      pen = true,
    } = {}) {
      const hw = w * 0.5;
      const topScale = 0.78;
      const yTop = cy - h * 0.52;
      const yBot = cy + h * 0.48;
      const arch = h * 0.095;
      const thick = Math.max(4, h * 0.085);

      contactShadow(cx, yBot + thick + 2, hw * 1.06, h * 0.18, 150);

      // Dark cover lip protruding slightly around pages
      wash([
        [cx - hw * topScale - 5, yTop - 2],
        [cx + hw * topScale + 5, yTop - 2],
        [cx + hw + 6, yBot + thick + 2],
        [cx - hw - 6, yBot + thick + 2],
      ], coverColor, 255, 0.06);

      // Visible stacked page thickness along bottom edge (left + right)
      wash([
        [cx - hw, yBot],
        [cx - hw * 0.48, yBot - arch * 0.75],
        [cx, yBot + 2],
        [cx, yBot + thick + 2],
        [cx - hw * 0.48, yBot - arch * 0.75 + thick],
        [cx - hw, yBot + thick],
      ], pageEdge, 240, 0.15);
      wash([
        [cx, yBot + 2],
        [cx + hw * 0.48, yBot - arch * 0.75],
        [cx + hw, yBot],
        [cx + hw, yBot + thick],
        [cx + hw * 0.48, yBot - arch * 0.75 + thick],
        [cx, yBot + thick + 2],
      ], mix(pageEdge, coverColor, 0.25), 240, 0.15);

      // Left page (brighter, catching warm light from left/top-left)
      const leftPage = [
        [cx - hw * topScale, yTop],
        [cx - hw * topScale * 0.48, yTop - arch * 0.7],
        [cx, yTop + 3],
        [cx, yBot + 1],
        [cx - hw * 0.48, yBot - arch * 0.85],
        [cx - hw, yBot],
      ];
      wash(leftPage, pageLight, 255, 0.14);

      // Right page (softly shaded away from light)
      const rightPage = [
        [cx, yTop + 3],
        [cx + hw * topScale * 0.48, yTop - arch * 0.7],
        [cx + hw * topScale, yTop],
        [cx + hw, yBot],
        [cx + hw * 0.48, yBot - arch * 0.85],
        [cx, yBot + 1],
      ];
      wash(rightPage, pageMid, 255, 0.14);

      // Soft curved gutter shadow along the center spine
      veil(
        (u, v) => [cx + (u - 0.5) * w * 0.14, lerp(yTop + 3, yBot + 1, v)],
        (u) => 115 * Math.pow(1 - Math.abs(u - 0.5) * 2, 1.8),
        spineColor,
        10,
        8
      );
      stroke([[cx, yTop + 3], [cx, yBot + 2]], 1.4, spineColor, 175, 0.1);

      // Subtle perspective-matched ruled lines on both pages
      for (let i = 1; i <= 5; i++) {
        const t = i / 6.2;
        const yl = lerp(yTop, yBot, t);
        const s = lerp(topScale, 1.0, t);
        const a = arch * 0.65;
        stroke(
          [[cx - hw * s * 0.88, yl], [cx - hw * s * 0.48, yl - a], [cx - 5, yl + 1]],
          0.75, spineColor, 48, 0.1
        );
        stroke(
          [[cx + 5, yl + 1], [cx + hw * s * 0.48, yl - a], [cx + hw * s * 0.88, yl]],
          0.75, spineColor, 55, 0.1
        );
      }

      if (pen) {
        const p0 = [cx + hw * 0.18, yBot - h * 0.12];
        const p1 = [cx + hw * 0.74, yTop + h * 0.14];
        stroke([[p0[0] + 2, p0[1] + 3], [p1[0] + 2, p1[1] + 3]], 3.2, "#090705", 95, 0.25);
        stroke([p0, p1], 2.8, "#1c1918", 245, 0.18);
        stroke([p0, [lerp(p0[0], p1[0], 0.12), lerp(p0[1], p1[1], 0.12)]], 1.6, "#c9a66b", 220, 0.6);
      }
    }

    function contactShadow(x, y, rx, ry, alpha = 155, color = "#03050a") {
      radial(x, y, rx, ry, color, (q) => alpha * Math.pow(1 - q, 1.8), 0.05, 10);
    }

    function ridge(fn, step = 9) {
      const pts = [];
      for (let x = -20; x <= W + 20; x += step) pts.push([x, fn(x)]);
      return pts.concat([[W + 20, H + 20], [-20, H + 20]]);
    }

    function pine(x, y, h, color, { width = 0.36, alpha = 255, light = null, lightAlpha = 75 } = {}) {
      const lean = G(0, h * 0.012);
      wash([[x - h * 0.012, y], [x + lean, y - h], [x + h * 0.012, y]], color, alpha);
      const tiers = Math.max(7, Math.round(6 + h / 17));
      for (let i = 0; i < tiers; i++) {
        const t = (i + 0.5) / tiers;
        const cy = y - h * (1 - t * 0.93);
        const cx = x + lean * (1 - t);
        const half = h * width * 0.5 * Math.pow(t, 0.85) * R(0.78, 1.15) + h * 0.008;
        const drop = h / tiers;
        for (const s of [-1, 1]) {
          const reach = half * R(0.72, 1.15);
          const teeth = Math.max(3, Math.round(reach / 7));
          const pts = [[cx - s * h * 0.006, cy - drop * 1.0]];
          pts.push([cx + s * reach * 0.5, cy - drop * 0.05]);
          pts.push([cx + s * reach, cy + drop * R(0.35, 0.6)]);
          for (let j = teeth; j >= 0; j--) {
            const u = clamp((j + R(-0.35, 0.35)) / teeth, 0, 1);
            pts.push([cx + s * reach * (u * 0.9), cy + drop * (0.5 + R(0.05, 0.55) * (1 - u * 0.5))]);
            pts.push([cx + s * reach * Math.max(0, u * 0.9 - 0.45 / teeth), cy + drop * R(0.1, 0.35)]);
          }
          wash(pts, color, alpha);
          if (light && chance(0.7)) {
            stroke(
              [
                [cx + s * reach * 0.25, cy - drop * 0.35],
                [cx + s * reach * 0.65, cy + drop * 0.08],
                [cx + s * reach * 0.98, cy + drop * 0.42],
              ],
              Math.max(0.8, drop * 0.1),
              light,
              lightAlpha,
              0.2
            );
          }
        }
      }
    }

    /** Leaf or blossom mass: one dark body, then overlapping dabs that brighten toward the light (never loose petals). */
    function foliage(x, y, rx, ry, { dark = "#24513a", mid = "#3f8a4e", light = "#a4cc6a", lightSide = -1, count = 90, size = [4, 9] } = {}) {
      wash(blob(x, y, rx * 0.9, ry * 0.88, 18, 0.09), dark, 255, 0.3);
      for (let i = 0; i < count; i++) {
        const lit = i > count * 0.55;
        const a = R(6.283), q = Math.sqrt(R()) * (lit ? 0.7 : 0.98);
        const px = x + Math.cos(a) * rx * q + (lit ? lightSide * rx * 0.2 : 0);
        const py = y + Math.sin(a) * ry * q - (lit ? ry * 0.2 : 0);
        const s = R(size[0], size[1]);
        wash(blob(px, py, s, s * R(0.55, 0.85), 7, 0.16, R(3.14)), lit ? light : mid, 248, 0.3);
      }
    }

    function figure(x, y, h, {
      coat = "#0b0d14",
      fold = "#1f2738",
      rim = "#f2b764",
      side = 1,
      rimAlpha = 200,
      stride = 0,
      umbrella = null,
    } = {}) {
      contactShadow(x, y + 2, h * 0.24, h * 0.045, 155);
      const P = (u, v) => [x + u * h, y - v * h];
      wash([P(-0.075, 0.3), P(-0.068 - stride * 0.3, 0.02), P(-0.085 - stride * 0.3, 0), P(-0.022 - stride * 0.3, 0), P(-0.02 - stride * 0.2, 0.05), P(-0.004, 0.3)], coat);
      wash([P(0.004, 0.3), P(0.02 + stride * 0.2, 0.05 + stride * 0.5), P(0.02 + stride * 0.3, stride * 0.6), P(0.085 + stride * 0.3, stride * 0.6), P(0.068 + stride * 0.3, 0.02 + stride * 0.6), P(0.075, 0.3)], coat);
      const body = [
        P(-0.035, 0.862), P(-0.1, 0.83), P(-0.137, 0.785), P(-0.15, 0.66), P(-0.155, 0.5),
        P(-0.145, 0.425), P(-0.118, 0.42), P(-0.132, 0.3), P(-0.138, 0.2), P(-0.05, 0.185),
        P(0.04, 0.19), P(0.138, 0.198), P(0.13, 0.3), P(0.118, 0.42), P(0.145, 0.425),
        P(0.155, 0.5), P(0.15, 0.66), P(0.137, 0.785), P(0.1, 0.83), P(0.035, 0.862),
      ];
      wash(body, coat, 255, 0.15);
      wash([P(-0.03, 0.9), P(0.03, 0.9), P(0.062, 0.835), P(-0.062, 0.835)], coat);
      wash([P(0, 1), P(0.042, 0.985), P(0.056, 0.945), P(0.05, 0.9), P(0.028, 0.868), P(-0.028, 0.868), P(-0.05, 0.9), P(-0.056, 0.945), P(-0.042, 0.985)], coat, 255, 0.4);
      for (const [u0, v0, u1, v1] of [
        [0.0, 0.7, 0.006, 0.2], [-0.09, 0.72, -0.112, 0.43], [0.09, 0.72, 0.112, 0.43],
        [-0.05, 0.45, -0.075, 0.21], [0.06, 0.46, 0.082, 0.21],
      ]) {
        stroke([P(u0, v0), P((u0 + u1) / 2 + 0.004, (v0 + v1) / 2), P(u1, v1)], h * 0.012, fold, 180, 0.4);
      }
      stroke([P(-0.108, 0.545), P(0, 0.53), P(0.108, 0.545)], h * 0.012, fold, 180, 1);

      const s = side;
      for (const path of [
        [P(s * 0.03, 0.99), P(s * 0.053, 0.95), P(s * 0.048, 0.9)],
        [P(s * 0.06, 0.85), P(s * 0.1, 0.827), P(s * 0.135, 0.785), P(s * 0.147, 0.67), P(s * 0.152, 0.52)],
        [P(s * 0.118, 0.41), P(s * 0.13, 0.3), P(s * 0.135, 0.21)],
        [P(s * 0.072, 0.17), P(s * 0.066, 0.03)],
      ]) {
        stroke(path, h * 0.015, rim, rimAlpha, 0.3);
      }

      if (umbrella) {
        // 6-gore ribbed umbrella anchored cleanly at shoulder/head height (no floating watermelon!)
        const uColor = typeof umbrella === "string" ? umbrella : (umbrella.color || "#9e343b");
        const uDark = mix(uColor, "#18090c", 0.52);
        const uLight = typeof umbrella === "object" && umbrella.rim ? umbrella.rim : mix(uColor, "#f2a08c", 0.38);
        const ux = x + s * h * 0.03;
        const rimY = y - h * 0.95;
        const rx = h * 0.34;
        const ry = h * 0.19;
        const peak = [ux, rimY - ry];
        // Handle shaft & finial tip
        stroke([[ux, rimY - ry * 1.14], [x + s * h * 0.06, y - h * 0.55]], h * 0.014, "#151a24", 245, 0.85);
        // Dark interior underside
        wash(blob(ux, rimY + ry * 0.02, rx * 0.94, ry * 0.16, 16, 0.01), "#14090c", 230);
        // 6 shaded gores with scalloped bottom hem
        const gores = 6;
        for (let g = 0; g < gores; g++) {
          const a0 = Math.PI + (g / gores) * Math.PI;
          const a1 = Math.PI + ((g + 1) / gores) * Math.PI;
          const aMid = (a0 + a1) * 0.5;
          const lit = clamp(0.45 + s * Math.cos(aMid) * 0.55, 0, 1);
          const gCol = mix(uDark, uLight, lit);
          const pts = [peak];
          for (let k = 0; k <= 4; k++) {
            const a = lerp(a0, a1, k / 4);
            pts.push([ux + Math.cos(a) * rx, rimY + Math.sin(a) * ry * 0.12]);
          }
          wash(pts, gCol, 252);
          // Curved rib line
          const ribEnd = [ux + Math.cos(a1) * rx, rimY + Math.sin(a1) * ry * 0.12];
          const ribMid = [lerp(peak[0], ribEnd[0], 0.55), lerp(peak[1], ribEnd[1], 0.42)];
          stroke([peak, ribMid, ribEnd], h * 0.008, "#260d12", 180, 0.6);
        }
        // Highlight rim on light side
        const topArc = [];
        for (let i = 2; i <= 14; i++) {
          const a = Math.PI + (i / 18) * Math.PI;
          topArc.push([ux + Math.cos(a) * rx * 0.98, rimY + Math.sin(a) * ry * 0.98]);
        }
        stroke(topArc, h * 0.014, uLight, 175, 0.5);
      }
    }

    function rain(count, color, { len = [16, 48], slope = 0.14, alpha = [24, 68], w = 0.75, y0 = -20, y1 = H } = {}) {
      for (let i = 0; i < count; i++) {
        const x = R(-20, W + 60);
        const y = R(y0, y1);
        const l = R(len[0], len[1]);
        wash([[x, y], [x + w, y], [x + w - l * slope, y + l], [x - l * slope, y + l]], color, R(alpha[0], alpha[1]));
      }
    }

    function reflection(x, y0, y1, width, color, { count = 65, alpha = 36 } = {}) {
      for (let i = 0; i < count; i++) {
        const t = Math.pow(R(), 1.2);
        const y = lerp(y0, y1, t);
        dab(x + G(0, width * (0.12 + 0.22 * t)), y, width * R(0.4, 1.15) * (1 - 0.32 * t), R(1.6, 5.2), color, alpha * (1 - t * 0.7));
      }
    }

    function stars(count, yMax = (H * 380) / 960, color = "#e4edf9") {
      for (let i = 0; i < count; i++) {
        const x = R(10, W - 10);
        const y = R(10, yMax);
        const r = R(0.6, 1.7);
        wash(blob(x, y, r, r, 6, 0.05), color, R(65, 210));
      }
    }

    /** True geometric crescent moon polygon (never punches a background hole through its halo!). */
    function crescentMoon(x, y, r, color = "#f8efda", { phase = 0.36, tilt = -0.32, halo = true } = {}) {
      if (halo) {
        glow(x, y, r * 4.8, color, { alpha: 9, steps: 20 });
      }
      const pts = [];
      const steps = 28;
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const rot = (ux, uy) => [x + ux * ct - uy * st, y + ux * st + uy * ct];
      // Outer lit arc (left half)
      for (let i = 0; i <= steps; i++) {
        const a = -Math.PI / 2 - (i / steps) * Math.PI;
        pts.push(rot(Math.cos(a) * r, Math.sin(a) * r));
      }
      // Inner terminator arc
      for (let i = steps; i >= 0; i--) {
        const a = -Math.PI / 2 - (i / steps) * Math.PI;
        pts.push(rot(Math.cos(a) * r * phase, Math.sin(a) * r));
      }
      wash(pts, color, 250);
    }

    // ================= LAYER 2: LUMINOUS OPTICAL ADDITIVE LIGHTING (ADD -> BLEND) =================

    function withAdd(fn) {
      p.blendMode(p.ADD);
      try {
        fn();
      } finally {
        p.blendMode(p.BLEND);
      }
    }

    /** Luminous optical halo (v2.1: smooth Gaussian falloff eliminates hard circular edge). */
    function glowAdd(x, y, r, color, { maxAlpha = 115, sy = 1, falloff = 4.5 } = {}) {
      const cap = clamp(maxAlpha, 8, 210);
      withAdd(() => {
        radial(x, y, r, r * sy, color, (q) => cap * Math.exp(-falloff * q * q), 0.015, 24);
      });
    }

    /** Soft, genuinely out-of-focus bokeh circles (v2.2: outer Gaussian blur halo + diffused lens disk). */
    function bokehAdd(x, y, r, color, alpha = 85) {
      const cap = clamp(alpha, 10, 160);
      withAdd(() => {
        // Soft outer defocus halo so edges melt naturally like rain-blurred lens bokeh
        radial(x, y, r * 1.42, r * 1.42, color, (q) => cap * 0.34 * Math.exp(-3.4 * q * q), 0.02, 16);
        // Diffused inner bokeh disk with gentle optical rim (no harsh vector border)
        radial(
          x, y, r, r, color,
          (q) => {
            if (q < 0.72) return cap * (0.48 + 0.24 * q);
            if (q < 0.88) return cap * 0.76;
            const u = (q - 0.88) / 0.12;
            return cap * 0.76 * Math.exp(-3.8 * u * u);
          },
          0.02, 14
        );
      });
    }

    /** Vivid wet specular shimmer on dark water, asphalt, or cobblestones. */
    function shimmerAdd(x, y0, y1, widthTop, widthBot, color, { count = 90, maxAlpha = 110 } = {}) {
      const cap = clamp(maxAlpha, 12, 185);
      withAdd(() => {
        for (let i = 0; i < count; i++) {
          const t = Math.pow(R(), 1.1);
          const y = lerp(y0, y1, t);
          const spread = lerp(widthTop, widthBot, t);
          const w = spread * R(0.28, 0.82);
          const h = lerp(1.4, 4.0, t) * R(0.6, 1.25);
          dab(x + G(0, spread * 0.28), y, w, h, color, cap * (1 - t * 0.58) * R(0.45, 1.0));
        }
      });
    }

    /**
     * All-in-one hero light source: smooth Gaussian atmosphere glow + volumetric cone + bright core + ADD optical bloom
     * + optional ground illumination pool so lights visibly illuminate benches, tables, and wet ground.
     * v2.1: tighter default r=135 & Gaussian falloff prevent giant spherical halos from swallowing nearby geometry.
     */
    function lightSource(x, y, {
      r = 135,
      color = "#f0b15a",
      coreColor = "#fff6de",
      coreR = 8.5,
      alpha = 12,
      steps = 26,
      addAlpha = 110,
      coneOpts = null,
      poolOpts = null,
    } = {}) {
      radial(x, y, r, r, color, (q) => clamp(alpha * steps * 0.24, 18, 95) * Math.exp(-4.2 * q * q), 0.015, 24);
      if (coneOpts) {
        cone(coneOpts.tl, coneOpts.tr, coneOpts.bl, coneOpts.br, coneOpts.color || color, coneOpts.alpha ?? 68, coneOpts.fade ?? 0.45);
      }
      if (poolOpts) {
        glowAdd(poolOpts.x ?? x, poolOpts.y, poolOpts.rx ?? 115, poolOpts.color || color, {
          maxAlpha: poolOpts.alpha ?? 95,
          sy: (poolOpts.ry ?? 34) / (poolOpts.rx ?? 115),
          falloff: 3.6,
        });
      }
      glowAdd(x, y, r * 0.52, color, { maxAlpha: addAlpha, falloff: 4.5 });
      wash(blob(x, y, coreR, coreR * 0.72, 14, 0.02), coreColor, 252);
    }

    // ================= LAYER 3: SUBTLE TACTILE PAPER-TOOTH PASS (p5.brush LAST) =================

    const areaScale = (W * H) / (540 * 960); // default grain counts were tuned on the 9:16 canvas

    function paperTooth({
      count = Math.round(900 * areaScale),
      colors = null,
      granules = Math.round(1400 * areaScale),
      weight = [0.12, 0.28],
      tone = "dark",
    } = {}) {
      // v2.1: near-ground tones & fine grain felt rather than counted (no white snow on dark skies or black pepper on pale fog).
      const pale = tone === "light" || tone === "clean";
      const palette = colors || (pale ? ["#98a4b3", "#b4bec9", "#7e8a99"] : ["#1d283a", "#2b3950", "#080c14"]);
      const granAlpha = pale ? [3, 7] : [3, 8];
      for (let i = 0; i < granules; i++) {
        const x = R(W), y = R(H);
        const r = R(0.35, 0.9);
        wash(
          [[x - r, y], [x, y - r * 0.7], [x + r * 0.9, y + r * 0.2], [x, y + r * 0.8]],
          chance(0.5) ? (pale ? "#eef2f6" : "#2b3950") : (pale ? "#8e9aa8" : "#060910"),
          R(granAlpha[0], granAlpha[1])
        );
      }
      // Fibers are faint slivers of wash: p5.brush pencil lines this short leave one dark dot each.
      // "clean" skips them, because they read as scratches on saturated skies and flat sunlit planes.
      if (tone !== "clean") {
        for (let i = 0; i < count; i++) {
          const x = R(W), y = R(H), a = R(6.283), l = R(1.0, 3.6), w = 0.4;
          const dx = Math.cos(a) * l, dy = Math.sin(a) * l, nx = -Math.sin(a) * w, ny = Math.cos(a) * w;
          wash([[x, y], [x + dx, y + dy], [x + dx + nx, y + dy + ny], [x + nx, y + ny]], palette[i % palette.length], 65 * R(weight[0], weight[1])); // weight sets how strongly a fiber shows
        }
      }
    }

    return {
      W, H, R, G, chance, mix, lerp, clamp,
      // Layer 1 (BLEND)
      wash, veil, radial, soft, cone, wave, colorAt, graded, blob, glow, mist,
      strip, stroke, dryStroke, lathe, foamSpray, cloudBank, glazedForm, brokenLight, openBook,
      dab, contactShadow, ridge, pine, foliage, figure, rain, reflection, stars, crescentMoon,
      // Layer 2 (ADD -> BLEND)
      glowAdd, bokehAdd, shimmerAdd, lightSource,
      // Layer 3 (FINAL p5.brush grain)
      paperTooth,
    };
  }

  // Logical canvas sizes; at density 2 they match the pixel sizes of scripts/render.mjs --format.
  const FORMATS = { "9:16": [540, 960], "16:9": [960, 540], "1:1": [540, 540] };

  /** Throws when the render window asks for another size, which would crop the picture or leave a blank band. */
  function assertRenderSize(search, outW, outH) {
    const asked = new URLSearchParams(search || "");
    const w = Number(asked.get("width"));
    const h = Number(asked.get("height"));
    if (w && h && (w !== outW || h !== outH)) {
      throw new Error(`scene canvas is ${outW}x${outH} but the render asked for ${w}x${h}; use the same format in renderScene and --format`);
    }
  }

  function renderScene({ seed = 42, background = "#090c14", format = "9:16", width, height, density = 2 }, paintFn) {
    if (!Object.hasOwn(FORMATS, format)) {
      throw new Error(`unknown format "${format}"; expected ${Object.keys(FORMATS).join(", ")}`);
    }
    width = width || FORMATS[format][0];
    height = height || FORMATS[format][1];
    const outW = width * density;
    const outH = height * density;
    assertRenderSize(root.location && root.location.search, outW, outH);

    root.setup = function () {
      root.pixelDensity(density);
      root.createCanvas(width, height, root.WEBGL);
      // Inline sizes win over page CSS, so a scene cannot stretch its canvas to another format.
      for (const el of root.document.querySelectorAll("html, body, canvas")) {
        el.style.setProperty("width", `${outW}px`, "important");
        el.style.setProperty("height", `${outH}px`, "important");
      }
      if (root.brush && typeof root.brush.load === "function") {
        root.brush.load();
        if (typeof root.brush.scaleBrushes === "function") {
          root.brush.scaleBrushes(2);
        }
      }
      root.randomSeed(seed);
      root.noiseSeed(seed);
      root.noLoop();
    };
    root.draw = function () {
      const [br, bg, bb] = hexToRgb(background);
      root.background(br, bg, bb);
      root.translate(-width / 2, -height / 2);
      const kit = createNocturneKit(root, root.brush, { width, height, seed });
      paintFn(kit, root);
      root.__MY_PAINTING_DONE = true;
    };
  }

  root.MyPainting = {
    createNocturneKit,
    renderScene,
    assertRenderSize,
    FORMATS,
    mulberry32,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
