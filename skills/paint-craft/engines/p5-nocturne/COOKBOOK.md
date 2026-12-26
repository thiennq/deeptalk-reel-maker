# p5-nocturne — Compiled Capability Cookbook

## atmosphere-and-weather (`BLEND`)
- **Ranges:** `graded(bands:36-70, amp:5-16)` · `mist(count:18-26, alpha:6-10)` · `cloudBank(alpha:130-160)` · `rain(count:110-180)` · `stars(45-90)`.
- **Order:** Sky first; stack a 2nd `k.graded()` for water/tables sealed by a sill/shoreline.

```js
k.graded([[0, "#080f1d"], [340, "#182942"], [680, "#2b4260"], [960, "#0c1422"]], { bands: 60, amp: 12 });
k.stars(65, 340, "#e4edf9");
k.cloudBank(210, 230, 210, 62, "#455d7c", "#0f1929", 145, { puffs: 9 });
k.wash(k.ridge((x) => 560 - Math.sin(x * 0.008) * 34, 9), "#16263d", 245);
k.mist(565, 65, "#9fb4cc", { count: 22, alpha: 8 });
k.glow(270, 520, 140, "#7ea3cc", { alpha: 9, steps: 20 });
k.rain(120, "#9ab5d6", { len: [20, 60], slope: 0.08, alpha: [24, 64], w: 0.9, y0: 0, y1: 680 });
```

## luminous-lights-and-bokeh (`COMPOSITE`)
- **Ranges:** `lightSource(r:95-125 small, 135-175 lamp, addAlpha:90-135)` · `bokehAdd(r:16-44, a:60-125)` · `glowAdd(maxAlpha:65-115)`.
- **Order:** Fire `bokehAdd` BEFORE glass/sill; fire `lightSource` BEFORE dark brackets and foreground heroes.

```js
for (let i = 0; i < 12; i++) k.bokehAdd(k.R(40, 500), k.R(140, 520), k.R(18, 40), i % 3 ? "#f4b056" : "#e8784e", k.R(60, 115));
k.lightSource(170, 390, {
  r: 150, color: "#f0b15a", coreColor: "#fff6de", coreR: 9, addAlpha: 115,
  coneOpts: { tl: [164, 392], tr: [176, 392], bl: [80, 790], br: [290, 790], color: "#f0b15a", alpha: 58, fade: 0.55 },
  poolOpts: { x: 185, y: 785, rx: 140, ry: 42, alpha: 92, color: "#e6a452" },
});
k.glowAdd(185, 780, 42, "#ffd990", { maxAlpha: 72, sy: 0.35, falloff: 4.2 });
```

## painterly-brushwork (`COMPOSITE`)
- **Ranges:** `brokenLight(count:32-52, a:48-75)` · `dryStroke(fibers:3-5, jitter:1.2-2.2)` · `glazedForm(a:230-250, bleed:0.16-0.28)`.
- **Order:** Layer `brokenLight` over `k.graded()` horizons; use `glazedForm` on clean light/mid grounds.

```js
k.brokenLight(270, 540, 220, 55, "#f2b974", { count: 40, alpha: 60, angle: -0.04, dabW: [16, 44], dabH: [3, 8] });
k.dryStroke([[40, 260], [180, 245], [340, 270]], 9, "#2a303a", 150, { fibers: 4, jitter: 1.5, taper: 0.2 });
k.glazedForm([[220, 250], [202, 226], [220, 198], [238, 226]], "#a8332e", "#e07a4f", { alpha: 240, curvature: 0.14, bleed: 0.22 });
```

## sunlit-planes (`BLEND`)
- **Ranges:** clear sky `graded(bands:90, amp:3)`; faces `a:255`; each cast shadow is ONE polygon (`a:170-190`).
- **Order:** sky → ground → shadow → lit face → away face → recess. Sun left = right faces shaded.
- `flat-color-planes`: no gradients on objects; even keyline (`taper:1`) if the Taste asks.

