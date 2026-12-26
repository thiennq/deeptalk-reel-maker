# Style Preset: `paint-craft` (Default Code-Drawn Painterly Kit)

- **Preset ID:** `paint-craft`
- **Backend:** `paint-craft` (zero-Vite, 100%-offline Hybrid 3-Layer Kit: pinned `p5@2.3.3` + `p5.brush@2.2.3` + `nocturne-kit.js` v2.2)
- **Best For:** High-contrast, luminous vertical `9:16` paintings drawn directly in code — ideal when no AI image generator is available, or when the user wants fast, deterministic, offline generative art with automated Contrast Floor QA.

## Visual Signature

- **4-step value hierarchy:** Deep silhouette anchor (`L = 6–18`), misty mid-atmosphere (`L = 30–65`, `ΔL >= 20` behind hero silhouettes), warm/cool midtones (`L = 85–150`), and luminous peaks (`L = 190–255`).
- **Optical lighting:** Smooth Gaussian `k.lightSource()` / `k.glowAdd()` / `k.bokehAdd()` / `k.shimmerAdd()` with explicit light-on-surface bounce (lit benches, wet roads, warm wooden tables, shimmering water).
- **3D & organic primitives:** `k.lathe()` for cups/candles/towers, `k.foamSpray()` for sea spray, `k.cloudBank()` for volumetric clouds, `k.dryStroke()` for broken bark/waves, `k.glazedForm()` for opaque-backed painterly foliage, and subtle near-ground `k.paperTooth({ tone: "dark" | "light" })`.
- **Mode flexibility:**
  - Use `--mode reel` when capturing plates for `deeptalk-reel-maker` (checks both Contrast Floor AND dark/quiet middle-third caption safe zone, except when a scene explicitly calls for pale-slate daylight/fog).
  - Use `--mode art` (default) for standalone art plates or bright/pale-slate scenes.

## Required References

Before writing any scene HTML, follow the v3.0 2-Turn Painting Loop:
- `~/.agents/skills/paint-craft/SKILL.md` + `INDEX.md` (pick 1 Aesthetic + optional Treatment)
- `~/.agents/skills/paint-craft/CORE_RULES.md` + `knowledge/topics/caption-safe-zone.md` (for `--mode reel`)
- `~/.agents/skills/paint-craft/engines/p5-nocturne/ENGINE.md`, `guardrails.md`, `COOKBOOK.md`, and 1 key-matched file in `exemplars/`

## Capture & QA Command

```bash
node ~/.agents/skills/paint-craft/scripts/capture.mjs \
  --dir projects/<slug>/scenes \
  --mode reel \
  --contact-sheet projects/<slug>/scenes/contact-sheet.jpg
```
