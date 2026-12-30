# 0159 — Smooth corners

- Status: accepted
- Date: 2026-12-30
- Steps: F-1, F-21, A-2, D-6

## Context
On the phone the user found the corners too small (Aura's 4, 6, 8 and 12 px), and asked for Apple's
continuous corners: the curve starts before a circle's would and gets tighter towards its middle.

CSS has `corner-shape` for it. A test page with a border, a shadow, a focus ring and clipped content,
on 2026-12-30:

| Engine | `corner-shape` |
|---|---|
| Chromium 161; on the test phone, WebView 159 | drawn |
| Firefox 162 | off. With `layout.css.corner-shape.enabled` it is accepted, and drawn round |
| WebKitGTK 2.54.6 | off. With the feature `CSSCornerShape` it is drawn as in Chromium |
| WebKitGTK 2.52.6 (Ubuntu 24.04, so the AppImage's) | off. With the feature it is accepted, and drawn round |

## Decision
1. **The radii are 5, 8, 11 and 14 px** (`sm`, `md`, `lg`, `xl`), set in PrimeVue's primitives, so
   its components and ours change together. The first try, 6, 10, 14 and 18 px, looked too round in
   the denser desktop layout. An item of the desktop's rail has `md`: `lg` is for cards, and on a box
   of 68 px it made a blob.
2. **Where `corner-shape` is supported, every box has `superellipse(1.7)` and its radius times
   1.53.** iOS starts its curve at 1.528665 times the radius. A circle's curve passes 0.414 r from
   the corner; with a radius of 1.53 r the superellipse passes at the same distance with an exponent
   of 3.26, which is `superellipse(log2 3.26)`. The keyword `squircle` (an exponent of 4) looks
   boxier.
3. **The Linux desktop app turns `CSSCornerShape` on, from WebKitGTK 2.54.** The functions for it are
   looked up when the app runs: a linked one that is missing would keep the app from starting.
4. **Elsewhere the corners are round**, with the same depth. No `clip-path` stands in: tried in
   Firefox, it cuts off the border at the corners, the shadow and the focus ring.
5. **Circles and pills stay round**: `corner-shape: round` beside their radius, and in `main.css` for
   PrimeVue's parts. `corners.test.ts` finds one that was forgotten.
6. **The app's own screens have the same radii with round corners**: Android's shapes have no smooth
   ones.

## Consequences
- Rows in a rounded list need a radius and the list a padding, or its corners cut their focus ring
  (the file browser, the language picker).
- An engine that turns `corner-shape` on by itself changes with no work of ours. The AppImage changes
  when it is built with WebKitGTK 2.54.

## Plan changes
`06-web-app.md` (F-1), `07-desktop-app.md` (D-6).
