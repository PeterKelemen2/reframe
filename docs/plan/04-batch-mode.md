# 04 — Batch / Season Mode

## Problem

In HandBrake, you configure the audio and subtitles for episode 1, and then you must do the
same work again for every other episode. The files are structurally identical, but
HandBrake only applies preset rules. It cannot repeat the manual changes you made.

## Goal

Configure **one** file. Apply the setup to every file with the same structure. Use **rules**,
not fixed track indexes, so small differences (an extra commentary track in episode 5) still
map correctly. Show every file where the mapping is uncertain.

## Concepts

| Term | Meaning |
|------|---------|
| **Track descriptor** | Normalised summary of one stream: type, codec, profile, channels, language, title, role, flags, position |
| **Fingerprint** | Ordered list of a file's track descriptors, plus the video resolution and HDR type. Hashed per strictness level |
| **Batch group** | Files that share a fingerprint at the chosen strictness level |
| **Group template** | The `JobTemplate` (settings + track rules + naming) shared by the group |
| **Override** | A per-file JSON patch on top of the template |
| **Track rule** | "Output track N comes from the source track that matches selector S, with settings A and metadata M" |
| **Resolution** | The result of applying a template to one file: concrete `JobSettings` + match report + issues |

## Grouping

Grouping runs automatically when you add a folder or several files. You can also select files
and choose **Group these** (not built yet: [0066](../decisions/0066-m7-batch-season.md), "Not built in M7").

Strictness levels:

| Level | Compares | Use for |
|-------|----------|---------|
| Strict | Everything in the descriptor, including titles and order | Same release, same muxer |
| Standard (default) | Type, codec, channels, language, role, order. Ignores titles and bitrates | A typical season |
| Loose | Type, codec family, language, role. Ignores order and channel count | Mixed sources (different releases in one season) |

No level compares bit rates: the bit rate of a lossless or VBR track differs from episode to
episode of one release. For the same reason the roles compared are those with flag or title
evidence, not those inferred from statistics (event counts, bit rates). Every level compares the video size (loose: the resolution class) and
the HDR type ([0040](../decisions/0040-batch-engine-and-reframe-batch.md)).

The sources panel shows a group like this:

```
▾ Show S01  ·  12 files  ·  standard match                                          [Edit group]
    ✓ E01 · Pilot
    ✓ E02 · Departure
    …
    ⚠ E05 · Echoes      1 extra track (English AC-3 2.0 "Commentary")
    ⚠ E11 · Static      1 track missing (English DTS-HD MA 5.1 "English Dub")
```

