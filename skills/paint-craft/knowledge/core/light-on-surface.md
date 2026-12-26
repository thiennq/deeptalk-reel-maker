---
id: light-on-surface
title: "Physical Light-on-Surface Causality"
kind: principle
tier: core
domain: value-light
applies_when: "Every scene containing a practical emitter, moon, sun, or window glow"
tags: [lighting, bounce-light, specular, shading]
overrides: []
conflicts_with: []
---

## Rule
Every visible light source must visibly illuminate nearby surfaces (tables, benches, wet roads, water, walls, foliage, and hero silhouettes) from a single consistent light direction.

## Why
Dropping a bright lamp dot over a pitch-black bench or unlit cup looks pasted-on and breaks atmospheric believability.

## How to Apply
- Paint a directional light pool or bounce reflection on the surface directly beneath or facing each emitter.
- Lock highlight faces (`lightSide`) and rim accents on every nearby 3D object to face the primary emitter's position.

## Visual Check
Do nearby surfaces and hero edges visibly brighten on the side facing the light source?
