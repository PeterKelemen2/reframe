# 0115 — Matrix cells that differ from the shown file

- Status: accepted
- Date: 2026-11-26
- Steps: F-13

## Context
The plan's resolution matrix marks each cell ✓ / ≈ / ✗ / – by how the rule matched in that
file ([04 §Resolution matrix](../plan/04-batch-mode.md#resolution-matrix)). With the audio and
subtitle defaults, a rule such as "every track" matches in every file, so every cell is ✓. In
the `anime-s01` fixture, E05's audio cell took an extra English commentary and E11's took no
English dub, and both cells were ✓. Only the File column's ⚠ (the near-match issue) told the
user, and the cell named only its first track's language. *Add group to queue* asked only
when a file had errors, so E11 was queued without its dub and without a question.

## Decision
- The frontend compares each audio and subtitle cell with the same cell of the file the
  editor shows (the group's representative unless another file is chosen). Tracks are paired
  first by language, codec, channels, role, format and title, then by language, codec,
  channels and role (the group's standard level). A track without a pair is a difference.
- A ✓ or ≈ cell with a difference gets the warning state: a leading warning icon, the warning
  colour, and the difference in words ("+ eng Commentary", "− eng English Dub"). Its label
  starts with "Differs from E01: …", and its row counts as a warning (Problems only, sorting).
  A ✗ or – cell already says that its track is absent and gets no second mark.
- Each cell shows a language mark before each track of another language than the one before.
- The column headers are plain: "Video", "Audio", "Subtitles" ("Audio 2" with more than one
  rule of a kind), with the rule beneath them.
- *Add group to queue* asks when files differ from the shown file, as it asks when files have
  errors: the dialog lists each file and each extra or missing track. Options: **Queue all**
  (or **Queue the valid files, skip the others** when files have errors) · **Check group** ·
  **Cancel**. **Open matrix** is renamed **Check group**, the name of the matrix everywhere
  else.

The server is not changed: the per-file resolution already holds each cell's streams and the
sources hold their tracks, and the shown file is known only to the editor.

## Consequences
- A group whose files all match the shown file queues as before, without a question.
- `reframe batch` prints the plan's marks only; its rows keep the near-match warning.
- The pairing is the frontend's and not the core's `track_key`: at the strict level a title
  difference is not a cell difference, and at the loose level a codec difference is one.

## Plan changes
- `04-batch-mode.md` §Resolution matrix and §Queueing a group.
- `06-web-app.md` F-13.
