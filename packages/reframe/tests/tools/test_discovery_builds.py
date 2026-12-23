"""Tool discovery with installed FFmpeg builds: the choice of the settings, its place in the
order, and what a missing or damaged choice offers."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from reframe.models import AppSettings, Fix, ReplaceOp, ToolInfo, ToolOrigin, ToolStatus
from reframe.models.settings import ToolPaths
from reframe.tools.__main__ import main
from reframe.tools.discovery import discover_tools, locate_tools
from reframe_testing import fake_tools as ft
from reframe_testing.builds import (
    BUILD_7,
    BUILD_8,
    BUILD_9,
    elf_program,
    install_fake_build,
)
from reframe_testing.fetch_server import POSIX_ONLY

pytestmark = [pytest.mark.anyio, POSIX_ONLY]


@pytest.fixture(autouse=True)
def _isolate_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in list(os.environ):
        if key.startswith("REFRAME_") and not key.startswith("REFRAME_FAKE_"):
            monkeypatch.delenv(key)


async def found(
    data: Path,
    build: str | None = None,
    *,
    path: str = "",
    roots: list[Path] | None = None,
    **env: str,
) -> ToolInfo:
    """ffmpeg, as this data folder and the setting ``tools.build`` give it."""
    tools = await discover_tools(
        AppSettings(tools=ToolPaths(build=build)).tools,
        environ=env,
        bundled_roots=[*(roots or []), data / "tools"],
        data_dir=data,
        search_path=path,
    )
    assert tools.ffprobe.status is tools.ffmpeg.status
    assert tools.ffprobe.build_id == tools.ffmpeg.build_id
    return tools.ffmpeg


def uses(fixes: list[Fix]) -> dict[str, str]:
    """The builds that *Use* fixes choose, by label."""
    chosen = {}
    for fix in fixes:
        [op] = fix.patch
        assert isinstance(op, ReplaceOp)
        assert (op.path, fix.target) == ("/tools/build", "settings")
        chosen[fix.label] = str(op.value)
    return chosen


async def test_the_chosen_build_comes_before_a_bundled_one_and_path(tmp_path: Path) -> None:
    data = tmp_path / "data"
    chosen = install_fake_build(data, BUILD_8)
    install_fake_build(data, BUILD_9, legacy=True)
    ft.make_fake_tools(tmp_path / "app" / "ffmpeg" / "bin")
    own = ft.make_fake_tools(tmp_path / "own")
    path = str(tmp_path / "own")
    info = await found(data, BUILD_8, path=path, roots=[tmp_path / "app"])
    assert (info.status, info.path) == (ToolStatus.FOUND, chosen.ffmpeg)
    assert (info.origin, info.build_id, info.version) == (ToolOrigin.BUNDLED, BUILD_8, BUILD_8)
    assert info.fixes == []
    # An override decides before it, also with a build in the same folder.
    info = await found(data, BUILD_8, REFRAME_FFMPEG=str(own.ffmpeg))
    assert (info.path, info.origin, info.build_id) == (own.ffmpeg, ToolOrigin.ENV, None)
    info = await found(data, BUILD_8, REFRAME_FFMPEG=str(data / "tools" / "ffmpeg"))
    assert (info.origin, info.build_id) == (ToolOrigin.ENV, BUILD_9)


async def test_without_a_choice_the_build_in_tools_ffmpeg_is_used(tmp_path: Path) -> None:
    old = install_fake_build(tmp_path, BUILD_9, legacy=True, trust=None)
    install_fake_build(tmp_path, BUILD_8)
    info = await found(tmp_path)
    assert (info.path, info.build_id, info.status) == (old.ffmpeg, BUILD_9, ToolStatus.FOUND)


async def test_a_chosen_build_that_is_missing_never_falls_through(tmp_path: Path) -> None:
    install_fake_build(tmp_path, BUILD_9, legacy=True)
    install_fake_build(tmp_path, BUILD_8)
    damaged = install_fake_build(tmp_path, BUILD_7)
    damaged.ffmpeg.unlink()
    damaged.ffprobe.unlink()
    ft.make_fake_tools(tmp_path / "own")
    gone = "n9.0.2-1-gabcdef0-20261001"
    info = await found(tmp_path, gone, path=str(tmp_path / "own"))
    assert (info.status, info.path, info.origin) == (ToolStatus.MISSING, None, ToolOrigin.BUNDLED)
    assert f"The FFmpeg build {gone}, which the settings choose, is not installed" in info.reason  # type: ignore[operator]
    assert uses(info.fixes) == {
        f"Use FFmpeg {BUILD_9}": BUILD_9,
        f"Use FFmpeg {BUILD_8}": BUILD_8,
    }
    info = await found(tmp_path, BUILD_7, path=str(tmp_path / "own"))
    assert (info.status, info.origin) == (ToolStatus.BROKEN, ToolOrigin.BUNDLED)
    assert "it is damaged" in (info.reason or "")
    assert list(uses(info.fixes).values()) == [BUILD_9, BUILD_8]


async def test_a_chosen_build_that_does_not_run_offers_the_others(tmp_path: Path) -> None:
    broken = install_fake_build(tmp_path, BUILD_9)
    broken.tools.set_scenario(
        ft.Scenario([ft.Rule(exit_code=127, actions=[ft.stderr("libavdevice.so.62: no file\n")])])
    )
    install_fake_build(tmp_path, BUILD_8)
    info = await found(tmp_path, BUILD_9)
    assert (info.status, info.build_id) == (ToolStatus.BROKEN, BUILD_9)
    assert "libavdevice.so.62: no file" in (info.reason or "")
    assert list(uses(info.fixes).values()) == [BUILD_8]


@pytest.mark.parametrize("value", ["../../etc", "n9", "x" * 5000, "C:\\x", "a\nb"])
async def test_a_choice_that_is_no_build_id_is_a_missing_build(tmp_path: Path, value: str) -> None:
    info = await found(tmp_path, value)
    assert (info.status, info.path, info.fixes) == (ToolStatus.MISSING, None, [])


async def test_a_blank_choice_is_none(tmp_path: Path) -> None:
    install_fake_build(tmp_path, BUILD_9, legacy=True)
    assert (await found(tmp_path, "  ")).build_id == BUILD_9


async def test_installed_builds_without_a_choice_are_offered(tmp_path: Path) -> None:
    install_fake_build(tmp_path, BUILD_8)
    install_fake_build(tmp_path, BUILD_9)
    info = await found(tmp_path)
    assert (info.status, info.origin) == (ToolStatus.MISSING, None)
    assert "an FFmpeg build is installed, but none is chosen" in (info.reason or "")
    assert list(uses(info.fixes).values()) == [BUILD_9, BUILD_8]
    # An FFmpeg on PATH is still used.
    ft.make_fake_tools(tmp_path / "own")
    info = await found(tmp_path, path=str(tmp_path / "own"))
    assert (info.status, info.origin) == (ToolStatus.FOUND, ToolOrigin.PATH)


def test_a_build_with_a_broken_library_path_starts_with_its_own_libraries(tmp_path: Path) -> None:
    for build_id, data in (
        (BUILD_8, elf_program(rpath="-Wl:../lib")),
        (BUILD_9, elf_program(runpath="$ORIGIN/../lib")),
    ):
        build = install_fake_build(tmp_path, build_id)
        (build.path / "lib").mkdir()
        (build.path / "lib" / "libavutil.so.60").write_bytes(b"x")
        for program in (build.ffmpeg, build.ffprobe):
            program.write_bytes(data)
    expected = {
        BUILD_8: f"{tmp_path / 'tools' / 'builds' / BUILD_8 / 'lib'}:/opt/own",
        BUILD_9: None,
    }
    for build_id, value in expected.items():
        located = locate_tools(
            {"build": build_id},
            environ={"LD_LIBRARY_PATH": "/opt/own"},
            bundled_roots=[],
            data_dir=tmp_path,
            platform="linux",
        )
        for location in located.values():
            assert location.env.get("LD_LIBRARY_PATH") == value


def test_python_m_reframe_tools_finds_the_chosen_build(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    for name in ("config", "data", "cache"):
        monkeypatch.setenv(f"REFRAME_{name.upper()}_DIR", str(tmp_path / name))
    monkeypatch.setenv("PATH", str(tmp_path))
    build = install_fake_build(tmp_path / "data", BUILD_8)
    (tmp_path / "config").mkdir()
    settings = AppSettings(tools=ToolPaths(build=BUILD_8)).model_dump_json()
    (tmp_path / "config" / "settings.json").write_text(settings, encoding="utf-8")
    assert main(["--require", "ffmpeg,ffprobe", "--expect-origin", "bundled"]) == 0
    assert str(build.ffmpeg) in capsys.readouterr().out