```js
k.graded([[0, "#3a8ccb"], [620, "#d3ecee"]], { bands: 90, amp: 3 });
k.wash([[0, 620], [540, 620], [540, 960], [0, 960]], "#f3e4c8");
k.wash([[90, 640], [330, 640], [470, 720], [250, 720]], "#7389ba", 180);
k.wash([[90, 380], [270, 380], [270, 640], [90, 640]], "#fbf4e4");
k.wash([[270, 380], [330, 400], [330, 625], [270, 640]], "#a9b9dc");
k.stroke([[90, 640], [90, 380], [270, 380]], 2.5, "#1c3557", 255, 1);
```

## wet-surface-reflections (`BLEND` + `ADD`)
- **Ranges:** `reflection(count:55-80, a:28-44)` · `shimmerAdd(count:60-95, maxAlpha:75-105)`.
- **Order:** Align `x` under overhead light/beam; paint dark surface → `reflection` → `shimmerAdd`.

```js
k.graded([[700, "#141f31"], [960, "#080d16"]], { bands: 24, amp: 6 });
k.reflection(260, 710, 920, 56, "#d99b4e", { count: 65, alpha: 36 });
k.shimmerAdd(260, 715, 925, 38, 125, "#ffd98c", { count: 75, maxAlpha: 90 });
```

## organic-water-and-foam (`BLEND`)
- **Ranges:** `wave(amp:6-14, len:140-220)` · `foamSpray(count:90-140, a:175-210, lift:1.0-1.25)`.
- **Order:** Sea gradient first → `wave` + `dryStroke` crests → `foamSpray` at impact points.

```js
k.graded([[700, "#112036"], [960, "#060c16"]], { bands: 24, amp: 8 });
for (let row = 0; row < 5; row++) {
  const wy = 720 + row * 40, wfn = k.wave(8 + row * 1.3, 155 + row * 18), pts = [];
  for (let x = -10; x <= 550; x += 20) pts.push([x, wy + wfn(x)]);
  k.dryStroke(pts, 4.5, row % 2 === 0 ? "#8aa7c7" : "#446282", 145, { fibers: 4, jitter: 2 });
}
k.foamSpray(275, 760, 110, 72, "#e6f0fa", { count: 120, alpha: 200, lift: 1.15 });
```

## revolved-and-planar-forms (`BLEND`)
- **Ranges:** `lathe(slices:20-26, lightSide:-1|1)` · `openBook(w:130-190, h:72-104)` · `contactShadow(a:145-180)`.
- **Order:** `contactShadow` → rear handle/saucer → `lathe` body → top rim; lock `lightSide` to the scene's light.

```js
k.contactShadow(210, 818, 96, 22, 170, "#0d0704");
k.stroke([[272, 720], [308, 728], [310, 762], [270, 774]], 10, "#cfc0aa", 255, 0.85, 0.3);
k.lathe(210, 698, 804, (t) => k.lerp(66, 48, Math.pow(t, 1.35)), "#f3e8d6", "#5e4e42", { slices: 24, lightSide: -1, specHex: "#fffaf0", specAlpha: 140 });
k.openBook(370, 815, 150, 82, { pageLight: "#e8dec7", pageMid: "#c8baa0", pen: true });
```

## silhouettes-and-foliage (`BLEND`)
- **Ranges:** `figure(h:130-210, side:-1|1, umbrella: rain only, daylight uses a light coat)` · `pine(h:120-260)` · `crescentMoon(r:22-38)`.
- Trees, bushes, and blossom are 3–6 overlapping `foliage` masses on a trunk, branch, or wall, never loose petals.
- **Order:** Streetlamps stand `2.4x–3.2x` taller than `figure`; face `side` and `pine.light` toward emitter.

```js
k.crescentMoon(390, 165, 28, "#f8efda", { phase: 0.36 });
k.pine(115, 760, 190, "#070c14", { width: 0.38, light: "#3b5678", lightAlpha: 70 });
k.foliage(420, 300, 70, 52, { dark: "#7c1d55", mid: "#df4a8d", light: "#f58fb9", lightSide: -1 });
k.figure(240, 810, 165, { coat: "#090d15", rim: "#f2b764", side: 1, rimAlpha: 205 });
```

## paper-and-substrate (`POST`, LAST ONLY)
- `tone` copies the Taste's `*-ground-tooth` trait word for word: `dark-` → `"dark"`, `light-` → `"light"`, `clean-` → `"clean"`, even in mist.

```js
k.paperTooth({ count: 1600, tone: "dark" }); // | "light" | "clean"
```
