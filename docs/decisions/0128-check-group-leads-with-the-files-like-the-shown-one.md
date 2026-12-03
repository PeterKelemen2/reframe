# 0128 — Check group leads with the files like the shown one

- Status: accepted
- Date: 2026-11-29
- Steps: F-13

## Context

Check group's footer queues the group as the status bar does, without the question about the
files that differ from the shown file: the user has just looked at the matrix
(04 §Queueing a group, [0121](0121-the-queue-review-states-outcomes.md)). Its one button,
**Add 12 episodes to queue**, is the primary.

The fifth workspace critique opened Check group on the season with E05 (an extra commentary
track) and E09 (no English Stereo) marked as differing. One click on the footer queued all 12
at once: the two odd episodes went in as they are, the toast had no way back, and the safe
choice the queue dialog offers ([0127](0127-queue-only-the-files-like-the-shown-one.md)) was
not there. A matrix full of warning marks next to a primary that queues them all reads as
"these are fine".

## Decision

- When some files without errors differ from the shown file and some match, the footer has two
  buttons: **Queue 10 like E01** (primary) and **Queue all 11** (secondary, outlined). The
  first queues only the matching files; the differing ones stay for the user to set up. When
  every file matches, or none does, the footer keeps its one button.
- The toast of every add (status bar, queue dialog, Check group) has **Undo** beside *Start
  now* and *Open queue*. It removes the jobs of that add that still wait; a job that has
  started is left alone. Undo shows only while one of them waits.

## Consequences

- `queueGroup` takes `matching: true`: it leaves out the files that differ, without the
  question. Files with errors are still asked about.
- The counts on the footer come from the matrix shown; the toast reports what the queue really
  took after crop detection.
- An Undo after a Start removes only the jobs not yet taken by the runner.
