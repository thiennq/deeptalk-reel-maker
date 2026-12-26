# Reusable HyperFrames Overlay Kit

A 100% deterministic, seek-safe HyperFrames HTML/Canvas overlay kit for 9:16 vertical reels (`1080×1920 @ 30fps`). Designed to keep rendered 20–30s MP4 outputs **under 15 MB** (`~3–8 MB` upload-ready H.264 `yuv420p` + `128k` AAC `+faststart`).

## Directory Structure

- `assets/` — Bundled local fonts (`patrick-hand.ttf`, `dancing-script.ttf`) and local `gsap.min.js` (zero external network fetches).
- `src/` — Pure deterministic runtime modules:
  - `prng.js` — Mulberry32 PRNG, 32-bit `Math.imul` stateless hash (`hashFloat`, `hash2D`), triangular noise helper (`triNoise`).
  - `fx-engine.js` — Seek-safe Canvas 2D engine (fireflies with `activeRanges`, vintage organic dust specks + optional scratches/curved hairs, bitrate-friendly 2×2 triangular film grain).
  - `timeline-driver.js` — Single paused GSAP timeline registrar (`window.__timelines[compositionId]`) and CSS variable applier.
  - `overlay.css` — Local `@font-face`, 9:16 safe-zone caption layout (`top: 40%`, `height: 20%`, `padding: 0 160px`), vignette, optional `@YourChannel` watermark, and scoped `#fade-black`.
- `presets.json` & `schema.json` — 4 presets and JSON Schema (Draft 2020-12).
- `templates/composition.tpl.html` — Standalone HyperFrames/seek2mp4 composition template.
- `scripts/build_composition.mjs` — Validates, merges preset + overrides, copies local assets, and emits a self-contained HyperFrames folder (Node.js only, no Python).
- `scripts/render_video.mjs` — Runs `hyperframes check`, fast `seek2mp4` or bitrate-capped `hyperframes render`, optional `--deliver` FFmpeg pass, `ffprobe` `< 15 MB` budget gate, and 4×2 contact-sheet QA.
- `configs/` — Example configs. Their scene images are not included: point each `src` at your own `9:16` images.
- `tests/` — Node (`node --test`) test suite.

## Built-In Presets

| Preset | Fireflies / Dust / Grain | Vignette | Fade Out | Scratches & Hairs | Ken Burns | Caption Transition |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `classic` | ON (`alpha=12`, `8fps`) | OFF | OFF | OFF | OFF | `hard-cut` |
| `moody-vignette` | ON (`alpha=12`, `8fps`) | ON (`0.58`) | OFF | OFF | OFF | `hard-cut` |
| `soft-ending` | ON (`alpha=12`, `8fps`) | OFF | ON (`0.65s`, `background`) | OFF | OFF | `soft-fade` |
| `full-cinema` | ON (`alpha=14`, `10fps`) | ON (`0.65`) | ON (`0.65s`, `all`) | ON | ON (`1.0→1.03`) | `soft-fade` |

## Usage

### 1. Build a composition

```bash
KIT=skills/deeptalk-reel-maker/assets/overlay-kit
node "$KIT/scripts/build_composition.mjs" \
  --config "$KIT/configs/script1.json" \
  --out "$KIT/dist/script1"
```

Override preset without editing the config:

```bash
node "$KIT/scripts/build_composition.mjs" \
  --config "$KIT/configs/script1.json" \
  --preset classic \
  --out "$KIT/dist/script1-classic"
```

### 2. Validate & Snapshot

```bash
npx hyperframes check "$KIT/dist/script1" --json --no-cache
npx hyperframes snapshot "$KIT/dist/script1" --at 1.5,10.0,19.5,21.2
```

### 3. Preview in Studio

```bash
npx hyperframes preview "$KIT/dist/script1" --background
```

### 4. Render Upload-Ready MP4 (< 15 MB) + Contact Sheet

```bash
node "$KIT/scripts/render_video.mjs" \
  --dir "$KIT/dist/script1" \
  --output "$KIT/dist/script1-render.mp4" \
  --renderer auto \
  --deliver \
  --max-size-mb 15 \
  --contact-sheet "$KIT/dist/script1-contact-sheet.jpg"
```

### 5. Adding a New Video Config

Create a JSON file under `configs/` with:
- `compositionId`, `title`, `preset` (`classic` | `moody-vignette` | `soft-ending` | `full-cinema`)
- `duration` (optional; inferred from clips if omitted)
- `audio` (`null` for silent preview, or `{ "id": "bgm", "src": "...", "volume": 0.9 }`)
- `scenes`: array of `{ "src": "...", "duration": 3.0, "caption": "ALL CAPS TEXT" }`
- Optional `captions` array if multiple captions share a single scene image
- Optional `effects` / `style` overrides (deep-merged onto the chosen preset)

## Running Tests

```bash
KIT=skills/deeptalk-reel-maker/assets/overlay-kit
node --test "$KIT"/tests/*.test.mjs
```
