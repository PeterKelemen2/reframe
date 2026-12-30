# Progress summary

"Where are we" and "what is next" on one page. Details are in [status.md](status.md) and
[plan/08-roadmap.md](plan/08-roadmap.md). Snapshot: 2026-12-31.

## Where we are

Version 0.13.0 is released on GitHub. M0 to M9, M11 and M12 are done on Linux, M13 is built
and merged. 0.14.0 is prepared. What is left before v1.0.0 is that release, the open checks of M13 and
the rest of the release checklist.

## Milestones

| Milestone | State |
|---|---|
| M0 to M9, M3b | Done on Linux |
| M10 Hardening and v1.0 | Partial: D-8, Q-3 and the release checklist are open |
| M10b Help and docs | Partial: released, but some procedures in the pages are not tried (Q-8) |
| M11 Small screens (0.12.0) | Done on Linux, released. Not tried on an iPhone (F-23) |
| M12 FFmpeg builds (0.13.0) | Done, released. Open: Q-10 (a Linux driver from 470 to 569, the newest 9.1 and 8.1 builds fail tests in the weekly job) |
| M13 Android app (0.14.0) | Partial: merged into `main`, not released yet. Open: some checks on the phone ([m13-breakdown.md](m13-breakdown.md)) |

## Steps

| Area | Done | Partial | Not started |
|---|---|---|---|
| Core `C` | 26 | — | — |
| Server `S` | 12 | — | — |
| Frontend `F` | 26 | 1 (F-23) | — |
| Desktop `D` | 12 | 1 (D-8) | — |
| Android `A` | 3 | 3 (A-0, A-4, A-5) | — |
| Quality `Q` | 42 | 6 (Q-3, Q-8, Q-10, Q-11, Q-12, Q-14) | 2 (Q-2.4, Q-13) |
| **All 134 steps** | **121** | **11** | **2** |

## Release checklist for v1.0.0

The list and its wording are in [the roadmap](plan/08-roadmap.md#release-checklist). The states
below are from the repository and GitHub. Some are ahead of the roadmap's boxes.

| Item | State |
|---|---|
| M12 released as 0.13.0 | Done (2026-12-25) |
| M13 released as 0.14.0 | Open |
| Q-6 Tier A | Done |
| Every must-have checked against its demo | Partly. The [audit](audit/must-have-audit.md) has 186 pass, 0 fail, 16 partial, 3 not checkable. [Decision 0103](decisions/0103-owner-decisions-before-v1.md) answers the partials. The audit was not run again |
| Docker image published, compose example works | Image published: `ghcr.io/peterkelemen2/reframe`, 0.9.0 to 0.13.0 and `latest`. VAAPI and NVENC were checked with local builds. The compose example still builds `reframe:local` |
| Tests on ARM (Q-13) | Open. No run on ARM is recorded |
| Installers on the release | Done for 0.13.0: AppImage, deb, rpm, NSIS, MSI, signed checksums. Windows installers are unsigned, and the notes say so |
| Updater: installed 0.9.0 updates to 1.0.0 | Open until v1.0.0. It works against a local test release. `latest.json` has only the Windows NSIS installer, so Linux installs get no update offer |
| Performance budgets | Partly (Q-3). Probe, 4K frame and desktop cold start are checked. A slow Windows laptop misses the cold start ([0071](decisions/0071-server-start-and-windows-cold-start.md)). No result is recorded for validation time, UI reaction or event rate |
| Third-party licence notices | Partly. Shipped. Full texts are still missing for CPython's own libraries, the AppImage's `AppRun` and GTK hook, and Windows-only parts ([0079](decisions/0079-q5-release-process.md)) |
| Sources release named in the notices | Done: the 0.13.0 notes link to `sources-45b55ac8f847`, which is published |
| User docs | Partly. Written, in the app and [online](https://reframe.petidev.hu/docs/). Not tried: desktop procedures, Windows, NVIDIA or AMD cards, Docker, reverse proxy, systemd unit |

## What is next

1. **[M13](plan/08-roadmap.md#m13--android-app-0140)**: release 0.14.0 (the tag). After it: the
   open checks on the phone.
2. **The rest of the release checklist**: close the partial items, then release v1.0.0 and check
   the updater.

## Open owner decisions

None.

## Known flaky tests

These were listed on 2026-11-21 as failing now and then in the full parallel suite. All are
still in the code. No later commit names them, and they were not measured again:

- `test_subtitles.py`: `test_a_sup_file_is_a_bitmap_counted_in_display_sets`. A likely cause,
  an unclosed transport left by an earlier test, was fixed twice later (`08f03b6c`,
  `b4e89b1e`).
- `test_subtitles.py`: `test_an_external_file_ffmpeg_would_write_broken_blocks_the_job[cp1250]`.
- `test_tasks.py`: `test_only_the_server_folders_are_hidden`.

Ideas for after v1 are in [the roadmap](plan/08-roadmap.md#after-v1).
