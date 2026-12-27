---
id: inkbone
name: "Inkbone Rust CPU 2D Engine"
runtime: "Rust native CLI (CPU, offline, via Node adapter)"
language: "Inkbone DSL (.ink) on Rust tiny-skia + kurbo"
status: active
offline: true
deterministic: true
default_size: "1080x1920"
entrypoint: [node, engines/inkbone/render.mjs]
supported_traits: [chiaroscuro, soft-bokeh, volumetric-beam, wet-specular, soft-fog-veil, two-tone-glaze, broken-brushwork, organic-foam-texture, hard-cast-shadow, flat-color-planes, dark-ground-tooth, light-ground-tooth, clean-ground-tooth]
---

# Engine: `inkbone` (Rust CPU 2D Vector + Looks)

## Canvas & Depth-Interleaved Contract
- **Logical space (`--scale 2`):** `"9:16"` `canvas(540, 960, bg)` → `1080x1920`; `"16:9"` `canvas(960, 540, bg)` → `1920x1080`; `"1:1"` `canvas(540, 540, bg)` → `1080x1080`. Coordinates are pixels (`x` right, `y` down, angles clockwise degrees).
- **Render adapter:** `engines/inkbone/render.mjs` always passes `--quick` and fails if `canvas(w, h)` aspect ratio mismatches `--width/--height`. Scale layout coordinates to your chosen `w, h`.
- **Depth-plane order:** Paint back-to-front with `| draw("name", z=0)` (higher `z` or later statements lie on top). Emit optical halos, beams, and bokeh *before* foreground occluders; place substrate grain LAST ONLY.

## Core DSL Primitives (Inline Reference)
| Group | Symbols | Usage |
| --- | --- | --- |
| Shapes | `rect`, `circle`, `ellipse`, `poly`, `curve`, `path`, `group`, `strands` | `rect(x,y,w,h,round=0)`, `poly(pts,round=0)`, `curve(pts,closed=false)`, SVG `path("M...")`, `strands(in,out,...)` |
| Paint | `fill`, `stroke`, `brush`, `linear`, `radial`, `rgb`, `hsl`, `mix`, `fade` | `fill(p)`, `stroke(p,w=2)`, `brush(p,w=6,start=1,end=1)` tapered stroke; `linear(deg\|p0,p1,cols)`, `radial([c,r,]cols)` |
| Looks | `opacity`, `blur`, `glow`, `shadow`, `shade`, `inside`, `clip_to`, `grain`, `blend` | Always after paint; `blend(mode)` last (`normal multiply screen overlay add softlight`) |
| Place | `move`, `rot`, `scale`, `mirror`, `draw` | `rot(deg,at=(x,y))`, `scale(sx,sy,at=(x,y))`, `draw(name,z=0)` (required to appear) |
| Math/Lists | `sin cos tan atan2 rad sqrt abs floor round min max clamp lerp pi rand range len join polar along` | `sin/cos` take radians (`rad(deg)`); `rand(seed,lo,hi)` deterministic; `[expr for i in range(n) if cond]` |

## Capability Routing Index (`COOKBOOK.md`)
| Trait / Subject Need | Cookbook Heading |
| --- | --- |
| `soft-fog-veil`, sky, clouds, mist, rain, stars, mountain ridges | `## atmosphere-and-weather` |
| `chiaroscuro`, `soft-bokeh`, `volumetric-beam`, lamps, halos | `## luminous-lights-and-bokeh` |
| `wet-specular`, `organic-foam-texture`, wet roads, harbors, surf | `## wet-and-water-reflections` |
| `two-tone-glaze`, `broken-brushwork`, bark, wood, foliage dabs | `## glaze-and-brushwork` |
| `hard-cast-shadow`, `flat-color-planes`, sunlit walls, quays, roofs | `## sunlit-planes-and-shadows` |
| Figures, umbrellas, trees, pines, boats, vessels, moon, grounding | `## forms-figures-and-foliage` |
| `dark-`, `light-`, `clean-ground-tooth`, final paper grain | `## paper-and-substrate` |
