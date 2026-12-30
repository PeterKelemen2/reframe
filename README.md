# Reframe

A video converter for TV seasons and films. Reframe keeps HandBrake's workflow and presets:
open a source, pick a preset, adjust the picture, the tracks and the tags, then queue the job.
It adds the things that HandBrake does not do: season-wide editing, track metadata editing
like in MKVToolNix, full track information before you choose, and a crop preview that you can
check.

Reframe runs as a desktop app on Linux and Windows, or as a web server on a home server or a
NAS, in Docker or without it. All three use the same core and the same queue. An Android app shows
the web app of your server.

Version 0.14.0. Linux is the primary platform. Windows is tested, but less.

<p align="center">
  <img src="assets/ui_screenshot.png"
       alt="Reframe in the dark theme with a six-episode season open: the episode list on the left, the tracks and crop of episode 1 in the middle, and the preview on the right.">
</p>

<p align="center">
  <em>A season open in the workspace. Each change applies to all six episodes.</em>
</p>

## What it does

- **Season mode.** Configure one episode, then apply the setup to every file of the season
  with the same structure. Track mapping uses rules (language, role, codec), not fixed track
  numbers, so a season with a different track order still comes out right.
- **Track information before the choice.** Each track shows its name, language, codec with its
  commercial name ("DTS-HD MA", "TrueHD Atmos"), channels, bit rate and role (commentary, SDH,
  forced), and HDR and Dolby Vision on video.
- **Track metadata editing.** Set the language, name and the default, forced, commentary,
  hearing-impaired, visually-impaired and original flags of every output track. A metadata-only
  change on an MKV file is written in place, without a remux.
- **A crop that you can check.** Automatic crop detection over many frames, a magnifier on each
  edge, and a crop review before the job is queued.
- **Encoders.** x264, x265, SVT-AV1 and VP9 in software. NVENC, Intel QSV, AMD AMF and VAAPI on
  the GPU. A missing encoder is a clear error with a suggested fallback, never a freeze.
- **The FFmpeg command is always visible.** The advanced encoder options are grouped and
  searchable, and the command line updates as you change them.
- **A queue that survives restarts.** The queue lives on the server. It keeps its jobs through a
  restart, reports progress live, and the `reframe` command line adds its jobs to the same
  queue.
- **Output naming.** Output names come from a template and from the parsed release name
  (series, season, episode, title, year).

## Documentation

