"""Which changed files start CI: every file but the documents that nothing reads."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]


def _path_lists(workflow: str) -> list[list[str]]:
    text = (REPO_ROOT / ".github/workflows" / workflow).read_text(encoding="utf-8")
    blocks = re.findall(r"(?m)^    paths:\n((?:      - .*\n)+)", text)
    return [re.findall(r'- "(.*)"', block) for block in blocks]


PATHS = _path_lists("ci.yml")[0]


def _starts_ci(path: str) -> bool:
    """GitHub's rule: the last pattern that matches decides."""
    starts = False
    for pattern in PATHS:
        glob = re.escape(pattern.removeprefix("!")).replace(r"\*\*", ".*").replace(r"\*", "[^/]*")
        if re.fullmatch(glob, path):
            starts = not pattern.startswith("!")
    return starts


def test_pushes_and_pull_requests_use_the_same_list() -> None:
    assert _path_lists("ci.yml") == [PATHS, PATHS]
    assert _path_lists("audit.yml") == [PATHS, PATHS]


@pytest.mark.parametrize(
    "path",
    [
        "docs/decisions/0136-ci-on-main-skips-what-the-pull-request-tested.md",
        "docs/plan/08-roadmap.md",
        "docs/status.md",
        "README.md",
        "CLAUDE.md",
        "testdata/README.md",
    ],
)
def test_a_document_that_nothing_reads_does_not_start_ci(path: str) -> None:
    assert (REPO_ROOT / path).is_file()
    assert not _starts_ci(path)


@pytest.mark.parametrize(
    "path",
    [
        "docs/user/ffmpeg.md",  # the app's Help
        "docs/user/pages.json",
        "docs/release.md",  # the key that signs a release
        "docs/plan/06-web-app.md",  # the server's facade test
        "CHANGELOG.md",  # the release notes
        "packages/reframe/README.md",  # the package's metadata
        "frontend/src/App.vue",
        "scripts/README.md",
        "uv.lock",
        ".github/workflows/ci.yml",
    ],
)
def test_everything_else_starts_ci(path: str) -> None:
    assert (REPO_ROOT / path).is_file()
    assert _starts_ci(path)


def _app_pattern() -> str:
    """What the Android job looks for in the files of a pull request."""
    text = (REPO_ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    [pattern] = re.findall(r"grep -qE '(\S+)' <<<\"\$files\"", text)
    return str(pattern)


@pytest.mark.parametrize(
    ("path", "runs"),
    [
        ("android/app/build.gradle.kts", True),
        ("scripts/third-party-notices.py", True),  # Gradle runs it
        (".github/workflows/ci.yml", True),
        ("frontend/src/App.vue", False),
        ("frontend/src/platform/android/push.ts", False),
        ("scripts/README.md", False),
    ],
)
def test_the_android_job_runs_for_what_the_app_is_built_from(path: str, runs: bool) -> None:
    assert (REPO_ROOT / path).is_file()
    assert bool(re.search(_app_pattern(), path)) is runs
