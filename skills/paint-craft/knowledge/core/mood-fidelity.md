---
id: mood-fidelity
title: "Honor Prompt Lighting and Mood"
kind: guardrail
tier: core
domain: value-light
applies_when: "Every painting, especially daylight, overcast fog, dawn, or high-key prompts"
tags: [mood, lighting, daylight, high-key, anti-darkening]
overrides: []
conflicts_with: [caption-safe-zone]
---

## Rule
Match the ground luminance and atmosphere strictly to what the prompt requests. Never darken a daylight, pale-fog, overcast, or dawn prompt into a dark night scene unless `--mode reel` explicitly requests a dark caption middle third.

## Why
Defaulting every prompt to pitch-black nocturnal grounds destroys mood diversity and turns serene pale-slate or morning scenes into generic night plates.

## How to Apply
- Pick a Taste whose `ground_tone` and `lighting` match the prompt (`light` ground for pale fog or overcast daylight; `dark` ground for nocturnal chiaroscuro).
- Pair `light` grounds with light-key substrate texture and the `high-key` QA profile rather than forcing dark shadows across the whole frame.

## Visual Check
Does the overall brightness and time of day immediately match the user prompt at thumbnail size?
