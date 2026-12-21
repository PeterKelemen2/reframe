# 0129 — Python 3.14 only

- Status: accepted
- Date: 2026-12-21
- Steps: Q-1.1

## Context

Both packages declared `requires-python = ">=3.13"`, and CI ran a fourth Python job for that
minimum: Linux, Python 3.13, without the `needs_ffmpeg` tests
([0104](0104-faster-ci-test-runs.md) item 3). Everything that ships uses 3.14: the desktop
sidecar, the Docker image (uv's interpreter, not Debian's: [0059](0059-s6-docker-image-and-bare-metal.md))
and the release (`.python-version`). The 3.13 job only protected a server that someone installs
themselves on a 3.13 interpreter.

## Decision

Python 3.14 is the minimum and the only Python that CI runs.

- `requires-python = ">=3.14"` in `packages/reframe` and `packages/reframe-server`.
- ruff's `target-version` is `py314` and mypy's `python_version` is `3.14`.
- The Linux 3.13 job is gone from `.github/workflows/ci.yml`.

## Consequences

- `pip` and `uv` refuse to install Reframe on Python 3.13. A bare-metal server on a system whose
  Python is 3.13 (Debian 13, for example) installs 3.14 with uv first.
- One CI job fewer on each run.
- Code may use 3.14 syntax and library additions. ruff's formatter for `py314` writes
  `except A, B:` without parentheses (PEP 758); the whole tree is formatted that way.

## Plan changes

- `02-architecture.md` §Tech stack: Python ≥ 3.14.
- `09-quality-and-release.md` Q-1.1: no 3.13 job.
- `docs/status.md` Q-1.1, `CLAUDE.md` and `README.md`: Python ≥ 3.14.
- [0104](0104-faster-ci-test-runs.md) item 3 is marked as superseded.
