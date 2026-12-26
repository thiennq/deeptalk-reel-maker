# Core Painting Rules (Always Apply)

## 1. Grounded Objects and Anchored Attachments (`grounded-objects`)
Every resting object must sit on an explicit contact shadow; every hanging wire, branch, leaf, or umbrella must attach cleanly to a visible structural anchor with zero floating gaps or collisions.
- Paint a dark, tight contact shadow directly under boats, cups, books, benches, and standing figures before drawing the object body.
- Anchor overhead cables strictly between explicit pole coordinates, connect leaves via stems to branches, and clear umbrella canopies cleanly above heads.
- **Check:** Does every grounded object look physically weighted to its surface with zero floating or detached parts?

## 2. Substantial Hero Scale and Clean Silhouette (`hero-scale-and-silhouette`)
Primary focal subjects (vessels, boats, figures, benches, trees, lighthouses, books) must occupy substantial visual weight — typically `25–35%` of frame width (or dominate a clear compositional third) — with an unmistakable silhouette.
- Size hero subjects boldly and give them clear internal value modeling (lit side, shadow side, crisp rim).
- Place clean negative space around the primary silhouette so secondary details never clutter its outline.
- Keep zero text, letters, signatures, or watermarks in the frame.
- **Check:** Is the primary subject immediately legible within one second at small thumbnail scale?

## 3. Physical Light-on-Surface Causality (`light-on-surface`)
Every visible light source must visibly illuminate nearby surfaces (tables, benches, wet roads, water, walls, foliage, and hero silhouettes) from a single consistent light direction.
- Paint a directional light pool or bounce reflection on the surface directly beneath or facing each emitter.
- Lock highlight faces (`lightSide`) and rim accents on every nearby 3D object to face the primary emitter's position.
- **Check:** Do nearby surfaces and hero edges visibly brighten on the side facing the light source?

## 4. Honor Prompt Lighting and Mood (`mood-fidelity`)
Match the ground luminance and atmosphere strictly to what the prompt requests. Never darken a daylight, pale-fog, overcast, or dawn prompt into a dark night scene unless `--mode reel` explicitly requests a dark caption middle third.
- Pick a Taste whose `ground_tone` and `lighting` match the prompt (`light` ground for pale fog or overcast daylight; `dark` ground for nocturnal chiaroscuro).
- Pair `light` grounds with light-key substrate texture and the `high-key` QA profile rather than forcing dark shadows across the whole frame.
- **Check:** Does the overall brightness and time of day immediately match the user prompt at thumbnail size?

## 5. Relative 4-Step Value Hierarchy (`value-hierarchy`)
Every painting must span four distinct tonal tiers scaled to the Taste's `value_key` (`low-key`, `mid-key`, or `high-key`), maintaining at least `ΔL >= 20` between any foreground silhouette and the atmosphere directly behind it.
1. **Deep Anchor:** Darkest silhouettes, shadows, branches, or contact anchors.
2. **Mid Atmosphere:** Sky, mist, distant planes, water base (`ΔL >= 20` separation behind silhouettes).
3. **Lit Midtone:** Illuminated wood, foliage, clouds, horizon bounce, or ceramic mid-body.
4. **Luminous Peak:** Practical emitters, sky glow, specular rims, or brightest mist highlights.
- **Check:** Can you squint at the contact sheet and clearly separate four value steps without silhouettes fusing into the background?
