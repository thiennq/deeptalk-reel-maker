# Upstream Provenance: `inkbone`

- **Repository:** https://github.com/Sunnyflames/inkbone
- **License:** MIT (see `LICENSE`)
- **Upstream version / commit:** `v0.1.0` (`950a1bd98ddb1c1fe6ef2e6e52c2eb1a9f93d733`)

## Included Files

- `Cargo.toml`
- `Cargo.lock`
- `LICENSE`
- `SPEC.md` (required at compile time by `include_str!("../SPEC.md")` in `src/main.rs` and tested by `spec_lists_every_function`)
- `src/`
- `tests/`

## Omitted from Upstream

- `.git/`
- `target/`
- `examples/`
- `docs/`
- `.github/`
- `.gitattributes`, `.gitignore`, `README.md`, `rustfmt.toml`

## Local Modifications

1. **`src/render.rs` (`Frame::skin`):** Replaced the per-sample heap `Vec<f64>` allocation with a 16-element stack buffer (`[f64; 16]`) for `<= 16` bones, falling back to `Vec<f64>` for `> 16` bones. Verified against upstream `inkbone` (`--scale 2 --quick`) with byte-for-byte identical PNG MD5 hashes:
   - `witch.ink`: `0adfe9af2b2f44c8b9a9b9f52c7cdc24`
   - `ranger.ink`: `bb57688018168ba91867681806f56a1a`
   - `hair.ink`: `24e51babe56f8d4032d60f98fc4208b5`
2. **`src/tests.rs`:** Added `#[ignore = "examples/ omitted in vendored crate"]` to `examples_run_without_warnings` and `ik_bends_as_drawn_and_feet_do_not_slide` because `examples/` is omitted from the vendored crate.
3. **Unchanged:** `Capped` global allocator, `.ink` language grammar/syntax, and all built-in drawing functions are untouched.
