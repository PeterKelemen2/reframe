# 0119 — A season's crop before queueing, the episode as the title, a new file shown

- Status: accepted
- Date: 2026-11-26
- Steps: C-10, F-3, F-5, F-6, F-7

## Context

The Workspace critique of 2026-11-26 found three surprises for a person who encodes a season:

1. **The crop is not known before queueing.** [0103](0103-owner-decisions-before-v1.md) item 5:
   *Add group to queue* detects the crop of each file (`batch/detect-crops`), and "the matrix
   shown while editing does not detect". The crop store already detected the shown file of a
   group, but only for the preview overlay: the Summary's Picture pipeline said "Crop: not
   detected yet (Automatic)" and "Automatic crop: detection has not run yet, so no crop is
   applied", and the status bar had the note `dimensions.crop_not_detected`. The batch service
   kept its own detections; a file measured in the preview was measured again when its group
   was queued ("Detecting the crop: file 5 of 12").
2. **The page title is the raw file name** (`Anime.Show.S01E01.Pilot.BluRay.x264-GRP.mkv`), while
   the sources panel says "E01 Pilot" and the status bar "Anime Show · S01E01 · MKV".
3. **A newly opened file is not shown.** [0063](0063-m4-frontend-mvp.md) item 2: "The first new
   source is selected when none is active". After `letterbox.mkv` was open, *Open files…* with
   `multitrack.mkv` left the title at `letterbox.mkv`. 03 and 06 F-5 do not say which source is
   shown.

## Decision

1. **One crop detection cache in the core.** `MediaTaskContext.crops` keeps the detections by
   path, source fingerprint and sample count (256 at most, the oldest goes first).
   `preview.crop.detect_crop` answers from it, so the `cropdetect` task and a batch's detection
   measure a file once. A changed file has another fingerprint and is measured again. The batch
   service has no cache of its own.
2. **A group shows the shown file's crop.** In a group in automatic or conservative crop, the
   crop store gives the shown job the shown file's detected rectangle for `jobs/geometry` and
   the Summary (`shownJob`). The rectangle never goes into the template or the overrides: each
   file has its own, filled in when the group is queued. The Picture card says "T 22 · B 24 ·
   L 0 · R 0 (Automatic, measured in this file)" and "detecting…" while the detection runs. The
   server's `dimensions.crop_not_detected` note of the shown job is left out while the shown
   file has a detection (`validation.hideReported`).
3. **The group's other files are measured in the background,** one at a time after the shown
   file, through the same `preview/cropdetect` API (the server runs one `cropdetect` task at a
   time). A file shown later has its crop at once, and *Add group to queue* finds the
   detections in the core's cache. A file shown while the group is measured waits for at most
   the one detection that runs. Closing the group stops the loop after that detection. The
   matrix (*Check group*) does not show a crop column: that is a separate change.
4. **The title is the parsed episode.** When the shown file's parsed name (the draft's
   `naming.fields`, else the group row's) has a show name and an episode number, the workspace
   `h1` is "Anime Show · S01E01 · Pilot", and its `title` attribute is the file name. A film,
   or a name without an episode, keeps the file name.
5. **The first new source is shown.** `sources.open` selects the first source it opened, also
   when another one is active (supersedes 0063 item 2 on this point). `open(paths, { select:
   false })` still leaves the selection.

## Consequences

- Opening a season in automatic crop runs a `cropdetect` task per episode in the background.
  Each takes one FFmpeg run per sample frame.
- A group's Summary and preview agree with the jobs that are queued.
- Opening a file while a group is edited shows the new file; the group's state is kept for the
  page, as for any other selection.

## Plan changes

- `05-core.md` §C-10 (Crop detection).
- `06-web-app.md` F-5 and F-7.
