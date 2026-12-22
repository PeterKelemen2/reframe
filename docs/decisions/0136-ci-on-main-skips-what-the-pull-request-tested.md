# 0136 — CI on main skips what the pull request has tested

- Status: accepted
- Date: 2026-12-22
- Steps: Q-1.1

## Context

`ci.yml` runs on every pull request and again on `main` after the merge. When nothing else was
merged in between, the second run tests exactly the same files: of the merges #36 to #41, only
#38 had other files on `main` than in its pull request (#37 was merged just before it).

The runs on `main` have a second use. GitHub lets a pull request read only its own caches and
those of `main`, and the Rust caches (up to about 890 MB each) are saved on `main` only. Without
runs on `main`, each pull request after a dependency update would start without them.

## Decision

A first job, `tested`, runs on pushes to `main` only and asks
`scripts/ci-already-tested.py`. The other jobs are skipped when all of these hold:

- the pushed commit has the same git tree as the head of its merged pull request;
- the newest `ci.yml` run of that head for the pull request passed;
- the push changes no file that a cache is made from (`CACHE_INPUTS` in the script: the lock
  files, `tools/ffmpeg.toml`, the test media generator, the workflow and a few more).

In every other case, and when the question cannot be answered, everything runs. Pull requests
and manual runs are not affected. `audit.yml` is not changed: it is short, and its answer
depends on the day.

## Consequences

- A merge like #37 or #40 takes one short job on `main`. A run whose jobs were skipped counts as
  passed, so "every CI job green" of `docs/release.md` still holds.
- A merge that changes dependencies or stamps a version still runs in full.
- A flaky test gets one chance less to show itself: the run on `main` was a second try.
- A new cache key must have its files in `CACHE_INPUTS`; a test compares the two.

## Plan changes

- `09-quality-and-release.md` §Q-1.1: when CI runs on `main`.
