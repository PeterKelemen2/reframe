"""scripts/ci-already-tested.py: which pushes to main CI may skip."""

from __future__ import annotations

import fnmatch
import re
from pathlib import Path
from typing import Any

import pytest

from reframe_testing.scripts import load_script

REPO_ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = (REPO_ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
SHA, BEFORE, HEAD = "a" * 40, "b" * 40, "c" * 40

script = load_script("ci-already-tested.py")


def _answers(**changes: Any) -> dict[str, Any]:
    """GitHub's answers for a merged pull request that passed; ``changes`` by short name."""
    found: dict[str, Any] = {
        "files": [{"filename": "frontend/src/App.vue"}],
        "tree": "tree",
        "head_tree": "tree",
        "pulls": [{"number": 41, "merged_at": "2026-12-22T14:53:52Z", "head": {"sha": HEAD}}],
        "runs": [{"conclusion": "success", "html_url": "https://example.test/run"}],
        **changes,
    }
    return {
        f"compare/{BEFORE}...{SHA}": {"files": found["files"]},
        f"git/commits/{SHA}": {"tree": {"sha": found["tree"]}},
        f"git/commits/{HEAD}": {"tree": {"sha": found["head_tree"]}},
        f"commits/{SHA}/pulls": found["pulls"],
        f"actions/workflows/ci.yml/runs?event=pull_request&head_sha={HEAD}": {
            "workflow_runs": found["runs"]
        },
    }


def _tested(before: str = BEFORE, **changes: Any) -> bool:
    tested, why = script.decide(_answers(**changes).__getitem__, SHA, before)
    assert why
    return bool(tested)


def test_a_merge_with_the_files_that_passed_is_tested() -> None:
    assert _tested()


@pytest.mark.parametrize(
    "changes",
    [
        pytest.param({"head_tree": "other"}, id="main-moved-on"),
        pytest.param({"pulls": []}, id="direct-push"),
        pytest.param(
            {"pulls": [{"number": 1, "merged_at": None, "head": {"sha": HEAD}}]}, id="open-pull"
        ),
        pytest.param({"runs": []}, id="no-run"),
        pytest.param({"runs": [{"conclusion": "failure", "html_url": ""}]}, id="failed"),
        pytest.param({"runs": [{"conclusion": None, "html_url": ""}]}, id="still-running"),
        pytest.param(
            {
                "runs": [
                    {"conclusion": "cancelled", "html_url": ""},
                    {"conclusion": "success", "html_url": ""},
                ]
            },
            id="newest-run-did-not-pass",
        ),
        pytest.param({"files": [{"filename": "uv.lock"}]}, id="cache-input"),
        pytest.param(
            {"files": [{"filename": "x.py", "previous_filename": "scripts/make-testdata.py"}]},
            id="cache-input-renamed",
        ),
        pytest.param({"files": [{"filename": f"{n}.txt"} for n in range(300)]}, id="many-files"),
        pytest.param({"before": "0" * 40}, id="new-branch"),
    ],
)
def test_anything_else_runs(changes: dict[str, Any]) -> None:
    assert not _tested(**changes)


def test_a_failed_request_runs_ci(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def get(path: str) -> Any:
        raise OSError("no gh")

    monkeypatch.setattr(script, "gh_api", lambda repo: get)
    assert script.main(["--repo", "o/r", "--sha", SHA, "--before", BEFORE]) == 0
    assert capsys.readouterr().out == "tested=false\n"


def test_every_file_a_cache_key_is_made_from_is_a_cache_input() -> None:
    hashed = re.findall(r"'([^']+)'", " ".join(re.findall(r"hashFiles\(([^)]*)\)", WORKFLOW)))
    setup = re.findall(r"cache-dependency-path: (?:\|\n((?: {12}\S+\n)+)|(\S+))", WORKFLOW)
    named = " ".join(block or path for block, path in setup).split()
    assert hashed
    assert len(setup) == WORKFLOW.count("cache-dependency-path:")
    for pattern in {*hashed, *named}:
        path = pattern.replace("**/", "")
        assert any(fnmatch.fnmatchcase(path, known) for known in script.CACHE_INPUTS), pattern


def test_every_job_waits_for_the_answer() -> None:
    jobs = re.split(r"(?m)^  (?=[a-z-]+:$)", WORKFLOW.split("\njobs:\n", 1)[1])[1:]
    assert jobs[0].startswith("tested:")
    assert len(jobs) > 5
    for job in jobs[1:]:
        assert "\n    needs: tested\n" in job, job.splitlines()[0]
        assert "!cancelled() && needs.tested.outputs.tested != 'true' && (" in job
