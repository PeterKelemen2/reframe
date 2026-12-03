# 0126 — The Summary reads as a receipt

- Status: accepted
- Date: 2026-11-27
- Steps: F-6

## Context

The Summary is meant to be the receipt of what the job writes (03 §Summary). The third workspace
critique measured it on the 12-episode season at 1440×900: eight cards and about 2,890 px of
content. The Output card was 798 px, most of it the naming editor (mode, template, variables,
name source, the parsed name and two paragraphs on what is set per file). The Job type card was
347 px, most of it the list of reasons why *Edit in place* is not possible, on a job that is
plainly an encode. The Issues card came last, at y ≈ 2,780 px, with the season's one warning
("Audio track 1 is written as AAC Stereo, but its name 'Japanese 5.1' says 5.1").

[0113](0113-the-spotting-list-visual-world.md) put Issues first only for an error, because two
*info* notes had taken the top 300 px at 1440 px and pushed Tracks below the fold at 1280 px.

## Decision

- The Output card shows the name, folder, path, container and output options. The naming
  editor's template, name source and parsed name are in one disclosure, *Template and name
  source*, folded until the user opens it; the choice is kept in the browser
  (`reframe.summary.namingOpen`). A revealed naming field (an issue's *Show*) opens it.
- The Job type card shows the job type and why. The reasons *Edit in place* is not possible
  are in a disclosure, *Why Edit in place is not possible (n)*, folded.
- The Issues card leads when an issue is an error or a warning. Notes alone stay last. This
  changes 0113's rule for warnings only; its reason (notes taking the top of the tab) still
  holds.

## Consequences

- On the season the Summary is about 440 px shorter (2,800 to 2,365 px of cards at 1440×900),
  and the warning is the first thing it shows.
- A job with several warnings shows them above Tracks. At 1280×800 Tracks can start below the
  fold then; the warnings are what the owner must act on before queueing.
- The naming editor takes one click more on the Summary. Settings → Output and the preset
  editor show it unfolded.

## Plan changes

- `03-features.md` §Summary and §Naming editor.
