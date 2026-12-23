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

## Task A: the queue's cards

- **The table changes to cards when its box is narrower than 960 px.** Measured in Chromium, the
  table needs 1110 to 1200 px (comfortable) or 940 to 1010 px (compact) to show every column, and
  1330 px with an unavailable encoder. A window of 1100 px gives it 988 px, so it already scrolled
  sideways in its box there. The desktop layout must not change, so the limit is below that and not
  at the measured need. It is one number for both densities: a job's state or a progress value never
  moves it.
- **One of the two is mounted.** What the buttons do, their words, the question and the focus rules
  are in composables above both (`useJobActions`, `useJobText`, `useJobFocus`), so a swap keeps the
  focus, an edit under way and an open question. A button that a card has in its menu maps to *⋯*,
  and *⋯* maps to *Edit*.
- **After a choice in the *⋯* menu the focus goes to the job's *⋯* button**, also after a move.
  After *Remove* it goes to the next job's *⋯*: a second Enter opens a menu and removes nothing.
- **An open menu keeps its entries.** When the job's state changes, an entry that no longer fits is
  disabled and none is added, so *Remove* never comes under a finger that aims at *Edit*.
- **The question for one job closes when the job ends or leaves**, also when another client did it.
- **On a card, the whole output name and what *edited in place* means are text.** The source's path
  and the output's folder are still tooltips: they get F-23's way to open one with a tap.

## Task B: the Workspace

1. **The parts are one DOM tree for both layouts.** On a phone they lie on each other, and the two
   that do not show are `inert` with `visibility: hidden`. Not `display: none`: a box without a
   layout can lose its scroll position and gives 0 px to what measures it.
2. **Each new target of the editor shows *Edit*, a closed one *Sources*.** So a file, several files
   (the first), a season folder (its group) and *Edit* on a queue job all go to *Edit*. The banner of
   a group is part of *Edit*. Without an open file, *Edit* and *Preview* are disabled.
3. **A window that becomes narrow shows the part with the field that is typed in**, else the last
   part.
4. **Scroll positions are kept by content, not by pixels** (`useKeptScroll`): the element at the top
   edge stays there at another width, and also after a desktop layout where nothing scrolls. The
   browsers keep pixels, and set them to 0 there.
5. **A hidden preview asks for no frame.** One that was shown keeps its frame, and a render on its
   way, until an edit changes the picture.
6. **The header** is the switch with undo and redo, the title with the file's length, and the range
   with the preset; from 40rem one row. The range's own length is only in its popover and its name
   for screen readers. *Modified* takes the place of the preset's *⋯* menu, whose actions it has too.
7. **The status bar** is one row: the issues as icons with numbers, *Add* and *Start*. The output path
   is left to the Output card, the queue's line to the bar below (it shows from 40rem).
8. **A source's actions are in a *⋯* menu, *Remove* too**, on a phone and wherever there is no hover:
   the desktop has them behind a right click and a button that shows on hover.

## Task C: the other views

- **Two more boxes scroll sideways**: the Settings section links, one row on a phone, and the job
  log, whose lines are FFmpeg's and would not align if wrapped.
- **A tapped preset scrolls its details into view** on a phone. The tree is above them there, and
  without it a tap seems to do nothing. The arrow keys do not scroll.
- **The login form is at the top** on a phone, not centred: the on-screen keyboard covers the lower
  half (item 3).

## Task D: the overlays

- **On a phone a popover and a menu are a sheet** at the bottom of the screen. PrimeVue places them
  once, beside their button, and on a touch screen it keeps them there when the phone is turned,
  which can leave them off the screen. A style sheet cannot move a place that was written into the
  element, only replace it.
- **The preset search and the season matrix's popovers are at the top** (`rf-sheet-top`): the
  on-screen keyboard covers the bottom. The range is not: its sheet would cover its own button,
  which closes it.
- **A job card's menu is a sheet too.** On a tablet, which has cards but no sheets, it stays beside
  its button while the queue changes, and a turn closes it, as a resize does with a mouse.
- **The big dialogs take the whole screen** (`rf-dialog-full`): the file browser, the defaults, the
  season matrix, the bulk edit, the language picker and the crop check. A question stays a small
  dialog with a margin.

## Task E: the editor's tabs

- **The FFmpeg command ends the video options** on a phone, instead of staying at the bottom, where
  it left about one row for them on a phone on its side. The one component is teleported there, so
  a turn of the window keeps whether it is open.
- **Track, output and chapter tables are restacked** with `display: block` or grid. In Chromium's
  accessibility tree they are still table, row, header and cell; Safari was not checked. Every field
  in them has its own name.

## Task F: touch on the picture

- **Which drags are whose.** A crop handle takes a drag in every direction. The split and the
  programme strip's time (the ruler and the frames) take a sideways drag only, up and down scrolls the
  preview. A frame at 100 % or 200 % pans in its box; there the split has a grip on its line, 44 px
  wide. The lanes take no drag. Two fingers zoom the page everywhere.
