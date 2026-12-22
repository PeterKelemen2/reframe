# 0142 — The phone layout: owner's choices before M11

- Status: accepted
- Date: 2026-12-22
- Steps: F-21, F-22, F-23

## Context

[0132](0132-small-screens-in-m11.md) plans M11 but leaves the layout open. The current build was
looked at in Chromium at 412×839:

- In the Workspace the header, the sources and two rows of tabs take the top 400 px, and the status
  bar about 120 px more. The preview is below the editor.
- The queue shows only the state and the name of a job. The queue page is 446 px wide, and the toast
  runs off the right edge.
- The rail has seven items, and *Log out* with password sign-in. In a bar at the bottom of a 360 px
  screen, seven items get about 51 px each: too narrow for their labels.
- A waiting job can have eight actions. At 44 px each they are wider than a card.
- *Cancel* on a job does not ask, and a cancelled encode starts again from the beginning. On a phone
  it is next to *Pause*.

The owner answered the open questions one by one (2026-12-22).

## Decision

1. **The bottom bar has three items**: *Workspace*, *Queue*, *More*. *More* opens a sheet with
   *Presets*, *Activity*, *Settings*, *Help*, *Appearance* and, with password sign-in, *Log out*.
2. **The Workspace shows one part at a time**: a switch *Sources* / *Edit* / *Preview* at the top,
   each part with the full height. Not chosen: the sources in a sheet with a folded preview bar, and
   one long page as now.
3. **A queue card has its main actions as buttons**: *Start*, *Pause*, *Resume*, *Cancel* or
   *Retry*, whichever the state allows, and *Log*. *Move up*, *Move down*, *Edit*, *Duplicate* and
   *Remove* are in a *⋯* menu.
4. **Cancel asks first for a running or paused job, on the desktop too.** A waiting job is
   cancelled at once. *Remove* stays as it is. This is M11's only change of behaviour on the
   desktop.
5. **Help covers the whole screen on a phone**, the bottom bar too, in both orientations, with an X
   in the top right corner to close it.
6. **Real phones**: the owner checks Chrome on an Android phone. There is no iPhone, so Safari on a
   real iPhone goes to "Not verified" in `docs/status.md`, and F-23 stays partial.
7. **The merge into `main` waits for the owner's phone test.** The run that builds M11 does not
   merge, push, change the version or release.
8. **Browser tests**: in CI a phone-size Chromium project runs flow 3, the accessibility gate and
   the new tests, and a phone-size WebKit project runs only flow 3 and the touch tests. The full
   phone set runs once in WebKit on the owner's machine before the milestone ends.
9. **User docs**: the phone layout is not described in `docs/user/`, because the app works by the
   same principle there. Only what M11 makes wrong changes: the line on phones in `known-limits.md`
   and *Cancel* "without asking" in `queue.md`.
10. **The run**: at most three agents at once, Opus or Sonnet by the difficulty of the task, all at
    effort `high`.

The phone version keeps the desktop's style: the same tokens, fonts, icons, language colours, words,
themes and densities. The desktop layout does not change.

Defaults that the owner was not asked about one by one; the lead of M11 may change them and record
why:

- The phone layout applies below 48rem wide, and to a phone on its side (below 60rem wide and below
  30rem high). A tablet at 820 px keeps the rail. The queue changes to cards when its table does not
  fit its container.
- The Workspace shows *Sources* without an open file, and *Edit* after a file is opened or chosen.
  *Preview* follows the tab open in *Edit*, and has the programme strip.
- The editor tabs are one row that scrolls sideways.
- *More* is marked as current while one of its views is open, and a lost connection is visible
  without opening it.
- The 44×44 px targets depend on a touch screen (`pointer: coarse`), not on the width.
- What only a tooltip says becomes visible text or opens with a tap; a long press is never the only
  way.

## Consequences

- On a phone, *Presets*, *Activity* and *Settings* take one more tap than on the desktop.
- The picture and the settings that change it are not visible together on a phone.
- Safari's engine is checked only in simulation, and each change in CI only by the main flow and the
  touch tests.
- [0132](0132-small-screens-in-m11.md) wanted real iOS Safari checked before 0.12.0. Without an
  iPhone, 0.12.0 goes out without that check, and its release notes say so.

## Plan changes

`06-web-app.md` (F-21, F-22, F-23), `03-features.md` (Queue), `08-roadmap.md` (M11).
`docs/status.md` points M11 to this record.
