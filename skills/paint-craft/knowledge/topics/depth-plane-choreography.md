---
id: depth-plane-choreography
title: "Back-to-Front Depth-Plane Choreography"
kind: principle
tier: topic
domain: composition
applies_when: "Multi-plane scenes with optical light, foreground occluders, window/table breaks, or 9:16 vertical composition"
tags: [depth-planes, z-order, occlusion, light-interleaving, vertical-pacing]
overrides: []
conflicts_with: []
---

## Rule
Paint strictly back-to-front by physical depth plane — emitting optical light at its true spatial plane *before* drawing foreground occluders — rather than dumping all additive light at the end of the painting.

## Why
Dumping all optical glows at the very end bleaches foreground sills, silhouettes, and dark fixtures, flattening depth into a glowing sticker overlay.

## How to Apply
- Order passes by plane: far sky + distant lights → glass/rain/sill seam → midground surface + light pool → foreground hero shadow + body → foreground specular accents + bridging elements (steam, mist) → final paper substrate.
- Seal transitions between stacked background and foreground planes with an explicit architectural seam (window sill, shoreline, horizon mist) and bridge vertical thirds with subtle vertical flow so `9:16` never snaps in half.
- Lock shading direction on every 3D object to the primary light source's actual coordinates.

## Visual Check
Does every foreground silhouette cleanly occlude background lights, and do all lit faces point toward the same light source?