A member's row leads with its episode label and the episode title from its file name; the file
name is its tooltip. Each group action has one place
([0111](../decisions/0111-the-season-is-the-primary-queue-action.md)): the group's row has
**Edit group**; the banner of the edited group has **Check group**, **Save as preset** and
**Close group**; the status bar queues (below, [Queueing a group](#queueing-a-group)). The row's
context menu has them all for the keyboard, and **Check group** only for the edited group: the
matrix is the edited group's.

A file that does not match the group at all is shown as a **near match**: "differs in 1
track". You can add it anyway. It then gets per-file overrides. A file within 2 differences
(an extra, a missing or a changed track, a different video) of a group with at least as many
files joins it as a near member ([0040](../decisions/0040-batch-engine-and-reframe-batch.md)).

## Three ways to edit

1. **Edit group** (main workflow). The editor is bound to the group template. The preview,
   track tables and crop use a **representative file** (the first file by default, and you can
   switch it). Every change goes into the template. A banner says
   `Editing group "Show S01" (12 files) — showing E01`. A season folder opens this way; *Edits
   go to: This file only* puts the next edits into the shown file's override. When the shown
   file has edits that the next scope would not show (*Edit group* from an episode open alone,
   a change of *Edits go to*, *Close group*), a dialog asks *Apply to the group*, *Keep for E01
   only* or *Discard*; each scope change is one undo step
   ([0114](../decisions/0114-a-season-opens-as-its-group.md)).
2. **Apply from file.** Edit any single file normally, then choose **Apply to group…**. A
   dialog asks which sections to apply: Dimensions, Filters, Video, Audio, Subtitles, Chapter
   options, Tags, Output naming. Reframe turns the file's settings into a template (see
   [deriving rules](#deriving-rules-from-a-manual-selection)) and merges it into the group
   template.
3. **Copy / paste sections** between any files, even files in no group: right-click a file →
   **Copy audio settings**, then select other files → **Paste audio settings**. This uses the
   same rule derivation. A paste goes into the open file or into a group; a file that is not
   open is opened first, and a paste into several files that are not open is not built
   ([0066](../decisions/0066-m7-batch-season.md) item 6).

## Track rules

```python
class TrackSelector(BaseModel):
    kind: Literal["audio", "subtitle"]
    languages: list[str] | None = None        # BCP 47, in order of preference
    codecs: list[str] | None = None           # "truehd", "dts", "ac3", …
    profiles: list[str] | None = None         # "DTS-HD MA", "TrueHD Atmos", …
    roles: list[TrackRole] | None = None      # main, commentary, description, sdh, forced, signs
    exclude_roles: list[TrackRole] | None = None
    channels: int | None = None
    title_pattern: str | None = None          # case-insensitive regex
    nth: int = 0                              # nth candidate after filtering and sorting
    sort: Literal["source_order", "most_channels", "highest_bitrate"] = "source_order"
    stream: int | None = None                 # per-file override: the track picked by hand

class OutputTrackRule(BaseModel):
    selector: TrackSelector
    multiple: bool = False                    # True = one output track per matching source track
    settings: AudioOutputSettings | AudioCodecRules | SubtitleOutputSettings
                                              # fixed settings, or codec rules evaluated per matched track
    metadata: TrackMetadataTemplate           # language (or "from source"), name template, flags
    required: bool = True                     # no match → error (True) or skip with warning (False)
```

Presets use the same model. The preset's audio defaults
([03 §Audio defaults](03-features.md#audio-defaults-stored-in-the-preset)) compile into
`OutputTrackRule`s: one per language in the selection list, with `settings` set to the codec
rules (`AudioCodecRules`). Those rules are evaluated for each matched source track (language,
channels, codec, bitrate). A manual edit in batch mode becomes a rule with fixed
`AudioOutputSettings`. **There is one rule engine for presets and batch mode.**

Every list of a selector means "one of"; `profiles` match the commercial name or ffprobe's
profile; `highest_bitrate` is the best-quality order of the audio defaults (lossless first).
What a selector cannot say (the default-flagged track, "not a listed language") stays the
selection stage's: the compiled rules name the matrix columns
([0040](../decisions/0040-batch-engine-and-reframe-batch.md)).

### Deriving rules from a manual selection

When you pick source audio track #2 by hand in E01, Reframe builds the most specific selector
that describes it:

```
E01 track #2: eng · DTS-HD MA · 5.1 · role=main · title "English Dub"
→ selector: languages=[eng], codecs=[dts], profiles=["DTS-HD MA"], channels=6,
            roles=[main], title_pattern="^English Dub$", nth=0
```

### Resolving rules in another file

For each rule, Reframe finds candidates that match the full selector. If there are none, it
**relaxes** the selector one field at a time, in a fixed order, and records each step:

1. drop `title_pattern`
2. drop `profiles` (DTS-HD MA → any DTS)
3. drop `channels`
4. drop `codecs`
5. stop (the language and role filters are never dropped)

| Result | Shown as | Severity |
|--------|----------|----------|
| Exact match | ✓ | — |
| Matched after relaxing | ≈ "matched without title, profile" | warning |
| Several candidates where the rule expects one | ≈ "2 candidates, picked #3 (source order)" | warning |
| No match, `required=True` | ✗ | error |
| No match, `required=False` | – "skipped" | info |

## Resolution matrix

**Check group** opens a matrix with one row per file and one column per output track:

```
            │ V          │ A1 jpn TrueHD→Opus 5.1 │ A2 eng DTS-HD→AC-3 5.1 │ S1 eng Signs │ S2 eng Full │ Output name
────────────┼────────────┼────────────────────────┼────────────────────────┼──────────────┼─────────────┼────────────────────────
E01         │ ✓ 1080p    │ ✓ #1                   │ ✓ #2                   │ ✓ #1         │ ✓ #2        │ Show - S01E01 - Pilot.mkv
E05         │ ✓ 1080p    │ ✓ #1                   │ ✓ #2                   │ ✓ #1         │ ✓ #2        │ Show - S01E05 - ….mkv
E11         │ ✓ 1080p    │ ✓ #1                   │ ✗ none                 │ ≈ #1 (title) │ ✓ #2        │ Show - S01E11 - ….mkv
```

- Click a cell to see the candidates and choose one by hand. This creates a per-file override
  (`TrackSelector.stream`). `reframe batch` names tracks by their absolute stream index, as
  `reframe probe` does ("✓ #3" for the first subtitle of E01).
- Columns can be sorted and filtered ("show only problems").
- A ✓ or ≈ cell whose tracks differ from the same cell of the shown file is a warning: a warning
  icon and the difference in words ("+ English Commentary", "− English Dub"). Each
  track shows its language mark, and the headers say "Audio" and "Subtitles" with the rule
  beneath ([0115](../decisions/0115-matrix-cells-that-differ-from-the-shown-file.md)).
- An issue that every file has shows once, above the rows, with its fixes for the whole group;
  a row's mark and "show only problems" count only its own issues and its differences. Each fix
  says what it changes ("For E05 only:", "For all 12 files:"). The parsed-name fields show on
  the row in use and where one stands out
  ([0120](../decisions/0120-the-matrix-shows-what-differs.md)).

## Per-file overrides

- Some settings are per-file by nature, and the template holds a **policy** for them, not a
  value:
  - **Crop**: "auto-detect per file" (default: each file's crop is detected when the group is
    queued) or "same manual crop for all".
  - **Chapter names**: from source, or generated.
  - **Tags and output name**: templates.
  - **Range**: full file (default).
- Any field can be overridden for one file. The editor shows a dot next to the field, with
  **Reset to group** and **Apply to whole group** actions.
- Overrides are stored as JSON patches against the template, so later template changes still
  reach the fields that a file did not override. The patched document is the template plus a
  member `job` with the file's resolved job: `/job/…` patches what is per file by nature
  (range, chapter names, the parsed-name corrections `/job/output/naming/field_overrides/…`);
  an operation whose path vanished is an issue, not an error. An override changes the fields
  of the track rules, not their number or order (the matrix columns are the template's rules),
  also of the rules that the audio and subtitle defaults compile to
  ([0040](../decisions/0040-batch-engine-and-reframe-batch.md)).

## Output naming

Batch mode uses the templates, variables and name-source rules from
[03 §Output naming](03-features.md#output-naming). In addition:

- The matrix has a naming column. Each file shows its chosen name source and its parsed fields
  (`{name}`, `{season}`, `{episode}`, `{sub_title}`, `{year}`). An edit there is a per-file
  override.
- A preview table shows every output name before you queue. Name collisions within the batch,
  or with existing files, are errors. A file of the batch is never overwritten; a file that is
  the planned output of another file of the batch (an earlier run's output) is left out
  ([0040](../decisions/0040-batch-engine-and-reframe-batch.md)).

## Queueing a group

**Add group to queue** resolves every file. While the shown file belongs to a group (the edited
group, or a member open as one job), it is the status bar's primary action, named by the count:
**Add 12 episodes to queue** (`Ctrl+Enter`). **Add only E01 to queue** in its menu queues the
shown file alone. A member open as one job with changes that no **Apply to group…** took asks
first, in a popover over the button: **Apply to group…**, **Queue without them** or **Cancel**
([0111](../decisions/0111-the-season-is-the-primary-queue-action.md),
[0117](../decisions/0117-one-place-to-add-to-the-queue.md)).

- No errors → one job per file is queued, in episode order.
- Files whose jobs are in the queue already are left out first; when that is every file, a
  toast says so at once and nothing is asked
  ([0121](../decisions/0121-the-queue-review-states-outcomes.md)).
- Some files have errors → a dialog lists them. Options: **Queue the valid files, skip the
  others** · **Check group** · **Cancel**.
- Some files differ from the shown file (an extra or a missing track in a cell) → the dialog
  says what each one's output gets ("The output has Japanese audio only, without …"), names the
  warnings that the matrix shows above its rows ("Not in E11." where a file lacks one,
  [0125](../decisions/0125-the-queue-review-lists-the-matrix-s-shared-warnings.md)), and how
  many files are in the queue already. Options: **Queue
  all** (primary) · **Queue N like E01** (only the files whose tracks match the shown file's) ·
  **Check group** · **Cancel**
  ([0115](../decisions/0115-matrix-cells-that-differ-from-the-shown-file.md),
  [0121](../decisions/0121-the-queue-review-states-outcomes.md),
  [0127](../decisions/0127-queue-only-the-files-like-the-shown-one.md)).
- The matrix's footer queues the group as the status bar does, without the question about files
  that differ. When some valid files differ from the shown file and some match, it leads with
  **Queue N like E01** (primary) beside **Queue all N**
  ([0128](../decisions/0128-check-group-leads-with-the-files-like-the-shown-one.md)). The toast
  of an add has **Undo**, which removes its jobs that still wait. While the group is in the queue with these settings, the add reads **12 queued ·
  Open queue**, and the queued files' rows have a queue mark
  ([0121](../decisions/0121-the-queue-review-states-outcomes.md)).

## Save as preset

A group template is a preset with rules and a naming template. **Save as preset** stores it,
so the next season from the same release group takes one click.

## Example

Anime season, 12 episodes. E01 has: `jpn TrueHD Atmos 7.1`, `eng DTS-HD MA 5.1`, subtitles
`eng ASS "Signs & Songs" (forced)` and `eng ASS "Full"`. E05 also has `eng AC-3 2.0
"Commentary"`. (The generated fixture `anime-s01` has `jpn TrueHD 5.1`: FFmpeg's TrueHD
encoder makes 5.1 at most and no Atmos. Its E11 has no dub and a signs track titled "Signs",
as the matrix above shows; [0040](../decisions/0040-batch-engine-and-reframe-batch.md).)

1. Add the folder → one group of 12 (standard level). E05 is marked "1 extra track".
2. **Edit group**. In Audio: A1 = jpn TrueHD → Opus 5.1 448k, name `Japanese 5.1`, default.
   A2 = eng DTS-HD MA → AC-3 5.1 640k, name `English 5.1`. In Subtitles: S1 = Signs (forced
   flag), S2 = Full (default).
3. **Check group**. E05 is ⚠: its commentary track is not selected, because no rule asks
   for the `commentary` role. E11 has no English dub (A2 ✗) and its signs track matches
   without the title (≈). **Make the rule optional** on A2 skips it for E11.
4. **Add group to queue** → 12 jobs.

## Core API (implemented in `C-12`)

```python
def describe_tracks(source: MediaSource) -> list[TrackDescriptor]
def fingerprint(source: MediaSource, level: MatchLevel) -> Fingerprint
def group_sources(sources: list[MediaSource], level: MatchLevel) -> list[BatchGroup]
def derive_template(job: JobSettings, source: MediaSource, sections: set[Section]) -> JobTemplate
def resolve(template: JobTemplate, source: MediaSource, override: JsonPatch | None) -> Resolution
```

A group is resolved file by file with `resolve` (`Reframe.batch.resolve` and `resolve_batch`).
*Apply to group* is `derive_template` with a `base`; a client copies sections itself
([decision 0090](../decisions/0090-batch-api-and-draft-path.md)).

Done when:

- A 12-file fixture set (generated by `scripts/make-testdata.py`, with an extra track in one
  file and a missing track in another) groups and resolves as the matrix above shows. A
  snapshot test checks this.
- Applying E01's manual audio setup to the group gives identical audio settings for all
  matching files.
- Changing the template after a file was overridden updates that file's other fields and keeps
  the overridden ones.
