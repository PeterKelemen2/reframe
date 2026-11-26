# 0117 — One place to add to the queue

- Status: accepted
- Date: 2026-11-26
- Steps: F-3, F-10, F-13

## Context

[0111](0111-the-season-is-the-primary-queue-action.md) made the season the status bar's primary
add and put *Only E01* beside it, with *Add all open files* in the same row. A design review of
the Workspace (2026-11-26, the season `Anime.Show.S01.BluRay.x264-GRP` open as a group) found:

- With E01 open, the status bar showed *Add all open files* (text), *Only E01* (outlined),
  *Add 12 episodes to queue* (ink) and *Start*: six actions with the issues and the queue
  link. While only the season is open, *Add all open files* and *Add 12 episodes to queue* add
  the same twelve jobs.
- The question asked before a member's own edits are dropped (0111, item 2) was a row inside
  the status bar, and the add's tooltip *Shortcut: Ctrl+Enter* stayed on screen over its
  buttons.
- The Audio and Subtitles tabs' *Add track* was an ink button, a second primary beside the
  status bar's. The Subtitles toolbar had five actions: *Add track*, *Reload from preset
  rules*, *Add external subtitle…*, *Defaults…* and *Select all*.

## Decision

1. **The add is a split button.** Its main part is the primary add of 0111 (*Add 12 episodes to
   queue*, `Ctrl+Enter`, the tooltip that names the shortcut). Its menu button (*More ways to
   add to the queue*) holds *Add only E01 to queue* (in a group) and *Add all open files*. *Add
   all open files* is in the menu only while other sources are open besides those the main
   part adds. A single file with no other source open has the plain *Add to queue* and no menu.
   *Start* stays a separate outlined button.
2. **The question is a popover anchored to the add.** It is an `alertdialog` that takes the
   focus to *Apply to group…*. *Cancel*, Escape or a click outside it cancels it, and the focus
   goes back to the add. Its buttons and what they do are as in 0111, item 2. The add's tooltip
   is turned off while it is open.
3. **One ink button per region.** *Add track* and *Add external subtitle…* are outlined
   secondary buttons. *Reload from preset rules* and *Defaults…* move into a *More* menu on
   the Audio and Subtitles tabs. In a group, *Reload from preset rules* is a disabled item that
   points to the note that says why.

## Consequences

- The status bar has one add control and *Start*. *Only E01* and *Add all open files* take one
  click more.
- *Reload from preset rules* loses its tooltip ("Replaces these tracks…, Undo brings them
  back"): a menu item has no tooltip. Undo still brings the tracks back.
- `shell.queue.only` and `shell.queue.onlyThis` are removed; the menu item uses the full name
  (`shell.queue.onlyLabel`).

## Plan changes

- `03-features.md` §App layout: the status bar sketch and its queue actions; §Audio: the
  buttons.
- `04-batch-mode.md` §Queueing a group: where *Only E01* is, and the question's popover.
- `06-web-app.md` §F-13: the queue actions' owners.
- 0111's status line points here for item 1's layout.
