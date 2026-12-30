# Reframe

A HandBrake-style video transcoder: a Python core (`reframe`), a FastAPI + Vue 3 web app, and a
Tauri 2 desktop app. FFmpeg/FFprobe run as subprocesses.

## The plan is the spec

- The plan lives in `docs/plan/`. Start with `docs/plan/README.md`. Milestones are in
  `08-roadmap.md`, core steps in `05-core.md`, the feature spec in `03-features.md`.
- Build what the plan says. A step is done only when its **"Done when"** criteria pass.
- `docs/status.md` says which steps and features are built (done, partial, not started).
  Update it in the same commit as each step that lands.
- `docs/user/` is the app's Help. A step that changes what a page there describes (a control's
  name, a default, a message, a shortcut) updates the page in the same commit. The pages use the
  app's own words, and the frontend build fails on a dead link. Write them, and the README, by the
  `user-docs` skill (`.claude/skills/user-docs/`); `/user-docs [pages]` trims existing ones.
- If the plan is wrong or cannot be done, do not quietly change course: write a decision
  record (below) and update the affected plan file **in the same commit**.
- Do not rely on memory for FFmpeg, ffprobe, Matroska, MKVToolNix, guessit or library behaviour. Check
  it against the real tools and record the result in a test or a decision record.

## Step IDs

| Prefix | Area | Plan file |
|--------|------|-----------|
| `C-x.y` | core package `reframe` | `05-core.md` |
| `S-x.y` | FastAPI server `reframe-server` | `06-web-app.md` (Part A) |
| `F-x.y` | Vue frontend | `06-web-app.md` (Part B) |
| `D-x.y` | Tauri desktop shell | `07-desktop-app.md` |
| `A-x` | Android app | `10-android-app.md` |
| `Q-x.y` | quality, CI, release | `09-quality-and-release.md` |

Commit after each step as a conventional commit with the step ID as scope:
`feat(C-5): dimension maths with property tests`, `fix(F-17): …`, `docs(status): …`. Types:
`feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`, `revert`; `!` or a
`BREAKING CHANGE:` footer for a breaking change. The changelog is made from them (decision 0079).
One branch per milestone (`m0-foundations`, `m1-read-media`, …), merged into `main` when the
milestone demo passes. Never push.

## Commands

Python (from the repository root; uv workspace, Python ≥ 3.14):

```sh
uv sync                                   # install everything (dev group is the default)
uv run ruff check                         # lint
uv run ruff format --check                # format check (uv run ruff format to fix)
uv run mypy                               # strict type check (files listed in pyproject.toml)
uv run mypy --platform win32              # the same, as the Windows CI runner sees it
uv run pytest                             # all tests, in parallel (pytest-xdist `-n auto` is in addopts)
uv run pytest -m "not needs_gpu"          # what CI runs (~6 min on 12 cores; in 3 parts there, 0104)
uv run pytest -m "not needs_gpu and not benchmark" --store-durations --clean-durations  # refresh .test_durations (CI's parts)
uv run pytest -n 0 path/to/test.py --pdb  # one process: debugging, --pdb (decision 0084)
uv run pytest -m benchmark -n 0           # time budgets; they skip under xdist
uv run pytest --timeout 60                # per-test limit, default 600 s: a hung test's worker ends (0084)
uv run pytest --cov=reframe --cov-report=term-missing  # coverage
uv run python scripts/make-testdata.py    # generate test media into testdata/media/ (git-ignored)
uv run --no-project python scripts/fetch-tools.py   # pinned FFmpeg (tools/ffmpeg.toml) into .tools/, prints its bin dir
uv run python -m reframe.tools            # which ffmpeg/ffprobe discovery picks, and why
```

Tests that need real media use the `fixture_media("multitrack")` pytest fixture (generated on
demand) and the `needs_ffmpeg` marker. Fault-injection tests use the `fake_tools` fixture or
`reframe_testing.fake_tools` (a fake ffmpeg/ffprobe driven by a scenario). Shared test
infrastructure lives in `testing/reframe_testing/`; real tool behaviour that tests rely on is
recorded in `testdata/README.md` ("Verified tool behaviour").

Frontend (from `frontend/`):

