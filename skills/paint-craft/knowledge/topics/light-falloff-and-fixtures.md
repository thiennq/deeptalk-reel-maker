---
id: light-falloff-and-fixtures
title: "Emitter Halo Scale and Fixture Z-Order"
kind: technique
tier: topic
domain: value-light
applies_when: "Scenes with streetlamps, candles, boat lanterns, or crescent moons"
tags: [halo, falloff, z-order, fixture, lamp]
overrides: []
conflicts_with: []
---

## Rule
Scale optical halo radius proportionally to emitter size (`small candles/lanterns/moons: compact radius`; `tall streetlamps: wider radius`) and always draw dark lamp housings, arms, brackets, and caps AFTER emitting the light halo.

## Why
Oversized halos swallow nearby geometry (such as a boat bow), and additive halos drawn after dark lamp hardware bleach out the bracket holding the bulb.

## How to Apply
- Keep small practical glows tight so adjacent foreground silhouettes stay crisp.
- Emit the atmospheric halo and light cone first, then paint the opaque dark lamp cap, bracket, and pole arm cleanly over the halo's edge.

## Visual Check
Are lamp caps, brackets, and adjacent objects crisp and dark against the glow rather than bleached out?
