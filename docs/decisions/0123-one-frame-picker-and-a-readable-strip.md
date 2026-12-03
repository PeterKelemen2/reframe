# 0123 — One frame picker, a readable docked strip, fewer preview controls

- Status: accepted
- Date: 2026-11-26
- Steps: F-3, F-7

## Context

The Workspace critique of 2026-11-26
(`.impeccable/critique/2026-11-26T21-24-41Z__frontend-src-views-workspaceview-vue.md`) measured
the programme strip and the preview column in the real app (season folder, 1440×900 and
1280×800, light and dark):

- **Frame picking was offered three times** in the preview column: the strip's frame dots, a row
  of ten thumbnails under the strip, and "Go to a time (seconds)" with *Show*. The dots were one
  Tab stop with the arrow keys; the ten thumbnails were ten Tab stops.
- **The docked lane labels could not be read.** Docked ([0116](0116-the-editor-keeps-its-height.md)
  item 1), the labels ("A1 ja", "S1 en") were 10 px mono, stacked with no space between them, and
  a lane was 10 px high. [0116](0116-the-editor-keeps-its-height.md) item 2 made the lanes one
  `toolbar` target to meet WCAG 2.5.8, but a click on a 10 px lane is still a 10 px pointer
  target.
- **The playhead's time covered the ruler.** Docked, its flag sat on the tick labels: at 1280 px
  it covered "0:00.0" and "0:00.2" at the first frame, and "0:00.8" and "0:01.0" at the fifth.
- **The preview column had 40 pointer targets and 28 Tab stops** at 1440×900 (measured in the
  browser): 2 header buttons, 4 view modes, 3 zooms, 10 frame dots, 4 lanes, 10 thumbnails, the
  seek field and *Show*, 4 clip lengths and *Encode preview*. The encoded preview started below
  the fold.

## Decision

1. **The strip's frame dots are the one frame picker.** The thumbnail row goes. The dots sit on
   the time axis with the chapters, the range and the lanes, so the owner sees where a sample
   falls; the thumbnails, about 30 px wide in the column, showed little of the picture. To check
   a crop on every sample, *Check crop on all frames* on the Dimensions tab shows each one at a
   readable size with the crop drawn on it. The dots stay one Tab stop: Arrow Left and Right,
   Home and End move the preview, and the arrow keys anywhere else in the panel step too. Each
   dot is named "Frame 4 of 10 at 0:01.4"; the line under the strip says "Frame 4 of 10 · 1.4 s"
   to a screen reader as it changes. *Go to a time* stays for exact times.
2. **The large preview and the preview window show the strip** under their frame, so they keep a
   frame picker. There its lanes are marks, not buttons: no track editor is beside it to show.
   Without a programme length the dots are spaced evenly in sample order.
3. **A docked lane is a 24 px target.** The docked lanes are buttons like the full strip's (one
   Tab stop, Arrow Up and Down, Home, End; a click shows the track). Each lane is 24 px high,
   the bar stays 6 px, and the labels are mono micro (0.6875rem, 11 px). At most four lanes are
   in sight; more scroll inside the strip. With four lanes the docked strip is 173 px high
   instead of 117 px (56 px more); folded it does not change. This replaces items 1 (the lane
   size) and 2 (the `toolbar` model) of [0116](0116-the-editor-keeps-its-height.md).
4. **The playhead's time sits on the ruler in both strips**, as in an editing timeline, and a
   tick label that it would cover (or come within 4 px of) is hidden while the playhead is
   there. The row under the full strip that held the time goes: the strip under the preview is
   26 px shorter.
5. **Rarely used choices fold into a select.** Zoom (Fit, 100 %, 200 %) is one select beside the
   frame's title, and the clip length (10, 15, 30, 60 s) one select before *Encode preview*. The
   clip compare's zoom is the same select. The view modes stay joined segments: each tab
   switches them, and they are used often.

At 1440×900 the preview column has 25 pointer targets and 13 Tab stops. No function is lost;
what moved:

| Before | After |
|---|---|
| 10 thumbnails (10 Tab stops) | removed; the frame dots pick (1 Tab stop) |
| Zoom: 3 segments under the view modes | one *Zoom* select beside the frame's title |
| Clip length: 4 segments | one *Clip length* select before *Encode preview* |
| Playhead time in a row under the strip | on the ruler; covered tick labels hide |
| Large preview: thumbnails | the strip under its frame, lanes as marks |

No persisted document changes.

## Consequences

- Frame picking has one place, on the time axis; the preview column is about 80 px shorter at
  1440×900 and the encoded preview is in sight.
- A frame's picture is seen only when it is chosen. The crop check on Dimensions is where all the
  samples are compared side by side.
- The docked strip is 56 px higher with four lanes. On the tabs where it says nothing the
  Tracks card does not say, folding it (its header row stays) gives the room back.
- The docked and the full strip share one lane model and one playhead placement.

## Plan changes

- `docs/plan/06-web-app.md` F-3 and F-7: the docked lanes; the frame viewer has no thumbnail
  row, and the strip's dots pick the frame; zoom and clip length are selects.
- `docs/plan/03-features.md` §App layout (programme strip) and §Preview (frame strip).
- [0116](0116-the-editor-keeps-its-height.md): its status says that this record replaces items 1
  and 2 in part.
- `DESIGN.md` §Programme strip, §Layout and §Components (segments): the lanes, the playhead, the
  frame row.
