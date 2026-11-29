# 0127 — Queue only the files like the shown one

- Status: accepted
- Date: 2026-11-29
- Steps: F-13

## Context

When files of a group differ from the shown file (an extra or a missing track), *Add group to
queue* asks first: the dialog says what each differing file's output gets, and offers
**Queue all** · **Check group** · **Cancel** (04 §Queueing a group,
[0115](0115-matrix-cells-that-differ-from-the-shown-file.md),
[0121](0121-the-queue-review-states-outcomes.md)).

The fourth workspace critique walked the season: E05 has an extra commentary track, E09 lacks
English Stereo. The owner's usual answer is to queue the ten episodes that match and set up E05
and E09 on their own. The dialog had no way to do that: **Queue all** queues the two as they
are, and **Check group** leads into the matrix.

## Decision

The dialog offers a fourth option when some files differ and some match:
**Queue N like E01** (secondary, outlined). It queues the valid files whose tracks match the
shown file's and leaves the differing ones out. **Queue all** stays the primary.

## Consequences

- The differing files stay unqueued; the status bar's add still reads the group's count, so
  queueing the group again asks about them again.
- The option is absent when every valid file differs, or none does.
