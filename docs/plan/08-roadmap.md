# 08 — Roadmap

The milestones put the steps from [05](05-core.md), [06](06-web-app.md), [07](07-desktop-app.md)
and [09](09-quality-and-release.md) in order. Each milestone ends with something you can
**use or demo**. A milestone is done when its demo works and every CI command passes on Linux;
[../status.md](../status.md) lists what has not run on Windows. The current state of each
milestone and step is in [../status.md](../status.md).

**Linux first ([decision 0053](../decisions/0053-linux-first-windows-testing-phase.md)).**
Linux is the primary platform. Windows stays a v1 target, but no milestone before M10 waits
for it: Windows code paths are written to the plan and mock-tested on Linux, and everything
else that needs Windows is checked once, in the [Windows testing phase](#windows-testing-phase)
at the start of M10 (`Q-1.4`). Nothing is pushed, so GitHub Actions does not run.

**Changed order ([decision 0029](../decisions/0029-core-before-the-ui-milestones.md)).** After
M2, the core parts of M6–M9 (C-6, C-10, C-12, C-13, and the rest of C-11, C-14 and C-15) are
built first, on one branch `core-complete`, before M3. M6–M9 stay open until their UI parts
are built and their full demos pass.

## Dependency graph

```
M0 Foundations
 └─► M1 Read media (core)
      └─► M2 Encode from the CLI (core)
           └─► M3 API + desktop spike
                ├─► M3b Shared queue (before M5)
                └─► M4 Frontend MVP (web) ──► M5 Desktop shell (also needs M3b)
                     ├─► M6 Tracks & metadata ──► M7 Batch / season
                     ├─► M8 Picture: preview, crop, filters
                     └─► M9 Advanced encoder options
                                   all ──► M10 Windows testing phase, hardening & v1.0 release

M4 (web frontend) ──► M10b Help and docs ──► M11 Small screens (0.12.0)
                       └─► M12 FFmpeg builds (0.13.0, after M11) ──► M13 Android app (0.14.0)
                            └─► M10's release checklist: v1.0.0
```

M6, M8 and M9 do not depend on each other. The order below puts your biggest pain points
first (track info, metadata, season editing).

---

## M0 — Foundations

| Steps | `C-0`, `F-0`, `Q-1.1`–`Q-1.3`, `Q-2.1` |
|-------|-----------------------------------------|

- uv workspace, package skeletons, frontend scaffold, CI matrix (Ubuntu + Windows), fixture
  generator script.

**Demo:** CI is green. `uv run pytest` and `npm test` run on an empty project.

## M1 — Read media

| Steps | `C-1`, `C-2`, `C-3`, the languages part of `C-6`, `C-15` (`probe` CLI only) |
|-------|------------------------------------------------------------------------------|

**Demo:** `reframe probe "Show S01E01.mkv"` prints every track with its commercial codec name,
channels, bitrate (with its source), language, title, role badges and flags. `--json` prints
the `MediaSource` model.

## M2 — Encode from the CLI

| Steps | `C-4`, `C-5`, `C-6` (encoders, containers, filters; basic options), `C-7`, `C-8`, `C-9`, `C-11`, `C-12` (codec-rule stage of the audio defaults only, [decision 0018](../decisions/0018-m2-draft-tracks-and-multi-file-encode.md)), `C-14` (sleep inhibit), `C-15` (`encoders`, `plan`, `encode`, `name`), `C-16` |
|-------|---|

**Demo:**
1. `reframe encoders` returns at once (from the cache) and then updates. A machine with no
   NVIDIA driver shows `hevc_nvenc — unavailable: NVIDIA driver not found`.
2. `reframe plan movie.mkv --preset "H.265 MKV 1080p"` prints the FFmpeg command.
3. `reframe encode …` shows progress and ETA and writes a correct file. Ctrl+C cleans up the
   `.part` file.
4. A preset that uses an unavailable encoder fails validation and names the closest
   encoder. Nothing hangs.
5. `reframe name` on the Hacksaw Ridge folder picks the folder name and prints
   `Hacksaw.Ridge`. On the Sopranos episode, it prints `The.Sopranos.S03E02.Proshai.Livushka`.
   `reframe encode` without `-o` uses the naming template.

## M3 — API and desktop spike

| Steps | `S-0`, `S-1`, `S-2`, `S-3`, `S-5`, `D-0` (Linux), `Q-2.3` |
|-------|-----------------------------------------------------------|

**Demo:** the OpenAPI docs page lists every route. The generated TypeScript types are committed.
The WebSocket streams job progress. The desktop spike result is written to
`docs/decisions/0001-desktop-shell.md`. The spike runs on Linux; its Windows items wait for
the [Windows testing phase](#windows-testing-phase).

## M3b — Shared queue

| Steps | `S-7`, `C-17` |
|-------|---------------|

[Decision 0042](../decisions/0042-one-scheduler-process-and-cli-clients.md): one process runs
every job, and the CLI hands its jobs to it. Built after M3 (it needs S-2 and S-3), beside or
after M4 (the frontend does not need it), and done before M5 (D-3 finds the owner the same
way). S-7's server side is built first, on the branch `server-complete`
([decision 0055](../decisions/0055-server-complete-order.md)); C-17 follows.

**Demo:**
1. Two `reframe encode` runs in two terminals both encode, share one `parallel_jobs` limit, and
   show in `reframe queue list` from a third terminal. Ctrl+C in one cancels only its own
   jobs.
2. `kill -9` of one of them: its jobs are cancelled and their `.part` files removed. The other
   run goes on.
3. A job whose output another waiting job already claims is added `failed` with
   `queue.output_claimed`.

## M4 — Frontend MVP (web)

| Steps | `F-1`–`F-6`, `F-9` (without advanced options), `F-10` (source tables + basic output tracks), `F-12`, `F-14`, `F-15` (basic), `F-18`, `S-4`, `F-17` (Playwright set-up + flow 3) |
|-------|---|

`S-4` is built early, on the branch `server-complete`
([decision 0055](../decisions/0055-server-complete-order.md)).

**Demo:** in the browser: open a file from the server file browser → choose a preset → change
the encoder and quality → add and remove audio tracks → add to queue → watch progress → open
the log. Validation issues appear inline and on Summary.

This is the **first usable GUI**.

## M5 — Desktop shell

| Steps | `D-1`–`D-6` |
|-------|-------------|

**Demo:** the M4 flow, as a desktop app on Linux, with native dialogs, drag-and-drop from the
file manager, notifications, taskbar progress, and a clean quit while a job runs. The same
demo on Windows is part of the [Windows testing phase](#windows-testing-phase).

## M6 — Tracks and metadata

| Steps | `F-10` (complete), `C-10` (bitrate + subtitle scans, loudness), `C-12` (rule engine + audio/subtitle defaults only), `C-13`, `F-11`, `F-17` (flow 1) |
|-------|---|

**Demo:**
1. A DTS-HD MA track with no bitrate in the file → **Measure** → a bitrate appears.
2. A commentary track shows its badge with no click. The tooltip says where the role came from.
3. Set languages (`hu`, `pt-BR`), names and flags (commentary, SDH, original) → queue → the
   re-probe shows them all.
4. Change only flags on an MKV → the job type is `metadata_edit` and finishes in under a second.
5. Audio defaults `Hungarian 5.1 or more → AC-3 5.1, max 320` and `English 5.1 or more → AC-3
   5.1, max 384`: the live preview shows that DTS-HD MA becomes AC-3 320, an AC-3 224 kb/s source
   is passed through, and a stereo track falls to the next rule. Each row has a reason.

## M7 — Batch / season mode

| Steps | `C-12`, `F-13`, `F-17` (flow 2) |
|-------|----------------|

**Demo:** the example in [04 §Example](04-batch-mode.md#example): open a season folder → one group
→ edit audio and subtitles once → the matrix shows ✓ for every file, with the right warnings for
E05 and E11 → queue 12 jobs with templated names → save the group as a preset → apply it to
season 2 in one click.

## M8 — Picture: preview, crop, filters

| Steps | `C-10` (frames, cropdetect, render, clips), `F-7`, `F-8`, `F-17` (flow 4) |
|-------|---|

**Demo:**
1. Manual crop: the magnifier shows all four edges at 4×. **Check crop on all frames** marks a
   frame where the crop removes picture content.
2. Automatic and conservative crop give different results on a fixture with changing aspect
   ratios.
3. Filters: each filter shows its help. The before/after split works. Colorspace on an HDR
   source suggests tone mapping, and the preview shows the result.
4. Preview clip: plays in-app (H.264) or compares frames (HEVC/AV1).

## M9 — Advanced encoder options

| Steps | `C-6` (complete option sets + per-preset defaults), `F-9` (advanced panel, command preview) |
|-------|---|

**Demo:** x265 advanced panel: search "psy" finds psy-rd and psy-rdoq. Changing b-frames highlights
the field and the category count, and the command preview updates at once. **Copy HDR metadata**
fills master-display and MaxCLL on an HDR10 fixture. An unsupported custom parameter shows a
validation error from the dry run.

## M10 — Hardening and v1.0 release

| Steps | `Q-1.4` (the Windows testing phase), `C-18` (Reframe's own Matroska header writer, [decision 0080](../decisions/0080-own-matroska-header-writer.md); before the release checklist), `C-19` (the probe without MediaInfo, [decision 0081](../decisions/0081-probe-without-mediainfo.md); before the release checklist), `C-20` (a generated language table, [decision 0082](../decisions/0082-own-language-data-table.md); before the release checklist), `S-6`, `D-7`, `D-8`, `D-9`, `F-19` (the Range selector, [decision 0074](../decisions/0074-range-selector-in-m10.md); before F-16), `F-16`, `F-17` (all five flows in Chromium and WebKit), `Q-3`, `Q-4`, `Q-5`, `Q-6` (simplification of the core and the server, [decision 0083](../decisions/0083-simplification-step-before-v1.md); Tier A steps before the release checklist), `Q-7` (test trimming, [decision 0091](../decisions/0091-test-trimming-step.md); does not block the release), `C-21`, `S-8`, `F-20`, `D-10` (the desktop app downloads FFmpeg, a build picker and the build-mismatch warning, [decision 0093](../decisions/0093-ffmpeg-download-and-build-choice.md); before the release checklist) |
|-------|---|

`S-6` is built early, on the branch `server-complete`
([decision 0055](../decisions/0055-server-complete-order.md)); its Intel QSV and NVIDIA NVENC
checks in Docker wait for such a host.

### Windows testing phase

The first part of M10 ([decision 0053](../decisions/0053-linux-first-windows-testing-phase.md)).
On Windows 10 or 11 (how: [01 open question 5](01-scope.md#open-questions-owner-to-decide)):

1. The Python and frontend commands of `ci.yml` pass (`Q-1.4`).
2. D-0's Windows items: the sidecar starts, a kill from Task Manager leaves no sidecar or
   FFmpeg process, WebView2 renders the UI, and drag-and-drop gives correct paths.
3. The M5 demo works.
4. The Windows parts of D-3 (Job Object), D-7 (the bundled tools on the Windows hosts that are
   available), D-8 (the NSIS installer, the MSI) and D-9 (the smoke tests) pass.
5. Each Windows item of [Not verified](../status.md#not-verified) is checked.

A failure is fixed in the phase or recorded as a known limit in `docs/status.md`. A problem
that changes the desktop shell gets a new decision record that supersedes 0001. The release
checklist below is done only after this phase.

### Simplification

After the Windows testing phase and C-18 to C-20, and before the release checklist: the Tier A
steps of [Q-6](09-quality-and-release.md#q-6-simplification) (`Q-6.1` to `Q-6.10`). The Tier B
steps (`Q-6.11` to `Q-6.19`) follow if there is time; a Tier B step that is not done moves to
after v1 and does not block the release
([decision 0083](../decisions/0083-simplification-step-before-v1.md)).

### Owner decisions before the release checklist

The changes of [decision 0103](../decisions/0103-owner-decisions-before-v1.md) (items 1–13: NVENC constant quality, the 4K NVENC
preset, `default_container` removed, Align A/V start, batch crop per file, track name
templates, no power actions in Docker, the queue's fix actions, AMF pre-analysis, Start for
one job, help texts, the AppImage's GStreamer plugins and desktop entry). Then the first push
to GitHub and a `v0.9.0` release that rehearses the release pipeline, before the user docs (a
pre-release tag cannot be released: [decision 0105](../decisions/0105-release-rehearsal-and-unsigned-windows-installers.md)).

### Release checklist

Done after [M12](#m12--ffmpeg-builds-0130) and [M13](#m13--android-app-0140): v1.0.0 waits for both
([decisions 0139](../decisions/0139-choose-any-ffmpeg-build.md), [0145](../decisions/0145-android-app.md)).

- [x] M12 is released as 0.13.0.
- [ ] M13 is released as 0.14.0.
- [x] The Tier A steps of `Q-6` are done.
- [ ] Every "Must-have for v1" item in [01-scope.md](01-scope.md#must-have-for-v1) is checked off
      against its demo.
- [ ] Docker image published. The compose example works with VAAPI, and with NVENC when an
      NVIDIA host is available ([decision 0043](../decisions/0043-plan-review-before-m3.md)
      item 7).
- [ ] The `linux/arm64` image and the source code are tested on ARM
      ([09 §Q-13](09-quality-and-release.md#q-13-tests-on-arm)).
- [ ] Windows installer (unsigned in v1, said in the release notes:
      [decision 0105](../decisions/0105-release-rehearsal-and-unsigned-windows-installers.md)) and Linux AppImage/deb/rpm attached to the release (or the set
      chosen in [01 open question 6](01-scope.md#open-questions-owner-to-decide)).
- [ ] The updater picks up a test release: an installed `v0.9.0` updates to `v1.0.0` (0105).
- [ ] Performance budgets ([09 §Q-3](09-quality-and-release.md#q-3-performance-budgets)) are met.
- [ ] Third-party licence notices are bundled ([09 §Licensing](09-quality-and-release.md#licensing)).
- [ ] The release's notices name its sources release, and that release has the corresponding
      source of every GPL and LGPL part (no artefact contains FFmpeg:
      [decisions 0093](../decisions/0093-ffmpeg-download-and-build-choice.md),
      [0094](../decisions/0094-docker-image-without-ffmpeg.md))
      ([decision 0073](../decisions/0073-gpl-corresponding-source-per-tool-pin.md)).
- [ ] User docs ([M10b](#m10b--help-and-docs), `Q-8`): quick start, presets, batch mode, keyboard shortcuts; getting FFmpeg
      (`docs/user/ffmpeg.md`: the first-run choice, install from a file, your own build, the
      `compat` build for older NVIDIA drivers, Docker's `/data` and `REFRAME_FFMPEG_BUILD`, what
      the server log says; [decision 0094](../decisions/0094-docker-image-without-ffmpeg.md)).

## M10b — Help and docs

| Steps | `F-24` (the Help panel), `D-11` (external links on the desktop), `Q-8` (the pages), `Q-9` (the hosted site) |
|-------|---|

The user docs as Markdown in `docs/user/`, shown inside the app, offline and with a search, and later
the same pages at `https://reframe.petidev.hu/docs/`
([decision 0134](../decisions/0134-help-in-the-app-and-hosted-docs.md)). Built before M11, in the
order F-24 and D-11, Q-8, Q-9. It does not wait for the rest of M10, whose release checklist needs
Q-8. Released in 0.12.0 with M11, unless the owner releases it earlier.

**Demo:**
1. With the network off, in the desktop app and in the browser: `F1` opens the help over a season
   that is being edited. Search "commentary", open a result, follow a link to another page, go
   back, close the help. The season is as it was.
2. A person who has not used Reframe follows the quick start and gets a finished file.
3. After a release, the same pages open at `https://reframe.petidev.hu/docs/`, without the app.

## M11 — Small screens (0.12.0)

| Steps | `F-21` (the queue), `F-22` (navigation, workspace and the other views), `F-23` (touch) |
|-------|---|

The web app works on a phone and a tablet
([decision 0132](../decisions/0132-small-screens-in-m11.md)). On a phone the goal is to follow and
control the queue and to queue a file with a preset; detailed editing stays designed for a
desktop. Released as 0.12.0, after 0.11.0; it does not wait for the release checklist of M10.
The desktop app keeps its minimum window of 1100×700. The owner's choices for the layout, the tests
and the merge are in [decision 0142](../decisions/0142-phone-layout-choices.md).

**Demo:** on a phone, in the browser:
1. Open a file, choose a preset, add it to the queue and start it.
2. The queue shows the job's progress, time left and size without a sideways scroll. Pause it,
   resume it, then cancel it.
3. The finished job shows its size; its log opens and closes.
4. Every view opens from the navigation, and no page scrolls sideways.

## M12 — FFmpeg builds (0.13.0)

| Steps | `C-22` (builds side by side), `C-23` (the release list), `C-24` (any archive), `C-25` (the version of a job), `S-9`, `F-25` (the build manager), `Q-10` (tests with other builds), `D-12` (the desktop app's identifier) |
|-------|---|

Changing the FFmpeg build is as easy as choosing it from a list
([decision 0139](../decisions/0139-choose-any-ffmpeg-build.md)). The two pinned builds stay the default. Presets have nothing about FFmpeg.

It starts after `Q-8` is merged, because it changes the same help pages. The order is C-22, C-23 to
C-25, S-9, F-25. Q-10's test runs come right after C-23, so that their results
are in the notes that F-25 shows. D-12 ([decision 0146](../decisions/0146-desktop-identifier.md)) is
independent of them. **v1.0.0 waits for M12.**

**Demo:**
1. Settings → Tools lists the installed builds and the builds that can be installed. Install the
   newest 8.1 build, click **Use**, then **Use** on the recommended build: the second switch
   downloads nothing.
2. Switch the build while a 2-pass job runs, on Linux and on Windows: the job finishes with the
   build it started with, and the next job uses the new one.
3. **Install from file** with a zip from gyan.dev, not renamed or repacked: the desktop app asks,
   installs and uses it. The web app refuses it and says what to do.
4. On the NVIDIA machine with a driver from 470 to 569: the 7.1 build of 2026-07-31 makes NVENC
   available, or the note about it is removed.
5. With the network off, the installed builds can still be switched, and the list says why it is
   old or empty.
6. A finished job shows the FFmpeg version that made it.
7. An installed 0.12.0 desktop app is updated and keeps its theme, tray setting and window position.

## M13 — Android app (0.14.0)

| Steps | `A-0` (the prototype), `S-10` (logins survive a restart), `S-11` (push messages), `A-1` (scaffold), `A-2` (server list), `A-3` (certificates), `A-4` (the web UI in the app), `F-26` (the web UI's part), `A-5` (notifications), `Q-11` (the release), `Q-12` (docs), `Q-14` (screenshots of every screen) |
|-------|---|

An Android app that shows the web UI of a server on the whole screen and gets a message when a job is
finished ([decision 0145](../decisions/0145-android-app.md), [10](10-android-app.md)). The APK is on the
GitHub release only. Q-14 is a tool for the work on the UI; the app does not need it.

A-0 can be done at any time, also during M12, and decides how push works. The rest starts after M12,
in the order of the table. **v1.0.0 waits for M13.**

**Demo:** on a phone, with the APK of the release:
1. Add `http://<address>:8765` and `https://reframe.<home domain>`, the second with a self-signed
   certificate behind Traefik, then behind nginx. Switch between them.
2. Do the demo of M11 in the app. The browser's bars are gone, and the large preview fills the screen.
3. Turn the notifications on, start a job, close the app. The phone shows a message when the job is
   done. A tap opens the queue.
4. Restart the server: the login is still there, and the next message comes.
5. Log out: no more messages come.
6. The same APK on a tablet, and on Android 10 (both in the emulator).

## After v1

In rough priority order: Blu-ray/DVD folder input · HandBrake preset import · HDR10+/Dolby
Vision tooling · VMAF/SSIM after encode · watch folders (web) · subtitle OCR · chunked encoding
· macOS build. See [01-scope.md §Later](01-scope.md#later-post-v1).
