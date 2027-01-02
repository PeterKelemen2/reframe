# Implementation status

Last updated: 2026-12-31. Milestones M0 to M9 and M11 to M13 are built, and merged into `main`. v0.13.0
is tagged and released; v0.14.0 is prepared, not tagged.
M10 and M10b are started and not finished. Some checks of M13 on the phone are open.
v1.0.0 waits for both ([08](plan/08-roadmap.md#release-checklist)).

This file says which parts of the plan (`docs/plan/`) are built, what is not verified and what is
open. Update it in the same commit as each step that lands. History is in Git, in the
[decision records](decisions/README.md) and in the breakdown files next to this one.

Status values:

- **Done**: every bullet of the step is built, and its "Done when" criteria pass on Linux.
- **Partial**: some bullets are built. The notes say what is missing.
- **Not started**: no code yet. Many of these steps already have their Pydantic models in
  `reframe.models` (C-2), but no behaviour.

Nothing has run on macOS. GitHub Actions runs on Ubuntu and Windows. See
[Not verified](#not-verified).

## Milestones

| Milestone | Status | Notes |
|-----------|--------|-------|
| M0 Foundations | **Done** | Workspace, frontend scaffold, CI, test media |
| M1 Read media | **Done** | `reframe probe FILE [--json]` |
| M2 Encode from the CLI | **Done** | `reframe encoders`, `plan`, `encode`, `name`, on the queue |
| M3 API and desktop spike | **Done** on Linux | [m3-breakdown.md](m3-breakdown.md), [0001](decisions/0001-desktop-shell.md), [0052](decisions/0052-m3-server-review.md) |
| M3b Shared queue | **Done** on Linux | One queue for every Reframe program: [0061](decisions/0061-c17-remote-queue-and-queue-commands.md), [0062](decisions/0062-c17-review.md) |
| M4 Frontend MVP (web) | **Done** on Linux | [m4-breakdown.md](m4-breakdown.md) (also what was recorded and not fixed), [0063](decisions/0063-m4-frontend-mvp.md), [0064](decisions/0064-queue-processing-event.md) |
| M5 Desktop shell | **Done** on Linux | [m5-breakdown.md](m5-breakdown.md), [0069](decisions/0069-m5-desktop-shell.md). Checked on Windows later ([0070](decisions/0070-windows-testing-phase.md)) |
| M6 Tracks and metadata | **Done** on Linux | [m6-breakdown.md](m6-breakdown.md), [0065](decisions/0065-m6-tracks-and-metadata.md) |
| M7 Batch / season mode | **Done** on Linux | [m7-breakdown.md](m7-breakdown.md), [0066](decisions/0066-m7-batch-season.md) |
| M8 Picture: preview, crop, filters | **Done** on Linux | [m8-breakdown.md](m8-breakdown.md), [0067](decisions/0067-m8-picture.md) |
| M9 Advanced encoder options | **Done** on Linux | [m9-breakdown.md](m9-breakdown.md), [0068](decisions/0068-m9-advanced-options.md) |
| M10 | Started | Built: the Windows testing phase, D-7 to D-10, F-16 to F-20, C-18 to C-21, Q-4 to Q-7. Left: D-8 and Q-3 (Partial), and the [release checklist](plan/08-roadmap.md#release-checklist) |
| M10b Help and docs | Started | [0134](decisions/0134-help-in-the-app-and-hosted-docs.md). F-24, D-11 and Q-9 are done. Q-8 is partial |
| M11 Small screens (0.12.0) | **Done on Linux** but for an iPhone (F-23) | Merged 2026-12-23 after the owner's test on an Android phone. [m11-breakdown.md](m11-breakdown.md), [0132](decisions/0132-small-screens-in-m11.md), [0142](decisions/0142-phone-layout-choices.md), [0143](decisions/0143-m11-small-screens-build.md), [0144](decisions/0144-m11-changes-after-the-phone-test.md) |
| M12 FFmpeg builds (0.13.0) | **Done** but for Q-10 (partial) | Merged and released 2026-12-25 after the owner's test. [0150](decisions/0150-owner-changes-after-trying-m12.md), [0139](decisions/0139-choose-any-ffmpeg-build.md), [0146](decisions/0146-desktop-identifier.md): C-22 to C-25, S-9, F-25, Q-10, D-12. v1.0.0 waits for it |
| M13 Android app (0.14.0) | Built, some checks open | Merged 2026-12-31 after the owner's test on the phone, not released yet. [m13-breakdown.md](m13-breakdown.md). S-10, S-11, F-26 and A-1 to A-3 are done, A-0, A-4, A-5, Q-11, Q-12 and Q-14 partial. [0145](decisions/0145-android-app.md): A-0 to A-5, S-10, S-11, F-26, Q-11, Q-12, and Q-14 ([0160](decisions/0160-screenshots-of-every-screen.md)). After M12; A-0 at any time. v1.0.0 waits for it |

## Steps

### Core (`reframe`, 05-core.md)

| Step | Status | Notes |
|------|--------|-------|
| C-0 Project skeleton | **Done** | M0. uv workspace, strict mypy, ruff, pytest markers (`slow`, `needs_ffmpeg`, `needs_gpu`, `benchmark`) |
| C-1 Tool runner and discovery | **Done** | M1. `run` / `run_streaming` with timeout, cancel, output limit and tree kill; discovery env, Settings, bundled, `PATH`; minimum FFmpeg 7.0. `LIBVA_DRIVERS_PATH` handling is kept. [0005](decisions/0005-tool-discovery-details.md), [0088](decisions/0088-runner-options-and-little-endian-dbus.md), [0092](decisions/0092-no-reframe-python-code-in-a-forked-child.md) |
| C-2 Data models | **Done** | M1. Public models with JSON Schema snapshots and round-trip tests. `-show_programs` output is not modelled. Bytes that are not UTF-8: [0044](decisions/0044-code-review-follow-ups.md) |
| C-3 Probe and track analysis | **Done** | M1. Commercial codec names, bitrate with its source, role heuristics with evidence, HDR10 / HDR10+ / HLG / Dolby Vision, VFR, interlacing, probe cache, `probe_many`. [0006](decisions/0006-probe-recordings-and-roles.md), [0007](decisions/0007-probe-mediainfo-library-and-delay.md), [0081](decisions/0081-probe-without-mediainfo.md), [0089](decisions/0089-folder-probe-and-language-list-removed.md) |
| C-4 Encoder capabilities | **Done** | M2. Background detection with hardware test encodes, cache, plain reasons, closest-match fix. [0008](decisions/0008-encoder-detection-reasons-and-filters.md), [0101](decisions/0101-nvenc-session-limit-and-older-build-hint.md). Several render nodes are tested with the fake FFmpeg only; the Windows GPU fingerprint with mocks only |
| C-5 Dimensions maths | **Done** | M2. Crop, rotation, size modes, pixel aspect, modulus rounding, automatic and conservative crop consensus. [0009](decisions/0009-dimension-maths-conventions.md), [0020](decisions/0020-m2-wave-1-product-decisions.md) |
| C-6 Definitions | **Done** | M1, M2, M9. Languages, encoders with the complete advanced option sets, containers, filters, option search, Copy HDR metadata, help for every option. [0010](decisions/0010-definitions-filters-and-containers.md), [0035](decisions/0035-advanced-option-sets-and-dry-run.md), [0103](decisions/0103-owner-decisions-before-v1.md). QSV levels are not offered ([0096](decisions/0096-qsv-options-on-intel-hardware-and-ffmpeg-that-does-not-exit.md)) |
| C-7 Command builder | **Done** | M2. Pure `build_plan` for every encoder, the filter chain, ranges, audio, subtitles, metadata, 2-pass, Align A/V start. [0013](decisions/0013-command-builder-details.md), [0095](decisions/0095-qsv-takes-software-frames.md), [0103](decisions/0103-owner-decisions-before-v1.md). Command display is for POSIX shells and `cmd.exe`, not PowerShell |
| C-8 Validation | **Done** | M2. Rules by area, every issue code with a positive and a negative case, fixes re-validated, custom-parameter dry run. Severities: [0014](decisions/0014-validation-rules-and-severities.md), [0026](decisions/0026-builder-and-validation-agree.md), [0035](decisions/0035-advanced-option-sets-and-dry-run.md). Collision `ask` has no per-job overwrite: the fixes are another name or the *Always overwrite* setting |
| C-9 Presets and settings stores | **Done** | M2. 26 built-ins from HandBrake, user presets, import / export, migrations, atomic writes, newer and damaged files kept. [0015](decisions/0015-presets-and-settings-stores.md), [0028](decisions/0028-preset-export-keeps-newer-presets.md), [0085](decisions/0085-unused-preset-and-facade-members-removed.md) |
| C-10 Preview and analysis tasks | **Done** | M6, M8. Bitrate, subtitle and loudness scans; source and output frames, crop detection, preview clips, frame cache. [0032](decisions/0032-analysis-scans-and-their-fixtures.md), [0033](decisions/0033-preview-frames-crop-and-clips.md). Output frames draw no burned-in subtitles |
| C-11 Queue and job runner | **Done** ("Done when" passes) | M2. SQLite queue, one owning process, progress, pause / cancel / retry, `.part` output checked before the rename, stall watchdog, when done, notifications. [0016](decisions/0016-queue-and-job-runner.md), [0027](decisions/0027-one-process-owns-the-queue-store.md), [0037](decisions/0037-when-done-power-actions-and-job-notifications.md), [0108](decisions/0108-own-migration-runner-for-the-queue-store.md) `replace` ([0150](decisions/0150-owner-changes-after-trying-m12.md)) |
| C-12 Batch engine | **Done** (M2, M6 and M7 core parts; the M6 / M7 UI parts are F-x) | Audio and subtitle defaults, one rule engine for presets and batch, grouping, *Apply to group*, per-file overrides, crop detection per file, `reframe batch`. [0019](decisions/0019-audio-codec-rule-details.md), [0031](decisions/0031-audio-and-subtitle-selection-stage.md), [0040](decisions/0040-batch-engine-and-reframe-batch.md), [0090](decisions/0090-batch-api-and-draft-path.md) |
| C-13 Metadata edit and remux | **Done** | M6. Remux drafts and in-place metadata edits with a re-probe check; a running edit is never killed. [0034](decisions/0034-metadata-edit-in-place.md); the writer is Reframe's own (C-18) |
| C-14 Platform services | **Done** | M2. Sleep inhibit (Linux session and logind, Windows), power actions after a 60 s countdown. [0011](decisions/0011-sleep-inhibit.md), [0022](decisions/0022-linux-sleep-inhibit-mechanism.md), [0036](decisions/0036-power-actions.md). The real power calls have never run |
| C-15 Service facade and CLI | **Done** | M1, M2. `Reframe.create()` and the CLI: `probe`, `encoders`, `plan`, `encode`, `batch`, `name`, `tools`, `presets`, `queue`. [0017](decisions/0017-jobs-service-and-cli.md), [0018](decisions/0018-m2-draft-tracks-and-multi-file-encode.md), [0038](decisions/0038-cli-tools-presets-and-when-done.md) |
| C-16 Output naming | **Done** | M2. Name source, release-name parsing, templates with HandBrake's variables, safe names, per-file overrides. Corpus `testdata/names.toml`. [0012](decisions/0012-output-naming-rules.md) |
| C-17 Remote queue and queue commands | **Done** | M3b. A CLI hands its jobs to the queue's owner or starts one; `reframe queue …`. [0042](decisions/0042-one-scheduler-process-and-cli-clients.md), [0061](decisions/0061-c17-remote-queue-and-queue-commands.md), [0062](decisions/0062-c17-review.md). SIGSTOP is a known limit |
| C-18 Matroska header writer | Done on Linux (2026-11-15) | M10. Writes languages, names, flags and the title in place, crash-safe. No product code runs MKVToolNix. [0080](decisions/0080-own-matroska-header-writer.md) (layouts it refuses, other limits) |
| C-19 Probe without MediaInfo | Done on Linux (2026-11-15) | M10. A sampled bitrate estimate for Matroska, shown as `≈` with **Measure**. MediaInfo is in no package. Few samples on variable audio can be far off. [0081](decisions/0081-probe-without-mediainfo.md) |
| C-20 Language data table | Done on Linux (2026-11-15) | M10. Generated tables, checked in CI; the language libraries are dev tools only. [0082](decisions/0082-own-language-data-table.md) |
| C-21 FFmpeg builds to choose and the build-mismatch cause | Done on Linux (2026-11-18) | M10. Offered builds, install from an archive file, the packaged libva copied into the build, the mismatch hint. [0093](decisions/0093-ffmpeg-download-and-build-choice.md), [0101](decisions/0101-nvenc-session-limit-and-older-build-hint.md) |
| C-22 FFmpeg builds side by side | **Done** (2026-12-24) | M12, [0139](decisions/0139-choose-any-ffmpeg-build.md). On Linux and on Windows 10: a folder for each build, `tools.build`, a job keeps its build, `reframe tools list`, `use`, `remove`. On Windows with real builds: an install and a switch while a 2-pass job runs |
| C-23 The list of FFmpeg releases | Done on Linux (2026-12-24) | M12, [0139](decisions/0139-choose-any-ffmpeg-build.md). BtbN's releases from GitHub's API, cached for an hour; an install checks the release's `checksums.sha256` and GitHub's digest and stays on GitHub's hosts; notes per branch in the manifest; `reframe tools list --available`, `reframe tools install VERSION`. Not tried on Windows or arm64 |
| C-24 Any FFmpeg archive | **Done** (2026-12-24) | M12, [0139](decisions/0139-choose-any-ffmpeg-build.md). On Linux and on Windows 10: `reframe tools install --file` finds the programs in a zip or tar, knows a pinned or listed build by its SHA-256, asks for `--allow-unknown`, and refuses each wrong archive with its own code. Installed on Windows: BtbN's shared and static zips, gyan.dev's and jellyfin-ffmpeg's |
| C-25 The FFmpeg version of a job | **Done** (2026-12-24) | M12, [0139](decisions/0139-choose-any-ffmpeg-build.md). A job's plan holds `ffmpeg_version` and `ffmpeg_build_id`, and its log names both first. F-25 shows them in the job details |

### Server (`reframe-server`, 06-web-app.md Part A)

| Step | Status | Notes |
|------|--------|-------|
| S-0 Package skeleton | **Done** | M3. FastAPI app, `ServerConfig`, desktop ready line, `--parent-pid`, health, problem+json errors. [0045](decisions/0045-m3-server-order-and-contract.md), [0054](decisions/0054-d0-spike-layout-and-parent-watch.md) |
| S-1 Security | **Done** | M3. Token and password login, `Host` / `Origin` checks, security headers, signed media URLs, path jail, filtered free filter text. [0046](decisions/0046-s1-login-sessions-jail-and-request-checks.md) |
| S-2 REST API (queue, power, tasks) | **Done** | M3. [0048](decisions/0048-queue-power-and-task-routes.md). Sleep, shut down and (web) quit are refused where they cannot work ([0103](decisions/0103-owner-decisions-before-v1.md) item 7) `PUT /api/queue/{id}` ([0150](decisions/0150-owner-changes-after-trying-m12.md)) |
| S-2 REST API (system, fs, settings, sources, preview) | **Done** (task 1d) | M3. [0049](decisions/0049-s2-system-fs-settings-sources-preview.md) |
| S-2 REST API (definitions, languages, jobs, naming, batch, presets) | **Done** | M3, extended in M6. [0050](decisions/0050-s2-jobs-batch-presets-routes.md), [0065](decisions/0065-m6-tracks-and-metadata.md) |
| S-2 facade coverage | **Done** | M3. Tests fail on a facade member that no route reaches, on an untested route, and on a path that leaves its root. [0051](decisions/0051-openapi-types-and-route-coverage.md) |
| S-3 Event WebSocket | **Done** | M3. Auth first, numbered events, throttled progress, batched logs, bounded memory per client; a stop waits at most 2 s for a client that does not read. [0047](decisions/0047-event-websocket.md) |
| S-4 Static frontend | **Done** | M4. Web mode serves the built app from `static_dir`; unsafe paths and folders are refused. [0058](decisions/0058-s4-static-frontend.md) |
| S-5 OpenAPI → TypeScript | **Done** | M3. `scripts/gen-api.sh [--check]` writes `frontend/src/api/schema.d.ts`. [0051](decisions/0051-openapi-types-and-route-coverage.md) |
| S-6 Deployment | **Done** on Linux (AMD VAAPI; Intel QSV and VAAPI 2026-11-19) | M10. Docker image, compose examples, bare-metal docs ([user/deployment.md](user/deployment.md)). NVENC in Docker checked on a GTX 1050 Ti. [0059](decisions/0059-s6-docker-image-and-bare-metal.md), [0099](decisions/0099-intel-qsv-on-linux.md), [0102](decisions/0102-nvenc-on-linux.md). Not verified: see [Not verified](#not-verified) |
| S-6 (0094 item) No FFmpeg in the Docker image | **Done** on Linux | M10. The image has no FFmpeg; it downloads into `/data`, or installs from a file. [0094](decisions/0094-docker-image-without-ffmpeg.md). *Install from file* in the web UI was not run in the container |
| S-7 Local owner mode | **Done** | M3b. `server.json`, `--owner-only`, idle exit, jobs attached to a connection. [0056](decisions/0056-s7-owner-endpoint-file-and-idle-exit.md), [0057](decisions/0057-s7-attachments-client-id-and-detach.md) |
| S-8 FFmpeg builds | Done on Linux | M10. Build list and install-from-file routes, `REFRAME_FFMPEG_BUILD`, start-up warnings. [0093](decisions/0093-ffmpeg-download-and-build-choice.md), [0094](decisions/0094-docker-image-without-ffmpeg.md) |
| S-9 FFmpeg build manager | **Done** (2026-12-24) | M12, [0139](decisions/0139-choose-any-ffmpeg-build.md). Routes for the installed builds and the releases, install by version and from a file; a web client installs no unknown archive and sets no path. `api_version` is 2. The screen is F-25 |
| S-10 Logins survive a restart | **Done** on Linux (2026-12-25) | M13, [0145](decisions/0145-android-app.md). Password mode keeps the hashes of its sessions in `<data dir>/sessions.json`, bound to the password |
| S-11 Push messages | **Done** on Linux (2026-12-28) | M13, [0145](decisions/0145-android-app.md), [0152](decisions/0152-push-messages-and-cryptography.md). Phones in `<data dir>/push.json`, a message for each notification of the queue, only to the hosts of the list (`REFRAME_PUSH_HOSTS`). Tested against a push server of the tests. A message that the server's code encrypted and signed came through Google to the owner's phone, and in the emulator the whole way works, also through ntfy |

### Frontend (`frontend/`, 06-web-app.md Part B)

| Step | Status | Notes |
|------|--------|-------|
| F-0 Scaffold | **Done** | M0. Vue 3, Vite, Pinia, PrimeVue 4, vue-i18n, the `Platform` interface. PrimeVue 4 and TypeScript 6 are held back ([0003](decisions/0003-frontend-held-back-majors.md)) |
| F-1 Design system | **Done** (Linux) | M4. Tokens, light and dark themes, density, base components, contrast and i18n checks. [0063](decisions/0063-m4-frontend-mvp.md), [0113](decisions/0113-the-spotting-list-visual-world.md) (`DESIGN.md`), [0159](decisions/0159-smooth-corners.md) |
| F-2 API layer and events | **Done** (task B) | M4. Typed client, token and cookie login, event connection with reconnect, store mirroring. [0063](decisions/0063-m4-frontend-mvp.md) |
| F-3 App shell | **Done** (task C) | M4. Login screens, rail, workspace, status bar, first-run screen, shortcuts. [0063](decisions/0063-m4-frontend-mvp.md), [0111](decisions/0111-the-season-is-the-primary-queue-action.md), [0112](decisions/0112-editor-room-at-1440-px.md), [0117](decisions/0117-one-place-to-add-to-the-queue.md) The tabs share their row ([0150](decisions/0150-owner-changes-after-trying-m12.md)) |
| F-4 Editor state | **Done** (task D) for the job target; **Done** (M7 task A) for the group target | M4, M7. Job and group editing with undo, presets, validation 250 ms after an edit. [0063](decisions/0063-m4-frontend-mvp.md), [0066](decisions/0066-m7-batch-season.md) |
| F-5 Sources panel and opening files | **Done** (task E) for the web; the desktop pickers and drop are D-4's | M4. Open files and folders, the server file browser, season groups, keyboard tree. [0063](decisions/0063-m4-frontend-mvp.md), [0114](decisions/0114-a-season-opens-as-its-group.md), [0119](decisions/0119-a-season-s-crop-title-and-new-files-before-queueing.md) |
| F-6 Summary tab | **Done** (task G) | M4, M6. Cards for source, output, picture, video, tracks, issues, estimate and job type (with *Edit in place* and *Remux only*). [0063](decisions/0063-m4-frontend-mvp.md), [0065](decisions/0065-m6-tracks-and-metadata.md), [0126](decisions/0126-the-summary-reads-as-a-receipt.md) |
| F-7 Dimensions tab, preview panel, crop magnifier | **Done** on Linux (web) | M8. Preview panel, split compare, crop overlay and magnifier, *Check crop on all frames*, live preview clip, programme strip. [0067](decisions/0067-m8-picture.md), [0110](decisions/0110-crop-review-in-every-crop-mode.md), [0123](decisions/0123-one-frame-picker-and-a-readable-strip.md). No time field in `h:mm:ss` |
| F-8 Filters tab | **Done** on Linux | M8. Filter list with presets, tunes and help, the Colorspace box with *Enable tone mapping*, custom filters checked by dry run. [0067](decisions/0067-m8-picture.md) |
| F-9 Video tab and advanced options | **Done** (M4: the Video tab; M9: the advanced panel) | Encoder picker with status and reason, rate control, command preview, advanced panel with search, custom parameters, Copy HDR metadata. [0063](decisions/0063-m4-frontend-mvp.md), [0068](decisions/0068-m9-advanced-options.md). *Add to queue* runs no dry run of custom parameters ([m9-breakdown.md](m9-breakdown.md)) |
| F-10 Audio and subtitles tabs | **Done** (M4 task I; M6 tasks A, B, C, E) | M4, M6, M7. Source and output track tables, scans, language picker, metadata and bulk edit, external subtitles, name templates, defaults dialog (also for a group). [0063](decisions/0063-m4-frontend-mvp.md), [0065](decisions/0065-m6-tracks-and-metadata.md), [0106](decisions/0106-applied-defaults-stay-with-the-open-job.md), [0109](decisions/0109-stale-track-names-and-lossless-downmix.md) |
| F-11 Chapters and tags tabs | **Done** (task F) | M6. Chapter names, markers, import, export, generation; the eight tags with variables. [0065](decisions/0065-m6-tracks-and-metadata.md) |
| F-12 Presets UI | **Done** (task J) | M4. Picker with the *modified* marker and the presets view: save, update, duplicate, rename, delete, default, import, export. [0063](decisions/0063-m4-frontend-mvp.md) |
| F-13 Batch UI | **Done** on Linux | M7. Group rows and banner, *Apply to group*, copy / paste, resolution matrix, per-file overrides, queueing a group. [0066](decisions/0066-m7-batch-season.md), [0103](decisions/0103-owner-decisions-before-v1.md), [0115](decisions/0115-matrix-cells-that-differ-from-the-shown-file.md), [0120](decisions/0120-the-matrix-shows-what-differs.md), [0127](decisions/0127-queue-only-the-files-like-the-shown-one.md). No grouping by hand ([0066](decisions/0066-m7-batch-season.md#not-built-in-m7)) |
| F-14 Queue and activity | **Done** (task K) for the web; reveal in folder is in the desktop app only | M4. Queue table, global controls, when done, countdown, job log, activity view. [0063](decisions/0063-m4-frontend-mvp.md), [0103](decisions/0103-owner-decisions-before-v1.md) *Update in queue* for an edited job ([0150](decisions/0150-owner-changes-after-trying-m12.md)) |
| F-15 Settings view | **Done** on Linux | M4, M6, M8. Tools, Encoders, Output, Queue, Appearance, Languages, Preview; each control saves at once. [0063](decisions/0063-m4-frontend-mvp.md), [0065](decisions/0065-m6-tracks-and-metadata.md), [0067](decisions/0067-m8-picture.md) |
| F-16 i18n and accessibility | **Done on Linux** (2026-11-14) | M10. An accessibility gate (axe WCAG 2.2 AA, keyboard walk, reduced motion) in the end-to-end tests. Server messages are in English. No screen reader test. [0076](decisions/0076-f16-i18n-and-accessibility-audit.md) |
| F-17 End-to-end tests | **Done on Linux** (2026-11-14) | M4 to M10. Five flows and the gate in Chromium, Firefox and WebKit (WPE on Linux, close to WebKitGTK, not the same). [0077](decisions/0077-f17-webkit.md) |
| F-18 Naming editor | **Done** | M4, M7. Template field with completion, variable chips, parsed-name panel with overrides, preview; the naming column of the matrix. [0063](decisions/0063-m4-frontend-mvp.md) |
| F-19 Range selector | **Done on Linux** (2026-11-13) | M10. Whole source, chapters, seconds or frames from the source header; per file in a group. [0074](decisions/0074-range-selector-in-m10.md), [0075](decisions/0075-the-range-in-a-group-and-the-shown-job.md) |
| F-20 FFmpeg build picker and the build-mismatch warning | Done on Linux | M10. Picker on the first-run screen and in Settings, download or install from file, mismatch notice. [0093](decisions/0093-ffmpeg-download-and-build-choice.md). The file install from the server browser is tested with a mocked install |
| F-21 Queue on small screens | **Done on Linux** (2026-12-23) | M11. Job cards with a *⋯* menu, controls and log that fit a phone, a question before *Cancel*. [0132](decisions/0132-small-screens-in-m11.md), [0143](decisions/0143-m11-small-screens-build.md) |
| F-22 Navigation, workspace and other views on small screens | **Done on Linux** (2026-12-23) | M11. Bottom bar, *Sources* / *Edit* / *Preview* switch, every view and dialog fits 320 px, *Back* closes an overlay. [0143](decisions/0143-m11-small-screens-build.md), [0144](decisions/0144-m11-changes-after-the-phone-test.md), [0162](decisions/0162-views-that-stay.md) |
| F-23 Touch | Partial | M11. Touch for crop, split, zoom, range, strip and sliders (tested in Chromium), tooltips open with a tap, 44 px targets. The owner tried it on an Android phone. Missing: an iPhone ([Not verified](#not-verified)). [0143](decisions/0143-m11-small-screens-build.md), [0161](decisions/0161-a-tint-that-does-not-wait.md) |
| F-24 Help panel | **Done** on Linux (2026-12-22) | M10b. `docs/user/` in the app with search, *Help* and `F1`; a broken page fails the build. [0134](decisions/0134-help-in-the-app-and-hosted-docs.md) |
| F-25 FFmpeg build manager | **Done** (2026-12-24) | M12, [0139](decisions/0139-choose-any-ffmpeg-build.md). The build list in Settings (install, use, remove, from a file), the first-run screen's link to it, the NVIDIA driver hint with the tried builds (not for AV1: none was tried) and the FFmpeg version in the queue's jobs. Items 1, 3, 5 and 6 of the demo run in the end-to-end tests with a local release server; the new screens are in the accessibility gate and hold at 360 px. In the installed app on Windows 10: an install from GitHub, *Use*, and a gyan.dev zip through the file dialog |
| F-26 The web UI in the Android app | **Done** on Linux (2026-12-28) | M13, [0145](decisions/0145-android-app.md). The page's side of the bridge ([contract](m13-breakdown.md#the-bridge-f-26-a-4-a-5)), the phones in Settings and the downloads through the app. Tested in Chromium at phone size with a fake bridge and a push service of the test; in the app by A-4 and A-5 |

### Desktop (`desktop/`, 07-desktop-app.md)

| Step | Status | Notes |
|------|--------|-------|
| D-0 Spike | **Done** on Linux | M3. Tauri 2 with a PyInstaller sidecar is confirmed; the spike is in `desktop/spike/`. [0001](decisions/0001-desktop-shell.md), [0053](decisions/0053-linux-first-windows-testing-phase.md), [0054](decisions/0054-d0-spike-layout-and-parent-watch.md). Windows checked in [0070](decisions/0070-windows-testing-phase.md) |
| D-1 Project scaffold | **Done** on Linux | M5. Tauri shell, capabilities and a loopback-only CSP. Identifier `hu.petidev.reframe.desktop` (D-12). [0069](decisions/0069-m5-desktop-shell.md) |
| D-2 Sidecar build | **Done** on Linux | M5. One frozen folder with `reframe-server` and the `reframe` CLI; `.deb` / `.rpm` link the CLI. The frozen-sidecar tests are skipped in CI. [0069](decisions/0069-m5-desktop-shell.md) |
| D-3 Sidecar manager | **Done** on Linux | M5. Uses a running owner or starts the sidecar, restarts it, quit flow; a private queue is said in the app. [0069](decisions/0069-m5-desktop-shell.md). Windows Job Object checked in [0070](decisions/0070-windows-testing-phase.md) |
| D-4 Desktop platform adapter | **Done** on Linux | M5. Native dialogs, drop, reveal, external player, notifications, taskbar progress. [0069](decisions/0069-m5-desktop-shell.md), [0100](decisions/0100-desktop-app-with-intel-qsv-on-linux.md). Windows taskbar progress is not verified |
| D-5 Single instance, open-with, CLI arguments | **Done** on Linux | M5. A second launch hands its files to the running app; file associations for seven extensions. [0069](decisions/0069-m5-desktop-shell.md) |
| D-6 Windows and comfort | **Done** on Linux | M5. Window state, detached preview window, theme follow, optional tray (needs a tray host on Linux). [0069](decisions/0069-m5-desktop-shell.md). The window's place is not restored on Wayland; no real Plasma tray host was checked |
| D-7 Tool bundling | **Done** on Linux and the Windows VM | M10. Packaged tools, tool status in Settings and at first run. D-10 removed FFmpeg from the packages; the Linux ones keep libva. [0002](decisions/0002-bundled-ffmpeg.md), [0072](decisions/0072-m10-bundling-packaging-smoke-tests.md). Old Mesa (Ubuntu 22.04, Debian 12) limits VAAPI |
| D-8 Packaging, signing, updates | **Partial** | M10. AppImage, deb, rpm, NSIS, MSI and the updater are built; releases are signed with GPG. Missing: in-app updates on Linux (releases list only the Windows NSIS in `latest.json`). Windows installers are unsigned ([0105](decisions/0105-release-rehearsal-and-unsigned-windows-installers.md)). A crashed web process is not restarted. The AppImage needs a GPU to play H.264 / HEVC previews. [0072](decisions/0072-m10-bundling-packaging-smoke-tests.md), [0100](decisions/0100-desktop-app-with-intel-qsv-on-linux.md), [0103](decisions/0103-owner-decisions-before-v1.md) |
| D-9 Desktop smoke tests | **Done** on Linux (an Ubuntu 22.04 container) and on the Windows VM | M10. `npm run smoke` in `desktop/`, a CI job on Ubuntu and Windows. [0072](decisions/0072-m10-bundling-packaging-smoke-tests.md) |
| D-10 Packages without FFmpeg | **Done** on Linux | M10. No package contains FFmpeg; the app downloads it or installs a file. [0093](decisions/0093-ffmpeg-download-and-build-choice.md). The Windows installers' contents were not checked by hand. The .deb and .rpm were not run on a host's Intel driver stack |
| D-11 External links from the help | **Done** on Linux (2026-12-22) | M10b. Listed hosts only; the smoke test opens a link on Linux. [0134](decisions/0134-help-in-the-app-and-hosted-docs.md). Not checked: a link from an installed AppImage or .deb, and Windows |
| D-12 The identifier `hu.petidev.reframe.desktop` | **Done** (2026-12-24) | M12. The app moves the folders of `org.reframe.desktop` at its start. An installed 0.12.0 was updated with real packages and kept the tray, the dark theme, the window and its FFmpeg: the `.deb` in a Debian 12 container, the NSIS installer on Windows 10 in a folder of the user's choice (also through the updater's own offer). A locked old folder is a log line. Not checked: a notification after the update, the MSI, the `.rpm` and the AppImage. [0146](decisions/0146-desktop-identifier.md), [0148](decisions/0148-desktop-identifier-build.md) |

### Android (`android/`, 10-android-app.md)

| Step | Status | Notes |
|------|--------|-------|
| A-0 Prototype | **Partial** (2026-12-25) | M13. Answered on the owner's phone (Android 15) and in the emulator (17 and 10): push without a Firebase project and through ntfy, certificates, cookies, safe areas, *Back*, files, log and inspection of a release build, size (0.4 MB). Missing on the phone: push while the phone sleeps for a night; the owner tests it later, and it does not hold up the release. [0151](decisions/0151-android-prototype.md) |
| A-1 Project scaffold | **Done** (2026-12-28) | M13. The CI job builds the APKs, runs the unit tests and Android's lint, and starts the app in the emulator with Android 10 and 17: [passed](https://github.com/PeterKelemen2/reframe/actions/runs/52294993492) in a manual run. Its check whether a pull request touches `android/` has run only against a fake `gh`. [0145](decisions/0145-android-app.md) |
| A-2 Server list | **Done** (2026-12-28) | M13. Unit tests, lint and the instrumented tests in the emulator with Android 10 and 17; tried by hand in both against `dev-server.py`. CI passed on 2026-12-29. Not checked: a real phone, a backup or transfer on a device. [0145](decisions/0145-android-app.md), [0153](decisions/0153-android-server-list.md) |
| A-3 Certificates | **Done** (2026-12-28) | M13. Unit tests, lint and the instrumented tests: in the emulator with Android 17 a real WebView (page, images, `fetch`, frames, `wss://`) against TLS servers in the test, with Android 10 and 17 the app's own requests. Tried by hand with Android 17 against a real server behind nginx, also with a CA that the user installed. CI passed on 2026-12-29. Not checked: a real phone, WebView 119 to 148. [0145](decisions/0145-android-app.md), [0155](decisions/0155-android-certificate-memory.md) |
| A-4 The web UI in the app | **Partial** (2026-12-28) | M13. Built. Unit tests, lint and the instrumented tests in the emulator with Android 17 (WebView 149) and 10 (WebView 162), also `RealPageTest`: this branch's page from a real server, run by `real-page-test.sh` and not by CI. The demo by hand with the signed release build, in a phone and a tablet with Android 17 and in Android 10. A release build's log of a login has no password and no cookie. CI passed on 2026-12-29. Missing: the demo and the check of `chrome://inspect` on the real phone. Not checked: WebView 119 to 148. [0145](decisions/0145-android-app.md), [0157](decisions/0157-android-page-window.md) |
| A-5 Notifications | **Partial** (2026-12-29) | M13. Built. Unit tests, lint and the instrumented tests in the emulator with Android 17 (WebView 149) and 10 (WebView 162), also `RealPageTest`, which turns the switch on and off against a real server; CI does not run that one. By hand in the emulator against a real server: messages of a finished and a failed job and of "Queue finished" through Google (also with the app's process gone, and after a restart of the phone) and through ntfy, two servers, each way to stop the messages, a phone without Google services. A release build's log of a login, a registration and a message has no password, cookie, push address or key. CI passed on 2026-12-29. Missing: the "Done when" on the real phone. Not checked: a split screen, WebView 119 to 148, UnifiedPush apps other than ntfy. [0145](decisions/0145-android-app.md), [0158](decisions/0158-android-notifications.md) |

### Quality and release (09-quality-and-release.md)

| Step | Status | Notes |
|------|--------|-------|
| Q-1.1 CI matrix | **Done**; passes on GitHub (2026-11-24) | M0. Ubuntu and Windows, the tests in parts, browsers in shards, a desktop smoke job. [0104](decisions/0104-faster-ci-test-runs.md), [0129](decisions/0129-python-3.14-only.md), [0136](decisions/0136-ci-on-main-skips-what-the-pull-request-tested.md), [0137](decisions/0137-no-ci-for-documents-alone.md) |
| Q-1.2 Pinned FFmpeg in CI | **Done** | M0. `tools/ffmpeg.toml` pins n9.1 (default) and n8.1.3 (compat), checked by SHA-256 ([0130](decisions/0130-pin-ffmpeg-9-1.md)). BtbN keeps month-end builds for 2 years: re-pin or mirror before about 2028-09 |
| Q-1.3 Dependency updates and audits | **Done** | M0. Dependabot, `pip-audit`, `npm audit --audit-level=high` |
| Q-1.4 Windows verification run | **Done** | M10. Run on Windows 10 VMs; the defects were fixed or recorded. [0070](decisions/0070-windows-testing-phase.md), [0072](decisions/0072-m10-bundling-packaging-smoke-tests.md) |
| Q-2.1 Fixtures and fake FFmpeg | **Done** | M0. `scripts/make-testdata.py` and the fake ffmpeg / ffprobe in `testing/reframe_testing/`. [0004](decisions/0004-shared-testing-package.md), [0032](decisions/0032-analysis-scans-and-their-fixtures.md) |
| Q-2.2 Recorded probes | **Done** | `testdata/probes/`. The TrueHD Atmos, DTS-HD MA, DTS:X, PGS and DV probes are synthesised from real output, not recorded from real files. Replace them when you can. [0006](decisions/0006-probe-recordings-and-roles.md) |
| Q-2.3 API contract check | **Done** | M3. The `api-contract` CI job runs `gen-api.sh --check`. [0051](decisions/0051-openapi-types-and-route-coverage.md) |
| Q-2.4 Local samples suite | Not started | |
| Q-3 Performance budgets | **Partial** | M10. Checked: probe budgets, the 4K source frame, the desktop cold start (1.07 s Linux, 1.38 s on a Windows VM, about 4.7 s on a slow laptop CPU). Not measured: server ready, `jobs/validate` time, UI reaction. No PR comment on a regression. [0071](decisions/0071-server-start-and-windows-cold-start.md) |
| Q-4 Logging and diagnostics | **Done** on Linux (2026-11-14) | M10. JSON app log, log level in Settings, **Copy diagnostics** without secrets. No diagnostics CLI command or open-logs button. [0078](decisions/0078-q4-logging-and-diagnostics.md) |
| Q-5 Release process | **Done** on Linux (2026-11-14) | M10. One version, changelog, release workflow, sources release, notices; `v0.9.0` to `v0.12.0` released. Some licence texts are missing ([Open](#open)). [0073](decisions/0073-gpl-corresponding-source-per-tool-pin.md), [0079](decisions/0079-q5-release-process.md), [release.md](release.md). No PyPI for v1 |
| Q-6.1 Test module loaders (A) | Done on Linux (2026-11-16) | M10. [0083](decisions/0083-simplification-step-before-v1.md), [simplify/](simplify/README.md) |
| Q-6.2 Shared test helpers (A) | Done on Linux (2026-11-16) | M10. Shared helpers in `reframe_testing`. Some copies stayed |
| Q-6.3 CLI (A) | Done on Linux (2026-11-16) | M10. Duplicate CLI code removed, help unchanged |
| Q-6.4 Definitions and analysis (A) | Done on Linux (2026-11-16) | M10. The definitions linter moved to `reframe_testing` |
| Q-6.5 Validation (A) | Done on Linux (2026-11-16) | M10. Dead names and duplicate fix code removed |
| Q-6.6 Batch (A) | Done on Linux (2026-11-16) | M10. One `resolve`, one lint entry point |
| Q-6.7 Tools discovery and small dead members (A) | Done on Linux (2026-11-16) | M10. Dead and test-only members removed |
| Q-6.8 Probe (A) | Done on Linux (2026-11-16) | M10. Shared probe helpers and language-tag check |
| Q-6.9 Queue, jobs and tasks (A) | Done on Linux (2026-11-16) | M10. Dead members removed, shared protocols and test stubs |
| Q-6.10 Command, capabilities and shared tables (A) | Done on Linux (2026-11-16) | M10. Shared tables and helpers |
| Q-6.11 Settings and preset stores (B) | Done on Linux (2026-11-16) | M10. [0085](decisions/0085-unused-preset-and-facade-members-removed.md) |
| Q-6.12 Windows-only paths (B; Windows VM) | Done on Linux and the Windows VM (2026-11-17) | M10. One Windows file retry (`reframe.fsretry`), shared helpers |
| Q-6.13 Probe and metadata (B) | Done on Linux (2026-11-16) | M10. `probe_hash` is no longer written ([0086](decisions/0086-probe-hash-no-longer-written.md)) |
| Q-6.14 Folder probe, language list, server leftovers (B) | Done on Linux (2026-11-16) | M10. [0089](decisions/0089-folder-probe-and-language-list-removed.md) |
| Q-6.15 Batch API and the draft path (B) | Done on Linux (2026-11-16) | M10. [0090](decisions/0090-batch-api-and-draft-path.md) |
| Q-6.16 Validation rules (B) | Done on Linux (2026-11-16) | M10. [0087](decisions/0087-no-unknown-container-check.md) |
| Q-6.17 Tool runner and platform (B) | Done on Linux (2026-11-16) | M10. [0088](decisions/0088-runner-options-and-little-endian-dbus.md) |
| Q-6.18 Task manager and capability service (B) | Done on Linux (2026-11-17) | M10. Simpler task limits and capability cache writes |
| Q-6.19 Definitions fields (B) | Done on Linux (2026-11-16) | M10. Dead definition fields removed |
| Q-7.1 Validation and batch (A) | Done on Linux (2026-11-17) | M10. Redundant tests removed. [0091](decisions/0091-test-trimming-step.md), [test-audit/](test-audit/README.md) |
| Q-7.2 Queue and analysis (A) | Done on Linux (2026-11-17) | M10. Redundant tests removed |
| Q-7.3 Probe, metadata and languages (A) | Done on Linux (2026-11-17) | M10. Redundant tests removed |
| Q-7.4 Command, capabilities, dimensions and definitions (A) | Done on Linux (2026-11-18) | M10. Redundant tests removed |
| Q-7.5 Server, CLI, naming and preview (A) | Done on Linux (2026-11-18) | M10. Redundant tests removed |
| Q-7.6 Tools, platform and the testing package (A) | Done on Linux (2026-11-18) | M10. Redundant tests removed |
| Q-7.7 Speed (A) | Done on Linux (2026-11-18) | M10. Faster full test run |
| Q-7.8 Validation grids and cases (B) | Done on Linux (2026-11-18) | M10. Smaller validation grids |
| Q-7.9 One validity test per built-in preset (B) | Done on Linux (2026-11-18) | M10. One test with subtests per preset |
| Q-7.10 Server, CLI, naming and preview merges (B) | Done on Linux (2026-11-18) | M10. Tests merged |
| Q-7.11 Batch, command and probe merges (B) | Done on Linux (2026-11-18) | M10. Tests merged |
| Q-7.12 Shared helpers in tools, platform and the testing package (B) | Done on Linux (2026-11-18) | M10. Shared test helpers |
| Q-7.13 Speed (B; Windows VM for the launcher) | Done on Linux and the Windows VM (2026-11-18) | M10. A 600 s per-test timeout, cached queue test media. The CLI tests still poll (not changed) |
| Q-8 User docs | Partial | M10b. The pages in `docs/user/` are written and the owner accepted them. Missing: pictures, and trying the desktop app's procedures, Windows, an NVIDIA or AMD card, Docker, the reverse proxy and the systemd unit. [0134](decisions/0134-help-in-the-app-and-hosted-docs.md), [0138](decisions/0138-user-docs-for-readers-who-know-video-basics.md) |
| Q-9 Hosted docs | **Done** (2026-12-22) | M10b. `website/` and `docs.yml`; `https://reframe.petidev.hu/docs/`. [0134](decisions/0134-help-in-the-app-and-hosted-docs.md) |
| Q-10 Tests with other FFmpeg builds | Partial | M12, [0139](decisions/0139-choose-any-ffmpeg-build.md). The core tests pass with the newest 7.1, 8.0, 8.1, 9.0 and 9.1 release on Linux; notes on the builds and the tried releases in the help; NVENC tried with 8.1 and 7.1 on driver 580. The weekly job (`ffmpeg-releases.yml`) ran on GitHub on 2026-12-29: 7.1, 8.0 and 9.0 pass; the newest 9.1 and 8.1 builds (2026-12-29) have other x265 values for the presets *slow* to *placebo*, and the 8.1 one lacks NVENC options, a profile and a tune that its version had before. The pinned builds are older and not affected. Missing: the tables for these builds, and no driver from 470 to 569 was tried on Linux (on Windows: 566.36, through Reframe) |
| Q-11 The Android release | **Partial** (2026-12-28) | M13. The release workflow builds the APK, signs it outside Gradle, checks it and adds it to the release and `SHA256SUMS`; the APK carries its libraries' notices; `docs/release.md` has the key. The signing steps ran on the laptop with a throwaway key; in the emulator (Android 10 and 17) a higher version installed over the one before and kept its server, and another key was refused. The owner made the key on 2026-12-30; its certificate's SHA-256 is in `docs/release.md`. Missing: a run on GitHub and the update on the real phone. [0145](decisions/0145-android-app.md), [0156](decisions/0156-android-release-signing.md) |
| Q-12 Docs for the Android app and Traefik | **Partial** (2026-12-29) | M13, [0145](decisions/0145-android-app.md). [deployment.md](user/deployment.md) has nginx and Traefik, bare and in Docker, HTTP and HTTPS; each was run with a self-signed certificate. [android.md](user/android.md) and the pages that name the app are written, from the app's code and, for unverified apps, from Google's pages of 2026-12-29. Missing: a person who has not seen the app installs it with the page. Google's steps for allowing unverified developers were not tried on a phone |
| Q-13 Tests on ARM | Not started | Before v1.0.0, [0149](decisions/0149-back-the-arm64-claim.md). The `linux/arm64` image is published, but no run on ARM is recorded |
| Q-14 Screenshots of every screen | **Partial** (2026-12-30) | M13, [0160](decisions/0160-screenshots-of-every-screen.md). Built: `scripts/screenshots.sh`, 420 pictures of 101 screens in 7.5 min on the laptop, the page, and the gate that fails on console errors. Two full runs of the same code: 418 the same bytes, 2 `slight`. In one of ten full runs `settings-preview` failed; the reason was not recorded, and 14 repeats and three full runs after it passed. Five screens taken alone match the full run. A run stopped with Ctrl+C left no container, server or folder. A changed button and card were marked on the right screens and on no other. The page was tried from the disk in Chromium and Firefox. Missing: a comparison with a run of another day, and the owner's look through the page. Not on a picture: what only the desktop shell shows, and a few parts listed in the [suite's README](../frontend/e2e/screens/README.md) |

## Features

This table maps the product features ([01 §Must-have](plan/01-scope.md#must-have-for-v1) and the
parity table) to what exists.

| Feature | Status | What exists |
|---------|--------|-------------|
| Rich audio and subtitle information, role detection | **Done** | Codec names, bitrate with its source, roles with evidence, flags, event counts; **Measure**, event count and loudness scans; CLI and UI |
| Source open (file, folder of files) | **Done** on Linux | CLI (`encode` and `name` take folders), the web sources panel and file browser, desktop dialogs, drag-and-drop and open-with |
| HDR information | **Done** on Linux | HDR10, HDR10+, HLG, Dolby Vision profile, mastering display and MaxCLL; HDR → SDR tone mapping; HDR10 kept in x265, SVT-AV1 and hardware encodes. HDR10+ / Dolby Vision handling is after v1 |
| Tool paths and bundled FFmpeg | **Done** on Linux and the Windows VM | Discovery with overrides, `reframe tools fetch`, the build picker and first-run screen. The packages contain no FFmpeg. Reframe needs no MKVToolNix or MediaInfo |
| Languages (search, codes, display) | **Done** | Core module, the language picker and Settings → Languages (favourites). Only a preset names the languages of the tracks to keep ([0163](decisions/0163-only-a-preset-names-languages.md)) |
| Non-blocking encoder detection with fallbacks | **Done** on Linux | Background detection, plain reasons, cache, closest-match fix, in CLI and UI. See [Not verified](#not-verified) |
| Presets (built-in, user, import/export) | **Done** | 26 built-ins, user presets, CLI and UI, save a batch group as a preset. HandBrake preset import is after v1 |
| Range, Dimensions, Filters, Video, advanced encoder options | **Done** | Core maths, definitions, builder and validation; the Video, Dimensions and Filters tabs, the advanced panel and the Range selector |
| Audio and subtitle output tracks, audio defaults, track rules | **Done** on Linux | Selection by language, codec rules with reasons, foreign audio search, burn-in, rules for groups; the tabs and the defaults dialog |
| Track metadata editing, remux-only and metadata-edit jobs | **Done** | Languages, names and six flags; BCP 47; remux; in-place edits with Reframe's own writer and a re-probe check |
| Chapters, tags | **Done** | Copy, rename, generate, import and export chapters; eight tags with naming variables |
| Output naming (variables, release-name parsing, templates) | **Done** on Linux | `reframe name`, templates, collision setting, the naming editor, the matrix's naming column |
| Queue, logs, when done, sleep inhibit | **Done** on Linux | One persistent shared queue, logs, pause / resume / retry, parallel jobs, when done, notifications; queue view, `reframe queue`, taskbar progress |
| Batch / season mode | **Done** on Linux | Grouping, one edit for a group, resolution matrix, per-file overrides, `reframe batch` |
| Crop preview, filter preview, live preview clip | **Done** on Linux (web) | Frame strip, split compare, crop magnifier, preview clip, detached window on the desktop. Missing: burned-in subtitles on output frames; crop detection for files of *Add all open files* that the editor did not show |
| Web app | **Done** on Linux | The editor, queue, presets, settings and batch views, on desktop and phone layouts, with in-app help |
| Desktop app | **Done** on Linux | The Tauri shell, packages and smoke tests (D-1 to D-11). In-app updates on Linux are missing (D-8) |

## What you can run today

```sh
uv run reframe probe FILE            # every track: codec, channels, bitrate + source, language, title, roles, flags
uv run reframe probe --json FILE     # the MediaSource model as JSON
uv run reframe encoders              # encoder statuses: the cached result at once, then the re-check
uv run reframe plan FILE [--preset NAME] [-o OUT]       # the issues, then the FFmpeg command
uv run reframe encode FILE|DIR… [--preset NAME] [-o OUT] [-r]   # one job per media file, progress and ETA
uv run reframe name PATH… [--template T]                # name source, parsed fields, output name
uv run reframe batch DIR… [--preset NAME] [--level L] [--dry-run] [-r] [--json]   # season mode: groups, the resolution matrix, encode
uv run python -m reframe.tools       # which ffmpeg / ffprobe is used, and why
uv run reframe tools status [--json]   # the same, plus the number of installed builds; exit 4 without ffmpeg / ffprobe
uv run reframe tools fetch [--build NAME] [--file ARCHIVE] [--platform P]   # an offered FFmpeg build into <data dir>/tools/builds/<id>
uv run reframe tools list|use ID|remove ID   # the installed FFmpeg builds
uv run reframe presets list [--json]   # built-in and user presets, * = default
uv run reframe presets export [NAME…] [-o FILE]   # no names: every user preset
uv run reframe presets import FILE|- [--on-conflict rename|replace|skip]   # - reads stdin
uv run reframe queue list|log|pause|resume|cancel|retry|remove …   # the shared queue of this data folder
uv run python scripts/make-testdata.py
uv run --no-project python scripts/fetch-tools.py
uv run pytest                        # all Python tests; -m "not needs_gpu" leaves out the GPU ones
uv run reframe-server --mode web --auth token --media-root DIR --output-root DIR   # the API on loopback; docs at /api/docs
scripts/gen-api.sh [--check]         # OpenAPI → frontend/src/api/schema.d.ts (--check: fail on a diff)
cd frontend && npm run build:web && cd .. && uv run python scripts/dev-server.py --port 8700 --fixtures multitrack,season
                                     # the web app on fixtures in a private home; prints the URL with its token
uv run python desktop/sidecar/build.py && cd desktop && npm ci && npx tauri build --debug --no-bundle
                                     # the desktop app (frozen sidecar, then the debug binary reframe-desktop)
```

The default preset is *H.265 MKV 1080p*. Without `-o`, the output name comes from the naming
template, next to the source. The queue is saved in `<data dir>/queue.sqlite3`. One process
runs every job ([0042](decisions/0042-one-scheduler-process-and-cli-clients.md)): a CLI
hands its jobs to the server or desktop app that owns the queue, or starts one.

## Not verified

- **Small screens on real devices** (F-23): tested with Playwright's phone emulation, and by the
  owner on an Android phone ([0144](decisions/0144-m11-changes-after-the-phone-test.md)). Which
  of the following they tried is not recorded. No iPhone was available. Not shown by emulation:
  Android's *Back*, pull to reload, the on-screen keyboard, the browser's moving bar, notches,
  TalkBack and VoiceOver, a finger's drag in WebKit. iOS Safari asks no question before a page
  with edits is left.
- **Windows** ([0070](decisions/0070-windows-testing-phase.md)): tested on Windows 10 VMs and in
  CI. Not run: Windows 11, two monitors, the magnifier's update rate with a GPU, AMF, and the
  file protection of `server.json` and `auth.json` (folder ACL; mock-tested). NVENC was checked
  on a GTX 1050 Ti ([0093](decisions/0093-ffmpeg-download-and-build-choice.md)) and QSV on a
  UHD 620 ([0095](decisions/0095-qsv-takes-software-frames.md)).
- **File identity** ([0041](decisions/0041-core-complete-review.md)): the name checks compare
  `(st_dev, st_ino)`. A volume that reports `st_ino` 0 is mock-tested only.
- **macOS**: nothing has run.
- **ARM** (Q-13): the `linux/arm64` Docker image is built and published. No start, encode or FFmpeg
  install on ARM is recorded.
- **FFmpeg build manager in a browser** (F-25): the tests use a local release server and fake
  builds, and reach the desktop question through a desktop-mode server in a browser. GitHub, a
  gyan.dev zip and the installed app on Windows 10 were tried by hand on 2026-12-24.
- **Tests that skip on Windows**: the `reframe-server` SIGINT subprocess test and the read-only
  config folder test.
- **The Android app** (A-2 to A-5): the emulator with Android 10 and 17, and a tablet. Not checked: the
  demo on the real phone, a real tablet, TalkBack, a split screen, WebView 119 to 148. In CI most of
  the instrumented tests skip on Android 10, whose image has WebView 74; `RealPageTest` runs only by
  hand.
- **CI** does not run the libplacebo and GPU tests. The MKVToolNix oracle tests run on Ubuntu only.
- **GPU encoders**:
  - AMD RX 7600 on Linux: VAAPI and AMF work.
  - NVENC: GTX 1050 Ti on Linux and Windows ([0102](decisions/0102-nvenc-on-linux.md)), RTX 4060
    on Linux ([0140](decisions/0140-nvenc-choices-that-an-rtx-4060-refuses.md),
    [0141](decisions/0141-nvenc-av1-has-no-weighted-prediction.md)). Pascal refuses some advanced
    options at run time that validation lets through (B-frames, `b_ref_mode`, `refs`, temporal
    AQ, tune `uhq`). Not verified: AV1 CQ at 2160p, other GeForce series.
  - QSV: UHD 620 on Windows and Linux ([0099](decisions/0099-intel-qsv-on-linux.md)). Not
    checked: Tiger Lake and newer, Arc, AV1.
- **Docker** ([0059](decisions/0059-s6-docker-image-and-bare-metal.md)): Intel from Tiger Lake on,
  Caddy, ufw, rootless Docker and Podman. The published image with `compose.nvidia.yml` has not
  run on an NVIDIA host.
- **Desktop on Linux**: a real Plasma tray host, taskbar progress and open-with in a real Plasma
  session; 4K 10-bit AV1 previews in the AppImage may stutter (software decoding).
- **Sleep inhibit**: KDE Plasma 6 (no real suspend) and a Windows VM. Not GNOME or other desktops.
  Real power actions were never run.
- **Accessibility with assistive technology**: no screen reader (Orca, NVDA) was used
  ([0076](decisions/0076-f16-i18n-and-accessibility-audit.md)).

## Known limits

The user-facing list is [user/known-limits.md](user/known-limits.md). The limits below are for
developers. Lists of nits from each milestone are in the breakdown files.

Windows:

- After a hard kill of the app, a job's `.part` file stays until the next start
  ([0070](decisions/0070-windows-testing-phase.md)).
- The config and data folders are one folder, so the server shows a data path as `<config>\…`.
- With the default `LongPathsEnabled` 0, paths of 260 characters or more are refused. Reframe says
  so; the installer cannot turn it on ([0070](decisions/0070-windows-testing-phase.md),
  [0072](decisions/0072-m10-bundling-packaging-smoke-tests.md)).
- The desktop cold start misses 2 s on a slow CPU
  ([0071](decisions/0071-server-start-and-windows-cold-start.md)).
- The `compat` FFmpeg (8.1) crashes now and then with Detelecine; the `default` build (9.1) does
  not (`testdata/README.md`).
- Two new outputs named through a mapped drive and through its UNC path are one file only when
  `realpath` resolves the drive ([0040](decisions/0040-batch-engine-and-reframe-batch.md)).

Core ([0041](decisions/0041-core-complete-review.md) lists more):

- An external subtitle event on screen at the range start is dropped. A copied audio track can
  lose a frame at the start of a range. A converted external subtitle with a negative offset in a
  remux is not fixed. `fps=` in a custom filter chain is not followed
  ([0013](decisions/0013-command-builder-details.md)).
- `av1_amf` pads some sizes (1920×1080 is written as 1920×1082), with no validation note. Six
  decode-only PCM / DSD codecs are refused in MKV without a test file
  ([0010](decisions/0010-definitions-filters-and-containers.md)).
- x264 / x265 cross-option rules do not read custom parameters. Levels are checked for x265 and
  NVENC, not x264 ([0014](decisions/0014-validation-rules-and-severities.md)).
- x265 4.3 with deblocking off never finishes a picture narrower than about 256 px. A quoted name
  such as `scaling-list='default'` is refused
  ([0035](decisions/0035-advanced-option-sets-and-dry-run.md)).
- A source layout of 3 to 6 channels uses the 5.1 bitrate table.
- A source whose every audio track is a commentary or description gets no audio track and no
  issue with `commentary = drop` ([0031](decisions/0031-audio-and-subtitle-selection-stage.md)).
- Roles from per-episode statistics are not compared, so an untitled signs track differs from the
  full track only by its order. Two output names that differ only in case are one file
  ([0040](decisions/0040-batch-engine-and-reframe-batch.md)).
- A CLI run drops a hard-linked second source without a message (by design).
- A silent track shorter than 3 s fails a loudness-normalised encode
  ([0016](decisions/0016-queue-and-job-runner.md)).
- The queue's saved file key can be out of date if a link or file changes while a job waits.
  After a 10 s wait, the wait for a killed process has no bound
  ([0016](decisions/0016-queue-and-job-runner.md)). A volume serial number of 0 with real file
  indexes is not treated specially.
- A `mov_text` sample with no text but style boxes would count as an event. Not checked: the PGS
  subtitle scan in M2TS, and a frame-cache hit that reads only the PNG header
  ([0032](decisions/0032-analysis-scans-and-their-fixtures.md),
  [0033](decisions/0033-preview-frames-crop-and-clips.md)).
- Two Reframe processes can edit one file at once, and a power cut during a long header switch can
  tear it ([0080](decisions/0080-own-matroska-header-writer.md)).

Server and web ([0052](decisions/0052-m3-server-review.md)):

- Job logs are sent as written. A file found through a link in a folder is listed under its
  target. In web mode a preview of an in-place draft is refused (403). An anonymous request with
  a body gets 401.
- A logged-in web client can keep a CPU busy with a looping expression in allowed filter text
  ([0046](decisions/0046-s1-login-sessions-jail-and-request-checks.md)).
- A source-track table in another window is not refreshed after **Measure**. A subtitle
  inspection is kept for the page's life. Presets have no version check, so a save can be lost
  ([m6-breakdown.md](m6-breakdown.md#where-m6-ended-2026-11-01)).
- The language picker offers the server's list (no ISO 639-3-only languages), though the server
  accepts any well-formed tag ([0065](decisions/0065-m6-tracks-and-metadata.md)).
- A source without chapters shows *modified* at once under a preset with `generated` chapter
  names. An imported chapter file's times are not used. A tag value is limited to 3000 characters;
  the Windows command-line limit was not checked.
- An output that another waiting job claims is reported only when the job is added
  ([m4-breakdown.md](m4-breakdown.md)).

Desktop ([0069](decisions/0069-m5-desktop-shell.md)):

- On Wayland a second launch opens its file but does not take the keyboard focus. Two launches at
  once both start a sidecar before the single-instance check.
- A private queue does not switch back to a shared owner that appears later.
- On Linux the notification's app name is `reframe-desktop`. Window and tray texts are English.
- The editor is cramped where display scaling leaves less than 1100×700, for example at 1366×768
  with 125 % ([0070](decisions/0070-windows-testing-phase.md)). Hiding the preview helps.

## Open

- **NVENC AV1** testing is postponed with no date; no card is available. Open: whether AV1 needs
  4 B-frames for the temporal filter, whether it refuses the reserved levels, and the changed
  H.265 quality test ([0141](decisions/0141-nvenc-av1-has-no-weighted-prediction.md)).
- **Licence texts** of CPython's own libraries, the AppImage's `AppRun` and GTK hook, and the
  Windows-only parts are not in the notices; each has its name and source link
  ([0079](decisions/0079-q5-release-process.md) item 12). On the release checklist.
- **Text resize** (WCAG 1.4.4): a 20 px browser font was tried for a few views only
  ([0143](decisions/0143-m11-small-screens-build.md)).
