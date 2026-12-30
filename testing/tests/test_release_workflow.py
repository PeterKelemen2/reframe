"""scripts/release-workflow.py: what the release workflow decides, against a fake GitHub that
keeps releases, drafts, assets and tags as the API reports them."""

from __future__ import annotations

import base64
import hashlib
import itertools
import json
import os
import re
import shutil
import subprocess
import sys
from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest

from reframe_testing.scripts import load_script

REPO_ROOT = Path(__file__).resolve().parents[2]
REPO = "owner/reframe"
TEXTS = "licence-texts.json"
TAG = "sources-0123456789ab"
ARCHIVES = ("ffmpeg.tar.xz", "gtk_3.0.tar", "lame.tar.xz")
REQUIRED = {
    "TAURI_SIGNING_PRIVATE_KEY",
    "RELEASE_GPG_PRIVATE_KEY",
    "ANDROID_KEYSTORE",
    "ANDROID_KEYSTORE_PASSWORD",
}
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "release.yml"
CERTIFICATE_LINE = "Android signing certificate, SHA-256:"


rw = load_script("release-workflow.py")


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _certificate_doc(folder: Path, certificate: str, name: str = "release.md") -> Path:
    doc = folder / name
    doc.write_text(f"# Releasing\n\n```text\n{CERTIFICATE_LINE} {certificate}\n```\n", "utf-8")
    return doc


