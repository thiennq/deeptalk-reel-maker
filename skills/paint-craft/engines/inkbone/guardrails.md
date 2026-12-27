# Engine Guardrails: `inkbone` (Rust CPU 2D DSL)

Engine-specific syntax, pipeline, and budget traps verified across production trials. Follow strictly on every `.ink` scene.

1. **Strict pipe order — paint first, looks next, `blend()` last, `draw()` final:**
   `fill`, `stroke`, or `brush` MUST precede `blur`, `glow`, `shade`, `opacity`, `shadow`, `inside`, `clip_to`, and `grain`. Calling `stroke` or `fill` after a look fails evaluation. Place `blend(mode)` as the final look before `| draw("name")`.
2. **Every visible part needs BOTH paint AND `| draw("name")`:**
   Shapes without `draw(...)` never render; drawn shapes without `fill`, `stroke`, or `brush` (except `strands`, which paints itself) emit invisible-part warnings. Name parts meaningfully so warnings stay actionable.
3. **DSL function and block syntax (NOT Python):**
   - Write functions as `def f(x) = expr` or `def f(x) = { a = x + 1; a * 2 }` (the last expression returns). NEVER use a colon `:` after `def f(...)`.
   - Define every variable and function above its first use; top-level bindings cannot be mutated inside functions.
   - Only lines starting with `|` continue the previous line; never leave a dangling operator or bare newline where a value is expected.
   - `path()` accepts static SVG strings only (there is no number-to-string helper); for computed coordinates in loops, use `curve(pts)` or `poly(pts)`.
4. **No standalone `if` statements:**
   Never append `if` after a statement or write block `if:` syntax. Use inline ternary `a if cond else b`, or filter inside list comprehensions `[f(i) for i in range(n) if cond]`.
5. **Stay well inside the 5,000,000-step / 3 GB RAM cap:**
   Never write per-pixel loops or thousands of tiny primitives. Use `linear`/`radial` gradients, `blur()`, `grain()`, `strands()`, and modest comprehensions (`10–120` marks).
6. **Match `canvas(w, h, bg)` aspect ratio to `--format`:**
   Use literal numbers: `540, 960` (`9:16`), `960, 540` (`16:9`), or `540, 540` (`1:1`). `render.mjs` rejects aspect mismatches instead of stretching or cropping.
7. **Static paintings only — no `clip(...)` and no text:**
   Omit `clip(...)`, `bone(...)`, and animation directives (`pose`, `ik`, `chain`) on static scenes. Never draw letters or text (inkbone has no text primitive, and painting rules forbid text).
8. **Hit the QA luminance contrast floor on render 1:**
   Keep real highlight-to-shadow separation (`nocturnal`: `std>=18, p99>=140`; `balanced`: `std>=14, p99>=130`; `high-key`: `std>=10, p99>=165, meanL>=125`). Give lamps, moons, and lit steps a bright core/pool so dark scenes do not fail `LOW-CONTRAST`.
