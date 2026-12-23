# 02 — Architecture

## Overview

```
                ┌───────────────────────────── frontend/ (Vue 3, one codebase) ─────────────────────────────┐
                │  views · tabs · stores (Pinia) · generated API client · platform adapter (web | desktop)  │
                └───────────────▲───────────────────────────────────────────────────────▲───────────────────┘
                                │ HTTP + WebSocket                                      │ HTTP + WebSocket (127.0.0.1)
                    ┌───────────┴───────────┐                               ┌───────────┴──────────────┐
  Web deployment →  │ reframe-server        │      Desktop deployment →     │ Tauri 2 shell (Rust)     │
  (Docker / bare)   │ FastAPI, uvicorn      │                               │  ├─ webview (same Vue UI)│
                    │                       │                               │  └─ sidecar: reframe-    │
                    └───────────┬───────────┘                               │     server (frozen)      │
                                │ in-process calls                          └───────────┬──────────────┘
                    ┌───────────┴─────────────────────────────────────────────────────────┴───────────┐
                    │ reframe (core package): probe · capabilities · dimensions · filters · encoders  │
                    │ command builder · validation · preview · presets · batch · queue · metadata     │
                    └───────────┬─────────────────────────────────────────────────────────────────────┘
                                │ subprocess (asyncio)
                      ffprobe · ffmpeg
```

The core is the product. The server is a thin transport layer. The frontend is the only UI
codebase, and both deployments ship it.

## Repository layout

```
reframe/
├── pyproject.toml                # uv workspace root (dev tools, shared ruff/mypy config)
├── uv.lock
├── packages/
│   ├── reframe/                  # CORE — import name: reframe
│   │   ├── pyproject.toml
│   │   ├── src/reframe/
│   │   └── tests/
│   └── reframe-server/           # FastAPI app — import name: reframe_server
│       ├── pyproject.toml
│       ├── src/reframe_server/
│       └── tests/
├── frontend/                     # Vue 3 + TS + Vite (shared by web and desktop)
│   ├── package.json
│   └── src/
├── desktop/                      # Tauri 2 project
│   ├── src-tauri/
│   └── sidecar/                  # PyInstaller spec + build script for reframe-server
├── docker/                       # Dockerfile, compose example
├── tools/                        # ffmpeg.toml: pinned FFmpeg version, URLs and SHA-256 per platform
├── website/                      # the hosted docs site: VitePress over docs/user/ (Q-9)
├── scripts/                      # dev helpers (generate API types, make test media, …)
├── testing/                      # shared test infrastructure (`reframe_testing`): fake FFmpeg, fixture helpers
├── testdata/                     # small generated fixtures (git-ignored large ones)
└── docs/
    ├── user/                     # the user docs: the app's Help and the hosted site (decision 0134)
    └── plan/                     # this folder
```

## Tech stack