@pytest.fixture(autouse=True)
def release_doc(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A release.md that names a certificate: the committed one gets its line from the owner."""
    monkeypatch.setattr(rw, "RELEASE_DOC", _certificate_doc(tmp_path, "c" * 64, "filled.md"))


class FakeGitHub:
    """One repository's releases, assets and tags, answering the gh commands the script runs."""

    def __init__(self) -> None:
        self.private = False
        self.tags: list[str] = []
        self.releases: list[dict[str, Any]] = []
        self.content: dict[int, bytes] = {}
        self.calls: list[tuple[str, ...]] = []
        self.error: str | None = None
        self.upload_stops_after: int | None = None
        self.after_upload: Callable[[dict[str, Any]], None] | None = None
        self._ids = itertools.count(1)

    def add_release(
        self, tag: str, files: Mapping[str, bytes], *, draft: bool = False
    ) -> dict[str, Any]:
        release: dict[str, Any] = {
            "id": next(self._ids),
            "tag_name": tag,
            "draft": draft,
            "assets": [],
            "html_url": f"https://github.com/{REPO}/releases/tag/{tag}",
        }
        for name, data in files.items():
            self._upload(release, name, data)
        self.releases.append(release)
        return release

    def asset(self, tag: str, name: str) -> dict[str, Any]:
        release = next(r for r in self.releases if r["tag_name"] == tag)
        found: dict[str, Any] = next(a for a in release["assets"] if a["name"] == name)
        return found

    def _upload(self, release: dict[str, Any], name: str, data: bytes) -> None:
        asset_id = next(self._ids)
        self.content[asset_id] = data
        release["assets"].append(
            {
                "id": asset_id,
                "name": name,
                "size": len(data),
                "state": "uploaded",
                "digest": f"sha256:{_sha256(data)}",
            }
        )

    def _release(self, path: str) -> dict[str, Any]:
        release_id = int(path.rsplit("/", 1)[1])
        found: dict[str, Any] = next(r for r in self.releases if r["id"] == release_id)
        return found

    def __call__(self, *args: str) -> bytes:
        self.calls.append(args)
        if self.error is not None:
            raise rw.ReleaseError(f"gh {' '.join(args)} failed: {self.error}")
        match args:
            case ("api", "--paginate", "--slurp", path) if path == (
                f"repos/{REPO}/releases?per_page=100"
            ):
                # Two per page, so that a release on a later page is found too.
                pages = [self.releases[i : i + 2] for i in range(0, len(self.releases), 2)]
                return json.dumps(pages or [[]]).encode()
            case ("api", "--paginate", "--slurp", path) if path == (
                f"repos/{REPO}/git/matching-refs/tags/v"
            ):
                refs = [{"ref": f"refs/tags/{tag}"} for tag in self.tags if tag.startswith("v")]
                return json.dumps([refs]).encode()
            case ("api", path) if path == f"repos/{REPO}":
                return json.dumps({"private": self.private}).encode()
            case ("api", "-X", "DELETE", path):
                self.releases.remove(self._release(path))
                return b""
            case ("api", "-X", "PATCH", path, "-F", "draft=false", "-f", latest):
                release = self._release(path)
                release["draft"] = False
                release["make_latest"] = latest.removeprefix("make_latest=")
                return json.dumps(release).encode()
            case ("api", "-H", "Accept: application/octet-stream", path):
                return self.content[int(path.rsplit("/", 1)[1])]
            case ("release", "create", tag, "--repo", repo, "--draft", "--title", title, *rest):
                assert repo == REPO
                return self._create(tag, title, list(rest))
        raise AssertionError(f"unexpected gh call: {args}")

    def _create(self, tag: str, title: str, rest: list[str]) -> bytes:
        assert rest[0] == "--notes-file"
        notes = Path(rest[1]).read_text(encoding="utf-8")
        rest = rest[2:]
        target = None
        if rest[0] == "--target":
            target, rest = rest[1], rest[2:]
        if rest[0] == "--verify-tag":
            if tag not in self.tags:
                raise rw.ReleaseError(f"tag {tag} doesn't exist in the repo")
            rest = rest[1:]
        release = self.add_release(tag, {}, draft=True)
        release |= {"title": title, "notes": notes, "target": target}
        for number, file in enumerate(rest):
            if self.upload_stops_after is not None and number >= self.upload_stops_after:
                raise rw.ReleaseError("gh release create failed: the job was cancelled")
            self._upload(release, Path(file).name, Path(file).read_bytes())
        if self.after_upload is not None:
            self.after_upload(release)
        return f"{release['html_url']}\n".encode()

    def commands(self, *first: str) -> list[tuple[str, ...]]:
        return [call for call in self.calls if call[: len(first)] == first]


@pytest.fixture
def github(monkeypatch: pytest.MonkeyPatch) -> FakeGitHub:
    fake = FakeGitHub()
    monkeypatch.setattr(rw, "gh", fake)
    return fake


@pytest.fixture
def fetched(tmp_path: Path) -> tuple[Path, Path]:
    """A source manifest and the folder that sources-fetch.py made from it."""
    manifest = tmp_path / "sources" / "manifest.json"
    files = tmp_path / "sources" / "files"
    files.mkdir(parents=True)
    entries = [{"archive": name, "kind": "url"} for name in ARCHIVES]
    manifest.write_text(json.dumps({"entries": entries, "schema_version": 1}), encoding="utf-8")
    sums = ""
    for name in sorted([*ARCHIVES, TEXTS]):
        data = f"the source of {name}".encode()
        (files / name).write_bytes(data)
        sums += f"{_sha256(data)}  {name}\n"
    (files / "SHA256SUMS").write_text(sums, encoding="utf-8")
    return manifest, files


def _published_sources(github: FakeGitHub, manifest: Path, files: Path) -> dict[str, Any]:
    contents = {"manifest.json": manifest.read_bytes()}
    contents |= {name: (files / name).read_bytes() for name in ("SHA256SUMS", TEXTS, *ARCHIVES)}
    return github.add_release(TAG, contents)


def _names(release: Mapping[str, Any]) -> list[str]:
    return sorted(asset["name"] for asset in release["assets"])


def test_without_a_sources_release_the_job_fetches(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path
) -> None:
    github.add_release("v1.0.0", {"latest.json": b"{}"})

    assert rw.find_sources(REPO, TAG, fetched[0], tmp_path / "out" / "SHA256SUMS") is False

    assert not (tmp_path / "out").exists()
    assert github.commands("api", "-X") == []


def test_a_draft_left_by_an_interrupted_run_is_deleted_not_reused(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path
) -> None:
    # gh release create uploads to a draft and publishes it last: a cancelled job leaves it.
    manifest, files = fetched
    github.add_release(
        TAG,
        {"manifest.json": manifest.read_bytes(), "SHA256SUMS": (files / "SHA256SUMS").read_bytes()},
        draft=True,
    )

    assert rw.find_sources(REPO, TAG, manifest, tmp_path / "SHA256SUMS") is False

    assert github.releases == []
    assert not (tmp_path / "SHA256SUMS").exists()


def test_a_complete_sources_release_is_reused_with_its_sums(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path
) -> None:
    manifest, files = fetched
    github.add_release("v1.0.0", {"latest.json": b"{}"})
    github.add_release("v1.0.1", {"latest.json": b"{}"})
    _published_sources(github, manifest, files)
    sums_out = tmp_path / "sources" / "SHA256SUMS"

    assert rw.find_sources(REPO, TAG, manifest, sums_out) is True

    assert sums_out.read_bytes() == (files / "SHA256SUMS").read_bytes()
    # The packages' notices need the licence texts even when nothing is fetched.
    assert (tmp_path / "sources" / TEXTS).read_bytes() == (files / TEXTS).read_bytes()


def _drop(github: FakeGitHub, name: str) -> None:
    release = github.releases[0]
    release["assets"].remove(github.asset(TAG, name))


DAMAGE: dict[str, tuple[Callable[[FakeGitHub], None], str]] = {
    "an archive missing": (lambda gh: _drop(gh, "lame.tar.xz"), "lame.tar.xz: missing"),
    "an unfinished upload": (
        lambda gh: gh.asset(TAG, "gtk_3.0.tar").update(state="starter"),
        "gtk_3.0.tar: not completely uploaded",
    ),
    "other bytes": (
        lambda gh: gh.asset(TAG, "ffmpeg.tar.xz").update(digest=f"sha256:{'0' * 64}"),
        "ffmpeg.tar.xz: sha256:000",
    ),
    "another manifest": (
        lambda gh: gh.asset(TAG, "manifest.json").update(size=3, digest=f"sha256:{'1' * 64}"),
        "manifest.json: 3 bytes",
    ),
    "no SHA256SUMS": (lambda gh: _drop(gh, "SHA256SUMS"), "SHA256SUMS: missing"),
    "an extra file": (
        lambda gh: gh._upload(gh.releases[0], "stray.tar.xz", b"x"),
        "stray.tar.xz: not a file of this release",
    ),
}


@pytest.mark.parametrize("damage", DAMAGE)
def test_a_published_but_incomplete_sources_release_stops_the_run(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path, damage: str
) -> None:
    manifest, files = fetched
    _published_sources(github, manifest, files)
    change, says = DAMAGE[damage]
    change(github)

    with pytest.raises(rw.ReleaseError, match="published but does not hold") as raised:
        rw.find_sources(REPO, TAG, manifest, tmp_path / "SHA256SUMS")

    assert says in str(raised.value)
    assert not (tmp_path / "SHA256SUMS").exists()
    assert len(github.releases) == 1


@pytest.mark.parametrize(
    ("keep", "name"),
    [
        pytest.param(lambda lines: lines[:2], "lame.tar.xz", id="the first two lines"),
        pytest.param(
            lambda lines: [line for line in lines if TEXTS.encode() not in line],
            TEXTS,
            id="no licence texts",
        ),
    ],
)
def test_sums_that_leave_out_a_file_stop_the_run(
    github: FakeGitHub,
    fetched: tuple[Path, Path],
    tmp_path: Path,
    keep: Callable[[list[bytes]], list[bytes]],
    name: str,
) -> None:
    """A release whose sums skip the licence texts cannot give the notices theirs."""
    manifest, files = fetched
    _published_sources(github, manifest, files)
    sums = github.asset(TAG, "SHA256SUMS")
    shorter = b"".join(keep((files / "SHA256SUMS").read_bytes().splitlines(keepends=True)))
    github.content[sums["id"]] = shorter
    sums.update(size=len(shorter), digest=f"sha256:{_sha256(shorter)}")

    with pytest.raises(rw.ReleaseError, match=rf"{re.escape(name)}: not in its SHA256SUMS"):
        rw.find_sources(REPO, TAG, manifest, tmp_path / "SHA256SUMS")


def test_licence_texts_whose_bytes_are_not_the_sums_stop_the_run(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path
) -> None:
    # The API may give no digest; the downloaded bytes are checked against SHA256SUMS then.
    manifest, files = fetched
    _published_sources(github, manifest, files)
    texts = github.asset(TAG, TEXTS)
    github.content[texts["id"]] = b"other texts"
    texts.update(digest=None)

    with pytest.raises(rw.ReleaseError, match=rf"{TEXTS}: downloaded bytes"):
        rw.find_sources(REPO, TAG, manifest, tmp_path / "SHA256SUMS")
    assert not (tmp_path / TEXTS).exists()


def test_sources_find_writes_the_texts_where_it_is_told(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("GITHUB_OUTPUT", str(tmp_path / "github-output"))
    _published_sources(github, *fetched)
    args = ["sources-find", "--repo", REPO, "--tag", TAG, "--manifest", str(fetched[0])]
    args += ["--sums-out", str(tmp_path / "SHA256SUMS")]

    assert rw.main([*args, "--texts-out", str(tmp_path / "texts" / "t.json")]) == 0

    assert (tmp_path / "texts" / "t.json").read_bytes() == (fetched[1] / TEXTS).read_bytes()


def test_a_github_error_is_not_read_as_no_sources_release(
    github: FakeGitHub,
    fetched: tuple[Path, Path],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    output = tmp_path / "github-output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(output))
    github.error = "HTTP 502: Bad Gateway"

    code = rw.main(
        [
            *("sources-find", "--repo", REPO, "--tag", TAG, "--manifest", str(fetched[0])),
            *("--sums-out", str(tmp_path / "SHA256SUMS")),
        ]
    )

    assert code == 1
    assert not output.exists()
    assert "::error::" in capsys.readouterr().out


def test_sources_find_writes_found_for_the_next_steps(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    output = tmp_path / "github-output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(output))
    args = ["sources-find", "--repo", REPO, "--tag", TAG, "--manifest", str(fetched[0])]
    args += ["--sums-out", str(tmp_path / "SHA256SUMS")]

    assert rw.main(args) == 0
    _published_sources(github, *fetched)
    assert rw.main(args) == 0

    assert output.read_text(encoding="utf-8") == "found=false\nfound=true\n"


@pytest.mark.skipif(sys.platform == "win32", reason="a shell script stands in for gh")
def test_gh_raises_on_any_failure_with_its_message(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = tmp_path / "gh"
    fake.write_text(
        '#!/bin/sh\nif [ "$1" = ok ]; then echo \'{"a": 1}\'; exit 0; fi\n'
        'echo "gh: Not Found (HTTP 404)" >&2\nexit 1\n',
        encoding="utf-8",
    )
    fake.chmod(0o755)
    monkeypatch.setenv("PATH", f"{tmp_path}{os.pathsep}{os.environ['PATH']}")

    assert rw.gh_json("ok") == {"a": 1}
    with pytest.raises(rw.ReleaseError, match=r"HTTP 404"):
        rw.gh("release", "view", TAG)


def test_the_sources_release_is_published_complete_and_never_latest(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path
) -> None:
    manifest, files = fetched

    url = rw.publish_sources(REPO, TAG, manifest, files, "0f1e2d3c")

    [release] = github.releases
    assert release["draft"] is False
    assert (release["make_latest"], release["target"]) == ("false", "0f1e2d3c")
    assert _names(release) == sorted(["manifest.json", "SHA256SUMS", TEXTS, *ARCHIVES])
    assert url == release["html_url"]
    assert rw.find_sources(REPO, TAG, manifest, tmp_path / "SHA256SUMS") is True


def test_an_interrupted_upload_is_not_published_and_the_next_run_starts_over(
    github: FakeGitHub, fetched: tuple[Path, Path], tmp_path: Path
) -> None:
    manifest, files = fetched
    github.upload_stops_after = 2

    with pytest.raises(rw.ReleaseError, match="cancelled"):
        rw.publish_sources(REPO, TAG, manifest, files, "0f1e2d3c")

    [draft] = github.releases
    assert draft["draft"] is True
    assert len(draft["assets"]) == 2
    github.upload_stops_after = None
    assert rw.find_sources(REPO, TAG, manifest, tmp_path / "SHA256SUMS") is False
    rw.publish_sources(REPO, TAG, manifest, files, "0f1e2d3c")
    [release] = github.releases
    assert release["draft"] is False
    assert _names(release) == sorted(["manifest.json", "SHA256SUMS", TEXTS, *ARCHIVES])


@pytest.mark.parametrize(
    ("change", "says"),
    [
        (lambda release: release["assets"][3].update(state="starter"), "not completely uploaded"),
        (lambda release: release["assets"].pop(), "missing"),
        (lambda release: release["assets"][0].update(size=1), "1 bytes"),
    ],
)
def test_a_draft_is_published_only_when_github_has_every_file(
    github: FakeGitHub,
    fetched: tuple[Path, Path],
    change: Callable[[dict[str, Any]], None],
    says: str,
) -> None:
    github.after_upload = change

    with pytest.raises(rw.ReleaseError, match="not complete") as raised:
        rw.publish_sources(REPO, TAG, *fetched, "0f1e2d3c")

    assert says in str(raised.value)
    assert github.releases[0]["draft"] is True
    assert github.commands("api", "-X", "PATCH") == []


@pytest.mark.parametrize("name", ["lame.tar.xz", TEXTS])
def test_sources_whose_sums_do_not_match_a_file_are_not_uploaded(
    github: FakeGitHub, fetched: tuple[Path, Path], name: str
) -> None:
    manifest, files = fetched
    (files / name).write_bytes(b"changed after the sums were written")

    with pytest.raises(rw.ReleaseError, match=re.escape(name)):
        rw.publish_sources(REPO, TAG, manifest, files, "0f1e2d3c")

    assert github.commands("release") == []


def _artefacts(folder: Path) -> list[Path]:
    paths = []
    for name in ("Reframe_1.1.0_amd64.AppImage", "Reframe_1.1.0_x64-setup.exe", "SHA256SUMS"):
        path = folder / name
        path.write_bytes(name.encode())
        paths.append(path)
    return paths


@pytest.mark.parametrize("latest", [True, False])
def test_the_version_is_published_with_every_file_and_latest_as_asked(
    github: FakeGitHub, tmp_path: Path, latest: bool
) -> None:
    github.tags = ["v1.1.0"]
    notes = tmp_path / "notes.md"
    notes.write_text("### Fixed\n", encoding="utf-8")
    paths = _artefacts(tmp_path)

    rw.publish(
        REPO,
        "v1.1.0",
        paths,
        title="Reframe 1.1.0",
        notes_file=notes,
        latest=latest,
        verify_tag=True,
    )

    [release] = github.releases
    assert release["draft"] is False
    assert release["make_latest"] == str(latest).lower()
    assert (release["title"], release["notes"], release["target"]) == (
        "Reframe 1.1.0",
        "### Fixed\n",
        None,
    )
    assert _names(release) == sorted(path.name for path in paths)
    assert "--verify-tag" in github.commands("release", "create")[0]


def test_a_leftover_draft_of_the_version_is_replaced(github: FakeGitHub, tmp_path: Path) -> None:
    github.tags = ["v1.1.0"]
    github.add_release("v1.1.0", {"Reframe_1.1.0_amd64.AppImage": b"part"}, draft=True)
    notes = tmp_path / "notes.md"
    notes.write_text("notes", encoding="utf-8")

    rw.publish(REPO, "v1.1.0", _artefacts(tmp_path), title="T", notes_file=notes, latest=True)

    [release] = github.releases
    assert release["draft"] is False
    assert github.asset("v1.1.0", "Reframe_1.1.0_amd64.AppImage")["size"] == len(
        b"Reframe_1.1.0_amd64.AppImage"
    )


def test_a_published_version_is_never_replaced(github: FakeGitHub, tmp_path: Path) -> None:
    github.add_release("v1.1.0", {"latest.json": b"{}"})
    notes = tmp_path / "notes.md"
    notes.write_text("notes", encoding="utf-8")

    with pytest.raises(rw.ReleaseError, match="published already"):
        rw.publish(REPO, "v1.1.0", _artefacts(tmp_path), title="T", notes_file=notes, latest=True)

    assert github.commands("release") == []
    assert _names(github.releases[0]) == ["latest.json"]


@pytest.mark.parametrize(
    "text", [f"{'a' * 64}  x.tar\n{'b' * 64}  x.tar\n", f"{'a' * 63}  x.tar\n", "x.tar\n"]
)
def test_sums_with_a_bad_line_or_a_name_twice_are_refused(text: str) -> None:
    with pytest.raises(rw.ReleaseError, match="not a SHA-256 line of a new file"):
        rw.parse_sums(text, "SHA256SUMS")


def test_a_second_draft_of_the_tag_during_the_upload_is_not_published(
    github: FakeGitHub, fetched: tuple[Path, Path]
) -> None:
    # Another run uploading at the same time; the workflow's concurrency group prevents it.
    def another_run(release: dict[str, Any]) -> None:
        github.add_release(TAG, {}, draft=True)

    github.after_upload = another_run

    with pytest.raises(rw.ReleaseError, match="2 draft releases"):
        rw.publish_sources(REPO, TAG, *fetched, "0f1e2d3c")

    assert github.commands("api", "-X", "PATCH") == []


def test_two_files_with_one_name_are_refused(tmp_path: Path) -> None:
    (tmp_path / "a").mkdir()
    (tmp_path / "b").mkdir()
    for folder in ("a", "b"):
        (tmp_path / folder / "SHA256SUMS").write_text(folder, encoding="utf-8")

    with pytest.raises(rw.ReleaseError, match="two files are named SHA256SUMS"):
        rw.local_files([tmp_path / "a" / "SHA256SUMS", tmp_path / "b" / "SHA256SUMS"])


@pytest.mark.parametrize("version", ["1.1.0", "0.1.0", "255.255.65535"])
def test_a_tag_of_the_stamped_final_version_passes(github: FakeGitHub, version: str) -> None:
    assert rw.preflight(f"v{version}", version, REPO, REQUIRED, "") == ([], True)


@pytest.mark.parametrize(
    ("tag", "version", "says"),
    [
        ("v1.2.1", "1.2.0", "The tag v1.2.1 is not v1.2.0"),
        ("v1.2.0rc1", "1.2.0rc1", "pre-releases are not released"),
        ("v0.1.0.dev0", "0.1.0.dev0", "pre-releases are not released"),
        ("v1\u0661.2.0", "1\u0661.2.0", "pre-releases are not released"),
        ("v256.0.0", "256.0.0", "at most 255.255.65535"),
        ("v1.256.0", "1.256.0", "at most 255.255.65535"),
        ("v1.0.65536", "1.0.65536", "at most 255.255.65535"),
    ],
)
def test_a_tag_that_is_not_a_final_version_the_msi_can_take_is_refused(
    github: FakeGitHub, tag: str, version: str, says: str
) -> None:
    problems, _ = rw.preflight(tag, version, REPO, REQUIRED, "")

    assert len(problems) == 1
    assert says in problems[0]


@pytest.mark.parametrize(
    ("secrets", "timestamp_url", "missing"),
    [
        (
            set(),
            "",
            [
                "TAURI_SIGNING_PRIVATE_KEY",
                "RELEASE_GPG_PRIVATE_KEY",
                "ANDROID_KEYSTORE",
                "ANDROID_KEYSTORE_PASSWORD",
            ],
        ),
        (REQUIRED - {"RELEASE_GPG_PRIVATE_KEY"}, "", ["RELEASE_GPG_PRIVATE_KEY"]),
        (REQUIRED - {"ANDROID_KEYSTORE"}, "", ["ANDROID_KEYSTORE "]),
        (REQUIRED - {"ANDROID_KEYSTORE_PASSWORD"}, "", ["ANDROID_KEYSTORE_PASSWORD"]),
        (
            REQUIRED | {"WINDOWS_CERTIFICATE"},
            "",
            ["WINDOWS_CERTIFICATE_PASSWORD", "WINDOWS_TIMESTAMP_URL"],
        ),
        (REQUIRED | {"WINDOWS_CERTIFICATE"}, "http://ts.example", ["WINDOWS_CERTIFICATE_PASSWORD"]),
        (REQUIRED | {"WINDOWS_CERTIFICATE", "WINDOWS_CERTIFICATE_PASSWORD"}, "", ["TIMESTAMP"]),
        (REQUIRED | {"WINDOWS_CERTIFICATE", "WINDOWS_CERTIFICATE_PASSWORD"}, "http://ts", []),
        (REQUIRED | {"WINDOWS_CERTIFICATE_PASSWORD"}, "", []),
    ],
)
def test_each_secret_a_release_needs_is_named_before_anything_is_built(
    github: FakeGitHub, secrets: set[str], timestamp_url: str, missing: list[str]
) -> None:
    problems, _ = rw.preflight("v1.1.0", "1.1.0", REPO, secrets, timestamp_url)

    assert len(problems) == len(missing)
    for name, problem in zip(missing, problems, strict=True):
        assert name in problem


def test_a_private_repository_is_refused(github: FakeGitHub) -> None:
    github.private = True

    problems, _ = rw.preflight("v1.1.0", "1.1.0", REPO, REQUIRED, "")

    assert len(problems) == 1
    assert f"{REPO} is private" in problems[0]


@pytest.mark.parametrize(
    ("version", "tags", "latest"),
    [
        ("1.1.0", ["v1.0.0", "v1.1.0"], True),
        ("1.0.5", ["v1.0.4", "v1.0.5", "v1.1.0"], False),
        ("1.1.0", ["v1.1.0", "v1.1.1rc1", "v1.2.0.dev0", "sources-abc"], True),
        ("1.10.0", ["v1.9.0", "v1.10.0"], True),
        ("1.9.1", ["v1.9.1", "v1.10.0"], False),
        ("2.0.0", ["v2.0.0", "v10.0.0"], False),
    ],
)
def test_only_the_highest_version_is_the_latest(
    github: FakeGitHub, version: str, tags: list[str], latest: bool
) -> None:
    github.tags = tags

    assert rw.preflight(f"v{version}", version, REPO, REQUIRED, "") == ([], latest)


def test_preflight_writes_its_outputs_or_names_every_problem(
    github: FakeGitHub,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    output = tmp_path / "github-output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(output))
    for name in REQUIRED:
        monkeypatch.setenv(f"{name}_SET", "true")
    github.tags = ["v1.0.0", "v1.1.0"]
    args = ["preflight", "--tag", "v1.0.1", "--version", "1.0.1", "--repo", REPO]

    assert rw.main(args) == 0
    assert output.read_text(encoding="utf-8") == "version=1.0.1\nlatest=false\n"

    monkeypatch.setenv("RELEASE_GPG_PRIVATE_KEY_SET", "false")
    github.private = True
    capsys.readouterr()
    assert rw.main(args) == 1
    errors = [line for line in capsys.readouterr().out.splitlines() if line.startswith("::error::")]
    assert len(errors) == 2
    assert output.read_text(encoding="utf-8") == "version=1.0.1\nlatest=false\n"


SUMS_TEXT = f"{'a' * 64}  ffmpeg.tar.xz\n{'b' * 64}  lame.tar.xz\n"


@pytest.mark.parametrize("signed", ["true", "false", ""])
def test_the_notes_carry_the_changes_checks_sources_and_the_unsigned_warning(
    tmp_path: Path, signed: str
) -> None:
    changes = tmp_path / "changes.md"
    changes.write_text("### Fixed\n\n- F-17: the queue keeps its order\n", encoding="utf-8")
    sums = tmp_path / "SHA256SUMS"
    sums.write_text(SUMS_TEXT, encoding="utf-8")
    out = tmp_path / "notes.md"
    check_url = "https://github.com/owner/reframe/blob/v1.1.0/docs/release.md#check-a-download"

    code = rw.main(
        [
            *("notes", "--changes", str(changes), "--signed", signed, "--check-url", check_url),
            *("--sources-url", f"https://github.com/{REPO}/releases/tag/{TAG}"),
            *("--sources-sums", str(sums), "--out", str(out)),
            *("--apk", "Reframe_1.1.0_android.apk"),
        ]
    )

    assert code == 0
    text = out.read_text(encoding="utf-8")
    assert text.startswith("### Fixed\n\n- F-17: the queue keeps its order\n\n")
    assert ("not code-signed" in text) is (signed != "true")
    assert f"`SHA256SUMS.asc` its GPG signature. How to check a download: {check_url}" in text
    assert f"https://github.com/{REPO}/releases/tag/{TAG}" in text
    assert f"```\n{SUMS_TEXT}```\n" in text
    assert "`Reframe_1.1.0_android.apk` is the app for Android 10 or newer." in text


needs_gpg = pytest.mark.skipif(
    sys.platform == "win32" or not shutil.which("gpg") or not shutil.which("gpgconf"),
    reason="the release job signs on Linux with GnuPG",
)


@dataclass(frozen=True)
class Keys:
    secret: str
    public: str
    other_public: str


def _gpg(home: Path, *args: str, stdin: str = "") -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["gpg", "--homedir", str(home), "--batch", "--no-tty", *args],
        input=stdin,
        capture_output=True,
        text=True,
        check=False,
    )


def _kill_agent(home: Path) -> None:
    subprocess.run(["gpgconf", "--homedir", str(home), "--kill", "all"], check=False)


def _new_key(home: Path, uid: str) -> tuple[str, str]:
    home.mkdir(mode=0o700)
    try:
        secret = ("--pinentry-mode", "loopback", "--passphrase", "pw")
        _gpg(home, *secret, "--quick-gen-key", uid, "ed25519", "sign", "never")
        exported = _gpg(home, *secret, "--armor", "--export-secret-keys").stdout
        return exported, _gpg(home, "--armor", "--export").stdout
    finally:
        _kill_agent(home)


@pytest.fixture(scope="module")
def keys(tmp_path_factory: pytest.TempPathFactory) -> Keys:
    """A throwaway release key with the passphrase ``pw``, and another key's public half."""
    folder = tmp_path_factory.mktemp("gpg")
    secret, public = _new_key(folder / "release", "Release <release@example.invalid>")
    _, other = _new_key(folder / "other", "Other <other@example.invalid>")
    assert "PRIVATE KEY BLOCK" in secret
    return Keys(secret, public, other)


def _doc(folder: Path, public_key: str) -> Path:
    doc = folder / "release.md"
    doc.write_text(f"# Releasing\n\n```text\n{public_key}```\n\nMore text.\n", encoding="utf-8")
    return doc


@pytest.fixture
def user_home(tmp_path: Path) -> Iterator[Path]:
    """A user's GnuPG home with nothing in it."""
    home = tmp_path / "user"
    home.mkdir(mode=0o700)
    yield home
    _kill_agent(home)


def _user_verifies(home: Path, public_key: str, folder: Path) -> bool:
    """docs/release.md's check: import the key, verify the signature, then each file's sum."""
    _gpg(home, "--import", stdin=public_key)
    verified = _gpg(home, "--verify", str(folder / "SHA256SUMS.asc"), str(folder / "SHA256SUMS"))
    if verified.returncode != 0:
        return False
    for line in (folder / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        sha256, name = line.split("  ")
        if _sha256((folder / name).read_bytes()) != sha256:
            return False
    return True


@needs_gpg
def test_sha256sums_of_every_file_is_signed_so_that_users_can_check_a_download(
    keys: Keys, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, user_home: Path
) -> None:
    out = tmp_path / "dist"
    out.mkdir()
    names = ["Reframe_1.1.0_amd64.AppImage", "Reframe-1.1.0-1.x86_64.rpm", "latest.json"]
    for name in names:
        (out / name).write_bytes(name.encode() * 1000)
    monkeypatch.setenv("RELEASE_GPG_PRIVATE_KEY", keys.secret)
    monkeypatch.setenv("RELEASE_GPG_PASSPHRASE", "pw")

    code = rw.main(
        ["sums", "--out-dir", str(out), "--public-key-doc", str(_doc(tmp_path, keys.public))]
        + [str(out / name) for name in names]
    )

    assert code == 0
    lines = (out / "SHA256SUMS").read_text(encoding="utf-8").splitlines()
    assert [line.split("  ")[1] for line in lines] == sorted(names)
    assert _user_verifies(user_home, keys.public, out)
    (out / "SHA256SUMS").write_text("\n".join(lines[1:]) + "\n", encoding="utf-8")
    assert not _user_verifies(user_home, keys.public, out)


@needs_gpg
@pytest.mark.parametrize(
    ("case", "says"),
    [
        ("a wrong passphrase", "Bad passphrase"),
        ("another key in the docs", "holds another key"),
        ("no key in the docs", "has no PGP public key block"),
        ("no secret", "RELEASE_GPG_PRIVATE_KEY is not set"),
    ],
)
def test_no_signature_that_users_could_not_check_is_made(
    keys: Keys,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    case: str,
    says: str,
) -> None:
    file = tmp_path / "Reframe_1.1.0_amd64.deb"
    file.write_bytes(b"deb")
    public = {"another key in the docs": keys.other_public, "no key in the docs": "(not yet)\n"}
    doc = _doc(tmp_path, public.get(case, keys.public))
    monkeypatch.setenv("RELEASE_GPG_PRIVATE_KEY", "" if case == "no secret" else keys.secret)
    monkeypatch.setenv("RELEASE_GPG_PASSPHRASE", "wrong" if case == "a wrong passphrase" else "pw")

    code = rw.main(
        ["sums", "--out-dir", str(tmp_path / "out"), "--public-key-doc", str(doc), str(file)]
    )

    assert code == 1
    out = capsys.readouterr().out
    assert out.startswith("::error::")
    assert says in out
    if case != "another key in the docs":
        assert not (tmp_path / "out" / "SHA256SUMS.asc").exists()


def test_only_the_linux_packages_name_the_sources_release_in_their_notices() -> None:
    """The Linux notices would lack the texts without them; the Windows installers and the image
    bundle nothing from the release, and their notices refuse the options then."""
    workflow = (REPO_ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
    texts = '"$RUNNER_TEMP/sources/licence-texts.json"'

    calls = re.findall(r"third-party-notices\.py(.*?)(?:\n\n|\n      - )", workflow, re.DOTALL)
    assert len(calls) == 2  # the Windows job and the Docker job
    for call in calls:
        assert "--sources-" not in call
    assert "REFRAME_SOURCES_TEXTS: ${{ runner.temp }}/sources/licence-texts.json" in workflow
    assert f"--texts-out {texts}" in workflow
    assert "${{ runner.temp }}/sources/licence-texts.json\n" in workflow
    assert '"$RUNNER_TEMP/sources/files/licence-texts.json"' in workflow


@pytest.mark.parametrize(
    "written",
    ["c" * 64, "C" * 64, ":".join(["CC"] * 32), f"  {'c' * 64}  "],
    ids=["apksigner", "upper case", "keytool", "spaces"],
)
def test_the_certificate_is_read_as_keytool_and_apksigner_print_it(
    tmp_path: Path, written: str
) -> None:
    assert rw.documented_certificate(_certificate_doc(tmp_path, written)) == "c" * 64


@pytest.mark.parametrize(
    "text",
    [
        f"{CERTIFICATE_LINE} not set\n",
        f"{CERTIFICATE_LINE}\n",
        f"{CERTIFICATE_LINE} {'c' * 63}\n",
        f"{CERTIFICATE_LINE} {'g' * 64}\n",
        "# Releasing\n",
        f"{CERTIFICATE_LINE} {'c' * 64}\n{CERTIFICATE_LINE} {'d' * 64}\n",
    ],
    ids=["not set", "empty", "short", "not hex", "no line", "two lines"],
)
def test_a_release_without_a_documented_certificate_stops_before_anything_is_built(
    github: FakeGitHub, tmp_path: Path, text: str
) -> None:
    doc = tmp_path / "release.md"
    doc.write_text(text, encoding="utf-8")

    problems, _ = rw.preflight("v1.1.0", "1.1.0", REPO, REQUIRED, "", doc)

    assert len(problems) == 1
    assert "SHA-256 of the Android signing certificate" in problems[0]


def test_the_release_doc_has_the_line_that_the_owner_fills_in() -> None:
    text = (REPO_ROOT / "docs" / "release.md").read_text(encoding="utf-8")

    [value] = rw._CERTIFICATE_LINE.findall(text)

    assert re.fullmatch(r"not set|[0-9a-f]{64}", value.strip())


def _job(name: str) -> str:
    """The text of one job of the release workflow."""
    text = WORKFLOW.read_text(encoding="utf-8")
    after = text.split(f"\n  {name}:\n", 1)[1]
    return re.split(r"\n  (?:#[^\n]*\n  )*[a-z-]+:\n", after, maxsplit=1)[0]


def _step_script(name: str) -> str:
    """The ``run: |`` block of the release workflow's step ``name``."""
    step = WORKFLOW.read_text(encoding="utf-8").split(f"- name: {name}\n", 1)[1]
    lines = step.split("        run: |\n", 1)[1].splitlines()
    end = next((i for i, line in enumerate(lines) if line and line[:10].strip()), len(lines))
    return "\n".join(line[10:] for line in lines[:end])


def test_only_the_signing_step_sees_the_android_key_and_no_gradle_runs_there() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")

    # The first job tells the others only whether each secret is set.
    assert re.findall(r"secrets\.(ANDROID_\w+)(.*)", workflow) == [
        ("ANDROID_KEYSTORE", " != '' }}"),
        ("ANDROID_KEYSTORE_PASSWORD", " != '' }}"),
        ("ANDROID_KEYSTORE", " }}"),
        ("ANDROID_KEYSTORE_PASSWORD", " }}"),
    ]
    with_key = [_job("android-key"), _job("apk-sign")]
    assert workflow.count("environment: release") == len(with_key)
    for job in with_key:
        assert "environment: release" in job
        assert "secrets.ANDROID_KEYSTORE_PASSWORD" in job
        # Other code could read the key from the runner's memory, also after the signing.
        assert re.findall(r"uses: (?!actions/)", job) == []
        assert "gradlew" not in job
    assert "uses:" not in with_key[0]


def test_the_apk_is_published_and_a_bad_key_stops_the_run_before_any_publication() -> None:
    assert "needs: [version, apk, apk-sign]" in _job("apk-check")
    assert "needs: [version, apk-check]" in _job("sources")
    release = _job("release")
    assert "needs: [version, apk-check, " in release
    assert release.count("dist/android/*") == 2  # SHA256SUMS and the release's assets


ANDROID_HOME = Path(os.environ.get("ANDROID_HOME", "/nonexistent"))


def _build_tools() -> Path:
    found = re.search(r'BUILD_TOOLS: "([^"]+)"', WORKFLOW.read_text(encoding="utf-8"))
    assert found is not None
    return ANDROID_HOME / "build-tools" / found[1]


needs_android_sdk = pytest.mark.skipif(
    sys.platform == "win32"
    or not (_build_tools() / "apksigner").is_file()
    or not list(ANDROID_HOME.glob("platforms/*/android.jar"))
    or not shutil.which("keytool")
    or not shutil.which("bash"),
    reason="needs ANDROID_HOME with the workflow's build-tools and a platform, and a JDK",
)


@dataclass(frozen=True)
class Keystore:
    base64: str
    password: str
    certificate: str


def _new_keystore(folder: Path, password: str) -> Keystore:
    store = folder / f"{password}.p12"
    env = {**os.environ, "STOREPASS": password}
    keytool = ["keytool", "-storetype", "PKCS12", "-keystore", str(store), "-alias", "reframe"]
    keytool += ["-storepass:env", "STOREPASS"]
    genkey = ["-genkeypair", "-keyalg", "RSA", "-keysize", "2048", "-validity", "30"]
    subprocess.run(
        [*keytool, *genkey, "-dname", "CN=Throwaway"],
        env=env,
        check=True,
        capture_output=True,
    )
    certificate = subprocess.run(
        [*keytool, "-exportcert"], env=env, check=True, capture_output=True
    ).stdout
    encoded = base64.b64encode(store.read_bytes()).decode()
    return Keystore(encoded, password, _sha256(certificate))


@pytest.fixture(scope="module")
def keystore(tmp_path_factory: pytest.TempPathFactory) -> Keystore:
    return _new_keystore(tmp_path_factory.mktemp("android-key"), "throwaway-password")


def _unsigned_apk(
    folder: Path,
    *,
    version: str = "1.1.0",
    code: int = 1_001_000,
    debuggable: bool = False,
    notices: str | None = "notices",
) -> Path:
    """An APK without code, as aapt2 links it, where the signing step expects Gradle's."""
    manifest = folder / "AndroidManifest.xml"
    manifest.write_text(
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android" '
        'package="hu.petidev.reframe.android"><application android:hasCode="false" '
        f'android:debuggable="{str(debuggable).lower()}"/></manifest>',
        encoding="utf-8",
    )
    assets = folder / "assets"
    assets.mkdir(exist_ok=True)
    if notices is not None:
        (assets / "THIRD_PARTY_NOTICES").write_text(notices, encoding="utf-8")
    apk = folder / "unsigned" / "app-release-unsigned.apk"
    apk.parent.mkdir(exist_ok=True)
    platform = sorted(ANDROID_HOME.glob("platforms/*/android.jar"))[0]
    command = [str(_build_tools() / "aapt2"), "link", "--manifest", str(manifest)]
    command += ["-I", str(platform), "-A", str(assets), "-o", str(apk)]
    command += ["--min-sdk-version", "29", "--target-sdk-version", "36"]
    command += ["--version-code", str(code), "--version-name", version]
    subprocess.run(
        command,
        check=True,
        capture_output=True,
    )
    return apk


def _sign(folder: Path, key: str, password: str, **tools: str) -> subprocess.CompletedProcess[str]:
    """The workflow's signing step, as the runner's bash runs it."""
    env = {
        **os.environ,
        "RUNNER_TEMP": str(folder),
        "BUILD_TOOLS": _build_tools().name,
        "VERSION": "1.1.0",
        "ANDROID_KEYSTORE": key,
        "ANDROID_KEYSTORE_PASSWORD": password,
        **tools,
    }
    script = _step_script("Align and sign the APK")
    return subprocess.run(
        [*("bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"), script],
        env=env,
        capture_output=True,
        text=True,
        check=False,
        umask=0o022,
    )


def _apk_check(folder: Path, certificate: str, version: str = "1.1.0") -> int:
    args = ["apk-check", "--apk", str(folder / "android" / "Reframe_1.1.0_android.apk")]
    args += ["--unsigned", str(folder / "unsigned" / "app-release-unsigned.apk")]
    args += ["--version", version, "--build-tools", str(_build_tools())]
    return int(rw.main([*args, "--doc", str(_certificate_doc(folder, certificate))]))


@pytest.mark.skipif(
    sys.platform != "linux" or not shutil.which("bash"), reason="needs bash and GNU stat"
)
def test_only_the_signer_can_read_the_keystore_and_it_is_removed(tmp_path: Path) -> None:
    tools = tmp_path / "sdk" / "build-tools" / "stub"
    tools.mkdir(parents=True)
    stubs = {
        "zipalign": 'touch "$4"',
        "apksigner": 'stat -c "%a %n" "$3" > "$RUNNER_TEMP/keystore"',
    }
    for name, body in stubs.items():
        (tools / name).write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
        (tools / name).chmod(0o755)

    signed = _sign(
        tmp_path, "a2V5", "password", ANDROID_HOME=str(tmp_path / "sdk"), BUILD_TOOLS="stub"
    )

    assert signed.returncode == 0, signed.stdout + signed.stderr
    mode, keystore = (tmp_path / "keystore").read_text(encoding="utf-8").split()
    assert mode == "600"
    assert Path(keystore).parent.parent == tmp_path  # in RUNNER_TEMP, not in the workspace
    assert not Path(keystore).parent.exists()


@needs_android_sdk
def test_the_signing_step_makes_an_apk_that_passes_the_check(
    keystore: Keystore, tmp_path: Path
) -> None:
    _unsigned_apk(tmp_path)

    signed = _sign(tmp_path, keystore.base64, keystore.password)

    assert signed.returncode == 0, signed.stdout + signed.stderr
    assert _apk_check(tmp_path, keystore.certificate) == 0
    assert not list(tmp_path.glob("signing.*"))  # the keystore is gone


@needs_android_sdk
@pytest.mark.parametrize(
    ("case", "says"),
    [
        ("a wrong password", "keystore password was incorrect"),
        ("no keystore", "ANDROID_KEYSTORE_PASSWORD is not set"),
        ("no password", "ANDROID_KEYSTORE_PASSWORD is not set"),
        ("not a keystore", "Failed to load signer"),
    ],
)
def test_a_signing_that_fails_leaves_no_keystore_and_prints_no_secret(
    keystore: Keystore, tmp_path: Path, case: str, says: str
) -> None:
    _unsigned_apk(tmp_path)
    key = {"no keystore": "", "not a keystore": base64.b64encode(b"not a keystore").decode()}
    password = {"a wrong password": "guess-7391", "no password": ""}

    signed = _sign(tmp_path, key.get(case, keystore.base64), password.get(case, keystore.password))

    out = signed.stdout + signed.stderr
    assert signed.returncode != 0
    assert says in out
    assert keystore.password not in out
    assert "guess-7391" not in out
    assert keystore.base64[:40] not in out
    assert not list(tmp_path.glob("signing.*"))
    assert not list(tmp_path.glob("android/*.apk"))


@needs_android_sdk
@pytest.mark.parametrize(
    ("case", "says"),
    [
        ("another key", "holds another key"),
        ("debuggable", "the APK is debuggable"),
        ("an older version", "the APK's version is '1.0.0', not '1.1.0'"),
        ("a wrong code", "the APK's versionCode is '7', not '1001000'"),
        ("no notices", "has no assets/THIRD_PARTY_NOTICES"),
        ("other bytes", "is not the one that was built: assets/THIRD_PARTY_NOTICES"),
    ],
)
def test_an_apk_that_is_not_the_release_is_refused(
    keystore: Keystore,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    case: str,
    says: str,
) -> None:
    _unsigned_apk(
        tmp_path,
        version="1.0.0" if case == "an older version" else "1.1.0",
        code=7 if case == "a wrong code" else 1_001_000,
        debuggable=case == "debuggable",
        notices=None if case == "no notices" else "notices",
    )
    signed = _sign(tmp_path, keystore.base64, keystore.password)
    assert signed.returncode == 0, signed.stdout + signed.stderr
    if case == "other bytes":
        _unsigned_apk(tmp_path, notices="other notices")
    certificate = keystore.certificate
    if case == "another key":
        certificate = _new_keystore(tmp_path, "the-other-key").certificate
    capsys.readouterr()

    assert _apk_check(tmp_path, certificate) == 1

    errors = [line for line in capsys.readouterr().out.splitlines() if line.startswith("::error::")]
    assert any(says in line for line in errors), errors


V3_ONLY = """Verifies
Verified using v2 scheme (APK Signature Scheme v2): false
Verified using v3 scheme (APK Signature Scheme v3): true
Number of signers: 1
Signer #1 certificate SHA-256 digest: {certificate}
"""
V2 = """Verifies
Verified using v2 scheme (APK Signature Scheme v2): true
Verified using v3 scheme (APK Signature Scheme v3): false
Number of signers: 1
"""
BADGING = """package: name='{id}' versionCode='1001000' versionName='1.1.0' compileSdkVersion='36'
minSdkVersion:'29'
targetSdkVersion:'36'
"""


@pytest.mark.parametrize(
    ("modern", "older", "says"),
    [
        (V3_ONLY, V2, []),
        (V3_ONLY.replace("v3): true", "v3): false"), V2, ["no v3 signature"]),
        (V3_ONLY, V2.replace("v2): true", "v2): false"), ["no v2 signature"]),
        (V3_ONLY.replace("signers: 1", "signers: 2"), V2, ["does not have one signer"]),
        (V3_ONLY.replace("{certificate}", "d" * 64), V2, ["holds another key"]),
    ],
)
def test_the_apk_is_signed_with_v2_and_v3_by_one_known_key(
    modern: str, older: str, says: list[str]
) -> None:
    problems = rw.signature_problems(modern.format(certificate="c" * 64), older, "c" * 64)

    assert len(problems) == len(says)
    for problem, part in zip(problems, says, strict=True):
        assert part in problem


def test_another_application_id_is_refused() -> None:
    assert rw.badging_problems(BADGING.format(id="hu.petidev.reframe.android"), "1.1.0") == []
    [problem] = rw.badging_problems(BADGING.format(id="hu.petidev.reframe.other"), "1.1.0")
    assert "ID" in problem


def test_the_version_code_is_the_apps_rule() -> None:
    """android/app/build.gradle.kts computes the same; a pre-release has its release's code."""
    gradle = (REPO_ROOT / "android" / "app" / "build.gradle.kts").read_text(encoding="utf-8")

    assert "major.toInt() * 1_000_000 + minor.toInt() * 1000 + patch.toInt()" in gradle
    assert rw.version_code("1.2.3") == 1_002_003
    assert rw.version_code("0.14.0-rc.1") == rw.version_code("0.14.0") == 14_000
