# 0139 — Choose any FFmpeg build; a preset does not pin one

- Status: proposed. The owner reads it before M12 starts; item 9 (presets) needs their answer.
  When accepted, it supersedes [0093](0093-ffmpeg-download-and-build-choice.md) item 3 ("no other
  version is offered") and the archive check of its item 4, and
  [0097](0097-ffmpeg-build-env-and-offered-builds-only.md) item 3 for the API
- Date: 2026-12-22
- Steps: C-22, C-23, C-24, C-25, S-9, F-25, F-26, Q-10 (new); milestone M12

## Context

The owner wants to change the FFmpeg build as easily as VortexDL changes its yt-dlp version, and
asks if a preset should store the FFmpeg version (2026-12-22).

Reframe today:

- It offers two pinned builds, `default` and `compat`. One is installed at a time, in
  `<data dir>/tools/ffmpeg`: going back to the other one is a new download.
- **Install from file** takes only the archive of one of these two pins (its exact size and
  SHA-256). Any other FFmpeg archive is refused, whatever it contains.
- An install replaces the folder in place, also while a job runs. The runner keeps the *path* of
  FFmpeg for the job, so the next step of that job (the second pass) would start the new build. On
  Windows the replacement fails while `ffmpeg.exe` runs.
- One tool set and one encoder detection serve the whole app: the editor, validation, previews and
  every job.
- Nothing records which FFmpeg made a file. The job log has the program's path, and the commands
  use `-hide_banner`.

VortexDL (`internal/ytdlp/manager`):

| What it does | For Reframe |
|---|---|
| Lists the releases from GitHub's API, cached for 1 hour; an old list is used when GitHub cannot be reached | Take |
| One folder per version; **Use** switches at once, with no download | Take |
| A job looks up the program when it starts; a version that a job uses is not deleted | Take |
| Checks the archive and runs `--version` before the version can be used | Take |
| Only a version of a strict form becomes a folder name; downloads only from GitHub's hosts | Take |
| **Roll back** to the previous version | Not needed: the old build stays in the list, one click away |
| Checks the PGP signature of the checksum file | Not possible, see below |
| Nightly check, a banner, automatic install, a *nightly* channel | Do not take. yt-dlp must follow the web sites; a newer FFmpeg is not better for Reframe, and can change results |
| Deletes old versions by itself | Do not take. An older FFmpeg stays useful (drivers) |

### What we checked (2026-12-22)

BtbN's releases (`api.github.com/repos/BtbN/FFmpeg-Builds`, now `FFmpeg-Builds/FFmpeg-Builds`):

- 37 dated releases: 23 month-end builds back to 2025-01, and the daily builds since 2026-12-10.
  For linux-x64 `gpl-shared` they hold these branches from 7.0 on:

  | Branch | Builds | Of these month-end | Newest |
  |---|---|---|---|
  | 9.1 | 15 | 1 | 2026-12-22 |
  | 9.0 | 3 | 3 | 2026-10-31 |
  | 8.1 | 23 | 9 | 2026-12-22 |
  | 8.0 | 6 | 6 | 2026-02-28 |
  | 7.1 | 19 | 19 | 2026-07-31 |

- Every release has `checksums.sha256`. GitHub's own `digest` is there since the 2025-05-31 build.
  **There is no signature**: no signature file, and GitHub has no attestation for the pinned
  linux-x64 archive. The releases are not marked immutable.
- Without a login, GitHub allows 60 API requests per hour and address. A `304 Not Modified` counts
  too. The whole list is one request of 0.25 MB.
- **The Linux `gpl-shared` builds up to 2026-07-31 do not start as they are.** Their library path is
  `-Wl:../lib` instead of `$ORIGIN/../lib`: "libavdevice.so.62: cannot open shared object file"
  (all six such builds that we tried; the 2026-08-31 builds start). With `LD_LIBRARY_PATH` set to
  the build's `lib/`, the 7.1 and 8.1 builds of 2026-07-31 ran an x265 encode. arm64 not tried.
- The oldest NVIDIA driver that each build's NVENC names (text in the library; **not tried on a
  card**):

  | Build | Linux | Windows |
  |---|---|---|
  | 9.0 (2026-08-31), 9.1, master (2026-12-22) | 610.00 | – |
  | 8.0 (2026-02-28) | – | 570.0 |
  | 8.1 (2026-07-31, 2026-12-22) | 570.0 | – |
  | 7.1 (2026-05-31) | – | 551.76 |
  | 7.1 (2025-10-31) | 550.54.14 | – |
  | 7.1 (2026-07-31) | 470.57.02 | 471.41 |

  So 7.1 of 2026-07-31 can give NVENC to drivers 470 to 569, for example Debian 13's 550. The help
  says today that no build can.
- The version that `ffmpeg -version` prints is the version in the archive's name plus the release
  date (`n9.1-55-g7b14643730` → `n9.1-55-g7b14643730-20261222`), for each of the 5 builds we ran.
- An installed build needs about 245 MB.
- Python 3.14's standard library opens zip and tar with xz, gz, bz2 and zstd, not 7z. gyan.dev's
  Windows builds come as 7z and zip; jellyfin-ffmpeg's portable builds as tar.xz.

