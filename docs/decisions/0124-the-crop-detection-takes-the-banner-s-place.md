# 0124 — The crop detection takes the banner's place

- Status: accepted
- Date: 2026-11-27
- Steps: F-13

## Context

[0122](0122-one-row-group-banner-and-a-folded-strip-where-it-adds-nothing.md) gave the group
banner one row of a fixed height so that the tabs are at the same y on every tab. A polish pass
over the merged Workspace (the anime season, 1280×800, light and dark) found that the crop
detection before a queue added its own row under the banner ("Detecting the crop: file 2 of
12 … Cancel", 43 px): the tabs and the tab content moved down while it ran and back up when it
ended. On a real season the detection runs for many seconds, while the user reads the tabs.

## Decision

1. **While the crop is detected, its line takes the banner's place.** When a group banner or
   the slim line of a member is shown, the detection line covers it, at its height, on the
   panel colour; the banner under it is `inert` until the detection ends or is cancelled. With
   no banner (a group queued while another file is edited), the line is a row of its own as
   before.

## Consequences

- The tabs stay put during the detection. The banner's controls (the shown file, *Apply edits
  to*, *Check group*, More) cannot be used for its few seconds; *Cancel* in the line ends it.
- The detection line reads as a state of the band: the panel colour, a spinner and *Cancel*,
  apart from the group's tint and the file-only tint with its border.

## Plan changes

- `06-web-app.md` §F-13: a reference to this record.
