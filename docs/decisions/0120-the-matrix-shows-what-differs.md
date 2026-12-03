# 0120 — The matrix shows what differs

- Status: accepted
- Date: 2026-11-26
- Steps: C-12, F-13

## Context

The Workspace critique of 2026-11-26 opened *Check group* on the anime season with the default
preset "H.265 MKV 1080p". Since [0118](0118-a-lossless-surround-track-made-stereo-is-a-warning.md)
every episode has two warnings: TrueHD 5.1 and DTS-HD MA 5.1 are downmixed to AAC Stereo. So:

- every row of the matrix had ⚠, and E05 (an extra commentary) and E11 (no dub) looked like E01;
- *Problems only* kept all 12 rows, because it filtered on the server's row status;
- a fix in a row's popover did not say whether it changed that file or the whole group
  (`applyRowFix`: a `job` fix goes into that file's override, a `template` fix into the group's
  template, a `settings` fix into Settings);
- every row repeated the parsed-name chips (`{name} Anime.Show {season} 1 …`), which differ
  only in episode and title;
- the defaults column's sub-label was the server's "every track", which says nothing to a
  HandBrake user;
- the near-match notes and the matrix's difference signs named a language by its code
  ("1 extra track (eng AC-3 2.0 "Commentary")", "+ eng Commentary") while the Tracks card and
  the matrix cells say "English".

## Decision

1. **Issues every file has show once.** An issue that every resolved file of the group has,
   word for word on the same field (severity, code, path and message equal), is shown once in
   a line above the table ("In all 12 files"), with its fixes. So is one that all but a quarter
   of the files have, at least two of them: E11 has no dub, so it has no DTS-HD MA downmix, and
   that warning would otherwise stay on the other 11 rows. Such a line says which files lack
   it ("In most of the 12 files", "Not in E11."). A fix there applies to the group:
   a `job` fix is applied to the representative's job and derived into the template, as an
   edit of scope `group` would be, whatever the scope (`editor.applyGroupFix`). The core's
   severities do not change.
2. **A row's mark is its own.** A row's mark, status and *Problems only* come from the issues
   that not every file has, plus a difference from the shown file
   ([0115](0115-matrix-cells-that-differ-from-the-shown-file.md)). The row's popover lists only
   those and says how many issues every file has ("It also has the 2 issues every file has,
   shown above the table.").
3. **A fix says what it changes.** Fix buttons stand in groups with a caption: "For E05 only:"
   (a `job` fix in a row), "For all 12 files:" (a `template` fix, or any fix in the group's
   line), "In Settings, for every job:" (a `settings` fix). Each group is a `role="group"`
   named by its caption.
4. **Name fields only where they help.** The parsed-name fields under an output name show on
   the row under the pointer or with the focus, on the row whose name popover is open, and on a
   row where a field stands out: corrected by hand, empty where another file has it, or a name,
   season or year other than most files'. The fields that stand out are in ink, an empty one
   says "none". The name popover still lists every field.
5. **Column sub-labels in words.** A defaults column that keeps every track says "all tracks
   kept"; a defaults column of a listed language names the language. An explicit rule keeps its
   rule notation (`jpn TrueHD→Opus 5.1`), where the code is the value.
6. **Language names where a person reads them.** The core's track label
   (`TrackDescriptor.label`, used by the near-match lines, the `batch.near_match` issue and
   `reframe batch`) names the language: `English AC-3 2.0 "Commentary"`. The frontend's track
   formatters (`trackLabel`, `trackShort`, `trackText`) take a language-name function
   (`useLanguageName`, `languageName` in `components/base/languages.ts`), so the matrix's
   difference signs, its candidate picker and the queue dialog's lines say "English" too. A
   difference sign names a track by its title alone when the title names the language already
   ("− English Dub", not "− English English Dub").
   Lane labels and rule notation keep codes.

## Consequences

- With the default preset on the anime season, the matrix shows the two downmix warnings once
  (the second "Not in E11.") and marks only E05 and E11; *Problems only* keeps those two.
- Only identical issues are lifted: an issue whose words differ in more than a quarter of the
  files (another bitrate) stays in their rows.
- `reframe batch` and the near-match lines print language names; scripts that parsed the
  three-letter code in those lines must read the name. `TrackDescriptor.label` is not part of
  the fingerprint digest, so group ids do not change. No schema change.
- The row height stays fixed (60 px): the name fields are hidden with `visibility`, so a row
  does not move when they show.

## Plan changes

- `04-batch-mode.md` §Grouping (the example), §Resolution matrix.
- `06-web-app.md` §F-13.
