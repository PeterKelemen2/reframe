"""``reframe tools list --available`` and ``reframe tools install VERSION`` against a local
server."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from reframe.cli import EXIT_FAILED, EXIT_OK, EXIT_USAGE
from reframe.tools import ENV_VARS
from reframe.tools.builds import build_dir
from reframe_testing.cli import invoke
from reframe_testing.fetch_server import POSIX_ONLY, LocalServer
from reframe_testing.releases import FakeRelease, FakeReleases

pytestmark = POSIX_ONLY

COMPAT = "n8.1.3-9-g29e619e767-20260930"


@pytest.fixture
def data(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    for var in ENV_VARS.values():
        monkeypatch.delenv(var, raising=False)
    for name in ("config", "data", "cache"):
        monkeypatch.setenv(f"REFRAME_{name.upper()}_DIR", str(tmp_path / name))
    (tmp_path / "empty-path").mkdir()
    monkeypatch.setenv("PATH", str(tmp_path / "empty-path"))
    return tmp_path / "data"


@pytest.fixture
def github(server: LocalServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> FakeReleases:
    return FakeReleases(server, tmp_path / "releases", monkeypatch)


@pytest.fixture
def release(data: Path, github: FakeReleases) -> FakeRelease:
    """The newest 8.1; there is an older one too."""
    github.add("n8.1.2-34-g9b6c8969e0", "2026-07-31")
    return github.add()


def rows(stdout: str) -> dict[str, str]:
    return {line.split()[0]: line for line in stdout.splitlines() if line.startswith("n")}


def test_the_available_builds_are_listed_with_the_pins_and_notes(
    release: FakeRelease, github: FakeReleases
) -> None:
    result = invoke("tools", "list", "--available")
    assert result.exit_code == EXIT_OK, result.output
    shown = rows(result.stdout)
    assert len(shown) == 3
    assert shown[COMPAT].split()[1:4] == ["8.1.3", "compat", "2026-09-30"]
    assert shown[release.id].split()[1:4] == ["8.1.4", "—", "2026-12-23"]
    assert "stall" in result.stdout
    assert "1 older build: add --all." in result.stdout
    every = invoke("tools", "list", "--available", "--all")
    assert "n8.1.2-34-g9b6c8969e0-20260731" in rows(every.stdout)
    assert github.api.requests == 1
    invoke("tools", "list", "--available", "--refresh")
    assert github.api.requests == 2


def test_json_is_the_release_list(release: FakeRelease) -> None:
    result = invoke("tools", "list", "--available", "--json")
    assert result.exit_code == EXIT_OK, result.output
    found = json.loads(result.stdout)
    assert [r["id"] for r in found["newest"]] == [release.id]
    assert len(found["older"]) == 1


def test_without_a_list_the_pins_are_shown_and_the_command_fails(
    release: FakeRelease, github: FakeReleases
) -> None:
    github.api.fail = [500]
    result = invoke("tools", "list", "--available")
    assert result.exit_code == EXIT_FAILED
    assert COMPAT in rows(result.stdout)
    [line] = result.stderr.splitlines()
    assert line.startswith("error: the other FFmpeg releases cannot be listed: ")


def test_an_old_list_is_shown_with_a_warning(release: FakeRelease, github: FakeReleases) -> None:
    invoke("tools", "list", "--available")
    github.api.fail = [500]
    result = invoke("tools", "list", "--available", "--refresh")
    assert result.exit_code == EXIT_OK
    assert release.id in rows(result.stdout)
    assert "warning: the list is of 20" in result.stderr


@pytest.mark.parametrize("option", ["--all", "--refresh"])
def test_an_option_of_the_available_builds_needs_it(data: Path, option: str) -> None:
    result = invoke("tools", "list", option)
    assert result.exit_code == EXIT_USAGE
    assert "need --available" in result.stderr


def test_install_downloads_a_release_and_uses_it(data: Path, release: FakeRelease) -> None:
    result = invoke("tools", "install", release.id)
    assert result.exit_code == EXIT_OK, result.output
    folder = build_dir(data, release.id)
    assert f"Installed FFmpeg {release.id} into {folder}." in result.stdout.splitlines()
    assert f"ffmpeg       found    bundled  {folder / 'bin' / 'ffmpeg'}" in result.stdout
    assert result.stderr == ""
    listed = invoke("tools", "list", "--available")
    assert rows(listed.stdout)[release.id].endswith("installed")


def test_install_can_leave_the_build_unused(data: Path, release: FakeRelease) -> None:
    result = invoke("tools", "install", release.id, "--no-use")
    assert result.exit_code == EXIT_OK, result.output
    assert f'"reframe tools use {release.id}" switches to it.' in result.stdout
    listed = invoke("tools", "list")
    assert f"*  {release.id}" not in listed.stdout


def test_install_of_an_unknown_version_names_the_list(data: Path, release: FakeRelease) -> None:
    result = invoke("tools", "install", "8.1")
    assert result.exit_code == EXIT_FAILED
    errors = result.stderr.splitlines()
    assert errors[0].startswith("error: the install failed: the list of the FFmpeg releases has no")
    assert errors[1].startswith('hint: "reframe tools list --available')
    assert not build_dir(data, release.id).exists()


def test_install_is_in_the_help() -> None:
    assert " install " in invoke("tools", "--help").stdout
