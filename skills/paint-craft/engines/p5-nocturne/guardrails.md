# Engine Guardrails: `p5-nocturne` (`p5@2.3.3` + `p5.brush@2.2.3`)

Version-pinned WebGL and `p5.brush` runtime traps. Follow strictly on every scene.

1. **Never use `p5.brush` fills on dark nocturnal grounds:**
   `p5.brush` uses subtractive Kubelka-Munk pigment mixing — warm amber/gold painted over deep navy turns muddy olive-green. Paint all skies, fog, silhouettes, architecture, and light glows with pure WebGL `k.*` primitives.
2. **Never use `p5.brush` `charcoal` or `2B` for architecture or primary silhouettes:**
   Unscaled `charcoal`/`2B` strokes look like furry caterpillars on poles/railings and defer drawing until `postdraw`, cutting *in front of* foreground rain and mist. Use `k.stroke(...)` / `k.dryStroke(...)` instead; reserve `p5.brush` strictly for final `k.paperTooth(...)` (and opaque-backed `k.glazedForm(...)` bleed).
3. **Never stack hundreds of `k.soft()` ellipses for foam or clouds:**
   300–500 radial `soft()` ellipses produce synthetic "cotton-ball airbrush" haze. Use `k.foamSpray(...)`, `k.cloudBank(...)`, `k.wash(...)`, and `k.dryStroke(...)`.
4. **Cap `blendMode(ADD)` alpha and always restore `BLEND`:**
   Use `k.lightSource`, `k.glowAdd`, `k.bokehAdd`, and `k.shimmerAdd` — they enforce alpha caps and restore `BLEND` automatically. Never leave `ADD` active.
5. **Never call deprecated or broken `p5@2` / `p5.brush@2` APIs:**
   - Do not call `brush.bleed()` (removed → `brush.fillBleed()`).
   - Do not call `brush.polygon()` or `marker2` (unstable).
   - Do not call `bezierVertex()` inside `p5@2` WEBGL `beginShape()` (sample into `vertex()` points instead).
   - Always load pinned local `/vendor/p5.min.js`, `/vendor/p5.brush.js`, `/vendor/nocturne-kit.js` — zero CDN fetches.
