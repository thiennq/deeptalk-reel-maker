---
id: focus-and-bokeh-discipline
title: "In-Focus Architecture vs Out-of-Focus Bokeh"
kind: guardrail
tier: topic
domain: edge-and-focus
applies_when: "Scenes with city skylines, lit buildings, rainy windows, or night bokeh"
tags: [bokeh, depth-of-field, focus, windows, architecture]
overrides: []
conflicts_with: []
---

## Rule
Reserve soft circular bokeh orbs strictly for out-of-focus background lights (such as distant city lights viewed through rainy glass or far street traffic). Never scatter bokeh discs onto in-focus buildings or mid-ground architecture.

## Why
Placing fuzzy bokeh circles on sharp architectural walls breaks optical depth-of-field and makes buildings read like floating polka dots.

## How to Apply
- Render windows on in-focus buildings as crisp rectangular or slit shapes with tight localized glows.
- Keep circular bokeh orbs strictly behind the focal plane (e.g., behind rainy glass, window mullions, and foreground silhouettes).

## Visual Check
Do all bokeh discs live strictly in out-of-focus background planes while in-focus buildings keep crisp window geometry?