- **Each crop handle has a target of 44 px beside the handle's own box**, on a touch screen only. The
  four stand around one cross, clamped to the picture: where the crop lines are too close or at the
  edge, targets and handles move apart instead of lying on each other. A finger moves the edge by as
  much as it moves itself, because it can be 44 px from the line.
- **A picture less than 132 px wide** (a portrait video on a phone on its side) has no room for the
  four targets beside each other. 100 % has.
- **The magnified view stays near the finger, never under it**: above it, else beside or below it. It
  is laid over the page there, because the picture's box is smaller than both.
- **A finger does not use the split's range input**: iOS Safari moves one only by its thumb, which is
  not visible here. It stays for the keyboard, screen readers and the mouse.
- **A second finger does nothing during a drag. A `pointercancel` or a turn ends the drag** and
  keeps the last crop, as one undo step.
- **A tooltip opens with a tap through one directive** that wraps PrimeVue's (`base/tooltip.ts`), so
  that it looks the same and a template does not change. It also keeps a tooltip that a tap opened
  while its component renders again, which PrimeVue closes. Not chosen: an ⓘ button beside each text,
  which would change the desktop, and a listener for the whole page, which would change every place at
  once.
- **The large preview covers the whole screen on a phone.**

## Task G: the rest of touch

- **The 44 px targets and the 16 px field text are general rules** in `styles/main.css` under
  `pointer: coarse`. The font size needs `!important`: PrimeVue adds its styles after ours. What is
  smaller on purpose is listed in `e2e/phone/targets.spec.ts`.
- **What only a pointer saw is shown on a touch screen only**, as text or behind an ⓘ button, so that
  the desktop does not change. `setup.ts` registers our `v-tooltip` in place of PrimeVue's.
- **A slider's handle takes a sideways drag only** (`base/sliderTouch.ts`, a patch of PrimeVue's
  Slider): up and down scrolls and two fingers zoom, as on the split and the strip. The value moves by
  as much as the finger, because the finger can be 22 px beside the handle, and a tap on the handle
  changes nothing. The direction is decided after 8 px: a finger that taps moves a little.
- **A slider's touch that the browser takes puts the value back**, unlike a crop edge: the finger may
  have been about to scroll, and the value changes the encode.

## Task H: the proof in the browser

- **The gate keeps one list of screens.** The ones that only the phone layout has are marked
  `layout: 'phone'`, and the desktop projects skip them.
- **The widths are a check of their own** (`phone/widths.spec.ts`): it opens each screen of the gate
  once and resizes it, instead of four runs of the gate. `E2E_SHARD` splits it as it splits the gate.
- **A source's *⋯* menu has no focus walk.** Tab closes it, so a walk would have to leave it and come
  back, to a state that no user reaches. The screen checks that it opens with an item marked.
- **The phone-size projects run in two parts in CI.** On this machine they take about 18 min.
- **PrimeVue's `Select` gets its keys on Android from the app** (`components/base/selectKeys.ts`).
  PrimeVue cancels every key there but Enter and Backspace, so with a keyboard on an Android phone
  Tab could not leave a drop-down list (WCAG 2.1.2). PrimeVue 4 has no release after 4.5.5, and
  version 5 has another licence. Keys without a code, from the on-screen keyboard, are left to
  PrimeVue.

## Review R1

- **Android's *Back* closes the topmost overlay** (`components/base/backButton.ts`), only on a touch
  screen. It uses Chrome's `CloseWatcher`, not entries in the history, which would race with the
  router. There is one watcher at a time, made again for the overlay below: Chrome closes several
  that were made without a tap in between as one. Without `CloseWatcher` (Safari, Firefox) *Back*
  does what it did.
- **It clicks the X of a dialog or a drawer**, and sends an Escape only to a popover, a menu or a
  list, stopped at its edge. PrimeVue's dialogs and drawers all listen on the document and do not
  look which one is on top, so one Escape would close them all.
- **The Escape key closes a watcher too**, after the page got the key. The watcher then does
  nothing, else one key would close two layers. The tests use this: an Escape that the page is not
  shown as a key is what *Back* does.
- **The browser asks before the page goes** while the editor has edits that neither the queue nor a
  group has (`composables/useUnsavedEdits.ts`), only on a touch screen. For a group, *Add to queue*
  counts when every file went in. Safari on iOS has no such question.
- **No pull-to-refresh**: `overscroll-behavior: none` on the page.

## Consequences

- A small desktop browser window, or one zoomed in, gets the phone layout too (0132 item 4).
- CI has one more job, which runs beside the others.

## Plan changes

- `06-web-app.md`: F-17 (the phone projects).
- `09-quality-and-release.md`: the end-to-end row of the test table.
