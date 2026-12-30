# 0159 — Smooth corners

- Status: accepted
- Date: 2026-12-30
- Steps: F-1, F-21, A-2

## Context
On the phone the user found the corners too small (Aura's 4, 6, 8 and 12 px), and asked for Apple's
continuous corners: the curve starts before a circle's would and gets tighter towards its middle.

CSS has `corner-shape` for it. `CSS.supports('corner-shape', 'superellipse(1.7)')` on 2026-12-30:

| Engine | Supported |
|---|---|
| Chromium 161 (Playwright), so also WebView 159 on the test phone and WebView2 | yes |
| Firefox 162 | no |
| WebKit, WebKitGTK 2.54 (the desktop app on Linux) | not tested; treated as no |

## Decision
1. **The radii are 6, 10, 14 and 18 px** (`sm`, `md`, `lg`, `xl`), set in PrimeVue's primitives, so
   its components and ours change together.
2. **Where `corner-shape` is supported, every box has `superellipse(1.7)` and its radius times
   1.53.** iOS starts its curve at 1.528665 times the radius. A circle's curve passes 0.414 r from
   the corner; with a radius of 1.53 r the superellipse passes at the same distance with an exponent
   of 3.26, which is `superellipse(log2 3.26)`. The keyword `squircle` (an exponent of 4) looks
   boxier.
3. **Elsewhere the corners are round**, with the same depth. No mask and no SVG path stands in: they
   cut borders, shadows and focus rings.
4. **Circles and pills stay round**: `corner-shape: round` beside their radius, and in `main.css` for
   PrimeVue's parts. `corners.test.ts` finds one that was forgotten.
5. **The app's own screens have the same radii with round corners**: Android's shapes have no smooth
   ones.

## Consequences
- Rows in a rounded list need a radius and the list a padding, or its corners cut their focus ring
  (the file browser, the language picker).
- An engine that gets `corner-shape` later changes by itself.

## Plan changes
`06-web-app.md` (F-1).
