# paint-craft v3.0 — Runtime Index

Always load `CORE_RULES.md`. Pick **1 Aesthetic** + **0–1 Treatment** + **0–2 Topics** + **1 Engine**.

## Aesthetics (pick 1) → `taste/<ID>.md`
| ID | Lighting | Ground | QA | Mood / Aliases | Best for |
| --- | --- | --- | --- | --- | --- |
| amber-pre-dawn-horizon | pre-dawn | dark | balanced | hopeful, quiet, hung dong, binh minh | winding-paths, backlit-forests, coastal-sunrises |
| blue-hour-dusk | dusk | dark | balanced | calm, wistful, chang vang, chieu muon | porches, lakesides, quiet-streets |
| classical-oil-chiaroscuro | indoor-warm | dark | nocturnal | solemn, intimate, son dau, co dien | fruit-and-vessels, books-and-skulls, bread-and-wine |
| crisp-winter-daylight | daylight | light | high-key | clear, calm, mua dong, tuyet trang | snowy-fields, cabins, bare-trees |
| golden-hour-sunset | golden-hour | mid | balanced | warm, romantic, hoang hon, nang chieu | seasides, wheat-fields, rooftops |
| late-night-diner-bokeh | indoor-warm | dark | nocturnal | cozy, nostalgic, quan dem, am cung | cafes, wooden-tables, ceramic-cups |
| mediterranean-noon | daylight | light | high-key | joyful, bright, dia trung hai, nang vang | sunny-coasts, whitewashed-villages, terraces |
| moonlit-pine-ridge | night | dark | nocturnal | serene, quiet, trang bac, nui rung | mountain-ridges, pine-forests, alpine-lakes |
| pale-slate-sumi-e | overcast-daylight | light | high-key | serene, melancholic, thuy mac, suong mu | solitary-trees, autumn-branches, misty-lakes |
| quiet-modern-minimal | daylight | light | high-key | calm, clear, toi gian, hien dai | single-objects, architecture, abstract-landscapes |
| spring-pastel-morning | dawn | light | high-key | hopeful, tender, mua xuan, diu dang | blossoming-trees, spring-gardens, quiet-lakesides |
| stormy-indigo-lighthouse | stormy | dark | nocturnal | dramatic, resilient, bao bien, hai dang | lighthouses, stormy-coasts, lone-ships |
| ukiyo-e-woodblock | daylight | light | balanced | poised, poetic, khac go, tranh nhat | great-waves, mountains, bridges |
| verdant-summer-day | daylight | light | balanced | fresh, adventurous, dong que, xanh mat | rice-fields, meadows, country-roads |
| wet-streetlamp-night | night | dark | nocturnal | melancholic, lonely, dem mua, den duong | rainy-streets, solitary-walkers, train-platforms |

## Optional Treatments (pick 0–1) → `taste/<ID>.md`
| ID | Summary |
| --- | --- |
| broken-light-painterly | Composable hand-drawn surface treatment using broken bristled light dabs, two-tone glazes, and selective dry edges |

## Topic Knowledge (pick 0–2) → `knowledge/topics/<ID>.md`
| ID | When to Load |
| --- | --- |
| architectural-proportions | Scenes with streetlamps, human figures, buildings, or ceramic cups/vessels |
| asymmetric-composition | Scenes with roads, tracks, alleys, train platforms, riverbanks, or solitary figures |
| atmospheric-mist-depth | Scenes with fog, misty mountain ridges, distant shorelines, or coastal horizons |
| avoid-tangents | Scenes with several overlapping objects, or silhouettes near a horizon, ridge line, or frame edge |
| backlit-translucency | Thin leaves, petals, sails, or fabric with the sun or a lamp behind them |
| caption-safe-zone | Only in --mode reel or when painting backgrounds for centered white reel captions; never darken standalone --mode art |
| cloud-perspective | Open daytime or dusk skies with distinct separate clouds above a visible horizon |
| dappled-light | Sunlit scenes under trees, pergolas, or leafy shade falling on ground or walls |
| depth-plane-choreography | Multi-plane scenes with optical light, foreground occluders, window/table breaks, or 9:16 vertical composition |
| dominant-temperature-accent | Scenes with a single emotional focus or a palette mixing warm and cool colors |
| edge-hierarchy | Scenes with one hero in front of secondary background shapes or soft cast shadows |
| focus-and-bokeh-discipline | Scenes with city skylines, lit buildings, rainy windows, or night bokeh |
| light-falloff-and-fixtures | Scenes with streetlamps, candles, boat lanterns, or crescent moons |
| light-shadow-temperature | Scenes with one clear warm or cool light source and visible cast shadows |
| organic-foam-and-foliage | Scenes with ocean surf, crashing waves, clouds, or dense botanical foliage |
| planar-foreshortening | Scenes with open books, notebooks, trays, tables, or receding flat rectangles |
| repoussoir-framing | Open landscapes or water scenes with an empty near foreground |
| varied-intervals | Scenes repeating three or more similar elements such as trees, posts, windows, boats, or lamps |

## Engines & Key-Polarized Exemplars
| Engine | Docs | Exemplars (by `ground_tone`) |
| --- | --- | --- |
| `inkbone` | `engines/inkbone/ENGINE.md`, `guardrails.md`, `COOKBOOK.md` | dark: `engines/inkbone/exemplars/dark-key-nocturnal-street.ink` · light: `engines/inkbone/exemplars/light-key-morning-harbor.ink` |
| `p5-nocturne` | `engines/p5-nocturne/ENGINE.md`, `guardrails.md`, `COOKBOOK.md` | dark: `engines/p5-nocturne/exemplars/dark-key-interleaved.html` · light: `engines/p5-nocturne/exemplars/light-key-negative-space.html` |
