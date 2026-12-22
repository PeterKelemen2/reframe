# 0137 — No CI run for documents alone

- Status: accepted
- Date: 2026-12-22
- Steps: Q-1.1, Q-1.3

## Context

A change to a decision record ran all of CI: about 20 jobs that cannot see it. Some documents are
read, though: the user docs are pages of the app's Help and of the Docker image
([0134](0134-help-in-the-app-and-hosted-docs.md)), the server's facade test reads
`docs/plan/06-web-app.md`, the release workflow takes its public key from `docs/release.md`, and
`CHANGELOG.md` becomes the release notes.

## Decision

`ci.yml` and `audit.yml` have a `paths` list for pushes and pull requests. They do not start when
every changed file is one of these: `docs/` without the documents named above, the Markdown files
of the repository's root without `CHANGELOG.md`, and `testdata/README.md`. The weekly audit and
manual runs stay.

`testing/tests` and the server's facade and deployment tests pass with all of these files removed
(207 files).

## Consequences

- Such a pull request shows no checks at all. `main` is not protected, so it can be merged.
- After such a merge the newest commit of `main` has no CI run: before a release, look at the
  newest commit that has one.
- A test or a build step that starts to read a document must add it to the lists.
  `testing/tests/test_ci_paths.py` keeps the four lists equal and names the documents known today.

## Plan changes

- `09-quality-and-release.md` §Q-1.1: when CI runs.
