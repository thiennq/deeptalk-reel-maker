---
id: atmospheric-mist-depth
title: "Translucent Horizon Mist and Layered Depth"
kind: technique
tier: topic
domain: atmosphere-depth
applies_when: "Scenes with fog, misty mountain ridges, distant shorelines, or coastal horizons"
tags: [mist, fog, aerial-perspective, ridges, horizon]
overrides: []
conflicts_with: []
---

## Rule
Keep horizon mist translucent so distant shorelines, treelines, and mountain ridges remain softly readable through the fog instead of turning into an opaque gray band; build 3–4 receding planes separated by thin veils rather than tracing rigid uniform rim lines.

## Why
Opaque gray strips cut the canvas in half, and uniform bright ridge outlines look like flat vector stickers.

## How to Apply
- Step contrast and saturation down with distance (aerial perspective), separating each ridge band with low-alpha mist veils.
- Mix every plane toward the actual horizon haze color (blue, grey, or warm at dusk): about `10–25%` for the nearest background plane, rising to `70–80%` for the farthest; similar darkness on every plane reads as stacked cutouts.
- Apply broken, selective highlights only on light-facing slopes rather than outlining entire ridge profiles.

## Visual Check
Can distant silhouettes breathe softly through translucent fog without any hard opaque fog wall or uniform sticker rim?
