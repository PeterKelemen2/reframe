# 09 — Quality and Release

## Q-1 Continuous integration

- [ ] **Q-1.1** GitHub Actions matrix: `ubuntu-latest` and `windows-latest`.
  - Python: `uv sync --frozen`, `ruff check`, `ruff format --check`, `mypy` (strict on
    `reframe`), `pytest -m "not needs_gpu"`. Python 3.14 runs it in three parts per platform,
    with a worker per vCPU ([decision 0104](../decisions/0104-faster-ci-test-runs.md)). 3.14
    is also the minimum, so no other Python runs
    ([decision 0129](../decisions/0129-python-3.14-only.md)).
  - Frontend: `npm ci`, `oxlint`, `oxfmt --check`, `vue-tsc --noEmit`, `vitest run`.
  - It runs on pull requests and on `main`. A merge whose files its pull request has just tested
    is not tested again ([decision 0136](../decisions/0136-ci-on-main-skips-what-the-pull-request-tested.md)),
    and changes to documents alone start no run
    ([decision 0137](../decisions/0137-no-ci-for-documents-alone.md)).
- [ ] **Q-1.2** FFmpeg in CI: the same pinned build that ships, from `tools/ffmpeg.toml`
      ([02 §Bundled FFmpeg](02-architecture.md#bundled-ffmpeg)). Cached and checksum-verified,
      so tests run against the shipped binaries and do not change when the runner image changes.
      One extra job tests the override path with a different FFmpeg build.
- [ ] **Q-1.3** Dependency updates (Renovate or Dependabot), `pip-audit`, `npm audit` (high
      severity fails the build).
- [ ] **Q-1.4** Windows verification run
      ([decision 0043](../decisions/0043-plan-review-before-m3.md) item 1). Nothing is pushed,
      so GitHub Actions does not run. The Python and frontend commands of `ci.yml` run on
      Windows 10 or 11 by another route: by default a Windows machine or VM that the owner
      provides; a push to a private remote only if the owner allows it (01 open question 5).
      Done when: the commands pass on Windows, or each failure is fixed or recorded; the
      date, the machine and the result are in `docs/status.md`. It runs once, in the
      [Windows testing phase](08-roadmap.md#windows-testing-phase) at the start of M10
      ([decision 0053](../decisions/0053-linux-first-windows-testing-phase.md)); no earlier
      milestone waits for it.

## Q-2 Test strategy

| Layer | Tool | What | Where |
|-------|------|------|-------|
| Pure units | pytest + hypothesis | dimensions, fingerprints, rule resolution, language mapping, progress parser | `C-5`, `C-12`, `C-6`, `C-11` |
| Snapshots | syrupy | `MediaSource` from recorded ffprobe JSON, `EncodePlan` for ≥ 40 jobs, JSON Schemas | `C-2`, `C-3`, `C-7` |
| Integration | pytest + real FFmpeg | encode fixtures and re-probe the outputs. Queue lifecycle. Metadata edits | `C-7`, `C-11`, `C-13` |
| Fault injection | **fake FFmpeg** | a small Python script in the place of `ffmpeg`/`ffprobe` that sleeps, hangs, crashes, or prints driver errors. Selected by env var | `C-1`, `C-4`, `C-11` |
| API | httpx AsyncClient + WebSocket test client | every route, auth, path jail, event coalescing | `S-1`–`S-3` |
| Frontend units | Vitest + Vue Test Utils | stores, `Field`, `CropMagnifier` maths, `LanguagePicker` search | `F-*` |
| End-to-end | Playwright (Chromium + WebKit; from M11 also at phone size) | the 4 flows in `F-17`, each added in the milestone of its screens (M4, M6, M7, M8); the phone layout and touch | `F-17`, `F-21`–`F-23` |
| Screenshots | Playwright, Chromium in its container; on a developer's computer, not in CI | every screen in both themes, compared with earlier pictures | `Q-14` |
| Desktop smoke | tauri-driver | start, open, encode, quit with no orphan processes | `D-9` |
| GPU | manual / self-hosted runner, `needs_gpu` marker | NVENC, QSV, VAAPI detection and short encodes | `C-4` |

- [ ] **Q-2.1** Fixture generator (below) and the fake FFmpeg.
- [ ] **Q-2.2** Recorded real-world ffprobe JSON in `testdata/probes/` (anonymised file names),
      for codecs that cannot be generated (TrueHD Atmos, DTS:X, PGS, DV). Until true recordings
      exist, these are synthesised from real output: the real ffprobe JSON of the closest file
      FFmpeg can make, with only the fields FFmpeg cannot generate edited, each edit documented
      in `testdata/probes/index.json` (decision 0006).
- [ ] **Q-2.3** API contract check: regenerate `schema.d.ts` and fail on any diff.
- [ ] **Q-2.4** Optional local suite on your own files: `REFRAME_SAMPLES=/path pytest -m samples`.
      It is never run in CI.

Every pytest run is parallel: `pytest-xdist` `-n auto` is in `addopts` (a full run takes about 6
minutes on 12 cores instead of about 35; `-n auto` starts one worker per physical core, 6 there,
[decision 0091](../decisions/0091-test-trimming-step.md)). `-n 0` runs in one process. The `benchmark` tests skip
under xdist and run in one process (`-n 0`) in the CI benchmark job
([decision 0084](../decisions/0084-parallel-test-runs-with-pytest-xdist.md)).

### Test media

`scripts/make-testdata.py` generates small files (≤ 5 s, low resolution) with FFmpeg `lavfi`
sources, so the repository holds no large binaries. One fixture is 4K on purpose: the HDR10
source of the C-10 frame budget (`hdr10-4k`, about 6 MB, generated and never committed;
[decision 0030](../decisions/0030-core-complete-contract.md)):

| Fixture | How |
|---------|-----|
| Multi-track MKV | `testsrc2` + several `sine` tracks (a different tone per track) with languages, titles and dispositions (`default`, `comment`, `hearing_impaired`) |
| Text subtitles | SRT/ASS generated from text templates. ASS with an attached open-licence font |
| Bitmap subtitles | VobSub (`dvdsub` encoder). PGS written as `.sup` by `reframe_testing/pgs.py` (FFmpeg has no PGS encoder), with forced and non-forced events ([0032](../decisions/0032-analysis-scans-and-their-fixtures.md)) |
| Lossless audio without a bit rate | DTS-HD MA 5.1 (XLL, no core) written by `reframe_testing/dts.py` (FFmpeg's `dca` encoder writes a DTS core only), copied into Matroska, which has no statistics tags (M6 demo 1; [0032](../decisions/0032-analysis-scans-and-their-fixtures.md)) |
| Letterbox / changing aspect | `testsrc2` padded with black bars. A second segment with different bars, concatenated |
| Anamorphic | 720×480 with SAR 32:27 |
| Interlaced | `interlace` filter + `setfield=tff` |
| VFR | concatenated segments at different frame rates |
| HDR10 | 10-bit x265 with `master-display` / `max-cll` |
| Chapters | FFMETADATA input |
| Season set | 12 copies of the multi-track MKV. One has an extra commentary track. One is missing the second audio track. Names follow `Show.S01E01.Title.mkv` |
| Batch example seasons | 04 §Example: 12 episodes with `jpn` TrueHD 5.1 (FFmpeg makes no 7.1 and no Atmos), `eng` DTS-HD MA 5.1, ASS "Signs & Songs" (forced) and "Full"; E05 with an extra commentary, E11 without the dub and with another signs title; a second season of 3 episodes ([0040](../decisions/0040-batch-engine-and-reframe-batch.md)) |

## Q-3 Performance budgets

| Operation | Budget |
|-----------|--------|
| Server ready (web) | < 1 s (encoder detection runs after) |
| Desktop cold start to interactive UI | < 2 s on SSD |
| Probe of one local file | < 500 ms |
| Probe of a 24-file season folder | < 5 s |
| Source frame (4K) | < 2 s cold, < 50 ms cached |
| `jobs/validate` server time | < 50 ms |
| UI reaction to an edit | < 100 ms (validation is debounced and async) |
| Events during a 4-job parallel encode | ≤ 4 progress messages per second per job |

The desktop cold start holds on Linux (1.07 s) and on a Windows 10 VM on a desktop CPU
(1.38 s median, 6 processors). On a Windows 10 VM on a laptop CPU it took about 4.7 s, a known
limit for slow machines ([decision 0071](../decisions/0071-server-start-and-windows-cold-start.md),
"Follow-up").

Benchmarks run in CI as a non-blocking job. A regression of more than 20 % comments on the PR.

## Q-4 Logging and diagnostics

- [x] Structured logs (JSON lines) in `<data>/logs/reframe.log`, with rotation. Log level is set
      in Settings.
- [x] Per-job logs (`C-11`), sidecar log (`D-3`).
- [x] **Copy diagnostics** in Settings: app version, OS, tool versions and build flags, encoder
      statuses with reasons, settings with secrets removed. Used in bug reports.

(How: [decision 0078](../decisions/0078-q4-logging-and-diagnostics.md): only the server writes
`reframe.log`; the level is `AppSettings.diagnostics.log_level`; `GET /api/diagnostics`.)

## Q-5 Release process

- [x] Semantic versioning. One version source (core `__version__`). The server, frontend and
      Tauri versions are stamped from it at build time.
- [x] Changelog from conventional commits (the step ID as scope: `fix(F-17): …`), made by git-cliff.
- [x] A release workflow on tag `v*` builds (built and tested locally; not run on GitHub yet):
  - Docker image → GHCR (`linux/amd64`, `linux/arm64` without HW encoders).
  - Windows NSIS (+ MSI) and Linux AppImage/deb/rpm → GitHub Release; the Windows installers
    of v1 are unsigned ([decision 0105](../decisions/0105-release-rehearsal-and-unsigned-windows-installers.md)),
    the release's checksums are GPG-signed.
  - Updater manifest `latest.json`.
  - The sources release of [decision 0073](../decisions/0073-gpl-corresponding-source-per-tool-pin.md),
    made before the packages if its manifest's hash is new, never "latest", and named in
    `THIRD_PARTY_NOTICES`.
  - Optional: `reframe` wheel to PyPI, so others can script against the core. **Not for v1**
    (the core's API is not promised as stable).

(How: [decision 0079](../decisions/0079-q5-release-process.md).)

## Q-6 Simplification

Before the release checklist, remove the code in the core and the server that is more complex
than the plan and the decision records need ([decision 0083](../decisions/0083-simplification-step-before-v1.md)).
An audit at commit `85d9dcb` found the candidates and planned the work:
[docs/simplify/](../simplify/README.md). Each step below is one work package of
[docs/simplify/plan.md](../simplify/plan.md); the package lists its findings, files, order and
its full "Done when". Every step keeps behaviour unless its findings say otherwise, and is done
when the `CLAUDE.md` commands pass, the guard tests its findings name pass, and `docs/status.md`
has its row.

Tier A (before v1):

- [x] **Q-6.1** Test module loaders (X-04). Done when: the batch and validation tests pass, also
      one file run alone, with the same test count.
- [x] **Q-6.2** Shared test helpers (MOD-08, NDP-05, PRB-07, SRV-05, TP-04). Done when: the test
      count of `packages/` is unchanged and the real-bus sleep test was run once.
- [x] **Q-6.3** CLI (CLI-01, -02, -04, -05, -06, -07, -08, -10, -11, -12). Done when: every CLI
      output test passes unchanged and the `--help` texts are the same.
- [x] **Q-6.4** Definitions and analysis (NDP-01, -02, -03, -06, -08). Done when: the linter
      runs from `testing/reframe_testing` and the shipped package no longer contains it.
- [x] **Q-6.5** Validation (VAL-01, -04, -05, -08). Done when: the template, custom-parameter and
      agreement tests pass and every fix target is unchanged.
- [x] **Q-6.6** Batch (BAT-07, -08, -09, -10, -11). Done when: the anime-season snapshot, the
      batch property tests and the CLI batch tests pass unchanged.
- [x] **Q-6.7** Tools discovery and small dead members (TP-02, TP-07, MOD-06). Done when:
      `python -m reframe.tools` prints the same result.
- [x] **Q-6.8** Probe (PRB-04, -09, -10, -13). Done when: the JSON Schema snapshot does not
      change and the folder task test passes.
- [x] **Q-6.9** Queue, jobs and tasks (QJ-04, -05, -06, -08, -09, -11, TP-08). Done when: the
      queue's fault and stop tests pass and `scripts/gen-api.sh --check` shows no change.
- [x] **Q-6.10** Command, capabilities and shared tables (X-01, X-05, X-06, CMD-02, -04, -05,
      -06). Done when: the 73 plan snapshots pass without an update.

Tier B (if there is time before v1; otherwise after it):

- [x] **Q-6.11** Settings and preset stores (X-07, MOD-01, -03, -05; a decision record). Done
      when: every damaged, newer and too-deep file test passes with the same warning codes.
- [x] **Q-6.12** Windows-only paths (X-02, TP-14, TP-15). Done when: the retry, settings, queue,
      presets, platform and owner tests pass **on the Windows test VM**.
- [x] **Q-6.13** Probe and metadata (X-08, X-09, PRB-02, -03, -08, -12, -14). Done when: the
      probe snapshot diff shows only `probe_hash` and the header writer's torn-write tests pass.
- [x] **Q-6.14** Folder probe, language list, server leftovers (SRV-01, -02, -08; a decision
      record). Done when: `GET /api/languages` returns the same bytes, the jail tests pass and a
      cancelled probe task leaves no ffprobe running.
- [x] **Q-6.15** Batch API and the draft path (X-03, BAT-01, -02, -03, -12; a decision record).
      Done when: the "one issue per problem" tests and the client-mode tests pass.
- [x] **Q-6.16** Validation rules (VAL-03, -06, -07, -09, -12; a decision record). Done when:
      the command, queue and validation tests pass and template issue order is unchanged.
- [x] **Q-6.17** Tool runner and platform (TP-03, -06, -09). Done when: the real-bus sleep test
      passes on this machine.
- [x] **Q-6.18** Task manager and capability service (QJ-01, QJ-10, CMD-07). Done when: the task
      order and cancel-race tests pass.
- [x] **Q-6.19** Definitions fields (NDP-04, NDP-11). Done when: `scripts/gen-api.sh --check` and
      the frontend commands pass.

Tier C findings are not planned; they are listed in [docs/simplify/README.md](../simplify/README.md).

## Q-7 Test trimming

Make the Python suite smaller and faster without losing a guarantee: remove or merge the tests
whose guarantee another test already gives, and change how the suite is scheduled
([decision 0091](../decisions/0091-test-trimming-step.md)). An audit at commit `38cf3eb` found the
candidates and planned the work: [docs/test-audit/](../test-audit/README.md). Each step below is
one work package of [docs/test-audit/plan.md](../test-audit/plan.md); the package lists its
findings, files, order and its full "Done when". Every step is done when the `CLAUDE.md`
commands pass, the whole-run coverage comparison of the plan shows no lost line of `reframe` or
`reframe_server` (or names it and the test that still pins it), and `docs/status.md` has its row.
Q-7 does not block the release.

Tier A:

- [x] **Q-7.1** Validation and batch (TVL-03, -05, -06, -08; TBT-01 to -04).
- [x] **Q-7.2** Queue and analysis (TQA-01 to -09). Done when: the queue tests pass 5 times in a
      row and the verdicts' mutations still fail the merged tests.
- [x] **Q-7.3** Probe, metadata and languages (TPM-04 to -08, -14, -15).
- [x] **Q-7.4** Command, capabilities, dimensions and definitions (TCD-01 to -05, -09, -11; TDM-02,
      -04). Done when: the plan snapshots are unchanged.
- [x] **Q-7.5** Server, CLI, naming and preview (TSV-01, -02; TCL-01, -04; TNP-01 to -03).
- [x] **Q-7.6** Tools, platform and the testing package (TTP-01, -03 to -05; TTK-01, -03 to -05,
      -07, -09 to -12).
- [x] **Q-7.7** Speed (SPD-01, -02, -04 on POSIX, -07; TPM-01; the fetch server's poll). Done when:
      two full runs on an idle machine pass with the base's count plus 10 and take about 295 s at
      the base of `38cf3eb` (373 s before).

Tier B:

- [x] **Q-7.8** Validation grids and cases (TVL-01, -02, -04, -07, -09 to -12). Done when: the
      strengthened agreement matrix fails on every mutation of the TVL-02 verdict.
- [x] **Q-7.9** One validity test per built-in preset (TDM-01, -03). Done when: each planted preset
      defect fails the merged test and is reported on its own.
- [x] **Q-7.10** Server, CLI, naming and preview merges (TSV-03 to -07; TCL-02, -05 to -08; TNP-04,
      -05).
- [x] **Q-7.11** Batch, command and probe merges (TBT-05 to -07; TCD-07, -08, -10; TPM-02, -09 to
      -11, -13, -16).
- [x] **Q-7.12** Shared helpers in tools, platform and the testing package (TTP-06 to -08; TTK-06,
      -13).
- [x] **Q-7.13** Speed (SPD-05, the per-test timeout; SPD-08; the Windows half of SPD-04 on the
      Windows test VM). Done when: a hanging test ends its worker with a stack dump and the run
      goes on.

Tier C findings are not planned; they are listed in [docs/test-audit/README.md](../test-audit/README.md).

## Q-8 User docs

The pages in `docs/user/` ([decision 0134](../decisions/0134-help-in-the-app-and-hosted-docs.md)),
for people who know video basics, as a HandBrake user does, but not Reframe, its code or FFmpeg's
options ([decision 0138](../decisions/0138-user-docs-for-readers-who-know-video-basics.md)). M10b,
after F-24.

- [ ] `index.md`: what Reframe does, the parts of the window, and where to start.
- [ ] `quick-start.md`: from a file to a finished job, on the desktop and on the web.
- [ ] `sources.md`: open files and folders, the web app's file browser, which edits are kept.
- [ ] `presets.md`: choose, change, save, import and export a preset; the built-in ones.
- [ ] `output-and-naming.md`: the container, the folder, the name, name templates and variables.
- [ ] `picture.md`: the crop, the size, the filters, HDR to SDR.
- [ ] `preview.md`: frames, compare, the preview clip, the programme strip.
- [ ] `video.md`: encoders, quality, HDR, the advanced options, an encoder that is not available.
- [ ] `audio-and-subtitles.md`: the tracks of a job, external subtitles, languages, names, flags.
- [ ] `track-defaults.md`: the languages of a preset, the audio and subtitle defaults, codec rules.
- [ ] `chapters-and-tags.md`: chapters, tags, and the range (a part of the file).
- [ ] `remux-and-edit.md`: a remux, and the metadata edit in place.
- [ ] `batch.md`: a season as one group: apply to all, the matrix, exceptions, naming.
- [ ] `queue.md`: start, pause, job states, a failed job, logs, when done.
- [ ] `settings.md`: every setting, where Reframe keeps its files, how to report a problem.
- [ ] `keyboard.md`: every shortcut. A test compares it with the shortcuts of the app.
- [ ] `command-line.md`: the `reframe` command, for users.
- [ ] `ffmpeg.md`: exists; checked against the current first-run screen.
- [ ] `troubleshooting.md`: what you see, why, and what to do.
- [ ] `known-limits.md`: the unsigned Windows installers, the AppImage's preview codecs, small
      screens until M11, and what else `docs/status.md` lists for users.
- [ ] `deployment.md`: moved from `docs/deployment.md`, with the links in the README, `docker/`,
      `docs/release.md`, `docs/status.md`, the plan and the tests. Accepted decision records keep
      the old path.
- [ ] The README links to the pages. `CLAUDE.md` gets the rule that a step which changes what a page
      describes updates the page in the same commit.

A page follows the app's own words for its controls. Pictures only where text is not enough.

Done when: F-24's link checks pass on every page; each procedure was done once in the running app,
exactly as written; the owner has read the pages.

## Q-9 Hosted docs

`https://reframe.petidev.hu/docs/`, from the same files. M10b, after Q-8.

- [x] `website/`: VitePress over `docs/user/` with its local search, `base: '/docs/'`, its own
      lock file, the page order from `pages.json`, GitHub's anchor rule and Reframe's colours. No
      analytics and no file from another origin. VitePress is pinned to `2.0.0-alpha.21`: 2 is
      not stable yet. `finish.ts` fails the build on a dead link or anchor.
- [x] The published folder has the site in `docs/`, an `index.html` at the root that redirects to
      it, and the 404 page at the root, where GitHub Pages looks for it.
- [x] `docs.yml` builds and deploys it. The release workflow calls it after *Publish the release*,
      only for the release that becomes "Latest"; the owner can also start it by hand on `main`.
      A failed deployment does not undo the release. (Run by hand; not by a release yet.)
- [x] CI builds the site on pull requests, without a deployment. `audit.yml` and Dependabot cover
      `website/`.
- [x] The `github-pages` environment allows `v*` tags; *Enforce HTTPS* is on.
- [x] The README and the repository's website field link to the site.

Done when: after a deployment, `/`, `/docs/`, each page and a link to a section open over HTTPS,
search finds a word of each page, an unknown address shows the 404 page, and the same section link
works in the app, on the site and on GitHub.

## Q-10 Tests with other FFmpeg builds

Users can choose builds that the main CI jobs do not test
([decision 0139](../decisions/0139-choose-any-ffmpeg-build.md)). M12.

- [x] The core tests run with the newest 8.1 and the newest 7.1 build. Each failure is a fix, a note
      in the manifest, or an entry in `testdata/README.md`. If a branch is not usable, the list does
      not offer it.
- [ ] A weekly CI job runs the same tests with the newest build of each offered branch, reads the
      real release list, and checks that the pinned archives can still be downloaded. It does not
      block pull requests.
- [ ] The 7.1 build of 2026-07-31 is tried on an NVIDIA card with a driver from 470 to 569, on Linux
      and on Windows. `ffmpeg.md` says which drivers were tested.

Done when: the results for 8.1 and 7.1 are recorded, and the weekly job has run once on GitHub.

## Q-11 The Android release

[Decision 0145](../decisions/0145-android-app.md) item 10. M13.

- [ ] The owner makes the signing key. It is a secret of the release environment, with a copy outside
      GitHub. `docs/release.md` says where it is used and what its loss means.
- [ ] The release workflow builds the APK, signs it and adds it to the release and to `SHA256SUMS`. A
      wrong or missing key fails the release. A pull request from a fork never sees the key.
- [x] The APK carries the notices of its libraries. Dependabot covers `android/`.
- [ ] The APK installs over the one of the release before it and keeps the servers.

Done when: a release has the APK, and an installed older one is updated by it on the real phone.

## Q-12 Docs for the Android app and Traefik

M13. By the `user-docs` skill.

- [x] `docs/user/android.md`: install the APK (with Android's steps for an app that Google has not
      verified), add a server, accept a certificate, notifications (with and without Google services),
      battery settings, update, what to do when the server cannot be reached.
- [x] It also says what the phone stores (addresses, the login, accepted certificates, the push
      registration), that Google or the ntfy server sees when a message comes and for which phone but not
      its text, that the project gets nothing, that HTTP is not encrypted, and what to do when the phone
      is lost.
- [x] `docs/user/deployment.md`: Traefik next to nginx, bare and in Docker, for HTTP and HTTPS, with
      `REFRAME_ALLOWED_HOSTS` and `FORWARDED_ALLOW_IPS`; `REFRAME_PUSH_HOSTS`. Both examples are run
      with a self-signed certificate.
- [x] `known-limits.md`, `settings.md`, `queue.md` and the README name the app.

Done when: a login, a preview and the live progress work through both proxies with the examples as
they are written, and a person who has not seen the app installs it with the page.

## Q-13 Tests on ARM

The README and the user docs offer the Docker image for `linux/arm64`, but no record says that
Reframe ever ran on ARM ([decision 0149](../decisions/0149-back-the-arm64-claim.md)). Before v1.0.0.
It does not wait for M13, and M12 does not wait for it.

| What we say | What backs it today | What will back it |
|---|---|---|
| The image runs on `linux/arm64` | It is built on an ARM runner. Nobody recorded a start | The image check, on every release |
| It downloads FFmpeg at the first start | The archive's SHA-256. The program was not run | The image check |
| x264, x265 and SVT-AV1 work | Nothing | The image check and the test suite |
| Any listed FFmpeg can be installed (M12) | Parser tests; the recorded list has 7.1, 8.0, 8.1, 9.0 and 9.1 for ARM | The weekly job, for each branch |
| It also runs from the source code (`known-limits.md`) | Nothing | The test suite on ARM |

### Part 1: one check for an image

- [ ] `scripts/image-check.py IMAGE` starts a container with new, empty folders and works through the
      HTTP API, as the web UI does. It runs on any computer with Docker, so the VM, the release job and
      a Raspberry Pi do the same check. The amd64 image is the control: it must pass there first.
- [ ] It checks: the image and the FFmpeg are for this processor; a login; the FFmpeg download at the
      first start; a probe and a preview; a short encode with each of x264, x265 and SVT-AV1, read back
      with ffprobe; no GPU encoder is offered on ARM, and each has a reason.
- [ ] And M12: install the newest 7.1, use it, encode, and the job names 7.1; use 9.1 again without a
      download; remove 7.1; restart the container, and the choice and the queue are still there.
- [ ] It prints the processor, the page size, the time of each part and the most memory used. One
      failure ends it with exit 1. A part that was skipped is not a pass.

### Part 2: an emulated ARM computer

It needs no push and no change of the host: `qemu-system-aarch64` runs as a normal user.

- [ ] A VM of Debian 13's `genericcloud-arm64` image (SHA-512 checked) with Docker, 4 processors and
      4 GB of memory. The image is built in it from the branch, and the check of part 1 runs. The
      commands are in `docs/arm-tests.md`.
- [ ] With the processor of a Raspberry Pi 4 (`-cpu cortex-a72`), which lacks the later ARM
      instructions: a program that needs them stops there with an illegal instruction.
- [ ] Again with memory pages of 16 KB (`linux-image-arm64-16k`, `-cpu cortex-a76`), the default of
      Raspberry Pi OS on a Raspberry Pi 5. A program built for 4 KB pages can fail to start there.
- [ ] Emulation shows whether something works, not how fast. A time limit that ends a check only here
      is noted, not changed.

### Part 3: GitHub's ARM runners

`ubuntu-24.04-arm` is a real ARM computer; `release.yml` uses it already.

- [ ] `ci.yml` runs the Python suite on it in three parts, like the other systems.
- [ ] The keys of the caches for `.tools` and `testdata/media` get `runner.arch`. They have only
      `runner.os` now, so an ARM job could restore the FFmpeg for x64.
- [ ] `reframe_testing.fetch_server` skips its tests on every computer but `linux-x64`. They get a fake
      ARM build, or the install tests would not run. The tests that still skip are listed with their
      reason.
- [ ] `ffmpeg-releases.yml` also tests the newest build of each branch on ARM.
- [ ] `release.yml` runs the image check for each platform after the push by digest. The tags are set
      only when both pass.

### Part 4: what the docs say

- [ ] `ffmpeg.md` says that ARM computers have only **Recommended**. That is true for the first-run
      choice; the list of M12 has more builds.
- [ ] The notes on NVIDIA drivers get `platforms`, so that they do not show on ARM, where Reframe claims
      no GPU encoder.
- [ ] `deployment.md` and `known-limits.md` say what was tested, and the measured memory. They name the
      Raspberry Pi only after a run on one.
- [ ] Optional, with a Raspberry Pi 4 or 5 and a 64-bit system: the check of part 1, and the time of one
      1080p encode with x264. This is the only part that says something about speed.

A failure is fixed, or the claim gets smaller in the same commit: a branch that does not run on ARM
leaves the list there, and an encoder that does not work is a known limit.

Done when: the image check passes in the VM with 4 KB and 16 KB pages, the suite and the weekly job have
passed once on GitHub's ARM runner, a release was tagged only after the check of its ARM image, and each
row of the table above names its run in `docs/status.md`.

## Q-14 Screenshots of every screen

One command photographs every screen of the web UI, compares the pictures with earlier ones and makes a
page to look through ([decision 0160](../decisions/0160-screenshots-of-every-screen.md), which has the
measurements this section relies on). M13. It is for the owner, who wants to see the app without clicking
through it, and for an agent that changes the look and has to check what else moved.

**Not in this step**: pictures in git, a picture job in CI, Firefox and WebKit, the Android app's own
screens, parts that need the desktop shell (the quit question, the menu entry, the detached preview),
pictures for the help.

### The command

`scripts/screenshots.sh`, from any folder:

| Call | What it does |
|---|---|
| `scripts/screenshots.sh` | Takes every picture, compares each with its earlier one, writes the page |
| `scripts/screenshots.sh -- -g "queue"` | The same for some screens; what follows `--` goes to `playwright test` |
| `scripts/screenshots.sh --projects desktop,phone` | Only these sizes; the others start no server |
| `scripts/screenshots.sh --keep [ID…]` | Takes nothing: the last pictures, or those of the named screens, become the ones to compare with |
| `scripts/screenshots.sh --host-browser` | Without Docker, with the Chromium of `npx playwright install` |

Exit code 0: nothing changed (new pictures are no change). 1: a picture changed or a screen failed. 2:
wrong use, or something is missing (Docker, `node_modules`, the test media), with the command that helps.

The normal use: take and `--keep` before the change, change, take again, look at what differs. The end of a
run prints the counts, the path of the page and up to 40 changed pictures with the paths of now and diff, so
that an agent can open them. Nothing opens a window by itself.

### Files

| File | Content |
|---|---|
| `scripts/screenshots.sh` | The lock, the container, Playwright, `--keep` |
| `frontend/playwright.screens.config.ts` | The projects, servers and folders of this suite |
| `frontend/e2e/screens/screens.shots.ts` | One test for each screen: open, settle, both themes |
| `frontend/e2e/screens/catalogue.ts` | The gate's screens, what changes for their pictures (`LOOK`), `more.ts`, and the component sandbox |
| `frontend/e2e/screens/more.ts` | Screens that only have a picture |
| `frontend/e2e/screens/capture.ts` | Everything between "the screen is open" and "the picture is on the disk" |
| `frontend/e2e/screens/page/panels.ts` | What runs in the browser: find, measure and scroll the panels |
| `frontend/e2e/screens/records.ts`, `types.ts`, `cli.ts` | The folder of the pictures and its records; what the script asks of them. Node runs these without a build |
| `frontend/e2e/screens/gallery.ts` | A Playwright reporter: the records, the page, the summary |
| `frontend/e2e/screens/galleryPage.ts`, `page/galleryApp.ts` | A pure function from the records to the page's HTML, and the page's script |
| `frontend/e2e/screens/checks.spec.ts` | The tests of this suite. They run in the normal `npm run e2e`, in Chromium |
| `frontend/e2e/support/console.ts` | Collects console errors, for this suite and the gate |

Changed: `frontend/e2e/support/servers.ts` (options for home, settings and fixtures; the normal suite's
commands stay as they are), `frontend/e2e/a11y/gate.spec.ts`, `frontend/tsconfig.node.json`,
`frontend/tsconfig.e2e-page.json`, `frontend/.gitignore`, `scripts/README.md`, `CLAUDE.md`.

- The tests are named `*.shots.ts`: `specFiles` gives every `*.spec.ts` under `e2e/` to the normal suite.
- The end-to-end files are type-checked without the DOM library. Code for the browser goes into `page/`,
  which `tsconfig.e2e-page.json` checks, as `e2e/a11y/page/` does.

The results are in `frontend/e2e/.screens/`, ignored by git:

```
before/<project>-<theme>-<id>.png   the pictures to compare with; only --keep writes here
now/…                               the last pictures
diff/…                              only for changed ones
state.json                          one record for each picture
index.html                          the page
```

```ts
interface PictureRecord {
  id: string; group: string; project: Project; theme: 'light' | 'dark'
  status: 'same' | 'slight' | 'changed' | 'new' | 'failed'
  width: number; height: number
  /** The window reached its limit, so the picture does not show everything. */
  cut: boolean
  /** Of a failed screen: the first line of its error. */
  error?: string
  takenAt: string; commit: string; dirty: boolean
  /** The container's image, or `host` with the browser's version. */
  browser: string
}
```

A run of some screens replaces only their records and pictures. Every run removes those of a screen that is
no longer in the catalogue. A failed screen keeps its earlier picture in `before/`.

### Part 1: the pictures

- [x] **Projects**, each with its own server, as in `playwright.config.ts`:

  | Project | Window | Screens |
  |---|---|---|
  | `desktop` | 1280×800, Desktop Chrome | all but the phone's own |
  | `phone` | Pixel 7 (412×839, touch) | all |
  | `tablet` | 820×1180, touch | the screens marked for it, about 15 |
  | `compact` | as `desktop`, its server's settings with `appearance.density: "compact"` | the same mark |
  | `sandbox` | 1280×800 and 412×839 | the sandbox |

  `workers: 3` and one worker for each project: more browsers take more memory than a laptop with 12 GB has.
  `retries: 0`, no trace, headless. The density comes from the server's settings, not from an attribute set
  on the page: the queue's table and the phone layout read it in code, and the settings win over the
  browser's storage.
- [x] **A `Shot`** is a `Screen` of the gate plus `group` (the page's navigation), `frame`, `small` (also in
      `tablet` and `compact`) and `skip` with a reason. `catalogue.ts` makes them from the gate's lists and
      `LOOK`, a table by screen ID. An ID in `LOOK` that no screen has fails `checks.spec.ts`. A new screen of
      the gate needs no entry.
- [x] **What a picture shows** (`frame`):

  | Frame | For | How |
  |---|---|---|
  | `window` | a screen with a menu or popover open, seen when the picture is taken | the window as it is. A resize closes menus |
  | `whole` | everything else | the window grows until nothing is cut. With a dialog or drawer open, only its own panels count |
  | `region` | the `settings-*` sections | in the grown window, only the element of `region`. Else 14 pictures show the same page |

  `whole` in `page/panels.ts`: find the visible elements that scroll up and down (`auto` or `scroll`, more
  than 4 px hidden, higher than 40 px), and the page itself. Make the window higher by the **fewest** pixels
  that one of them hides, and measure again. A panel that grew by less than a quarter of that has its own
  limit and counts no more. With the most pixels instead, the box of the FFmpeg command, which never gets
  higher than 119 px, made the Video tab twice as long as its content. The limit is 14,000 px (the
  components on a phone need over 10,000); a picture that reaches it is marked `cut`.
- [x] **Steady pictures.** Two runs must give the same bytes, but for single pixels:
  - Before the first `goto`: `preparePage`, the console listeners, `page.clock.setFixedTime` with
    2026-12-21T18:30:00Z (timers go on, so the app works), locale `en-GB`, time zone `Europe/Budapest`,
    reduced motion.
  - The servers get `--home /tmp/reframe-screens-<project>`: the pages show these paths. The folder must be
    empty at the start. One left over from a killed run is removed by the script, which holds
    `flock /tmp/reframe-screens.lock`, so no other run can own it.
  - What depends on the screens before it is made up: the size of the preview cache.
  - The server's clock is the real one. The answers with a time of it (`/api/system/encoders`,
    `/api/system/tools/releases`) go through `page.route`, which sets the times to a fixed one. Do the same
    for any other server time that a picture shows; do not hide it behind a mask.
  - **The page has to be idle**: no request and no task of the server under way, and the same heights three
    times in a row, 100 ms apart. Without it 13 of 264 pictures differed between two runs: the crop detection,
    the frames of a clip and the FFmpeg command came at another moment.
  - After `setup`: no element with `-enter-active` or `-leave-active` (but PrimeVue leaves the
    first one on the mask of an open dialog); `document.fonts.ready`; every image decoded; the pointer in the
    corner, except where the screen needs it (`toast`: a hovered message stays). It is moved until nothing is
    hovered, because a tap's own hover can come late.
  - Scroll positions are set, not left as the setup had them: each panel to its top, or to the element that
    `LOOK` names. `queue-guard` and `video-advanced` were 8 or 9 px off without it. Scrolling can close a
    menu that hangs on a button, so count the overlays before and after, as `phone/widths.spec.ts` does, and
    call the screen's `reopen`, or leave the panel alone.
  - Take the picture again until two in a row are the same, at most five times, 150 ms apart. Never the same:
    the screen fails with "does not hold still". Options: `animations: 'disabled'`, `caret: 'hide'`,
    `scale: 'css'`.
- [x] **Dark** comes from `page.emulateMedia` in the same page, as in the gate, so a screen is opened once.
- [x] **A screen fails**, and the others go on, when its setup fails, when the page has a console error, a
      warning or an uncaught exception, or when it scrolls sideways (`sidewaysFindings`). A screen that shows a
      refused request names the browser's message for it in `Screen.console`, which the gate reads too.
- [x] **No screen starts a job that writes a file**: the output would be there for every later screen ("already
      exists"), and a screen taken alone would look different.

### Part 2: the comparison

- [x] The test writes `now/`, then reads the file of the same name in `before/`:

  | Case | Status | Fails |
  |---|---|---|
  | No file | `new` | no |
  | The same bytes | `same` | no |
  | Other bytes, and `toMatchSnapshot` with threshold 0.05 passes | `slight` | no |
  | It does not pass, also because of another size | `changed` | yes |

  With Playwright's own threshold of 0.2 a navy button that turned blue was only `slight`. With 0.05 it is
  `changed`, and the edges that differed between two runs of the same code still pass. `slight` is there
  because a very small change of a colour passes too. The page and the summary list these. Use
  `expect.soft`, so that a changed light picture does not hide the dark one, and `snapshotPathTemplate` for
  `before/`. Look for the file first: `toMatchSnapshot` fails without one.
  `updateSnapshots: 'none'`, so Playwright never writes into `before/`.
- [x] Pictures of another browser (`browser` in the record) are never compared: the run ends with 2 before it
      starts a server and says which browser took them.
- [x] `--keep` copies `now/` to `before/`, removes files that no record has (without IDs), and sets the
      records to `same`. It leaves out failed screens and names them, and ends with 1 then.
- [x] **The container**: image `mcr.microsoft.com/playwright:v<version>-noble`, the version read from
      `frontend/package.json` as `scripts/remote-tests.sh` does. It runs `playwright run-server` from
      `frontend/node_modules`, mounted read-only, so that nothing is downloaded, and the tests outside it
      connect with `PW_TEST_CONNECT_WS_ENDPOINT`. The script waits for the port, not for a time, and stops
      the container at every end, also after Ctrl+C. The image is part of the record, so an update of
      Playwright asks for new pictures.
- [x] Ports from `REFRAME_SCREENS_PORT` (default 8790): one for each project, then Vite's, then the
      browser's. They do not meet those of `npm run e2e` (8750 on).

### Part 3: the page

- [x] One `index.html` with its own style and script and no network access. It opens from the disk
      (`file://`) and finds the pictures by relative paths.
- [x] On the left the groups and screens, with a mark for changed, slight, new and failed ones. On the right
      the chosen screen or group, light and dark side by side, under the size's name.
- [x] Filters: a text, the size, the theme, and "Only what changed", which is on when something changed. The
      choice is in the address (`#…`), so a link leads to the same view.
- [x] A changed picture has *Before*, *Now*, *Difference* and a slider over before and now. A click shows any
      picture in full size; the arrow keys go on to the next one, Escape closes it.
- [x] A picture of a whole page is shown cut at the height of a window until it is clicked, else one
      phone page of 9,800 px fills the screen. Pictures load when they come into view.
- [x] The head has the commit, "with uncommitted changes" when that is so, the time, the browser and the
      counts. A failed screen shows its error in place of the picture. A `cut` one says so.
- [x] Every text from the outside (IDs, errors) is escaped.

### Part 4: more to see

- [x] **Screens that replace a poor one.** The gate's `queue` has three messages over it and `job-log` is
      empty. Both get `skip` in `LOOK`, and `more.ts` has:

  | ID | Shows | How |
  |---|---|---|
  | `queue-states` | a running, waiting, failed and done job, on a desktop | `showStates`, as `queue-cards` on a phone |
  | `job-log-lines` | a log of about 40 lines | `showStates` and an answer for `/api/queue/{id}/log` |

- [x] **States without a screen**, also in `more.ts`:

  | ID | Shows |
  |---|---|
  | `queue-empty`, `queue-cancel-question` | the queue without a job; the question on a desktop |
  | `power-banner` | the countdown before the computer is turned off |
  | `appearance-popover` | theme and density in the rail |
  | `preset-import`, `scope-change`, `crop-check` | the three dialogs |
  | `video-unavailable` | the encoder's banner with its fixes |
  | `filters-hdr` | an HDR10 source's colours |
  | `chapters-group` | the chapter names of a group |
  | `source-tracks`, `matrix-track`, `matrix-name` | the source's tracks with one unfolded; the popovers of the group's table |
  | `video-advanced-custom`, `video-advanced-hdr` | two categories of the advanced options |
  | `defaults-rule`, `defaults-shown` | the rarer fields of a codec rule; the defaults of a built-in preset |
  | `preset-changes`, `naming-mistake` | what differs from the preset; a template with an unknown variable |
  | `boot` | the wait for the server |

  Answers that are made up have the types of `src/api/types`, so a change of the API breaks the type check
  and not only the picture.
- [x] **Every component is on a picture once.** Go through `src/components/**` and `src/views/` and note where
      each one shows. What is missing gets a screen, or a line under "Not on a picture" in
      `frontend/e2e/screens/README.md`. This is one pass by hand, not a test.
- [x] **The sandbox**: every base component in both schemes on one page. The production build leaves it out,
      so its project starts Vite's dev server (`REFRAME_DEV_BACKEND`, `REFRAME_DEV_PORT`) with its own
      reframe-server. Four pictures: comfortable and compact at both widths. The density switch there saves to
      the server's settings, which is why it needs its own server.
- [x] **The FFmpeg builds**: the gate's `builds` screens have servers of their own (`support/builds.ts`), here
      in fixed folders. They are only in `desktop`: two browsers would share the servers.
- [x] `small` is set for about 15 screens: the tabs, the queue, the presets, Settings, one dialog, the matrix.

### Part 5: the gate in CI

- [x] `gate.spec.ts` fails on a console error, a warning or an uncaught exception of a screen, in `chromium`
      and `phone`. Firefox and WebKit write other messages: run them once, and add them if they are clean or
      need at most a short list of expected messages, each with its reason. CI gets no new job.

### The tests of the suite

In `checks.spec.ts`, against small pages from `page.setContent` and records made in the test:

- [x] `whole`: a page with two panels, one of them with its own limit, ends at the height the other needs.
- [x] A page that never holds still, one that scrolls sideways and one that writes a console error each fail
      with their own message.
- [x] The statuses, with a picture changed by one row, one changed by 3 of 255 in a colour, and one of
      another size.
- [x] A run keeps the records of the screens it did not take, and removes those of a deleted screen.
- [x] `--keep` leaves out a failed screen.
- [x] The page: a changed, a new and a failed record are found with the filter, and a `<` in an error is text.
- [x] IDs are unique, and each ID in `LOOK` exists.

### What can go wrong

| Trap | What to do |
|---|---|
| A screen changes with the order of the tests, because the server remembers something (a folder, a setting) | Compare `-g` of one screen with the same screen in a full run. A test that changes a setting puts it back |
| `now/` and `before/` from different code by mistake: `dist` is old | The first server's command builds, in each run. Do not add a way to skip it |
| Too little memory: six browsers at 4.5 GB ended with "Target crashed" | Three workers. On the laptop under `flock /tmp/reframe-local.lock` |
| A page that shows the number of processors or a version of the computer | No matter: the pictures are compared on one computer |

### Docs

- [x] `frontend/e2e/screens/README.md`: the normal use, how to add a screen, what is not on a picture. One
      page.
- [x] `CLAUDE.md`: the commands, and the rule: who changes how the UI looks takes the pictures before and
      after, and looks at each changed one. A row in `scripts/README.md`. No page of `docs/user/` changes.

Done when: a full run photographs every screen of the catalogue in both themes in at most 8 minutes on the
laptop; a second one, started on another day, gives `same` or `slight` for every picture, and so does each of
five screens taken alone; a changed colour of the main button and 2 px more padding of a card show up as
changed on the right screens and on no other; `--keep` and a new run end with 0; a stopped run (Ctrl+C) leaves
no container, server or home; the page was opened from the disk in Chromium and Firefox, with the filters,
the slider and the keys tried; the gate fails when a screen writes a console error, shown once on purpose;
the normal end-to-end suite has the same tests as before plus `checks.spec.ts`; the owner has looked through
the page.

## Licensing

This is not legal advice. Review it before any public or commercial distribution.

| Component | Licence | Effect |
|-----------|---------|--------|
| FFmpeg GPL build (with x264, x265) | GPL-2.0+/GPL-3.0 | **No artefact contains it**: the desktop app and the Docker image download it from BtbN's release at the user's request (or the server's `REFRAME_FFMPEG_BUILD`) and show its licence and source links first ([decisions 0093](../decisions/0093-ffmpeg-download-and-build-choice.md), [0094](../decisions/0094-docker-image-without-ffmpeg.md)) |
| `libfdk_aac` | Not redistributable with GPL builds | **Never bundled.** It is used only if the user's own FFmpeg has it |
| MKVToolNix | GPL-2.0 | **Not bundled and not run** by the product: since C-18 Reframe writes the Matroska headers itself ([decision 0080](../decisions/0080-own-matroska-header-writer.md)); tests use it as an oracle. Its Windows build links OpenSSL (Apache-2.0) into GPL-2.0-only code ([decision 0079](../decisions/0079-q5-release-process.md) item 11) |
| MediaInfo | BSD-2-Clause | Notice required until C-19; then **not bundled and not used** ([decision 0081](../decisions/0081-probe-without-mediainfo.md)) |
| guessit, rebulk | LGPL-3.0 | Compatible with a GPL app. Notice required |
| CLDR and IANA language subtag registry data (the generated language table) | Unicode licence (CLDR); the registry is IANA's | Notice required. Replaces the entries of `langcodes`, `language_data` and `marisa-trie` ([decision 0082](../decisions/0082-own-language-data-table.md)); confirm the exact licence text from the CLDR release that the table is built from |
| Tauri, Vue, PrimeVue, FastAPI, Pydantic | MIT / Apache-2.0 | Notices required |

- [x] Recommended licence for Reframe: **GPL-3.0-or-later** (open question 2 in
      [01-scope.md](01-scope.md#open-questions-owner-to-decide)).
- [x] CI generates `THIRD_PARTY_NOTICES` (`pip-licenses`, `license-checker`, `cargo about`) and
      bundles it with every artefact. It also writes source links for the bundled tool builds,
      and the full licence text of every bundled part (the owner's answer,
      [decision 0079](../decisions/0079-q5-release-process.md) item 11, "Fix round — FL"; the
      parts still without one are listed there and are open items for v1, item 12).
      **Built**: `scripts/third-party-notices.py` is run by the package builds
      before `tauri build` (`desktop/packaging/linux/build.sh`, and the Windows build) and ships
      as `notices/THIRD_PARTY_NOTICES` next to `sidecar/` and `tools/`; checked in the Linux
      packages and the Windows installers ([decision 0072](../decisions/0072-m10-bundling-packaging-smoke-tests.md)
      tasks L and W). Q-5 ([decision 0079](../decisions/0079-q5-release-process.md)): the Docker
      image carries it too, with a list of its Debian packages and their source links; the
      release workflow runs every build (not run on GitHub yet).
- [x] **The corresponding source** of the GPL parts (FFmpeg and the libraries the BtbN build
      links), or a written offer, ships with each release. The notices
      give only repository and commit links today. Decided
      ([decision 0073](../decisions/0073-gpl-corresponding-source-per-tool-pin.md)): one
      sources release for each set of pinned source versions, named by the hash of a source
      manifest. Each app release's notices link to it. There is no written offer. Built by Q-5
      (`scripts/sources-manifest.py`, `scripts/sources-fetch.py`; 0079 "Task S"); the
      release workflow makes it (not run on GitHub yet).
