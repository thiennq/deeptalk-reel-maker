---
name: deeptalk-art-gen
description: >-
  Generate consistent 9:16 vertical illustrations for Reels/Shorts/TikTok videos
  using a 2-in-1 dual backend: Antigravity's `image-generator` subagent
  (`ligne-claire`, `dark-lofi-anime`) OR code-drawn generative art powered by
  `paint-craft` v3.0 by default (zero-Vite offline modular kit with
  automated Contrast Floor QA, used when the user prefers code-drawn art or when
  no image generator, including the Codex and Antigravity CLIs, can run).
---

# Deeptalk Art Generator (2-in-1: `image-generator` + `paint-craft`)

Generate cohesive sets of vertical `9:16` (`1080×1920`) moody illustrations ready for HTML/video compositing (`overlay-kit` + `seek2mp4` / HyperFrames).

## Backend Selection (2-in-1)

| Backend | When to Use | Presets | Output |
| --- | --- | --- | --- |
| **`image-generator`** | Default. Use the agent's own `image-generator` subagent/tool; if it has none, call the **Codex** CLI, then **Antigravity** (see Path A) | `dark-lofi-anime`, `ligne-claire` | `scenes/01.jpg .. NN.jpg` |
| **`paint-craft`** *(default code backend)* | Whenever the user asks for code-drawn / hand-drawn generative art, **OR** as the fallback when the agent has no image tool and neither Codex nor Antigravity can run | `paint-craft` (v3.0 Modular Architecture + Contrast Floor QA) | `scenes/01.html .. NN.html` → captured via `paint-craft/scripts/capture.mjs` to `scenes/01.jpg .. NN.jpg` + `contact-sheet.jpg` |

## Available Artstyle Presets

Read the matching preset file before composing prompts or sketches:

| Preset ID | Backend | Display Name | Best For | Reference |
| --- | --- | --- | --- | --- |
| `ligne-claire` | `image-generator` | Indie Comic / Ligne-Claire | Crisp black ink outlines, stylized clouds/foliage, beige trench coat silhouettes, graphic-novel vibe | [ligne-claire.md](./references/styles/ligne-claire.md) |
| `dark-lofi-anime` | `image-generator` | 90s Dark Lo-Fi Anime | Softer deep-navy/black OVA darkness, heavy atmospheric fog, minimal flat detail, rain/night solitude | [dark-lofi-anime.md](./references/styles/dark-lofi-anime.md) |
| `paint-craft` | `paint-craft` | Offline Painterly Chiaroscuro (Default Code) | High-contrast luminous code-drawn paintings (`nocturne-kit.js` v2.2 + `p5@2.3.3` + `p5.brush@2.2.3`), 100% offline, deterministic, automated Contrast Floor QA | [paint-craft.md](./references/styles/paint-craft.md) |

To add a new preset in the future, copy [_template.md](./references/styles/_template.md) to `references/styles/<style-id>.md` and add one row to the table above.

## Shared Composition Contract (Both Backends)

Every scene (whether AI-generated or drawn with `paint-craft`) must enforce:
- **Aspect ratio**: vertical `9:16` portrait (`1080×1920`).
- **Framing**: wide or medium-wide cinematic shot.
- **Subject placement**: solitary character or focal silhouette placed small in the **lower third**.
- **Text safe space**: expansive, quiet, dark/low-detail **negative space in the middle third** (~40–60% height) so centered white captions are legible without a box.
- **Lighting & palette**: low-key moody/nocturnal/overcast with 1–2 small warm practical light accents (streetlamp, moon, desk lamp, train window, horizon glow).
- **Continuity tokens**: reuse the same protagonist wardrobe / palette anchors across all scenes in one video set.
- **Clean plate**: strictly **no text, no subtitles, no watermarks, no logos**.

## Workflow

1. **Resolve backend & inputs**
   - Pick backend:
     - Use `paint-craft` if the user requests code-drawn art, picks `paint-craft`, OR if no image generator can run (no own tool, and both Codex and Antigravity fail).
     - Otherwise use `image-generator` with `dark-lofi-anime` or `ligne-claire`.
   - Identify the target output directory (e.g. `projects/<slug>/scenes/`).
   - Prepare the scene list (`5–8` scenes for vertical storytelling reels).

2. **Load the selected preset**
   - Read `references/styles/<style-id>.md`.
   - If using `paint-craft`, also read `~/.agents/skills/paint-craft/SKILL.md`, `INDEX.md`, `CORE_RULES.md`, and `knowledge/topics/caption-safe-zone.md` (when rendering `--mode reel`).

3. **Generate the scenes**
   - **Path A (`image-generator`):** Invoke `image-generator` subagents (can fan out in parallel once continuity tokens are locked) and copy outputs to `scenes/01.jpg .. NN.jpg`. If the agent has no image tool:
     1. **Codex** (built-in `image_gen`, no API key): one image per call, prompt on stdin, stating "Use the built-in image_gen tool ... copy it to ./NN.png. Do not draw it with code":
        ```bash
        codex exec -i <scene-01 image> --skip-git-repo-check -s workspace-write -C projects/<slug>/scenes/src - < prompt.txt
        ```
        Generate scene 01 first (without `-i`), then attach it to the other scenes for continuity (about 3 in parallel). Scale each output to `1080×1920` JPG with `ffmpeg`.
     2. **Antigravity** (`agy -p "<prompt>"`) if Codex cannot run. `-p` mode refuses tools that need approval, so the user must allow them first; never add `--dangerously-skip-permissions` without the user's consent.
   - **Path B (`paint-craft`, default code backend):**
     1. Author standalone `540×960` (`density: 2` → `1080×1920`) HTML plates (`scenes/01.html .. NN.html`) loading `/vendor/p5.min.js`, `/vendor/p5.brush.js`, `/vendor/nocturne-kit.js` with distinct deterministic seeds and cohesive palettes.
     2. Capture & QA the whole batch to `1080×1920` JPG + contact sheet via:
        ```bash
        node ~/.agents/skills/paint-craft/scripts/capture.mjs \
          --dir projects/<slug>/scenes \
          --mode reel \
          --contact-sheet projects/<slug>/scenes/contact-sheet.jpg
        ```
        *(Use `--mode art` for standalone art or bright/pale-slate scenes that shouldn't enforce a dark middle third. Polish any single scene with `--only 03.html`.)*

4. **Verify quality & consistency**
   - Visually inspect each generated/captured image with `read_file` (`ImageOptions.MediaResolution="medium"`).
   - Check:
     - Vertical `9:16` (`1080×1920`) composition (not blank, not square/landscape).
     - No stray text, letters, signatures, or watermarks baked in.
     - Dark/quiet negative space exists in the middle third for captions.
     - Palette, stroke weight, and mood feel consistent across the batch.
   - Regenerate (or tweak code + re-capture) only the frames that fail any check.

## Output Summary

Report:
- Backend (`image-generator` or `paint-craft`) and Preset ID used
- Output file paths (clickable `file://` links)
- One-line description of each scene + which frames (if any) were regenerated
- Ready-to-use next step (Gate 2 review in `deeptalk-reel-maker` or compositing in `overlay-kit`).
