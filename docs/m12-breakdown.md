# M12 task breakdown: FFmpeg builds (C-22 to C-25, S-9, F-25, Q-10, D-12)

Working notes of the lead for the branch `m12-ffmpeg-builds` (from `main` 191bfc6d). The spec is
[05-core.md](plan/05-core.md) §C-22 to §C-25, [06-web-app.md](plan/06-web-app.md) §S-9 and §F-25,
[09-quality-and-release.md](plan/09-quality-and-release.md) §Q-10,
[07-desktop-app.md](plan/07-desktop-app.md) §D-12 and [08-roadmap.md](plan/08-roadmap.md) §M12. The
owner's decisions are [0139](decisions/0139-choose-any-ffmpeg-build.md) and
[0146](decisions/0146-desktop-identifier.md). If the lead's context is summarised, this file and
[status.md](status.md) are the source of truth.

**Not in this run**: a merge into `main`, a push, a version change, a release; master builds, other
providers in the list, 7z, a build per job, automatic updates or background checks, anything about
FFmpeg in presets, M13.

## Tasks and waves

At most three agents at once, each in its own worktree.

| Wave | Task | Model, effort | Starts after |
|------|------|---------------|--------------|
| 0 | Lead: this file, the test server's guards, the baseline | – | |
| 1 | C-22 builds side by side | opus, xhigh | 0 |
| 1 | D-12 desktop identifier | sonnet, high | 0 |
| 2 | C-23 release list and install | opus, high | C-22 |
| 2 | C-24 any archive | opus, high | C-22 |
| 2 | C-25 FFmpeg version of a job | sonnet, medium | C-22 |
| 3 | S-9 server routes | sonnet, high | C-23, C-24 |
| 3 | Q-10 tests with 8.1 and 7.1, manifest notes, weekly CI job | sonnet, high | C-23 |
| 4 | F-25a Settings → Tools | opus, high | S-9, Q-10 |
| 4 | F-25b first-run link, encoder hint, version in the job details | sonnet, medium | S-9, Q-10, C-25 |
| 5 | F-25c Playwright demo, F-16 gate, 360 px, remaining help pages | sonnet, high | F-25a, F-25b |
| 6 | R1 review: core, server, CLI | opus, xhigh | 5 |
| 6 | R2 review: UI, desktop, docs, each "Done when" | opus, high | 5 |
| 7 | Fixes | sonnet high; opus high for concurrency, security or a design fault | 6 |

Merge with `--no-ff`, C-23 before C-24. The lead regenerates `frontend/src/api/schema.d.ts`
(`scripts/gen-api.sh`) after each merge that changes a model or a route.

## Done when (the plan's lines, word for word)

**C-22**
1. Two builds are installed; switching both ways downloads nothing, and discovery finds the right one.
2. A 2-pass job during which the build is switched runs both passes with the first build (fake
   tools); on the Windows VM a build is installed and switched while `ffmpeg.exe` runs.
3. A data folder of 0.11 with a build in `tools/ffmpeg` works with no download.
4. The 8.1 build of 2026-07-31 (linux-x64) starts and encodes.
5. Removing the build in use, or the build of a running job, is refused.

**C-23**: a recorded API answer gives the expected list for the three platforms; a wrong
checksum, a `digest` that differs, a missing `checksums.sha256` and a redirect to another host each
install nothing and say why; a real 8.1 build installs and encodes; the pinned builds install with
the API blocked.

**C-24**: archives made by the tests cover each message; BtbN's shared and static archives, a
gyan.dev zip and a jellyfin-ffmpeg portable archive install without changes on their system; a
renamed archive of a pinned build is recognised.

**C-25**: a finished job shows its FFmpeg version after a restart, also after the build in use has
changed; a job from an older queue shows none.

**S-9**: the routes are in the OpenAPI document and the generated types; tests install, use and
remove a build from a local server; a web client cannot install an unknown archive, not even one in
a media folder.

