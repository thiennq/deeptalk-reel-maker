---
name: deeptalk-reel-maker
description: >-
  End-to-end quiet-storytelling vertical reel production workflow with environment
  preflight detection (`check_env.py`) and TWO dedicated static HTML approval
  pages per video: Gate 1 (`gate1_script.html` script/prompt review) and Gate 2
  (`gate2_slides.html` slide-by-slide image + live caption preview + feedback +
  line-1 voiceover audition picker). Coordinates `deeptalk-art-gen`, `vnsay`,
  and `overlay-kit` (HyperFrames deterministic render under 15 MB). Use when the
  user asks to create a new reel/short from an idea, check dependencies, review
  scripts/slides/voices, or render a finished reel video.
---

# Deeptalk Reel Maker (Preflight + Review Server Gate 1/2 + Bundled Overlay Kit)

Orchestrates vertical `9:16` storytelling reels (dark philosophy, stoicism, quiet healing) with automatic dependency detection, a bundled `assets/overlay-kit/` deterministic render engine, and a lightweight local HTTP review server serving **two JSON-backed review routes**:
- **Gate 1 (`http://127.0.0.1:4173/projects/:slug/gate1` ← `gate1.json`):** Review & edit script lines, durations, presets, BGM, and `scene_prompt`s before generating any images.
- **Gate 2 (`http://127.0.0.1:4173/projects/:slug/gate2` ← `gate2.json`):** Scrollable slide-by-slide feedback board showing each `9:16` image with live caption preview, `OK`/`Cần sửa` toggle, per-slide feedback box, and **line-1 voiceover audition picker**.

## Bundled Assets & Scripts

- **Background music:** use the audio path the user gives; otherwise use the bundled `assets/default_bgm.m4a` in this skill (write its absolute path), or `null` for a silent video.
- **Bundled Overlay Kit:** [assets/overlay-kit/](./assets/overlay-kit/README.md) (`build_composition.mjs`, `render_video.mjs`, `presets.json`, `templates/composition.tpl.html`)
- **Environment check:** [check_env.mjs](./scripts/check_env.mjs)
- **Review Server (Gate 1 & Gate 2):** [review_server.mjs](./scripts/review_server.mjs) + [gate1_script.tpl.html](./templates/gate1_script.tpl.html) + [gate2_slides.tpl.html](./templates/gate2_slides.tpl.html)

## Dependencies

- **Required:** `node`, `npx`, `ffmpeg`, `ffprobe`, `hyperframes` (`npx hyperframes`), `deeptalk-art-gen` (`~/.agents/skills/deeptalk-art-gen/SKILL.md`), bundled `assets/overlay-kit/`. *(No Python required.)*
- **Optional (fast renderer & voiceover):** `seek2mp4` (`npm i -g seek2mp4 && seek2mp4 setup` — preferred fast HTML-to-MP4 renderer via `--renderer auto|seek2mp4|hyperframes`), `vnsay` (always use it for voiceover, no other TTS engine).
- **Install `vnsay`:** macOS: download `vnsay-<version>-macos-universal2.tar.gz` (or the `.pkg`), extract, then `sudo cp -R bin lib share /usr/local/`; Linux `curl -fsSL https://github.com/thiennq/vnsay-releases/releases/latest/download/install.sh | sh`; Windows installer and other packages at https://github.com/thiennq/vnsay-releases/releases. Then run `vnsay model install assistant` once (about 204 MB).
- **`vnsay` male voices:** `giahuy`, `huuduc`, `manhdung`, `quangminh`, `tiendat`, plus any extra voice listed by `vnsay voices --model assistant`. Synthesize with `vnsay speak --no-server --model assistant -v <voice> -o <file>.wav "<text>"`.

## Workflow

Work inside a dedicated project folder (default: `projects/<slug>/` in the current repository).

### Phase 0 — Preflight Dependency Check

Always run first (or whenever starting a reel on a new machine):

