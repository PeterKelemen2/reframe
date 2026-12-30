# 0161 — The tint of a tap does not wait for the page

- Status: accepted
- Date: 2026-12-30
- Steps: F-23, F-13

## Context
A pressed control on a touch screen had a tint in CSS, `:active` with a transition. On the phone the
user found it abrupt, late and too long. Measured in Chromium 161 with a touch of 70 ms and the CPU
slowed 5 times, in ms after the touch:

| | Starts | Full | Starts to fade | Gone |
|---|---|---|---|---|
| `:active`, the bar's *Queue* | 113 | 113 | 380 | 528 |
| `:active`, *Settings* in the *More* sheet | 141 | 141 | 595 | not before the sheet |
| The tint of this record, *Queue* | 23 | 107 | 240 | 407 |

The browser sets `:active` for a touch only when it knows that it is a tap, so after a short one. It
takes it away when the page has time, and the page is then drawing what the tap opened.

## Decision
1. **A script starts the tint at `pointerdown`** (`installPressTint`), for touch and pen. The mouse
   keeps its hover styles.
2. **The whole tint is one animation of `opacity`, planned at the touch**: 90 ms in, 250 ms out,
   420 ms in all. The browser runs it apart from the page's own work, so it ends on time while
   the page is busy. Only a finger that stays down for 170 ms holds it.
3. **It is drawn by an element put into the control for that time**, as PrimeVue's ripple does. It has
   the control's shape, scrolls and disappears with it, and lies outside its layout. An element over
   the page would stay behind when the view changes. A link over two lines has no box for it: its
   background is animated instead.
4. **A finger that scrolls takes the tint back** from where it is, which is hardly visible.
5. **Where the user wants less motion** the tint does not fade: it is there while the finger is.

## Consequences
- After a longer press the fade starts when the page has time, as before: it cannot be planned.
- A control with `position: static` is `relative` while it is tinted. A child of it that is placed
  against an outer box would move for that time. The handle of a switch is one, so its slider is
  left out; in the views and the file browser there is no other that can be seen.

## Plan changes
`06-web-app.md` (F-23).
