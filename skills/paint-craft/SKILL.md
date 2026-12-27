---
name: paint-craft
description: >-
  Use when generating deterministic, luminous paintings in pure code, vertical
  9:16 (default), landscape 16:9, or square 1:1 (zero-Vite, zero-Python, 100% offline) with modular art knowledge,
  selectable visual Tastes, multi-engine support (`p5-nocturne`, `inkbone`), and automated
  Contrast-Floor QA (`capture.mjs` / `qa.mjs`).
---

# paint-craft v3.0 — Runtime Painting Loop

A modular, 100%-offline code-painting system separating **Art Brain** (`knowledge/` + `taste/`) from **Execution Engines** (`engines/p5-nocturne/`, `engines/inkbone/`).

## 2-Turn Painting Workflow (Strict Budget)

### Turn 1 — Route (Read 2 Files)
1. Read [`SKILL.md`](./SKILL.md) and [`INDEX.md`](./INDEX.md).
2. Commit a 1-line **Pre-Paint Header** before coding:
   `Engine | Format | Aesthetic (+ optional Treatment) | Mode (art|reel) | QA Profile | 0–2 Topics`
   - **Engine** is `p5-nocturne` by default (WebGL/Chrome, strong on atmospheric mist and water) or `inkbone` (Rust CPU, fast and deterministic, strong on indoor warmth, crisp silhouettes, and night streets).
   - **Format** is `9:16` unless the user asks for landscape (`16:9`) or square (`1:1`). `--mode reel` is always `9:16`.
   - Pick **1 Aesthetic** matching the prompt's true lighting/mood (`dark` or `light` ground — never darken bright/fog prompts in `--mode art`).
   - Optionally add **1 Treatment** (e.g. `broken-light-painterly`) when the prompt calls for hand-drawn/watercolor brushwork.
   - Always include `caption-safe-zone` ONLY when `--mode reel` is requested.

### Turn 2 — Load in Parallel (5–7 Files Max)
Read these files in one parallel batch:
1. [`CORE_RULES.md`](./CORE_RULES.md) *(5 compiled cross-style invariants)*
2. `taste/<aesthetic>.md` *(+ `taste/<treatment>.md` if used)*
3. `engines/<id>/ENGINE.md` + `engines/<id>/guardrails.md` + `engines/<id>/COOKBOOK.md`
4. **1 key-matched exemplar** from `engines/<id>/exemplars/` (`dark-key-*` for `dark`/`mid` ground, `light-key-*` for `light` ground)
5. `0–2` files from `knowledge/topics/` (Taste's `recommended_knowledge` + any subject-specific topic)

The exemplar and COOKBOOK teach the API only. Take palette, light, weather, and mood from the Taste card, and never copy their colors, fog, rain, or props.

### Turn 3 — Paint, Render & Verify QA
1. Logical canvas at 2× pixel output: `9:16` = `540×960`, `16:9` = `960×540`, `1:1` = `540×540`. For `p5-nocturne`, write standalone HTML calling `MyPainting.renderScene({ format, ... })` with `/vendor/p5.min.js`, `/vendor/p5.brush.js`, `/vendor/nocturne-kit.js`. For `inkbone`, write `.ink` scripts starting with literal `canvas(W, H, bg)`. Paint **back-to-front by depth plane** (emit optical light before foreground occluders; keep substrate grain LAST ONLY). Zero text, letters, or watermarks.
2. Render and run automated QA:
   ```bash
   node ~/.agents/skills/paint-craft/scripts/render.mjs \
     --engine <p5-nocturne|inkbone> \
     --dir <dir> \
     --format <9:16|16:9|1:1> \
     --mode art \
     --qa-profile <taste qa_profile> \
     --contact-sheet <dir>/contact-sheet.jpg
   ```
   *(Pass the QA column of your Taste — `nocturnal` (`std>=18, p99>=140`), `balanced` (`std>=14, p99>=130`), or `high-key` (`std>=10, p99>=165, meanL>=125`, else `TOO-DARK`). Pass `--mode reel` for vertical reel caption backgrounds, `--only 03` for single edits, `--verify-determinism` to check repeatability.)*

### Turn 4 — Mandatory 2-Pass Visual Critique
Inspect `contact-sheet.jpg` with `read_file` and check:
- Does every light source visibly illuminate nearby surfaces from one consistent direction (`lightSide`)?
- Do foreground silhouettes, sills, and lamp brackets cleanly occlude background lights?
- Are hero subjects substantial (`25–35%` width), grounded on contact shadows, and spanning 4 clear value steps?
- Polish weak plates and re-capture until every scene passes both automated QA and visual critique.

