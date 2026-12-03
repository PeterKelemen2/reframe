# 0122 — A one-row group banner, and a docked strip folded where it adds nothing

- Status: accepted
- Date: 2026-11-26
- Steps: F-3, F-9, F-10, F-13

## Context

The design critique of the Workspace
(`.impeccable/critique/2026-11-26T21-24-41Z__frontend-src-views-workspaceview-vue.md`, P1
"Chrome stack on track tabs") measured the season (12 files) in the real app:

- At 1280×800 on Audio the first track's Encoder row started at y≈690 of 800. Above it: the
  group banner, the tabs, the docked strip (about 117 px), Source tracks, the Output header, a
  bordered "Select all tracks" bar and a full-width note ("Reload from preset rules is not
  available in a group: …").
- The group banner lived in the editor column, whose width changes with the preview
  ([0112](0112-editor-room-at-1440-px.md)): two rows beside a collapsed preview, three beside an
  open one at 1280 px ([0116](0116-the-editor-keeps-its-height.md) item 5). The tab row moved
  between y≈134 and y≈177 from tab to tab.
- On Tags, and on Chapters when the source has no chapters, the docked strip repeats the lanes
  that the other tabs show and adds nothing to the tab.
- On Video the FFmpeg command drawer is open at first (03 §Video) and took up to 40 % of the
  tab: at 1440×900 it covered "Frame rate".
- A subtitle track took about 220 px: a source row, then an action row, then its metadata.

## Decision

1. **The group banner is one row of a fixed height** (3rem) that spans the editor and the
   preview columns, since both show the group's file. It holds the group's name (it gives way
   with an ellipsis first), "12 files", "showing" with the file switcher, *Apply edits to* and
   *Check group*. *Save as preset* and *Close group* move into a **More** menu. A screen reader
   reads the full sentence ("Editing group “Anime Show S01” (12 files) — showing E01"). The
   slim line of a file of a group open alone is in the same place. Below 56rem (the one-column
   layout under 960 px) the band wraps.
   This replaces item 5 of [0116](0116-the-editor-keeps-its-height.md) for the banner's rows;
   chapter names stay on the Chapters tab.
2. **Select all joins the Output tracks header row** as a check box with its label, before
   *Add track*; the selected count and the bulk buttons come beside it.
3. **Reload from preset rules** in a group is a disabled item of **More** with its reason under
   its label. The full-width note goes; the description of *Add external subtitle…* in a group
   is the button's tooltip and description only.
4. **The docked strip starts folded on Tags, and on Chapters when the source has no
   chapters.** The user's own fold choice (`reframe.workspace.stripFolded`) still wins once they
   set it, on every tab ([0116](0116-the-editor-keeps-its-height.md) item 3 is otherwise
   unchanged).
5. **The command drawer stays open at first, but shows a few lines** (7.5rem) and scrolls the
   rest inside itself.
6. **A subtitle track's action sits on its source's line**; format and *Forced only* join it
   when shown.

No persisted document changes.

## Consequences

- The tab row is at the same y on every tab, at 1280 and 1440 px. At 1280×800 on the season's
  Audio tab the first Encoder label moves from y≈690 to y≈509; at 1440×900 from y≈648 to
  y≈509. A subtitle track is about 133 px high.
- The preview column starts one banner row lower while a group is edited.
- *Save as preset* and *Close group* take one more click.
- A long group name is cut in the banner; the tooltip and the screen-reader sentence keep it
  whole.

## Plan changes

- `docs/plan/03-features.md` §App layout (the docked strip's fold) and §Video (the command
  drawer's height).
- `docs/plan/06-web-app.md` F-3, F-9, F-10, F-13: references to this record.
