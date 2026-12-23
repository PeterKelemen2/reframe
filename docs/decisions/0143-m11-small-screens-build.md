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
- **A job card's menu is not a sheet**: it follows its card while the queue changes. Turning the
  phone with it open leaves it where it was.
- **The big dialogs take the whole screen** (`rf-dialog-full`): the file browser, the defaults, the
  season matrix, the bulk edit, the language picker and the crop check. A question stays a small
  dialog with a margin.

## Consequences

- A small desktop browser window, or one zoomed in, gets the phone layout too (0132 item 4).
- CI has one more job, which runs beside the others.

## Plan changes

- `06-web-app.md`: F-17 (the phone projects).
- `09-quality-and-release.md`: the end-to-end row of the test table.
