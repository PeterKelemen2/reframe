# 0125 — The queue review lists the matrix's shared warnings

- Status: accepted
- Date: 2026-11-27
- Steps: F-13

## Context

[0120](0120-the-matrix-shows-what-differs.md) shows an issue once above the matrix when every
file has it, or all but a quarter of the files (at least two), and says which files lack it
("Not in E11."). [0121](0121-the-queue-review-states-outcomes.md) lists under "On all 12
episodes:" in the *Episodes differ from E01* question only the warnings that every queued file
has.

On the anime season with the default preset, the two records disagree: E11 has no dub, so the
DTS-HD MA dub made AAC stereo (a warning since
[0118](0118-a-lossless-surround-track-made-stereo-is-a-warning.md)) is on 11 of the 12 files.
The matrix shows it above its rows with "Not in E11."; the question left it out, so a user who
answered *Queue all* was not told that eleven outputs lose the lossless dub's surround.

## Decision

The question lists the warnings that the matrix shows above its rows, from the same function
(`sharedIssues`), among the files it would queue. A warning that some files lack says which
("Not in E11."), and the list's title is then "On most of the 12 episodes:" ("… files:" when the
group's files are not episodes). The core's severities do not change.

## Consequences

- The question and the matrix name the same warnings with the same words.
- A warning that more than a quarter of the files lack is still left out of the question: it is
  in those files' rows in the matrix.

## Plan changes

- `04-batch-mode.md` §Queueing a group.
- `06-web-app.md` §F-13.
