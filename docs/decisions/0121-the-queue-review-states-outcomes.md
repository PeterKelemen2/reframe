# 0121 — The queue review states outcomes, and the queue's end shows

- Status: accepted
- Date: 2026-11-26
- Steps: F-3, F-5, F-11, F-13

## Context

[0115](0115-matrix-cells-that-differ-from-the-shown-file.md) made *Add group to queue* ask
when files differ from the shown file, with **Check group** as the dialog's default. A design
review of the Workspace (2026-11-26, the season `Anime.Show.S01.BluRay.x264-GRP`, the preset
H.265 MKV 1080p) found:

- **Check group** opened the matrix, which had no way to queue: the user closed it and clicked
  *Add 12 episodes to queue* again, which asked the same question again.
- The dialog said what differs ("has no audio track eng DTS-HD MA 5.1 “English Dub”"), not
  what the output gets, and did not name the warning that all twelve files share (the lossless
  TrueHD 5.1 track made AAC stereo, a warning since
  [0118](0118-a-lossless-surround-track-made-stereo-is-a-warning.md)).
- A season queued a second time went through the crop detection and the question, and only then
  said "12 episodes not queued: already in the queue". The queue had added twelve failed jobs.
- After a queue, the primary still said *Add 12 episodes to queue*; nothing on the source rows
  said that the files were queued. `Ctrl+Enter` was only in the add's hover tooltip.
- The Tags tab said "An empty field writes no tag." and showed "Written: Reframe multi-track
  fixture (copied from the source)" for an empty Title. With *Passthru common metadata*
  (`-map_metadata 0`) FFmpeg writes the source's title (`testdata/README.md`, "Tags as the
  builder writes them"), so the sentence was wrong while passthru is on.

## Decision

1. **The matrix queues.** Its footer has the status bar's primary: *Add 12 episodes to queue*
   (the same label and count). It queues the group without the differ question (the user has
   just seen the differences); files with errors are still asked about. On a queue the matrix
   closes, the queued toast shows as from the status bar, and the focus goes to the status
   bar's add. While the crop is detected, the footer shows the progress and *Cancel*. The
   matrix's first focus is the first row's file button (or the row it was opened for), also
   when its rows are drawn after the dialog has opened.
2. **The question states outcomes.** Each differing file gets one sentence per difference, from
   the file's resolved job: "The output also gets eng AC-3 2.0 “Commentary” as AAC Stereo.",
   "The output has Japanese audio only, without eng DTS-HD MA 5.1 “English Dub”.", "The output
   has no audio track; E01 has …". The warnings that every queued file has are listed once
   under "On all 12 episodes:". **Queue all** (or *Queue the valid files, skip the others*) is
   the primary button and has the first focus; **Check group** is outlined; **Cancel** is a
   text button. When nothing can be queued, Check group has the first focus.
3. **Duplicates are found first.** A file whose job is in the queue already (a waiting, running
   or paused job writes its output) is not sent. When that is every file, a toast says so at
   once ("12 episodes not queued: already in the queue") without a question; for an edited group
   whose matrix is current, also without the crop detection. Otherwise the question says how
   many are left out, and the toast counts them with the jobs the queue refused. A job with the
   same output and other settings is named so ("a job in the queue writes the same output with
   other settings"). *Add only E01* and the add of a single file check the same way.
4. **The primary shows the queued state.** While every file the add would queue has a job in
   the queue with the settings the editor has (a detected crop aside), the add reads *12 queued
   · Open queue* (*1 queued · Open queue* for one file), outlined, and opens the Queue view. It
   comes from the queue's jobs, not from a flag of the last add: it holds after a reload, and a
   changed setting, a removed job or an ended job gives the add back. The button stays enabled
   rather than disabled: a disabled button cannot take or keep the focus, cannot be read by a
   screen reader user who just queued, and offers no next step, while the queue is the next
   step. The ink fill goes away with the action it marks. Its menu keeps *Add only E01* and
   *Add all open files*.
5. **Queued files are marked.** A source row whose file a waiting, running or paused job reads
   has a queue icon with the accessible text "In the queue".
6. **`Ctrl+Enter` is in the add's menu.** The menu lists the primary add first with `Ctrl+Enter`
   beside it (`aria-keyshortcuts` on the item). A single file with no other source open has no
   menu: its add keeps the tooltip and `aria-keyshortcuts`.
7. **The Tags tab says what an empty field does.** "An empty field writes no tag." shows only
   while passthru is off; while it is on, the note says "An empty field keeps the source's
   value; a tag set here replaces it."

## Consequences

- The client's duplicate check compares paths as written (a Windows path without case); the
  server's file keys stay the final check, and a job it refuses is still reported as before.
- The queued state of a member open alone counts the group's files by their sources, since the
  editor does not show the group's kept settings.
- The a11y gate's queue screen adds its failed job through the API: the app no longer sends a
  job that the queue would refuse.
- The track phrases in the question use the matrix's track formatter (`trackLabel`), so they
  follow it when it names languages by name.

## Plan changes

- `04-batch-mode.md` §Queueing a group.
- `06-web-app.md` F-13.