| Layer | Choice | Why |
|-------|--------|-----|
| Python | ≥ 3.14, managed with **uv** (workspace) | One lock file for core and server. Fast CI |
| Models | **Pydantic v2** | Validation, JSON (de)serialisation, JSON Schema for the frontend |
| Async | `asyncio` subprocesses, `anyio` in tests | FastAPI is async. Encodes are long-running child processes |
| Process control | `psutil` | Cross-platform suspend/resume (pause), tree kill, parent-death watch |
| Paths | `platformdirs` | Config/data/cache dirs on Linux and Windows |
| Languages | A generated table, built from `langcodes` + `language_data` at dev time ([decision 0082](../decisions/0082-own-language-data-table.md)) | BCP 47 parsing, display names, ISO 639-2/B conversion for Matroska, without 27 MB of libraries at run time |
| Release-name parsing | `guessit` (LGPL-3.0) | Title, year, season/episode, episode title and release tags from file and folder names, with their positions, for [output naming](03-features.md#output-naming) |
| Storage | JSON files (presets, settings) + SQLite (queue, history) | Presets stay portable. The queue needs safe updates |
| Server | **FastAPI** + uvicorn, WebSocket for events | Async, OpenAPI out of the box |
| Frontend | **Vue 3.5+**, TypeScript 6, Vite, Pinia, Vue Router | As requested. TypeScript 6, not 7: vue-tsc does not run on TypeScript 7 yet ([decision 0003](../decisions/0003-frontend-held-back-majors.md)) |
| UI kit | **PrimeVue 4** (styled mode, custom Aura tokens) + Lucide icons | Rich DataTable, TreeTable, Slider, InputNumber, Tabs. Light/dark theming. PrimeVue 4 is MIT. PrimeVue 5 has a proprietary licence with a licence key, so Reframe does not use it ([decision 0003](../decisions/0003-frontend-held-back-majors.md)) |
| API client | `openapi-typescript` + `openapi-fetch` | Types generated from the server's OpenAPI. No hand-written DTOs |
| Desktop | **Tauri 2** | Modern webview UI, small bundles, native dialogs and drag-and-drop with real paths |
| Lint / format / types | ruff, mypy (strict on core), **oxlint**, **oxfmt**, vue-tsc | oxlint and oxfmt are fast Rust tools with one config each. oxlint checks only `<script>` in `.vue` files, so vue-tsc (strict templates) checks the templates |
| Tests | pytest, hypothesis, syrupy (snapshots), Vitest, Playwright | See [09](09-quality-and-release.md) |

## Encoding backend

**FFmpeg and FFprobe**, called as subprocesses.

- `ffprobe -show_format -show_streams -show_chapters -of json` reads the source.
- `ffmpeg` encodes. It also extracts preview frames, runs crop detection and renders preview
  clips.
- `ffmpeg -progress pipe:1 -nostats` reports progress in a machine-readable format.
- Reframe's own Matroska header writer (core, no subprocess) edits Matroska metadata in place,
  with no remux, when the user changes only track names, languages or flags. It also writes
  what FFmpeg's Matroska muxer cannot (BCP 47 `LanguageIETF`). It replaces `mkvpropedit`;
  MKVToolNix is a development tool only, used by tests as an oracle
  ([decision 0080](../decisions/0080-own-matroska-header-writer.md), step C-18).
- No MediaInfo: where ffprobe gives no bit rate, the probe estimates it from a sample of the
  Matroska clusters, and **Measure** gives the exact value
  ([decision 0081](../decisions/0081-probe-without-mediainfo.md), step C-19).

Why not HandBrakeCLI as the backend? It hides the knobs this project needs to expose:
per-stream metadata flags, arbitrary encoder parameters, FFmpeg filters such as `libplacebo`
tone mapping, and remux-only jobs. FFmpeg covers all of them, and its CLI is stable.

### Bundled FFmpeg

**Every target uses a pinned FFmpeg build, and no artefact contains one.** The desktop
packages (AppImage, .deb, .rpm, the Windows installers) and the Docker image
([decision 0094](../decisions/0094-docker-image-without-ffmpeg.md)) contain no FFmpeg: the first run
offers the builds that the manifest marks as offered, downloads the chosen one (or installs it
from an archive file), or takes the user's own FFmpeg path
([decision 0093](../decisions/0093-ffmpeg-download-and-build-choice.md)). Users get a known-good
FFmpeg on every target, and a system that does not fit the `default` build (an NVIDIA driver
older than its NVENC needs) can take another offered build.

- **One manifest**, `tools/ffmpeg.toml`, pins the version, the download URL and the SHA-256
  for each platform (`linux-x64`, `windows-x64`). CI uses it for the tests and for every
  package, so the tests run against the exact binaries that ship (`Q-1.2`).
- **Build requirements**: GPL build from an upstream release branch. It must include libx264,
  libx265, libsvtav1, libopus, libplacebo + Vulkan, libvpl (QSV), NVENC, AMF (Windows) and
  VAAPI (Linux), and it must run on the oldest supported distro. The BtbN release-branch GPL
  build, shared-library variant (`ffmpeg` and `ffprobe` share one set of libraries), is the
  choice ([decision 0002](../decisions/0002-bundled-ffmpeg.md)). Its VAAPI needs a libva
  newer than Ubuntu 22.04 / 24.04 or Debian 12 have, so the Linux layout ships libva (built
  from its pinned source on the oldest supported distro) in the FFmpeg folder's `lib/`.
- **Offered builds**: `default` (the build the tests use) and `compat` (an older release
  branch for NVIDIA drivers that the `default` build's NVENC refuses), each with a label, a
  one-line summary and its licence and source links, shown before the download.
- **Install location**: `<data dir>/tools/builds/<id>/`, a folder for each build (desktop app,
  `reframe tools fetch`; Docker: `/data/tools/builds/`, on the bind-mounted `/data`), so several
  are installed and `AppSettings.tools.build` names the one in use
  ([decision 0139](../decisions/0139-choose-any-ffmpeg-build.md)). `<data dir>/tools/ffmpeg/`, where
  Reframe up to 0.12 and `scripts/fetch-tools.py` (CI) install, is still used and listed. A
  build that someone puts at `<app>/tools/ffmpeg/`, `/usr/lib/Reframe/tools/ffmpeg/` or
  `/opt/reframe/tools/ffmpeg/` is still found as bundled. On Linux the desktop packages ship the pinned libva, which a download copies into
  the build's `lib/`. No package bundles MediaInfo since C-19
  ([decision 0081](../decisions/0081-probe-without-mediainfo.md)), and none bundles
  MKVToolNix ([decision 0079](../decisions/0079-q5-release-process.md) item 11), and since C-18
  Reframe does not run it ([decision 0080](../decisions/0080-own-matroska-header-writer.md)). Each folder holds the binaries in `bin/` or directly. `REFRAME_CONFIG_DIR`,
  `REFRAME_DATA_DIR` and `REFRAME_CACHE_DIR` override the platform folders
  ([decision 0005](../decisions/0005-tool-discovery-details.md)).

**Path override.** Each tool path is resolved in this order:

| # | Source | Typical use |
|---|--------|-------------|
| 1 | Environment variable: `REFRAME_FFMPEG`, `REFRAME_FFPROBE` | Docker, scripts, CI. Settings shows the value read-only, with a note that the environment sets it |
| 2 | Path in **Settings → Tools** | Desktop users with their own FFmpeg build |
| 3 | The installed build that `tools.build` names | The build that a download, `reframe tools use` or a switch in Settings chose |
| 4 | A build at a bundled location, the last of them `<data dir>/tools/ffmpeg/` | A build of Reframe 0.12 or older, CI |
| 5 | `PATH` | Only when no bundled build exists (for example when running from source) |

- If only `ffmpeg` is overridden, Reframe looks for `ffprobe` next to it first, so pointing
  to a custom build folder is enough.
- An override that is missing, broken or too old is **never** replaced by the bundled build
  without telling the user. The tool status shows the reason, and a **Use bundled FFmpeg**
  fix is offered. The same goes for a `tools.build` that is missing or damaged: its fixes are the
  other installed builds.
- A job keeps the build that it started with until it ends, and that build is neither removed nor
  replaced meanwhile. Another process with a private queue (`reframe encode --in-process` beside a
  server) is not seen.
- A Linux build whose own libraries are not found by its library path runs with
  `LD_LIBRARY_PATH=<build>/lib`.
- Changing the path triggers a new encoder detection (the capability cache key includes the
  binary, see `C-4`).

## One contract

The Pydantic models in `reframe.models` are the only schema definition:

```
reframe.models (Pydantic) ──► FastAPI OpenAPI schema ──► openapi-typescript ──► frontend/src/api/schema.d.ts
                         └──► JSON files on disk (presets, settings) with a schema_version field
```

`scripts/gen-api.sh` regenerates the TypeScript types. CI fails if the generated file is
out of date (see `Q-2.3`).

## State model

| State | Owner | Lifetime |
|-------|-------|----------|
| Probed sources (`MediaSource`) | Core cache, keyed by path + size + mtime | Process lifetime + disk cache |
| Encoder capabilities | Core, detected in the background at start | Cached on disk, keyed by FFmpeg binary hash and GPU/driver fingerprint |
| **Job being edited** (`JobSettings`) | **Client** (Pinia store) | Until the user queues it or discards it |
| Batch group template + overrides | **Client** | Same |
| Presets | Core, JSON files in the config dir | Persistent |
| Queue + job history + logs | Core, SQLite + log files | Persistent, restored at start |
| App settings | Core, JSON file | Persistent |

Editing is **stateless on the server**. The client sends the full `JobSettings` (or batch
template) to helper endpoints: `validate`, `resolve`, `command`, `preview`. This keeps the
server simple, makes undo/redo a pure client feature, and works the same in web and desktop.

## Events

The core has an async **event bus**. The server forwards it over one WebSocket
(`/api/events`). Event types:

| Event | Payload | Emitted by |
|-------|---------|------------|
| `capabilities.changed` | encoder statuses | Encoder detection |
| `task.progress` / `task.done` | generic background task (probe folder, crop scan, bitrate scan) | Core task runner |
| `job.state` | job id, new state, error | Queue |
| `job.progress` | percent, fps, speed, eta, output size | Queue |
| `job.log` | log lines (batched, rate-limited) | Queue |
| `queue.changed` | order / membership | Queue |
| `queue.processing` | whether the queue takes waiting jobs, which (`only`), and why (`start`, `stop`, `idle`) | Queue ([decision 0064](../decisions/0064-queue-processing-event.md)) |
| `tools.changed` | tool statuses | Tool discovery (a path changed, or *Check again*) |
| `app.warning` | code, message, detail | Any service: a problem that stops nothing (a corrupt file replaced, sleep inhibit not available, `queue.store_busy`) |
| `power.countdown` | action, phase, seconds left | The when-done power action (60 s, cancellable) |
| `notification` | title, message, level, job id | Queue (job done or failed, queue finished) |
| `resync` | reason, events lost | Event bus: events were dropped for a slow subscriber; read the snapshots again |

The list is `reframe.models.events` ([decision 0043](../decisions/0043-plan-review-before-m3.md)).

Every long operation is a **task** with an id. The task can be cancelled and reports
progress. The API returns the task id at once and never waits for the result.

## Cross-cutting rules

1. **Never block.** Every subprocess call goes through one helper (`reframe.tools.run`).
   That helper has a timeout, cancellation and output limits. Hardware encoder tests have a
   short timeout (10 s default).
2. **Expected failures are data, not exceptions.** A missing encoder, an unsupported codec
   in a container, or a subtitle that cannot be burned in each become a `ValidationIssue`
   with a severity, a field path, a message and optional fix actions.
3. **The command builder is pure.** `build_command(job, source, capabilities) -> Command`
   has no I/O. Snapshot tests cover it.
4. **Versioned persistence.** Every JSON file has `schema_version`. Loaders run migrations.
   Unknown fields are kept, not dropped, to protect newer files.
5. **Core API is a facade.** UIs talk to the `Reframe` service object (see
   [05-core.md §C-15](05-core.md#c-15-service-facade-and-cli)), not to the internal modules.
6. **The server runs one worker process.** Queue state lives in that process. Uvicorn must not
   run with multiple workers. One process owns the saved queue and runs every job; CLI commands
   that use the queue are clients of it ([decision 0042](../decisions/0042-one-scheduler-process-and-cli-clients.md)).