```bash
node ~/.agents/skills/deeptalk-reel-maker/scripts/check_env.mjs --json
```

- If any **required** tool is missing, stop and report the exact missing tool(s) and `installHint` commands before proceeding.
- If `vnsay` is not installed, warn the user and proceed with music-only unless they want to install it.

### Phase 1 — Script Draft (`gate1.json`) → **GATE 1 (Mandatory Stop)**

1. Draft **5–8 beats** (~18–25s): Hook (1–2) → Parallel Body (3–5) → Closing/CTA (1). Keep captions **ALL CAPS**, **4–7 words/beat** (strictly `2–9`), natural grammar.
2. Save `projects/<slug>/gate1.json` with:
   ```json
   {
     "title": "The Door Nobody Locks",
     "stylePreset": "dark-lofi-anime",
     "overlayPreset": "full-cinema",
     "bgm": null,
     "rationale": "One-sentence hook/angle rationale.",
     "beats": [
       { "id": "01", "role": "Hook", "duration": 3.0, "text": "THE KINDEST PEOPLE BREAK FIRST", "prompt": "Vertical 9:16 ..." }
     ]
   }
   ```
3. Start the review server (if not already running) and give the user the Gate 1 URL:
   ```bash
   node ~/.agents/skills/deeptalk-reel-maker/scripts/review_server.mjs --port 4173 --projects-dir projects
   # Gate 1 URL: http://127.0.0.1:4173/projects/<slug>/gate1
   ```
4. **STOP and wait for Gate 1 feedback** (saved to `projects/<slug>/gate1_feedback.json` via the **Lưu** button, or pasted from **Copy Feedback**), unless the user explicitly asks to skip gates.

### Phase 2 — Images + Voice Samples + `gate2.json` → **GATE 2 (Mandatory Stop)**

Only after Gate 1 is approved:

1. Apply any edits from Gate 1 feedback.
2. **Generate `9:16` images** using the `deeptalk-art-gen` workflow into `projects/<slug>/scenes/01.jpg .. NN.jpg`.
3. **Generate line-1 voiceover auditions** (only the **first line** of the approved script) into `projects/<slug>/voice_samples/<voice>.wav` for available/requested male voices with `vnsay`.
4. Save `projects/<slug>/gate2.json` and provide the Gate 2 URL:
   - `http://127.0.0.1:4173/projects/<slug>/gate2`
5. **STOP for Gate 2 feedback** (`projects/<slug>/gate2_feedback.json` or pasted **Copy Feedback** text).

### Phase 3 — Apply Feedback → Full Voiceover → Video Render → Done

1. Regenerate **only** slides marked `revise` / update any edited captions.
2. Generate full voiceover WAVs (`projects/<slug>/vo/01.wav .. NN.wav`) with the voice chosen at Gate 2 (if voiceover is selected). Measure exact duration via `ffprobe` and compute synced scene timings (`lead_in`: `0.25s` scene 1 / `0.15s` others; `tail_pad`: `0.55s` / `1.20s` last scene).
3. Write `projects/<slug>/config.json` (duck BGM to `~0.30–0.35` when voiceover is present) and render via bundled `assets/overlay-kit`:
   ```bash
   KIT=~/.agents/skills/deeptalk-reel-maker/assets/overlay-kit
   node "$KIT/scripts/build_composition.mjs" \
     --config projects/<slug>/config.json \
     --out projects/<slug>/dist
   node "$KIT/scripts/render_video.mjs" \
     --dir projects/<slug>/dist \
     --output projects/<slug>/<slug>.mp4 \
     --renderer auto \
     --deliver \
     --max-size-mb 15 \
     --contact-sheet projects/<slug>/<slug>-contact-sheet.jpg
   ```
4. Inspect `<slug>-contact-sheet.jpg` with `read_file`, verify `ffprobe` (`< 15 MB`, `1080×1920`, `yuv420p`, exact duration), and return links to Gate 1/2 URLs, final MP4, and contact sheet.