**F-25**: the demo of [M12](plan/08-roadmap.md#m12--ffmpeg-builds-0130), items 1, 3, 5 and 6, runs as a
Playwright test with a local release server.

**Q-10**: the results for 8.1 and 7.1 are recorded, and the weekly job has run once on GitHub.

**D-12**: on Linux and on the Windows VM, an installed 0.12.0 with the tray on, a dark theme and a
moved window is updated and keeps all three; on Windows, an install in a folder of the user's choice
is updated in that folder and is listed once under the installed apps; the updater offers the version.

## Who owns which files

Core paths are relative to `packages/reframe/src/reframe/`, server paths to
`packages/reframe-server/src/reframe_server/`. A test file belongs to the owner of the code it tests.
Anything else goes to the lead in the report.

| Task | Owns | Must not touch |
|------|------|----------------|
| C-22 | `tools/**` (new: `builds.py`, `install.py`, `archive.py`), `ToolsService` and the wiring of `Reframe` in `service.py`, `models/{tools,settings}.py`, `queue/{runner,service}.py` (the hold only), `mediatask.py` (`ToolsLookup`), `capabilities/service.py`, `diagnostics.py`, the `tools` commands and the build hints in `cli.py`, new `remote/tools.py`, server `routers/system.py`, `autofetch.py`, `scripts/{fetch-tools,bundle-tools,sources-fetch,nvenc-report}.py` where a moved name needs it, `docker/**` comments that become false, `frontend/src/**` only where a changed type stops the type check | `desktop/**` |
| D-12 | `desktop/**` (not `desktop/spike/**`), `docs/release.md`, the script that writes the release notes if one needs it, `docs/user/**` sentences that name the old folder | `packages/**`, `frontend/**` |
| C-23 | new `tools/releases.py`; `tools/ffmpeg.toml` (both copies) and the manifest parser and `download()` in `tools/fetch.py`; in `service.py` only `ToolsService.releases`, `install`, `builds` and `_known_archive`; new `models/releases.py`, `ToolBuildOffer.notes` in `models/tools.py`; in `cli.py` only `tools list --available` and `tools install VERSION`; `scripts/fetch-tools.py` (it reads the manifest too) | `tools/archive.py`, `ToolsService.install_file` |
| C-24 | `tools/archive.py`; `start_install_file` and `choose_build` in `tools/fetch.py`; in `service.py` only `ToolsService.install_file`; new `models/archives.py`; `TaskInfo.error_data` in `models/tasks.py` and `tasks.py`; in `cli.py` only `tools install --file` | `tools/releases.py`, the manifest, `download()` |
| C-25 | `models/plan.py`, `command/builder.py`, `queue/{runner,logs}.py` | `service.py`, `cli.py` but for the one line that prints a job's version, if there is one |
| S-9 | `packages/reframe-server/**`, §S-2's table in `06-web-app.md`, `API_VERSION` in `remote/owner.py` | the rest of `packages/reframe/**` |
| Q-10 | tests that a build breaks, `testdata/README.md`, the `notes` of `tools/ffmpeg.toml` (both copies), `.github/workflows/**`, `docs/user/ffmpeg.md` (the tested drivers) | `packages/reframe-server/**` |
| F-25a | `frontend/src/components/settings/**`, `frontend/src/stores/system.ts`, `frontend/src/platform/**` where the file choice needs it, its messages, `docs/user/{ffmpeg,settings}.md` | the files of F-25b |
| F-25b | `FirstRunScreen.vue`, the encoder banner and hint in `components/video/**` and `components/shell/**`, the job details in `components/queue/**`, their messages, `docs/user/{queue,troubleshooting}.md` | the files of F-25a |
| F-25c | `frontend/e2e/**`, the test release server, the remaining pages of `docs/user/**` | `frontend/src/**` (report it) |

**C-23 and C-24 in `cli.py`**: C-22 leaves a `tools install` command with `VERSION` and `--file` as
its two ways in, each calling a function of its own (`run_tools_install_release`,
`run_tools_install_file`) that prints "not built yet" and exits 1. C-23 and C-24 each fill their
function and their help text.

**Shared** (the lead resolves conflicts): `docs/status.md` (the row of the task's step), the check
boxes of the task's step in the plan, `docs/user/command-line.md` (the paragraph of the task's
command), the "Not exposed" table of §S-2 (a member whose route comes with S-9 is listed there with
"S-9 adds the route"; S-9 takes these rows out).

`frontend/src/api/schema.d.ts` is not in an agent's commit in wave 2; the lead regenerates it.

## Contracts

Checked against the code of 191bfc6d. Only keyword-only parameters with defaults and optional fields
may be added. Expected failures are data: a refusal is a `ValidationIssue`, a failed install is a
task with `error_code`.

### Ids, folders and the marker (C-22, `tools/builds.py`)

- **Build id**: the version that `ffmpeg -version` prints, of the form
  `n<major>.<minor>[.<patch>][-<commits>-g<hex>]-<yyyymmdd>` (`n9.1-7-gb19b76de55-20261130`), or
  `file-<first 12 digits of the archive's SHA-256>`. One compiled pattern and
  `is_build_id(text) -> bool`; nothing else becomes a folder name. `ToolPaths.build` is `str | None`
  without a pattern, so a bad value never makes the settings file unreadable: discovery reports it as
  a missing build.
- **Folders**: `<data dir>/tools/builds/<id>/`. `<data dir>/tools/ffmpeg/` with a marker is the build
  of the marker's `version`; it is listed, can be used and removed, and is never moved or replaced.
  An install of a version that is already there intact, in either place, installs nothing. A build
  for another platform still goes to `tools/ffmpeg-<platform>`.
- **Marker** `.fetch-tools.json`: today's fields, and `trust` (missing: `pinned`), `installed_at`,
  `size` (bytes on disk). `build` is the pin's name, or `""`. For a file build `version` is what
  FFmpeg prints, and the id is the folder's name.
- **Broken library path**: a Linux build with FFmpeg's libraries in `lib/` whose `ffmpeg` does not
  name `$ORIGIN` in its library path. It is read from the file. It is not enough to see if the build
  starts: with FFmpeg of the same major version in the system it starts with the system's libraries.
  Such a build gets `LD_LIBRARY_PATH=<build>/lib`, before a value that the user already has.
- **Removal**: rename the folder to a `.remove-*` name next to it, then delete. A folder that cannot
  be renamed (Windows, a program still runs) is refused and stays whole. A left-over `.remove-*` goes
  with the next install, as `.fetch-*` does.

### One install path (C-22, `tools/install.py`)

`tools/install.py` takes a checked archive and leaves a checked build in its own folder: unpack in a
`.fetch-*` work folder, add the packaged libva, check both `-version` outputs (with the library path
where it is needed), write the marker, move into place. Pins, listed releases and files all use it.
What differs comes in as data:

```python
@dataclass(frozen=True, slots=True)
class ArchiveSource:
    """What is known of an archive before it is unpacked."""
    archive: Path                    # already downloaded or copied, and checked
    sha256: str
    format: str                      # "tar.xz", "zip", …
    root: str | None                 # the folder in the archive that becomes the build
    ffmpeg: str                      # relative to the root
    ffprobe: str
    build_id: str
    version: str | None              # what -version must print; None: any FFmpeg from 7.0 on
    trust: ToolBuildTrust
    name: str = ""                   # the pin's name
    url: str = ""

@dataclass(frozen=True, slots=True)
class KnownArchive:
    """A build that an archive's SHA-256 identifies."""
    source: Build | ToolRelease      # the pin or the listed release
    trust: ToolBuildTrust
```

`archive.py` has the unpacking code of today's `fetch.py` (`member_path`, `safe_extract`, …), moved
unchanged. C-24 extends it.

**Is a SHA-256 known?** `ToolsService._known_archive(sha256: str) -> KnownArchive | None` (blocking,
no network). C-22 builds it for the manifest, C-23 adds the cached list. C-24 gets it as the parameter
`known: Callable[[str], KnownArchive | None]` of `start_install_file` and does not know where the
answer comes from.

### Models (`models/tools.py`)

```python
ToolBuildTrust = Literal["pinned", "release", "unknown"]

class InstalledToolBuild(ReframeModel):
    id: str
    name: str | None                 # the pin's name ("default"), None for the other two levels
    label: DisplayText | None        # the pin's label
    version: str
    release_series: str | None       # "8.1"
    trust: ToolBuildTrust
    outdated: bool = False           # this release pins another version under its name
    size: int                        # bytes on disk
    path: Path                       # its folder
    in_use: bool                     # discovery uses it now
    selected: bool                   # the settings choose it (an override can still win)
    used_by_jobs: list[str]          # ids of running and paused jobs
    problem: DisplayText | None      # damaged: why

class ToolBuildSwitch(ReframeModel):
    build: str                       # the id now in use
    previous: str | None             # the id before, None when it was no installed build
    lost_encoders: list[str]         # available before, not available now
```

- `ToolInfo.build_id: str | None`: the installed build that the tool belongs to. `origin` stays
  `bundled` for it.
- `ToolFetchResult` gets `id`, `switch: ToolBuildSwitch | None` and `not_used: DisplayText | None`
  (installed, but an environment variable or a Settings path decides).
- `ToolBuilds.installed` stays what the first-run screen and Settings read today: the build that the
  settings choose, or the one in `tools/ffmpeg`. The whole list is `installed()`.
- `AppSettings.tools.build: str | None`. A new field needs no migration.

### `ToolsService`

```python
def fetch(*, build="default", platform=None, manifest=None, use=True) -> TaskInfo
def install_file(archive, *, build=None, manifest=None, use=True,
                 allow_unknown=False, sha256=None) -> TaskInfo          # C-24: the last two
async def installed() -> list[InstalledToolBuild]                       # newest first
async def use(build_id: str) -> TaskInfo | ValidationIssue              # task "tools_use" → ToolBuildSwitch
async def remove(build_id: str) -> InstalledToolBuild | ValidationIssue
async def releases(*, refresh=False) -> ToolReleaseList                 # C-23
def install(release_id: str, *, use=True) -> TaskInfo                   # C-23
async def acquire(job_id: str) -> ToolSet                               # the queue's runner
def release(job_id: str) -> None
```

- `use=True` is what `fetch` does today: the new build becomes the one in use. It also sets
  `tools.build` while an override decides, and says so in `not_used`. An explicit `use()` is refused
  then.
- `use()` refuses first; then the task saves the setting, runs discovery and waits for the encoder
  detection (or its cached result). A switch that took effect stays, also when the task is cancelled
  while the detection runs. A save that fails is reported, and the switch lasts until Reframe ends.
- **How a job holds its build**: the runner calls `acquire(job.id)` in place of `status()` when it
  prepares a job, and `release(job.id)` when the job has ended in any way. The read of the tool set
  and the hold are one step, so that no removal comes between. A paused job keeps its hold. The runner
  uses this tool set for every step, as today.
- `remove()` and an install that would replace a damaged build check the holds and the build in use
  under one lock with `use()` and `acquire()`.
- Another process with a private queue (`reframe encode --in-process` beside a server) has no hold.
  That is a known limit; it goes into `known-limits.md`.

### Discovery

Environment, Settings path, `tools.build`, a build at a bundled location (`tools/ffmpeg` in the data
folder is the last of these), `PATH`. A `tools.build` that is missing or damaged is `missing` or
`broken` with a reason and fixes: *Use* for each other installed build (a patch of `/tools/build`) and
the way to install it again. It never falls through. When `tools.build` is not set and nothing is found
but builds are installed, the reason says so and has the same fixes.

### Codes

| Code | Where | When |
|------|-------|------|
| `tools.build_not_installed` | `use`, `remove` | no installed build has this id |
| `tools.build_damaged` | `use` | its files are missing or it does not run |
| `tools.build_in_use` | `remove` | it is the build in use, or the one the settings choose |
| `tools.build_used_by_job` | `remove`, an install that would replace it | a running or paused job uses it |
| `tools.build_busy` | `remove`, an install that would replace it | the folder cannot be moved: a program uses it |
| `tools.path_overrides_build` | `use` | an environment variable or a Settings path decides; the message names it |
| `tools.fetch_offline` | a task | as today |
| `tools.list_offline`, `tools.list_rate_limited` | the list's `problem`, a task | GitHub cannot be reached; it refuses until the time in the message |
| `tools.list_unreadable` | the list's `problem`, a task | the answer has another form, or no archive of the expected name |
| `tools.release_unknown` | a task | the list has no such version |
| `tools.checksum_missing`, `tools.checksum_mismatch`, `tools.host_refused` | a task | no `checksums.sha256` or no line for the archive; the archive, `checksums.sha256` and GitHub's `digest` do not agree; a URL or a redirect leaves GitHub's hosts |
| `tools.archive_unknown` | a task, with `error_data` | the SHA-256 is not known and the caller did not allow it |
| `tools.archive_incomplete` | a task | no `ffmpeg` or no `ffprobe` |
| `tools.archive_ambiguous` | a task | more than one folder has both |
| `tools.archive_wrong_system` | a task | for another system or processor |
| `tools.archive_too_old` | a task | FFmpeg before 7.0 |
| `tools.archive_7z` | a task | unpack it and set its path |
| `tools.archive_source` | a task | the source code |
| `tools.archive_unsafe`, `tools.archive_too_large`, `tools.archive_invalid` | a task | an unsafe member; over the limit when unpacked; not an archive or a damaged one |

### What C-22 left for wave 2

- **An install**: make an `ArchiveSource`, then `use_installed(...)`, `work_folder(...)` and
  `install_archive(...)`, all inside `run_install(...)` (`tools/install.py`). `_install_pin` in
  `tools/fetch.py` is the model. A task starter takes a `BuildStore` from `ToolsService._store(held)`.
- `known_archive(sha256, pins)` in `fetch.py` is behind `ToolsService._known_archive`; C-23 adds its list
  there. `KnownArchive.source` is only `Build` until then. C-24 passes `_known_archive` on as `known`.
- **CLI**: `run_tools_install_release` and `run_tools_install_file` in `cli.py` print "not built yet".
  Both use `run_install_task(console, start, what=…, native=…, use=…, hint=…)`, which handles a server
  beside the command, the lock and Ctrl+C. `reframe tools install` is `hidden=True`; C-23 shows it.
- `held=` on `fetch` and `install_file` (the jobs of another process that hold a build) stays on every new
  way to install.
- **Tests**: `reframe_testing/fetch_server.py` and `reframe_testing/builds.py` (`install_fake_build`,
  `BUILD_7`, `BUILD_8`, `BUILD_9`).
- **C-25**: `ToolInfo.build_id` is in the tool set that the runner gets from `acquire(job.id)`.
- **S-9**: in web mode `PUT /settings` refuses `/tools/build` (403 `settings.tools_forbidden`), so the
  *Use* fix of a missing build fails there.
- **From C-25, for F-25b**: `QueueJob.plan.ffmpeg_version` and `.ffmpeg_build_id` (null: not known, no
  installed build). A waiting job that is retried keeps the plan of its last run until it starts: show the
  version only for a job that has started. A metadata edit has the version too, but FFmpeg does not write
  its file: show none there.
- **From C-23**: `install(id)` also takes the version of an offered pin. It looks in the cached list first,
  however old, and any listed `gpl-shared` build can be installed by its exact id, not only the ones that
  the list shows. A branch whose newest build is a pin is missing from `newest`. `problem` with
  `fetched_at` is an old list, `problem` without it no list. `releases()` never raises for GitHub, and can
  wait about 20 s. An archive that is gone gives `tools.release_unknown`. The list's problem can also be
  `tools.host_refused`.
- `reframe_testing/releases.py` (`FakeReleases`) serves a list, checksums and fake builds, and replaces
  `API_URL` and `ALLOWED_HOSTS`: for S-9 and F-25c.
- **Q-10**: no note has `nvenc_tested_driver` yet. The note on the driver of 7.1 is for the build of
  2026-07-31 only; what the newest 7.1 build needs is not known. 8.0 on Linux has no driver note.
- **From C-24**: only `install_file(path)` without `build` looks at the SHA-256; with `build` the file must be
  that pin. A wrong archive is refused before the question about an unknown one, "too old" only after it.
  Another file than the allowed one gives `tools.archive_unknown` again, with its own data. `error_data` is
  plain JSON in the OpenAPI document: **S-9 adds `UnknownArchive`** to it, and never passes
  `allow_unknown` in web mode. A file build has `name` null and any text as its `version`
  (`8.1.3-Jellyfin`). The messages for 7z and an ambiguous archive name Settings > Tools, which web mode
  does not allow. `check_version` says "the downloaded ffmpeg does not work" for a file too.
- **For the reviews**: while a path override decides, the chosen build cannot be removed and the CLI cannot
  unselect it. A job added in the milliseconds between a switch and the new detection is validated with
  the old encoder list.

### The release list (C-23, `tools/releases.py`, `models/releases.py`)

```python
class ToolBuildNote(ReframeModel):
    text: DisplayText
    nvenc_tested_driver: str | None  # NVENC of this build was tried with this NVIDIA driver

class ToolRelease(ReframeModel):
    id: str                          # the version it prints: the name's version and the release's date
    branch: str                      # "8.1"
    release_version: str              # "8.1.4"
    date: date
    size: int
    license: str
    archive_url: str
    sha256: str | None               # GitHub's digest
    notes: list[ToolBuildNote]

class ToolReleaseList(ReframeModel):
    newest: list[ToolRelease]        # one per branch, newest branch first
    older: list[ToolRelease]         # the month-end builds that are not in newest, newest first
    fetched_at: AwareDatetime | None # None: there is no list
    problem: ValidationIssue | None  # why the list is old or empty
```

- A build that is also a pin is in neither list; the pins come from `builds()`. `ToolBuildOffer` gets
  `notes` and `date`.
- One request: `https://api.github.com/repos/FFmpeg-Builds/FFmpeg-Builds/releases?per_page=100`. The old
  name `BtbN/FFmpeg-Builds` redirects, and the redirect costs a second request of the 60. Send
  `Accept-Encoding: gzip`: the answer is 4.3 MB without it, 0.25 MB with it. The release `latest` is
  skipped. Checked on 2026-12-23: 38 releases, each with 49 files.
- The cache is `<cache dir>/tools/releases.json`: the parsed list with every platform's archives, for
  1 hour. `installed()` and `builds()` never read the network.
- `API_URL` and `ALLOWED_HOSTS` are module constants. Tests replace them. F-25c's browser test starts the
  server through a launcher in `testing/reframe_testing/` that replaces them and `DEFAULT_MANIFEST`. The
  product has no variable or option for it: it would let somebody send a download elsewhere.

### Manifest notes (`tools/ffmpeg.toml`, both copies)

```toml
[[notes]]
branches = ["8.1", "9.0"]            # release branches
platforms = ["windows-x64"]          # optional; missing: all
builds = ["n7.1.5-1-g…-20260731"]    # optional: only these ids
text = "…"                           # one or two short sentences
nvenc_tested_driver = "580.159"      # optional; only after a test on a card
```

`schema_version` stays 1. `scripts/fetch-tools.py` accepts the table. A note also shows on a pin of its
branch. No note names a driver that was not tried: a branch's *minimum* driver is known from FFmpeg's
own text only.

### An unknown archive (C-24, `models/archives.py`)

`TaskInfo.error_data: JsonValue = None`; for `tools.archive_unknown` it is
`UnknownArchive {file_name: str, size: int, sha256: str}`. The caller asks, then calls `install_file`
again with `allow_unknown=True` and that `sha256`: another file under the same name is refused, so what
is installed is what the user agreed to. The CLI's `--allow-unknown` needs no SHA-256.

### Command line

| Command | Task |
|---------|------|
| `reframe tools list [--json]`, `use ID`, `remove ID` | C-22 |
| `reframe tools list --available [--all] [--refresh]`, `reframe tools install VERSION [--no-use]` | C-23 |
| `reframe tools install --file ARCHIVE [--allow-unknown] [--no-use]` | C-24 |
| `reframe tools fetch` | as today, options unchanged |

When a server owns the data folder (`remote.owner.find_owner(start=False)`), `use` and `remove` go
through its routes. An install downloads and installs in the command's own process with `use=False`, then
switches through the server. When a process without a server holds `queue.lock`, `use` and `remove` are
refused and name it. Nobody holds it: they are done directly.

### Routes (S-9)

The first three are there since C-22, `fetch`, `builds` and `install-file` since S-8.

| Route | Answer |
|-------|--------|
| `GET /api/system/tools/installed` | `list[InstalledToolBuild]` |
| `POST /api/system/tools/installed/{id}/use` | 202, task `tools_use` |
| `DELETE /api/system/tools/installed/{id}` | 204 |
| `GET /api/system/tools/releases?refresh=false` | `ToolReleaseList`, also when GitHub gives nothing (200 with `problem`) |
| `POST /api/system/tools/install` `{id, use=true}` | 202, task `tools_fetch`. `id`: a listed version or the version of an offered pin. Text that is no build id: 422 `tools.release_unknown` |
| `POST /api/system/tools/fetch` `{build="default", use=true}` | as today, with `use` |
| `POST /api/system/tools/install-file` `{path, build?, use=true, allow_unknown=false, sha256?}` | as today, and for an unknown archive see below |

- A refusal is a problem with the issue's code: 404 for `tools.build_not_installed`, else 409.
- **An unknown archive, desktop mode**: the task ends with `tools.archive_unknown` and `error_data`. The
  client asks and sends the request again with `allow_unknown` and the `sha256` of the data. Without a
  `sha256` that is 422: consent is for one file.
- **Web mode**: `allow_unknown` is 403 `tools.archive_unknown`, before the file is read; the message names
  the command line and `REFRAME_FFMPEG`. Without it the task ends with the same code, and nothing of the
  archive runs. F-25a shows the text for the web.
- **Settings in web mode**: `tools.build` may be set to an installed, undamaged build, or removed. Any
  other value stays 403 `settings.tools_forbidden`, as each path does.
- `UnknownArchive` is in the OpenAPI document, so that the frontend has its type.
- `API_VERSION` is 2 in the server, in `remote/owner.py` and in the desktop's `backend/owner.rs`.

### The screens (F-25)

**What exists**: `ToolBuildPicker.vue` (the two pins as radio buttons, *Download*, *Install from file*) in
Settings and on the first-run screen; `useBundledTools.ts`; `stores/system.ts` with `loadBuilds`,
`fetchTools`, `installToolsFile`. The API types have everything, `ToolFetchResult`, `ToolBuildSwitch`,
`UnknownArchive` and `ToolBuilds.nvenc_tested` too.

**F-25a** (Settings → Tools), new components in `components/settings/`:

- **Installed**: `GET installed`. Each row: version, the pin's label if it is one, size, trust (*Recommended*
  or *Compatibility* by the pin; *Release, not tested with Reframe*; *From a file, not checked*), *In use* or
  **Use**, **Remove** with a question, *Damaged* with its reason, the number of jobs that use it. When a job
  runs, a switch says that it keeps its build. `use` refused by a path or an environment variable: the
  reason, and the fix when there is one.