The user docs are at [reframe.petidev.hu/docs](https://reframe.petidev.hu/docs/), and in the app:
**Help** in the left bar, or `F1`.

- Start: [what Reframe does](docs/user/index.md), [quick start](docs/user/quick-start.md),
  [getting FFmpeg](docs/user/ffmpeg.md), [open files and folders](docs/user/sources.md),
  [presets](docs/user/presets.md), [encode a season](docs/user/batch.md),
  [queue](docs/user/queue.md), [Android app](docs/user/android.md)
- The settings of a job: [output file and name](docs/user/output-and-naming.md),
  [crop, size and filters](docs/user/picture.md), [preview](docs/user/preview.md),
  [video](docs/user/video.md), [audio and subtitles](docs/user/audio-and-subtitles.md),
  [choose tracks automatically](docs/user/track-defaults.md),
  [chapters, tags and range](docs/user/chapters-and-tags.md),
  [change a file without an encode](docs/user/remux-and-edit.md)
- Look up: [keyboard shortcuts](docs/user/keyboard.md), [command line](docs/user/command-line.md),
  [settings](docs/user/settings.md), [troubleshooting](docs/user/troubleshooting.md),
  [known limits](docs/user/known-limits.md)

## Install

Reframe does not contain FFmpeg. The first start asks you to download a pinned build (Reframe
checks its size and SHA-256), install one from a file, or use your own. See
[Getting FFmpeg](docs/user/ffmpeg.md). **Settings → Tools** also installs other FFmpeg releases from
7.0 on, and switches between the installed ones.

### Desktop app

Download the package for your system from the
[latest release](https://github.com/PeterKelemen2/reframe/releases/latest):

| System | Package |
|--------|---------|
| Linux | `.AppImage`, `.deb` or `.rpm` |
| Windows 10 or 11 | `x64-setup.exe` or `.msi` |

The Windows installers are not code-signed, so Windows SmartScreen warns before the first
start. On Windows, the app that `x64-setup.exe` installed offers new releases itself; for the
other packages, download the new release. Each release has a
`SHA256SUMS` file with a GPG signature (`SHA256SUMS.asc`).

### Android app

`Reframe_<version>_android.apk` on the
[latest release](https://github.com/PeterKelemen2/reframe/releases/latest), from 0.14.0, for Android
10 or newer. It connects to your Reframe server. See [Android app](docs/user/android.md) to install
it.

### Docker

The image is `ghcr.io/peterkelemen2/reframe`, for `linux/amd64` and `linux/arm64`. The amd64
image has the Intel and AMD GPU drivers. For an NVIDIA card, install the NVIDIA Container
Toolkit on the host and use [`docker/compose.nvidia.yml`](docker/compose.nvidia.yml):

```sh
mkdir -p config data
docker compose up -d
docker compose exec -it reframe reframe-server --set-password
```

The web UI is on `http://<host>:8765/`. To build the image yourself, start from
[`docker/compose.example.yml`](docker/compose.example.yml). [Deployment](docs/user/deployment.md) has
the volumes, the GPU set-up, rootless Docker and Podman, and reverse proxies.

### Bare metal

The packages are not on PyPI yet. From a checkout:

```sh
uv tool install './packages/reframe[cli]' --with ./packages/reframe-server \
    --with-executables-from reframe-server
reframe tools fetch
reframe-server --set-password
```

Then build the web UI and run the server as a systemd user unit:
[Deployment → Bare metal](docs/user/deployment.md#bare-metal).

## Command line

The `reframe` command uses the same core as the app. When a server runs, the command line adds
its jobs to the server's queue.

```sh
reframe probe FILE            # the tracks, codecs and flags of a file
reframe encoders              # which encoders work on this machine, and why not
reframe plan FILE -p PRESET   # the FFmpeg command that a job would run, without running it
reframe encode FILE -p PRESET # encode one file
reframe batch FOLDER          # encode a season with one setup
reframe name FILE             # the output name that a file gets
reframe queue list            # also: log, pause, resume, cancel, retry, remove
reframe presets list          # also: export, import
reframe tools status          # which FFmpeg is used; `tools fetch` downloads one
```

`reframe COMMAND --help` lists the options and the exit codes.

## How it is built

```
packages/reframe          the core: probe, encoder detection, command builder, presets,
                          batch engine, queue (Python 3.14+)
packages/reframe-server   FastAPI server: REST, a WebSocket for queue events, login
frontend/                 Vue 3 + TypeScript + Pinia + PrimeVue 4; one build for web and desktop
desktop/                  Tauri 2 shell; the server runs as a sidecar
docker/                   the image and the compose files
```

The core never imports the server, the frontend or the desktop shell. FFmpeg and FFprobe run as
subprocesses.

Some of the choices, with the decision record for each:

- **One process owns the queue.** The queue is a SQLite file in WAL mode. One scheduler
  process runs it, and the command line and the other front ends hand their jobs to that
  process, so `queue.parallel_jobs` is a real limit
  ([0042](docs/decisions/0042-one-scheduler-process-and-cli-clients.md)).
- **No subprocess can hang the app.** Every FFmpeg and FFprobe run goes through one runner with
  a timeout, cancellation, an output limit and a kill of the whole process tree (a Job Object
  on Windows).
- **Its own Matroska header writer.** Track flags and IETF language tags are written into the
  MKV header by Reframe's own EBML code, so MKVToolNix is not needed at run time
  ([0080](docs/decisions/0080-own-matroska-header-writer.md)).
- **A pure command builder.** The FFmpeg command is built from the job settings with no I/O, so
  the command that the UI shows is the command that runs. Pydantic models in `reframe.models`
  are the only schema.
- **Saved files stay readable.** Settings, presets and queued jobs keep fields that the
  current version does not know, and each format has a `schema_version` with migrations. The
  queue store has its own small migration runner in place of Alembic
  ([0108](docs/decisions/0108-own-migration-runner-for-the-queue-store.md)).
- **FFmpeg is downloaded, not bundled.** One build does not fit every machine (newer builds need
  newer NVIDIA drivers), so the user picks a pinned build and Reframe checks it
  ([0093](docs/decisions/0093-ffmpeg-download-and-build-choice.md),
  [0094](docs/decisions/0094-docker-image-without-ffmpeg.md)).

All 128 decision records are in [docs/decisions/](docs/decisions/). The plan, which is the
spec, is in [docs/plan/](docs/plan/README.md), and [docs/status.md](docs/status.md) says what is
built.

## Development

Python ≥ 3.14 with [uv](https://docs.astral.sh/uv/), and Node.js (the version in
`frontend/.node-version`).

```sh
uv sync                                   # Python packages and dev tools
uv run python scripts/make-testdata.py    # generate the test media (not committed)
uv run --no-project python scripts/fetch-tools.py   # the pinned FFmpeg into .tools/

uv run ruff check && uv run ruff format --check
uv run mypy                               # strict
uv run pytest                             # in parallel (pytest-xdist)

cd frontend
npm ci
npm run lint && npm run fmt:check && npm run typecheck
npm test                                  # Vitest
npm run e2e                               # Playwright
```

The tests:

- about 8,500 Python tests, with Hypothesis property tests and snapshot tests;
- a fake FFmpeg driven by a scenario file, for faults that a real FFmpeg rarely shows (a hang,
  a crash, a missing encoder);
- MKVToolNix as a test oracle for the Matroska header writer;
- Vitest unit tests, and Playwright flows in Chromium, Firefox and WebKit with axe
  accessibility checks.

CI runs on Ubuntu and Windows. [scripts/README.md](scripts/README.md) lists the developer
scripts, and [docs/release.md](docs/release.md) describes a release.

## Licence

GPL-3.0-or-later. The FFmpeg builds that Reframe downloads are GPL builds. Each release has a
sources release with the corresponding source of everything that it ships under the GPL or
the LGPL ([0073](docs/decisions/0073-gpl-corresponding-source-per-tool-pin.md)).
