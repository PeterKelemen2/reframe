# 0132 — Small screens in M11, released as 0.12.0

- Status: accepted; item 4 (no separate mobile app) is superseded by [0145](0145-android-app.md)
- Date: 2026-12-22
- Steps: F-21, F-22, F-23

## Context

[0103](0103-owner-decisions-before-v1.md) item 15 put "a layout for smaller windows" after v1,
and [0076](0076-f16-i18n-and-accessibility-audit.md) item 5 left it out of F-16. Both were about
desktop windows below 1100×700. The web app is also opened on phones and tablets, and the owner
wants it to work there (2026-12-22).

The web build in Chromium at the size of a phone (412×839) and a tablet (820×1180):

| Screen | Phone | Tablet |
|--------|-------|--------|
| Queue | Only state and name are visible; progress, size and the actions need a sideways scroll. *When done* makes the page wider than the screen (446 of 412 px) | Time left, size and the actions need a sideways scroll |
| Workspace, Summary tab | Usable. The header, the source list and the tabs take about half the height | Good |
| Settings, Tools section | Readable | Not looked at closely |

The navigation rail takes about a fifth of a phone's width. The other editor tabs, the dialogs
and touch input were not checked.

## Decision

1. A new milestone, **M11 — Small screens**, released as **0.12.0**. 0.11.0 does not wait for it;
   its release notes say that small screens are not fully supported yet.
2. The goal on a phone: follow and control the queue, and queue a file with a preset. Detailed
   work (crop, many tracks, the season matrix, advanced options) stays designed for a desktop:
   on a phone it must be reachable and lose no data, not be comfortable.
3. The order is F-21 (queue), F-22 (navigation, workspace header, the other views), F-23
   (touch). The queue comes first: looking at a running encode is the likeliest use of a phone.
4. The layout follows the width of the window, not the device, so a small desktop browser window
   gets it too. There is no separate mobile app or build.
5. The desktop app keeps its minimum size of 1100×700 (0103 item 15 stays for it).

This supersedes the second half of 0103 item 15 (a layout for smaller windows "comes after v1").

## Consequences

- The browser tests get a phone-size project, so CI takes longer.
- Reflow at 320 px (WCAG 1.4.10), which 0076 left open, is part of F-22. Text resize (1.4.4)
  stays open.
- Real phones (iOS Safari, Android Chrome) are not in CI: they are checked by hand before 0.12.0.

## Plan changes

`08-roadmap.md` (M11, the graph, *After v1*), `06-web-app.md` (F-21, F-22, F-23). `docs/status.md`
and `docs/progress.md` point to M11.