- **Available**: closed at first. Opening it loads `GET releases`, nothing else does. The two pins first,
  then `newest`, then *Older builds* folded. Each: date, size, licence, notes (with "NVENC worked with driver
  X" from `nvenc_tested_driver`), **Install and use**, *Install only*, or *Installed*. "Not tested with
  Reframe" once, on the group. The list's date and **Refresh**. A `problem` with `fetched_at` keeps the old
  list and says why it is old; without it the pins stay usable.
- The hash `#tools-available` opens the page there with the list open. F-25b links to it.
- **After a switch**: a notice names `lost_encoders`, with **Switch back** (`previous`, only when it is
  installed). None is lost: no notice about encoders. `not_saved` and `not_used` are shown.
- **Install from file**: one component, used in Settings and by `ToolBuildPicker`, without a choice of a
  build. `tools.archive_unknown`: the desktop app shows the file name, size, SHA-256 and what was not
  checked, and asks; *Install* sends `allow_unknown` with that `sha256`. The web app shows its own text: use
  `reframe tools install --file … --allow-unknown` on the server, or `REFRAME_FFMPEG`. It never asks.
  File filters: xz, gz, bz2, zst, zip, 7z (7z gets its message). `error_code`s have their own texts only
  where the server's message is wrong for the web (7z and an ambiguous archive name Settings).
- A task that another client started shows its progress too, as today.

**F-25b**:

- **First-run screen**: keeps the picker; a link *More FFmpeg builds* to `#tools-available`.
- **Encoder hint** (`EncoderBanner.vue`, `EncoderFixes.vue`): for an NVENC encoder with `build_mismatch` and
  cause `driver`, name the builds of `ToolBuilds.nvenc_tested` whose branch is older than the FFmpeg in use:
  "FFmpeg 7.1 (n7.1.5-…) worked with driver 566.36", with a link to `#tools-available`. Never the user's own
  driver: Reframe does not know it. No such build: today's text. It must not call `GET releases`.
- **Job details**: *FFmpeg* with `plan.ffmpeg_version` (and the build's id as text to copy only if it
  differs), for a job that has started and is no metadata edit. An older job shows nothing.

Texts: English in `i18n/messages/en/`; each agent adds keys only under its own group (`settings.toolBuilds.*`
for F-25a, `video.nvencBuilds.*`, `queue.*` and `shell.firstRun.*` for F-25b).

### D-12

- Old and new names: `org.reframe.desktop`, `hu.petidev.reframe.desktop`. The move runs before Tauri
  makes a window or reads a setting, only for a folder whose new name does not exist.
- The Windows VM is the lead's: the agent writes and unit-tests the Windows parts on Linux and gives the
  lead the steps for the VM.

## The test computers

Two since 2026-12-23. Their SSH names are in the brief and never in a committed file.

| | Threads | Lock | Notes |
|---|---|---|---|
| Server | 20 | `/tmp/reframe-remote.lock` | A live home server. GTX 1050 Ti, driver 580 |
| PC (tests run in 7 min for half of the Python suite, `-n 4`) | 4 | `/tmp/reframe-remote-2.lock` | Windows 10, with `REMOTE_TESTS_WSL=Debian`. The owner may play on it: stop the tests there when they say so |

The PC has a GTX 1070 with driver 566.36: the machine for the Windows half of demo item 4 and of Q-10's
third box. WSL uses the Windows driver, so the Linux half stays open. Its WSL disk is on D:, because the system disk is nearly full: put nothing on C:.

The rules for every agent, for each of the two:

1. Only `scripts/remote-tests.sh`, and nothing outside `~/reframe-tests`. No installs, no driver change,
   no restart, no other container stopped.
2. One test container at a time on each computer, for all agents together. Hold its lock from `setup` to the end of
   `run` or `e2e`:
   `flock /tmp/reframe-remote.lock sh -c 'scripts/remote-tests.sh HOST setup && scripts/remote-tests.sh HOST run "COMMAND"'`
3. Keep the script's limits: 16 CPU threads, 4.5 GB of memory, low CPU priority. If a run ends for lack
   of memory, use fewer workers.
4. **At most 3 pytest workers** for the first half of the suite, 4 for the rest (`remote-tests.md`), 8 Vitest workers or 3 browsers, and
   never two of these suites at the same time.
5. GPU tests one at a time (`-n 0`) with `REMOTE_TESTS_GPU=1`. First check with `nvidia-smi` that nothing
   else encodes.
6. A command that is killed or times out here leaves its container running there. Use a background
   command for a long run. If yours was killed, take the lock again and run
   `scripts/remote-tests.sh HOST stop` before anything else.
7. `setup` copies the last commit of the worktree. Commit first, and check the commit it prints.
8. Read pytest's skipped count: tests that skip because a tool is missing are not a pass.
9. Exit code 75 is the script's refusal: wait, then try again.
10. The whole Python suite runs on both computers at the same time, from one commit, in `--splits 5`: the
    server takes groups 1 and 2 with `-n 3` and then `test_shared_queue_real.py` on its own with `-n 1`,
    the PC groups 3 to 5 with `-n 4`
    (commands: `remote-tests.md`, "Two computers at once"). It counts only if both print the same commit,
    `oom_kill` is 0 everywhere and the counts add up.

On the laptop (8 threads, 11 GB of memory, often little free): lint, format and type checks, single test
files, builds, and the desktop's Rust tests. One heavy command at a time, under
`flock /tmp/reframe-local.lock`.

## Rules for every agent

- First `git merge --ff-only m12-ffmpeg-builds`, then `uv sync`, `npm ci --prefer-offline` in `frontend/`
  if needed, and `cp -a <main checkout>/testdata/media testdata/`.
- CLAUDE.md applies. Load the `code-comments` skill before writing code and `user-docs` before changing
  `docs/user/` or `README.md`.
- Build what the step says and nothing more. Reuse what is there.
- While working, run only the tests of what you changed. Run the suite of your area on the server once
  before you report. The lead runs the full suites after merges.
- Check FFmpeg, archive and GitHub behaviour with the real tools and record it. GitHub allows 60 API
  requests per hour without a login: use recorded answers in tests.
- Each new test must fail when the code it covers is broken; try it once.
- Never use the owner's real Reframe data folder, settings or queue: use temporary homes and
  `scripts/dev-server.py`. Stop only processes you started, by pid.
- An edit outside the owned files goes into the report, not into the diff.
- Update the step's row in `docs/status.md`, its boxes in the plan and the help pages it makes wrong, in
  the same commit as the step.
- Commit with the step ID as scope. Never merge into another branch, never push.
- Report: what was checked and how, what was not checked, and problems found outside the task.

## Progress

| Date | What |
|------|------|
| 2026-12-23 | **Wave 0**: the test server's guards and the NVIDIA option, tried (`remote-tests.md`). Three baseline runs of `main`'s Python code do not count: the container ran out of memory at 3.5 GB with 10, 7 and 4 workers. The owner freed memory, the limit is 4.5 GB now |
| 2026-12-23 | **Wave 1 launched**: C-22, D-12 |
| 2026-12-23 | **The baseline**: `main`'s Python code on the server, 4 workers, 4.5 GB: 8575 passed, 24 skipped, 0 failed, 9 min, no process killed. So every failure on this branch is new |
| 2026-12-23 | **D-12 merged**: 120 Rust tests; the released 0.12.0 and then a development build in one private home on Linux keep the theme, tray and window. Open: everything on Windows (the lead, on the VM) and an update of an installed package on Linux |
| 2026-12-23 | The second test computer works through WSL (`remote-tests.md`, "A Windows computer") |
| 2026-12-23 | The PC as a test computer: half of the Python suite, 3985 passed, 14 skipped, no process killed |
| 2026-12-23 | **NVENC on Windows with driver 566.36** (GTX 1070, BtbN's win64 `gpl-shared` zips, SHA-256 checked, FFmpeg alone, not through Reframe): 9.1-7 of 2026-11-30 refuses ("610.00 or newer", API 13.1 needed, 12.2 found), 8.1.2-34 of 2026-07-31 refuses ("570.0 or newer", 13.0 needed), **7.1.5-12 of 2026-07-31 encodes** H.264 and H.265 (100 of 100 frames each). That 7.1 build has no `av1_nvenc` at all ("Unknown encoder"). For Q-10's records and its note; demo item 4 on Windows is still to be done through Reframe |
| 2026-12-23 | **C-22's suite in three parts** (server two, PC one, 37de0532): 8778 tests in 7 min instead of 10, but three failed on the server for lack of memory. `main`'s code runs out in the same file, `test_shared_queue_real.py`, with 4 workers. From now on that file runs alone and the PC takes half of the rest |
| 2026-12-24 | **C-22 merged** (101581e6): 8754 passed, 25 skipped, 0 failed on the server, no process killed; 2733 frontend tests; lint, types and both builds. Four deliberate faults of the lead were caught. On the GTX 1050 Ti: 9.1 without NVENC, 8.1 with it, and the switch back names the lost encoders. Open: the Windows VM. Not explained: one failed test at 3 % of a run that was stopped, which did not come back in 93 starts of the suite |
| 2026-12-24 | **Wave 2 launched**: C-23, C-24, C-25. The PC is the owner's until they say it is free: the server alone |
| 2026-12-24 | **C-25 merged**: the version and the build's id in the job's plan and at the start of its log |
| 2026-12-24 | **C-25, all tests**: 8759 passed, 25 skipped, 0 failed; 2733 frontend tests |
| 2026-12-24 | **C-23 merged**: a real 8.1 build of the list installed and encoded; both pins installed with GitHub's API blocked. Three deliberate faults of the lead (any host, digest and checksums may differ, archive not checked) were caught |
| 2026-12-24 | **C-23, all tests**: 8875 passed, 25 skipped, 0 failed; 2733 frontend tests |
| 2026-12-24 | **C-24 merged**: BtbN's shared and static builds and jellyfin's portable one installed and encoded on Linux. The lead added a limit for the memory of an xz file. Open: the two Windows zips on the VM (its steps: install gyan.dev's 9.1 essentials zip without and with `--allow-unknown`, a BtbN win64 zip, and a Linux archive, which is refused) |
| 2026-12-24 | **Wave 3 prepared**: the routes of S-9 are in the contracts |
| 2026-12-24 | **Wave 2, all tests** (a4b4861f), the first run in halves: PC 4611 passed, 15 skipped in 5:44; server 4356 passed, 10 skipped in 4:20, then the 10 tests of `test_shared_queue_real.py`; 2733 frontend tests; no failure, no process killed |
| 2026-12-24 | **Wave 3 launched**: S-9, Q-10 |
| 2026-12-24 | **S-9 merged**, with the desktop's API version (120 Rust tests) and `ToolFetchResult` and `ToolBuildSwitch` in the OpenAPI document, for F-25 |
| 2026-12-24 | **S-9, all tests** (a793d2ad): PC 4509 passed, 15 skipped; server 4507 passed, 10 skipped with 3 workers, and the 10 of `test_shared_queue_real.py`; 2733 frontend tests; no failure. With 4 workers the server's half had run out of memory in a test of two 4K clips |
| 2026-12-24 | **Q-10 merged**, Partial: the core tests pass with the newest 7.1, 8.0, 8.1, 9.0 and 9.1 build on Linux; Reframe read no filter list from FFmpeg 7 (fixed); NVENC of 8.1.4 and 7.1.5 works on the GTX 1050 Ti with driver 580.159.04. Open: the weekly job's first run on GitHub, and a driver from 470 to 569 (Linux; on Windows through Reframe). The lead added `ToolBuilds.nvenc_tested` for the hint |
| 2026-12-24 | **For R1 and R2**: the tune *Ultra high quality* of `hevc_nvenc` and the profile *High 10* of `h264_nvenc` are offered with FFmpeg 7.1, which does not have them, and the job fails (a note says so; presets are filtered by build already) |
| 2026-12-24 | **Wave 3, all tests** (3eaf3f33), in five parts: PC 6741 passed, 23 skipped; server 2292 passed, 2 skipped, and the 10 of `test_shared_queue_real.py`; 2733 frontend tests; no failure, no process killed |
| 2026-12-24 | **Wave 4 launched**: F-25a, F-25b |
| 2026-12-24 | **F-25b merged**: the first-run link, the tried builds in the driver hint (not for `av1_nvenc`: none was tried; the CLI's hint does the same), the FFmpeg version of a job. 2857 frontend tests in 234 files on the server |
| 2026-12-24 | **The frontend has two Vitest projects**: `npm test` runs `unit` only. The lead's runs up to wave 3 left out `server` (22 files); the run of F-25b had both, with waves 1 to 3 in it. A full run is `npx vitest run --maxWorkers=8` without `--project` |
| 2026-12-24 | **For R2**: at 1280 px the queue's table with a failed job scrolls sideways and cuts off the error and the last action. It did so before M12 |
| 2026-12-24 | **F-25a merged**: the build list in Settings, the notice after a switch, *Install from file* for any archive. The agent's run on the server: 2906 of 2907 frontend tests in 237 files; the failed one was the first-run test of the old *Install from file*, which the merge corrects. `e2e/ffmpeg-builds.spec.ts` must open the list first: F-25c does it, with a local release server |
| 2026-12-24 | **For R2**: after *Install and use* with a path override in use, the notice names no lost encoders (the server returns no `switch` then); a build that the command line removes stays in the open list until it is read again; some server texts in web mode name a path in Settings, which a browser cannot set |
| 2026-12-24 | **Wave 5 launched**: F-25c |
| 2026-12-24 | **Wave 4, all tests** (71a26afa): 2907 frontend tests in 237 files; server, tools and jobs in Python: 1626 passed, 9 skipped; no failure |
| 2026-12-24 | **F-25c merged**: items 1, 3, 5 and 6 of the demo as browser tests with a local release server, the gate's new screens, 360 px, six help pages. The tests found that Playwright's WebKit stops when the list of releases opens (one nested grid too many). Fixed and reproduced: without the fix the test hangs, with it 113 WebKit tests pass. WebKitGTK 2.54, the engine of the desktop app on Linux, does not stop, with or without the fix |
| 2026-12-24 | **Wave 6 launched**: R1, R2 |
| 2026-12-24 | **Demo item 4 on Windows, through Reframe** (ece9cf08, Windows 10, GTX 1070, driver 566.36): the pinned 9.1 refuses NVENC and the hint names the 7.1 build; `reframe tools install n7.1.5-12-g1fdbca85aa-20260731` makes `h264_nvenc` and `hevc_nvenc` available; a job with *H.265 NVENC 1080p* finishes. The Linux half stays open. It showed that the hint proposed `--build default` with that build in use (9.1 counted as older than 9.1.0): fixed |
| 2026-12-24 | **C-22 on Windows** (Windows 10, NTFS): `test_builds_windows.py` passes. Nine tests of `test_builds.py` failed there because the fake builds had no `.exe` names: the helper is corrected |
| 2026-12-24 | **R2 done**: no blocker, three major findings, all reproduced by the lead. (1) The driver hint named a daily build that leaves the list, and GitHub after two weeks: it names *Compatibility* now, and a test refuses such a note. (2) After *Install and use* over a path override the list says that the new build is not used. (3) A failed install, or the question about an unknown archive, is lost when the user leaves Settings. 2 and 3 and the minor findings 4 to 8 go to one agent |
| 2026-12-24 | **The demo with real downloads**, by one script against a real server: items 1, 2, 5 and 6 pass on Linux and on Windows 10 (the 2-pass job is paused, resumed and finished after the switch; its build cannot be removed; the network is off by a proxy that nothing answers on). Item 3 passes on Windows through the API: the web server refuses gyan.dev's 9.1 zip, also with consent, a desktop-mode server asks, installs it and encodes. Open: the same in the installed desktop app |
| 2026-12-24 | **C-22 and C-24 on Windows 10**: done. The command line refuses an unknown zip, installs it with `--allow-unknown`, knows a renamed pinned zip, refuses a Linux archive; BtbN's static zip and jellyfin-ffmpeg 8.1.3-2 install and encode |
| 2026-12-24 | **The whole Python suite on Windows 10** (four cores, 30 min): 8327 passed, 689 skipped, 5 failed: `sh` is missing there; `bash` is WSL's; two limits of 10 s with four workers (they pass alone in 3 s); `test_two_encodes_at_once…` of the shared queue hit its time limit: 25 s alone, 184 s and more beside three workers |
| 2026-12-24 | **R1 done**: no blocker; one major finding, reproduced with the real 7.1.5-12: `DT_RPATH -Wl:../lib` is searched before `LD_LIBRARY_PATH` and relative to the working folder, so a library of another user in `../lib` was loaded (also a planted `libm.so.6`). Such a build now starts in its own `lib` folder, and the test encode gets a private folder above its own. Minor, reproduced on Python 3.14.7: a small bzip2 zip took 1.4 GB before the consent question; Python before 3.14.8 now opens only stored and deflated zips. Two gaps of the tests are closed (a job waits for a switch; a switch compares again). Left as they are: options of NVENC that 7.1 does not have (a note says it), a chosen build under a path override |
| 2026-12-24 | **The fixes after R2 merged**: findings 2 to 8 and the known points that were to be fixed, each with a test that failed before; 2928 frontend tests in 237 files, the build specs and gate screens in five browsers. Left: a cancel button for an install, a build that the command line removes stays in the open list, server texts that name a path in Settings, the queue table at 1280 px |
| 2026-12-24 | **D-12 done.** Windows 10 (VM), NSIS installers: the released 0.12.0 updated by hand, and a 0.12.0 with a test update server that offered 0.13.0, installed it and started again. Both in a folder of the user's choice, listed once, with the same theme, tray and window. "Delete the application data" removes the old and the new folders. A file held open in the old folder: one log line, the app starts with the defaults. Linux: the released `.deb` updated by a real 0.13.0 `.deb` in Debian 12, with the same result, and the FFmpeg of the old layout stays in use |
| 2026-12-24 | **Found, older than M12**: the Windows uninstaller deletes only the files that its own version installed, so files of an earlier version stay in the install folder after an update and an uninstall (46 files between CI's 0.12.0 and a 0.13.0 built on the VM; none after a fresh install of either) |
| 2026-12-24 | **Final runs** on 741f356a: Python 9050 passed, 25 skipped; frontend 2928 passed; browsers 741 passed, 41 skipped; Rust 120 passed; NVENC with the newest 8.1 and 7.1 on the GTX 1050 Ti 19 passed, 4 skipped each. Only docs changed after it |
| 2026-12-24 | **The Linux packages** built from 741f356a, stamped 0.13.0: the install test passes on Ubuntu 22.04 and Debian 12 (`.deb`, with VAAPI) and on Fedora 45 (`.rpm`) without the GPU. With the laptop's Intel GPU, Fedora stops at "no VAAPI encoder is available": its own Intel driver has no encoders, and the released 0.12.0 stops there too. `appimage-test.sh` passes in a virtual KWin session and in Debian 12 without FUSE, with an FFmpeg installed from a file |
| 2026-12-24 | **The known small faults fixed**, on the owner's word, each with a test that failed before. (1) *Cancel* for an FFmpeg install. (2) The list of installed builds is read again when the window gets the focus. (3) A tune, profile or option value that a build does not name is not offered, and a job with one has an error with a fix: checked with the real 7.1, 8.0, 8.1, 9.0 and 9.1. (4) The messages about a missing FFmpeg name what works in a browser. (5) The queue's table fits from 1100 px on; it needed 1333 px. (6) An update on Windows removes the `sidecar` folder of the version before. On the VM: the released 0.12.0 updated and uninstalled leaves no program file (46 before), the user's own files in the folder stay, and while a program there runs, nothing is removed. Not a fault: a path override wins over a chosen build, and *Use* offers to remove it |
| 2026-12-24 | **Runs after the fixes**: Python 9058 passed, 25 skipped; frontend 2932 passed; browsers 753 passed, 41 skipped; NVENC with 8.1.4 and 7.1.5 on the GTX 1050 Ti 19 passed, 4 skipped each, and 7.1 lists no `uhq` for `hevc_nvenc` and no `high10` for `h264_nvenc`. One Python test (suspend and resume of a real process tree) timed out on the second test computer in the first run and passed in the rerun. Linux packages stamped 0.13.0: the `.deb` passes its install test on Ubuntu 22.04 and Debian 12, the `.rpm` on Fedora 45, without a GPU; the AppImage passes in a virtual KWin session and on Debian 12 without FUSE. Rust tests not run again: no Rust file changed |
| 2026-12-24 | **The owner tried the AppImage** and asked for changes ([0150](decisions/0150-owner-changes-after-trying-m12.md)): the progress of an FFmpeg install has two decimals; *Update in queue* changes the queued job that was opened with *Edit in the workspace*; Settings and the queue answer at once also during an encode; the editor tabs share their row and scroll where they do not fit. Python 9068 passed, 25 skipped; frontend 2947 passed; chromium and firefox 172 passed each, webkit and the phones 415 passed. After the last two fixes (the arrow over the last tab, a format in a template) the frontend suite and the browser tests of the layout, the tabs, the queue and accessibility ran again. The packages pass their install tests without a GPU |