## Decision

1. **Several builds side by side.** A new build goes into its own folder,
   `<data dir>/tools/builds/<id>/`. The setting `tools.build` names the one in use. Switching
   changes only the setting. The build in `<data dir>/tools/ffmpeg` stays where it is and is listed
   with the others, so an older Reframe still finds it.
2. **A job keeps its build.** An install or a switch never changes a folder that a job uses. A
   running job goes on with the build it started with; the next job uses the new one.
3. **Builds from BtbN's releases can be installed**, next to the two pins: `gpl-shared`, release
   branches from 7.0 on, for this computer. The list shows the newest build of each branch, and its
   month-end builds under *Older builds*. Other daily builds are left out (BtbN deletes them after
   14 days), and so are master builds.
4. **Three levels of trust, and the app says which one applies:**

   | Level | Checked against | Tested with Reframe |
   |---|---|---|
   | Recommended, Compatibility | a SHA-256 inside Reframe | yes |
   | Other releases | the release's `checksums.sha256`, and GitHub's `digest` when there is one | no |
   | A file from elsewhere | nothing | no |

   The second level is weaker than VortexDL's signature check: somebody who controls BtbN's
   repository could replace both the archive and its checksum. Nobody gets such a build without
   choosing it; the pins stay the default.
5. **Install from file takes any FFmpeg archive** that Python can open. Reframe finds `ffmpeg` and
   `ffprobe` in it, whatever the folders are called. If the SHA-256 is a known one, it is that
   build. If not, Reframe says that it does not know the file and asks. **In web mode an unknown
   archive is refused**: a web client must not choose which program the server runs
   ([0049](0049-s2-system-fs-settings-sources-preview.md)). The administrator uses the command line
   or `REFRAME_FFMPEG`. For a 7z file, the message says to unpack it and set the path.
6. **Builds with the broken library path run with `LD_LIBRARY_PATH`**, through the variables that
   Reframe already sets per tool. The files are not changed.
7. **Reframe asks GitHub only when somebody opens the list**, or runs the command. No check in the
   background, no automatic install, no banner. The pinned builds need no list and work as today
   when GitHub's API cannot be reached.
8. **Known problems are shown before the install**: the manifest gets short notes per branch, for
   example that a range can stall with 8.1 and 9.0 ([0131](0131-range-deadlock-in-ffmpeg-8-1-and-9-0.md)).
9. **A preset does not choose the FFmpeg build.** It notes the version that it was saved with, and
   so does each job. Reframe uses the note only to explain a problem: "This preset was saved with
   FFmpeg 9.1. FFmpeg 8.1 is in use.", with **Use another FFmpeg…**. It never blocks a job and
   never switches the build.

### Why a preset should not pin the build

- **A preset is portable, a build is not.** The right build depends on the computer: its system, its
  processor, its NVIDIA driver. A preset saved with 9.1 on one computer would take NVENC away on
  another one with driver 580.
- **Builds disappear**: a daily build after 14 days, a month-end build after two years. The preset
  would outlive its FFmpeg.
- **It would freeze old bugs.** A preset pinned to 9.0 keeps the range stall after the app has moved
  to 9.1. FFmpeg also reads files from unknown sources, so an old pin keeps old security holes.
- **An imported preset would decide which program is downloaded and run.**
- **It costs much more than a field.** The editor, the encoder list, validation and the previews all
  use one FFmpeg. With a build per preset, choosing a preset would change which encoders exist, and
  a season and the queue would need one encoder detection per build.
- **What it would solve is mostly solved.** Validation already reports an encoder or an option that
  the build does not have. What is missing is the reason, and the note gives it.

If two builds are really needed in one queue (for example 9.1 for x265 and 7.1 for an old card), a
build **per job** is the better feature: items 1 and 2 prepare it. It is not part of M12.

## Consequences

- **v1.0.0 waits for M12.** M12 is released as 0.13.0, after M11 (0.12.0); then M10's release
  checklist is done.
- Users can choose builds that Reframe is not tested with. Q-10 runs the tests with the newest 8.1
  and 7.1 builds, and what fails becomes a note or a fix. A problem report names the build.
- Reframe depends on the form of BtbN's file names for the list. If it changes, the list is empty
  with a message, and the pins still work. A weekly CI job notices it.
- Each installed build takes about 245 MB until the user removes it.
- After a downgrade, an older Reframe does not see the builds in `tools/builds/`.
- FFmpeg pages of the help change (`ffmpeg.md`, `settings.md`, `command-line.md`, `presets.md`,
  `troubleshooting.md`), so M12 starts after Q-8 is merged.

Not in M12: master builds, other providers in the list, 7z, a build per job, automatic updates.

## Plan changes

`08-roadmap.md` (M12, the graph, M10's release checklist), `05-core.md` (C-22 to C-25),
`06-web-app.md` (S-9, F-25, F-26), `09-quality-and-release.md` (Q-10). `docs/status.md` and
`docs/progress.md` list the new steps. `01-scope.md`, `02-architecture.md` and `03-features.md`
describe what is built today; each step updates them when it lands.
