# 0143 — M11: how the small-screen layout is built

- Status: accepted
- Date: 2026-12-22
- Steps: F-21, F-22, F-23

## Context

[0142](0142-phone-layout-choices.md) has the owner's choices for the phone layout. It leaves open how
it is built and tested. The lead of the M11 run made the choices below; each task adds its own section.

## Decision

1. **One place has the limits.** `usePhoneLayout` holds the media query (0142's numbers) and writes
   `data-layout="phone"` or `"desktop"` on `<html>`. Stylesheets use `:root[data-layout='phone']` and
   components the composable, so the two cannot disagree. CSS cannot put a media query in a
   variable, and without this each stylesheet would repeat the numbers. `rem` in a media query is the
   browser's font size, so the compact density does not move the limit.
2. **The shell is one window high (`100dvh`), and the page itself never scrolls.** The bar at the
   bottom is a row of the shell, not laid over it, so it covers no content and no focused control.
3. **The on-screen keyboard covers the page, it does not shrink it**: no `interactive-widget` in the
   viewport tag. That is the default of Chrome on Android and the only way of Safari on iOS, and the
   browser moves the visible part to the focused field. Shrinking would keep the bar and the status
   bar above the keyboard, and a tablet on its side could change to the phone layout while its user
   types.
4. **`viewport-fit=cover` with the safe areas as tokens** (`--rf-safe-*`), so that the bar's colour
   goes to the edge of the screen and its items stay clear of the home bar.
5. **A lost connection is a line over the bar's items**, with the whole text (*Connection lost,
   reconnecting…*). A dot on *More* would need its text in a tooltip.
6. **Appearance is in the More sheet itself**, not behind another tap. *Log out* keeps the app's word
   for it, *Sign out*.
7. **The queue view has one question dialog** (`QueueConfirm`), for *Cancel all* and for *Cancel* on a
   job. It was part of the queue controls.
8. **The browser tests have two more projects**, `phone` (Chromium, Pixel 7) and `phone-webkit`
   (iPhone 15). `E2E_PROJECTS` picks projects and starts only their servers; CI runs the two in a job
   of their own. `E2E_PHONE_FULL=1` gives `phone-webkit` the whole phone set.
9. **No sideways scroll is checked box by box**, not only on the page: a view that scrolls inside
   itself, or content cut off at the edge, leaves the page as wide as the screen. The boxes that may
   scroll are listed in `e2e/support/phone.ts`.
10. **Touch targets come from one token**, `--rf-touch-target`: 44 px on a touch screen, else 0. It is
    in px, because the compact density shrinks `rem`.

## Task C: the other views

- **Two more boxes scroll sideways**: the Settings section links, one row on a phone, and the job
  log, whose lines are FFmpeg's and would not align if wrapped.
- **A tapped preset scrolls its details into view** on a phone. The tree is above them there, and
  without it a tap seems to do nothing. The arrow keys do not scroll.
- **The login form is at the top** on a phone, not centred: the on-screen keyboard covers the lower
  half (item 3).

## Consequences

- A small desktop browser window, or one zoomed in, gets the phone layout too (0132 item 4).
- CI has one more job, which runs beside the others.

## Plan changes

- `06-web-app.md`: F-17 (the phone projects).
- `09-quality-and-release.md`: the end-to-end row of the test table.