```sh
npm ci
npm run lint          # oxlint
npm run fmt:check     # oxfmt --check (npm run fmt to fix)
npm run typecheck     # vue-tsc --noEmit (strict templates)
npm test              # vitest run (an agent gets a [progress] line about every 10 s)
npm run build:web     # production build (web); build:desktop for the Tauri build
```

Android app (from `android/`; `. ~/Android/env.sh` sets JDK 21 and the SDK):

```sh
./gradlew --no-daemon assembleDebug assembleDebugAndroidTest   # the APKs; assembleRelease: unsigned
./gradlew --no-daemon testDebugUnitTest lint                   # unit tests and Android's lint
./emulator-test.sh 29                                          # the built APKs in a new emulator; also 37.2
```

Run connected tests with `emulator-test.sh`, not `connectedAndroidTest`: that one installs on
every connected phone. Gradle refuses a dependency whose checksum is not in
`gradle/verification-metadata.xml`. After a version or library change (also Dependabot's), write
it again, with an empty Gradle home (from a filled cache, Gradle leaves out parent POMs that a
new machine needs), and read the diff:

```sh
GRADLE_USER_HOME=$(mktemp -d -p /var/tmp) ./gradlew --no-daemon --write-verification-metadata sha256 assembleDebug assembleRelease assembleDebugAndroidTest testDebugUnitTest lint
```

A new Gradle version: `./gradlew wrapper --gradle-version X --gradle-distribution-sha256-sum SUM`,
with the sum from gradle.org.

Pictures of every screen (from the repository root; needs Docker; `frontend/e2e/screens/README.md`):

```sh
scripts/screenshots.sh                    # every screen, light and dark, compared with the kept pictures (~7 min)
scripts/screenshots.sh -- -g "queue"      # only some screens; --projects phone for one size
scripts/screenshots.sh --keep             # the last pictures are the ones to compare with
```

A change of how the UI looks: take the pictures and `--keep` them before it, take them again after it, and
look at every changed one.

Hosted docs (from `website/`; `docs/user/` at `https://reframe.petidev.hu/docs/`):

```sh
npm ci
npm run dev           # the site, reloaded when a page changes
npm run build         # builds dist/ and fails on a dead link or anchor
```

All of these must be green before a step is done. CI (`.github/workflows/`) runs the same
commands on Ubuntu and Windows.

## Rules for the code

- Core (`packages/reframe`) never imports FastAPI, Tauri, Vue or any UI code.
- Every subprocess goes through `reframe.tools.run*` (timeout, cancel, output limit, tree kill).
- Expected failures are data (`ValidationIssue`, status enums), not exceptions.
- The command builder is pure (no I/O). Pydantic models in `reframe.models` are the only schema.
- Linux is the primary platform: a step is done when it passes on Linux. Windows code paths
  (Job Objects, `CREATE_NO_WINDOW`, `SetThreadExecutionState`) are still written to the plan
  and unit-tested with mocks on Linux; they run on Windows only in the Windows testing phase
  of M10 (decision 0053).
- Never commit generated media. `scripts/make-testdata.py` creates the fixtures. The name
  corpus `testdata/names.toml` and recorded probe JSON in `testdata/probes/` are committed.
- Use current stable dependency versions, pinned in `uv.lock` / `frontend/package-lock.json`.
- Comments and docstrings follow the `code-comments` skill (`.claude/skills/code-comments/`):
  a comment says why, about the code next to it. Never put step IDs, plan sections or history
  in code. `/code-comments [paths]` trims existing comments.

## Persistence rules

- Persisted documents (settings, presets, job settings in the queue, probe cache) keep unknown
  fields and write them back unchanged (`DocumentModel`, `extra="allow"`).
- A new value in a persisted `Literal`/enum (or a new union `kind`/`mode`) makes older versions
  reject the file: bump `schema_version`, register a migration and add a down-level note
  (`reframe/models/migrations.py`). So do removals and renames.

## Decision records

`docs/decisions/NNNN-short-title.md`, numbered in order. `0001` (desktop shell, `D-0`) and
`0002` (bundled FFmpeg, `D-7`) are reserved by the plan, so new records start at `0003`. See
`docs/decisions/README.md` for the template.
