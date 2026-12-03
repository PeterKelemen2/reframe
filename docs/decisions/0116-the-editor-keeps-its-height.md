# 0116 — The editor keeps its height: a compact docked strip, a folded source table

- Status: accepted; the lane size of item 1 and the `toolbar` model of item 2 are superseded by
  [0123](../decisions/0123-one-frame-picker-and-a-readable-strip.md)
- Date: 2026-11-26
- Steps: F-3, F-6, F-10, F-11, F-13

## Context

The design critique of the Workspace after the Spotting List build
(`.impeccable/critique/2026-11-26T16-51-17Z__frontend-src-views-workspaceview-vue.md`, P2 and
minor observations) measured the real app:

- On Audio, Subtitles, Chapters and Tags the preview is collapsed
  ([0112](0112-editor-room-at-1440-px.md)), and the programme strip sits at the top of the editor
  column ([0113](0113-the-spotting-list-visual-world.md)). It was about 310 px high: 24 px lanes,
  a frames row, a playhead row and a legend row. Below it the audio source table took another
  200 px. At 1440×900 the first output track started at y≈800; at 1280×800 only "Select all
  tracks" was in sight.
- The plan calls the source track table "read-only, always visible at the top" (03 §Audio).
- The Edit-group banner was about 220 px high beside the open preview: its "Chapter names"
  choice had a row of its own, and its actions another.
- At 1920×1080 the Summary's Tracks card gave all its free width to the codec column: the
  bitrate stood about 650 px from the codec.

## Decision

1. **The docked strip is compact**, about 110 px with four lanes. Its header row holds the
   title, the language legend and the facts. The sampled frames sit on the ruler line, the
   playhead's time sits on the ruler, and a lane is 10 px high with a 6 px bar. Lanes beyond
   eight scroll inside the strip. The strip under the preview frame does not change.
2. **The thin lanes are one keyboard target.** A 10 px lane cannot be a 24 px target (WCAG
   2.5.8). The docked lanes are a `toolbar` with one Tab stop and `aria-activedescendant`: the
   arrow keys, Home and End move the active lane, Enter or Space shows its track, and a click
   on a lane does the same. The lane descriptions are the same as in the full strip.
3. **The docked strip folds to its header row.** Its title is a disclosure button. The choice
   is kept in the browser (`reframe.workspace.stripFolded`), as UI state, not a setting.
4. **The source track table folds** once the job has output tracks of that kind. Its title says
   how many source tracks there are ("Source tracks 3"). The user's open or closed choice is
   kept for each tab (`reframe.tracks.sourceOpen.audio`, `.subtitles`). Adding tracks does not
   need the table: **Add track** lists every source track, and its last item adds all of them.
5. **Chapter names of a group are on the Chapters tab**, shown only while a group is edited.
   The Edit-group banner keeps two rows: what is edited and how above, the group's actions
   beside them; below 50rem the actions take a third row.
6. **The Tracks card packs its columns in a wide Summary** (56rem and wider): each column takes
   its content's width, and the free space stays after the roles. Below 56rem the columns are
   as before, and below 30rem each row wraps its cells.

No persisted document changes.

## Consequences

- At 1440×900 the first audio output track starts at about y≈440 (multitrack, six lanes); at
  1280×800 its source, action and encoder are in sight. Folded, the strip is about 40 px.
- The docked lane labels are 10 px mono: small, but the full strip under the preview shows
  them at 11 px and the legend names the languages.
- A user who reads the source table often opens it once; it then stays open.
- The docked lanes and the full strip's lanes have different keyboard models (one
  `aria-activedescendant` list against roving buttons); the keys are the same.

## Plan changes

- `docs/plan/03-features.md` §App layout: the compact docked strip and its fold.
- `docs/plan/03-features.md` §Audio "Source track table" and §Subtitles: folded once output
  tracks exist.
- `docs/plan/06-web-app.md` F-3, F-6, F-10, F-11, F-13: references to this record.
- [0113](0113-the-spotting-list-visual-world.md) stays as it is: the docked strip still sits at
  the top of the editor column; this record sets its size and its fold.
