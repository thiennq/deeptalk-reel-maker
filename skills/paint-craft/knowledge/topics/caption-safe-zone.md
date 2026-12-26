---
id: caption-safe-zone
title: "9:16 Middle-Third Caption Safe Zone (Reel Mode Only)"
kind: guardrail
tier: topic
domain: format-constraints
applies_when: "Only in --mode reel or when painting backgrounds for centered white reel captions; never darken standalone --mode art"
tags: [reel, safe-zone, captions, negative-space, vertical]
overrides: [mood-fidelity]
conflicts_with: []
---

## Rule
When rendering vertical `9:16` backgrounds for centered white captions (`--mode reel`), keep the middle third (`y = 680..1220` on `1080x1920`, logical `y = 340..610` on `540x960`) calm and dark enough to pass `midMeanL <= 80.0` and `brightPct <= 15.0%`.

## Why
Bright lamps, moons, or high-contrast foliage inside the middle third destroy white subtitle legibility without an artificial box.

## How to Apply
- Anchor primary silhouettes and practical lights in the lower third (`y > 610`) or upper third (`y < 340`).
- Fill the middle third with calm sky, dark mist, or subdued negative space; verify with `--mode reel`.

## Visual Check
Could crisp white uppercase text sit across the middle third and remain effortlessly legible?
