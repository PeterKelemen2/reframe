# 0162 — The main views stay when another one opens

- Status: accepted
- Date: 2026-12-30
- Steps: F-22, F-4

## Context
On the phone (a Helio G88) the user found the change from one main view to another slow. Each view
was built anew at each visit, and its code was fetched at the first. In Chromium 161 at a phone's size
with the CPU slowed 6 times and a file open, from the tap to the first picture of the view, in ms:

| View | Before, first visit | Before, later | Now, first visit | Now, later |
|---|---|---|---|---|
| Workspace | – | 740 to 866 | – | 245 to 361 |
| Queue | 403 | 272 to 289 | 299 | 81 to 159 |
| Presets | 727 | 492 | 244 | 184 |
| Activity | 300 | 198 | 203 | 134 |
| Settings | 223 | 169 | 216 | 158 |

A profile has no single cause: the time goes into the elements of the view, and into styles and layout
for them. What is left for the workspace is styles and layout: the browser forgets those of an
element that leaves the document.

## Decision
1. **Workspace, Queue and Presets stay mounted** (`KeepAlive`) and come back as they were left, scrolled
   to the same place. **Settings and Activity do not**: Settings reads values as it opens that change
   without it, and both answer a tap soon as they are.
2. **A view that is left with a dialog, a menu, a popover or a tooltip open does not stay**
   (`useKeptViews`). PrimeVue puts these at the end of the page, where they would lie over the next
   view. The workspace does not stay either while it shows the first-run screen.
3. **What acts by itself asks whether its view is on screen** (`useInView`): the preview renders
   nothing, dropped files are not opened, and the status bar's height does not move the toasts.
   Presets reads the list again, and selects the job's preset or the one that is asked for.
4. **The code of all views is fetched 1.5 s after the start**, so a first visit does not wait for the
   network.
5. **Presets shows its heading, then the tree, then the details**, as Queue does.

## Consequences
- A component of these three views cannot use `onUnmounted` for "the user left": it is
  `onDeactivated`, or `useInView`.
- The app holds the elements of up to three views.

## Plan changes
`06-web-app.md` (F-22).
