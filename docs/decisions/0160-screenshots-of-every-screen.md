# 0160 — Screenshots of every screen

- Status: accepted
- Date: 2026-12-30
- Steps: Q-14

## Context
The owner wants a picture of every part of the web UI: to compare before and after a change, and to
look at the components on a real page without clicking through the app. Another project of the owner
has such a suite, and this one starts from its choices: pictures outside git, the browser in
Playwright's container, a page that shows every picture.

The accessibility gate already opens 71 screens and 6 of the FFmpeg builds (`frontend/e2e/a11y/screens/`).
A throwaway spec on 2026-12-30 photographed the 71 in light and dark, at desktop and phone size, with two
workers on the laptop:

| Question | Result |
|---|---|
| Time and size | 264 pictures, 3.7 min, 21 MB |
| Two runs in the container, compared byte by byte | 253 of 264 the same |
| The other 11 | 4: the server's time in Settings → Encoders. 4: a panel scrolled 8 or 9 px further. 3: single pixels, at most 35 of 255 apart, within Playwright's threshold of 0.2 |
| The laptop's own Chromium against the container's | 250 of 264 differ |
| Errors and warnings in the browser's console | none in Chromium, at both sizes |
| Long pages | The app scrolls inside its panels, so Playwright's `fullPage` shows no more. A higher window does |
| The component sandbox (`/sandbox`) from Vite's dev server | opens at 1280 and 412 px without a message in the console |
| `expect(buffer).toMatchSnapshot(name)` in Playwright 1.66.1 | compares a picture that the test took itself, and attaches expected, actual and diff |

## Decision
1. **The gate's screens are the catalogue.** A new screen gets its accessibility check and its picture
   from one entry. States that only a picture needs are in a list beside it.
2. **No picture is in git.** They are 21 MB or more, and a change of a colour replaces all of them. The
   pictures to compare with stay on the computer that took them.
3. **The browser runs in Playwright's container, the tests and servers outside it** (`run-server` and
   `PW_TEST_CONNECT_WS_ENDPOINT`). Fonts are then the same on each computer, and the container needs no
   Python and no FFmpeg.
4. **A run never replaces the pictures it compares with.** It writes new ones beside them, and a second
   command keeps them. So a look at the app costs nothing.
5. **CI takes no pictures.** It has nothing to compare with. The gate opens every screen there already,
   and from this step it also fails on an error in the console.
6. **The result is a page** with every picture, which a person opens from the disk, and a list of the
   changed files in the terminal, which an agent reads.

## Consequences
- A change of the look is found only when somebody runs the script. `CLAUDE.md` says when.
- Whoever forgot to take the pictures before a change takes them from a checkout of the older commit.
- The gate's screens show states made for checks. Some look poor (three messages over the queue), so the
  suite replaces those.
- The Android app's own screens, and what only the desktop shell shows, have no picture.

## Found while building it
- 13 of 264 pictures differed between two runs because the page was still loading. The suite waits until no
  request and no task of the server is under way.
- Playwright's threshold of 0.2 called a button that turned from navy to blue nearly the same. With 0.05 it is
  a change, and the edges of the table above still pass.
- A tapped button stayed drawn as hovered behind the dialog it opened, in some runs. The pointer is moved until
  nothing is hovered.
- Firefox writes a hint of its own to the console on the group's table. `Screen.console` names it.

## Plan changes
`09-quality-and-release.md` (Q-14, the table of Q-2), `08-roadmap.md` (M13).
