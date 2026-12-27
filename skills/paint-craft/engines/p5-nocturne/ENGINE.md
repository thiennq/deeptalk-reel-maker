---
id: p5-nocturne
name: "p5 Nocturne Hybrid 3-Layer Kit"
runtime: "Node.js + Headless Chrome"
language: "JavaScript (p5@2.3.3 WebGL + p5.brush@2.2.3)"
status: active
offline: true
deterministic: true
default_size: "1080x1920"
entrypoint: [node, engines/p5-nocturne/render.mjs]
supported_traits: [chiaroscuro, soft-bokeh, volumetric-beam, wet-specular, soft-fog-veil, two-tone-glaze, broken-brushwork, organic-foam-texture, hard-cast-shadow, flat-color-planes, dark-ground-tooth, light-ground-tooth, clean-ground-tooth]
---

# Engine: `p5-nocturne` (Hybrid WebGL + p5.brush)

## Canvas & Depth-Interleaved Contract
- **Logical space:** `MyPainting.renderScene({ format, seed, background }, (k) => { ... })` at `pixelDensity(2)`: `"9:16"` (default) `540x960` → `1080x1920`; `"16:9"` `960x540` → `1920x1080`; `"1:1"` `540x540` → `1080x1080`. A render whose `--format` differs from the scene fails.
- **Coordinates:** The template, cookbook, and exemplars use `540x960` numbers. For another format, place everything from `k.W` and `k.H`: a literal `y` above 540 is off the canvas, and a literal width of 540 stops short of the right edge at `16:9`.
- **Pinned local vendors:** `/vendor/p5.min.js` (`2.3.3`), `/vendor/p5.brush.js` (`2.2.3`), `/vendor/nocturne-kit.js` (zero network fetches).
- **Depth-plane order:** Paint back-to-front by physical plane — fire optical `ADD` lights (`bokehAdd`, `lightSource`, `glowAdd`) *before* foreground occluders (sills, heroes, lamp brackets). Keep `k.paperTooth(...)` LAST ONLY.

## 17 Base Math & Low-Level Primitives (Inline Reference)
| Group | Symbols | Usage |
| --- | --- | --- |
| Canvas & PRNG | `W, H, R(a,b), G(m,s), chance(p), mix(h1,h2,t), lerp(a,b,t), clamp(v,lo,hi)` | Deterministic `mulberry32` helpers (`W, H` follow the format) |
| Shapes & Paint | `wash(pts, hex, alpha, curv)`, `veil((u,v)=>[x,y], (u,v)=>alpha, hex)`, `radial(x,y,rx,ry,hex,(q)=>alpha)`, `soft(x,y,rx,ry,hex,a)`, `blob(x,y,rx,ry,n,irr,rot)`, `strip(path,w,taper)`, `stroke(path,w,hex,a,taper,curv)`, `dab(x,y,w,h,hex,a)`, `colorAt(stops,t)` | Pure p5 WebGL `BLEND` building blocks. `k` has only the symbols documented here and in the cookbook: no `push`, `translate`, or `rotate`; to tilt a form, rotate its points first. Here `u,v,q` run 0–1 and alpha 0–255. `dab` and `blob` are irregular marks centred on `x,y`; draw windows, doors, boxes, and hulls as `wash` polygons with `curv` 0 |

## Capability Routing Index (`COOKBOOK.md`)
| Trait / Subject Need | Cookbook Heading |
| --- | --- |
| `soft-fog-veil`, sky, clouds, rain, stars, ridges | `## atmosphere-and-weather` |
| `chiaroscuro`, `soft-bokeh`, `volumetric-beam`, lamps | `## luminous-lights-and-bokeh` |
| `wet-specular`, wet roads, rivers, puddles | `## wet-surface-reflections` |
| `two-tone-glaze`, `broken-brushwork`, bark, leaves | `## painterly-brushwork` |
| `organic-foam-texture`, ocean waves, surf | `## organic-water-and-foam` |
| `hard-cast-shadow`, `flat-color-planes`, clear sky, sunlit buildings, walls, doors, terraces | `## sunlit-planes` |
| Cups, towers, candles, open books, contact shadows | `## revolved-and-planar-forms` |
| Figures, umbrellas, trees, bushes, flowers, pines, crescent moon | `## silhouettes-and-foliage` |
| `dark-`, `light-`, `clean-ground-tooth`, final grain | `## paper-and-substrate` |
