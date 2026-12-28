"""Whether a push to ``main`` needs no CI run: its pull request's run passed on the same files.

Prints ``tested=true`` or ``tested=false``, a line for ``$GITHUB_OUTPUT``, and the reason on
stderr. Any doubt or failed request means ``false``: CI then runs in full.
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import subprocess
import sys
from collections.abc import Callable
from typing import Any

WORKFLOW = "ci.yml"
# Only a run on main saves caches that every pull request can read, so a change to what the
# caches are made from still runs there. `*` also matches `/`.
CACHE_INPUTS = (
    ".github/workflows/ci.yml",
    ".python-version",
    "*package-lock.json",
    "*pyproject.toml",
    "android/*.gradle.kts",
    "android/gradle*",
    "desktop/src-tauri/Cargo.*",
    "frontend/.node-version",
    "scripts/make-testdata.py",
    "testing/reframe_testing/*.py",
    "tools/ffmpeg.toml",
    "uv.lock",
)
#: GitHub's compare endpoint lists at most this many files.
MAX_FILES = 300

#: The JSON answer of a REST path below the repository.
Get = Callable[[str], Any]


def gh_api(repo: str) -> Get:
    def get(path: str) -> Any:
        command = ["gh", "api", f"repos/{repo}/{path}"]
        return json.loads(subprocess.run(command, capture_output=True, check=True).stdout)

    return get


def decide(get: Get, sha: str, before: str) -> tuple[bool, str]:
    """Whether ``sha``, pushed to ``main`` on top of ``before``, is tested, and why."""
    if not before.strip("0"):
        return False, "the push has no commit before it"
    files = get(f"compare/{before}...{sha}").get("files", [])
    if len(files) >= MAX_FILES:
        return False, "too many changed files to list"
    names = {
        file[key] for file in files for key in ("filename", "previous_filename") if key in file
    }
    cached = sorted(n for n in names if any(fnmatch.fnmatchcase(n, p) for p in CACHE_INPUTS))
    if cached:
        return False, f"the caches need a run on main: {cached[0]} changed"
    tree = get(f"git/commits/{sha}")["tree"]["sha"]
    for pull in get(f"commits/{sha}/pulls"):
        head = pull["head"]["sha"]
        if pull["merged_at"] is None or get(f"git/commits/{head}")["tree"]["sha"] != tree:
            continue
        runs = get(f"actions/workflows/{WORKFLOW}/runs?event=pull_request&head_sha={head}")
        # Newest first. A run that was started again keeps its place, with its new result.
        latest = next(iter(runs["workflow_runs"]), None)
        if latest is not None and latest["conclusion"] == "success":
            return True, f"#{pull['number']} passed with the same files: {latest['html_url']}"
    return False, "no merged pull request passed with exactly these files"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--repo", required=True, help="OWNER/NAME")
    parser.add_argument("--sha", required=True, help="the pushed commit")
    parser.add_argument("--before", required=True, help="main's commit before the push")
    args = parser.parse_args(argv)
    try:
        tested, why = decide(gh_api(args.repo), args.sha, args.before)
    except Exception as exc:
        tested, why = False, f"could not find out ({type(exc).__name__}: {exc})"
    print(why, file=sys.stderr)
    print(f"tested={str(tested).lower()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
