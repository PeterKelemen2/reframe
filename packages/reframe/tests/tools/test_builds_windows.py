"""FFmpeg builds on Windows with a real ``ffmpeg.exe``: a build is installed and used while the
program of another one runs, and the folder of a running program stays whole."""

from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import sys
import zipfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest

from reframe import Reframe
from reframe.models import (
    InstalledToolBuild,
    TaskInfo,
    TaskState,
    ToolBuildSwitch,
    ValidationIssue,
)
from reframe.platform.childproc import CREATE_NO_WINDOW
from reframe.tools import ENV_VARS, run
from reframe.tools.builds import MARKER_NAME, build_dir, host_platform, tree_digest
from reframe.tools.versions import parse_ffmpeg_version
from reframe_testing import media
from reframe_testing.builds import BUILD_7
from reframe_testing.fetch_server import WINDOWS_ROOT, Archive, write_manifest

pytestmark = [
    pytest.mark.anyio,
    pytest.mark.needs_ffmpeg,
    pytest.mark.skipif(sys.platform != "win32", reason="the file locks of Windows"),
]


@pytest.fixture
def pinned() -> Path:
    """The folder of the pinned build that the tests use."""
    ffmpeg = media.find_ffmpeg()
    assert ffmpeg is not None
    folder = Path(ffmpeg).parents[1]
    if Path(ffmpeg).parent.name != "bin" or not (folder / "LICENSE.txt").is_file():
        pytest.skip("needs the pinned FFmpeg")
    return folder


@contextmanager
def running(ffmpeg: Path) -> Iterator[subprocess.Popen[bytes]]:
    """``ffmpeg`` at work until the end of the context."""
    process = subprocess.Popen(
        [ffmpeg, "-v", "error", "-re", "-f", "lavfi", "-i", "testsrc2", "-f", "null", "-"],
        stdin=subprocess.DEVNULL,
        creationflags=CREATE_NO_WINDOW if sys.platform == "win32" else 0,
    )
    try:
        yield process
    finally:
        process.kill()
        process.wait(30)


async def test_a_build_is_installed_and_switched_while_ffmpeg_runs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pinned: Path
) -> None:
    said = await run([str(pinned / "bin" / "ffmpeg.exe"), "-version"], timeout=60)
    parsed = parse_ffmpeg_version(said.stdout_text)
    assert parsed is not None
    new_id = parsed.version
    for var in ENV_VARS.values():
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("PATH", str(tmp_path))
    data = tmp_path / "data"
    # The build in use: the same program under the id of another version.
    old = build_dir(data, BUILD_7)
    shutil.copytree(pinned / "bin", old / "bin")
    marker = {"version": BUILD_7, "platform": host_platform(), "files": tree_digest(old)}
    (old / MARKER_NAME).write_text(json.dumps(marker), encoding="utf-8")
    (tmp_path / "config").mkdir()
    settings = {"encoders": {"hardware_tests": False}, "tools": {"build": BUILD_7}}
    (tmp_path / "config" / "settings.json").write_text(json.dumps(settings), encoding="utf-8")
    archive = tmp_path / "ffmpeg.zip"
    with zipfile.ZipFile(archive, "w") as packed:
        for path in (*(pinned / "bin").iterdir(), pinned / "LICENSE.txt"):
            packed.write(path, f"{WINDOWS_ROOT}/{path.relative_to(pinned).as_posix()}")
    manifest = write_manifest(
        tmp_path / "m.toml",
        {"default": [Archive(archive.as_uri(), archive.read_bytes(), "windows-x64")]},
        version=new_id,
    )

    async def install() -> TaskInfo:
        info = app.tools.install_file(archive, build="default", manifest=manifest)
        return await asyncio.wait_for(app.tasks.wait(info.id), 300)

    async def use(build_id: str) -> ToolBuildSwitch:
        started = await app.tools.use(build_id)
        assert isinstance(started, TaskInfo), started
        await asyncio.wait_for(app.tasks.wait(started.id), 120)
        switch = app.tasks.value(started.id)
        assert isinstance(switch, ToolBuildSwitch)
        return switch

    async with await Reframe.create(tmp_path / "config", data, cache_dir=tmp_path / "cache") as app:
        assert (await app.tools.status()).ffmpeg.build_id == BUILD_7
        with running(old / "bin" / "ffmpeg.exe") as encode:
            final = await install()
            assert final.state is TaskState.DONE, final.error
            assert app.tools.current is not None
            assert app.tools.current.ffmpeg.build_id == new_id
            # No job holds the build, but its program runs.
            refused = await app.tools.remove(BUILD_7)
            assert isinstance(refused, ValidationIssue)
            assert refused.code == "tools.build_busy"
            [kept] = [b for b in await app.tools.installed() if b.id == BUILD_7]
            assert kept.problem is None
            assert tree_digest(old) == marker["files"]
            assert (await use(BUILD_7)).previous == new_id
            assert (await use(new_id)).previous == BUILD_7
            assert encode.poll() is None
        assert isinstance(await app.tools.remove(BUILD_7), InstalledToolBuild)
        assert not old.exists()

        # A damaged build is not replaced while its program runs, and stays as it is.
        new = build_dir(data, new_id)
        (new / "LICENSE.txt").write_text("changed", encoding="utf-8")
        with running(new / "bin" / "ffmpeg.exe") as encode:
            final = await install()
            assert (final.state, final.error_code) == (TaskState.FAILED, "tools.build_busy")
            assert encode.poll() is None
            assert (new / "LICENSE.txt").read_text(encoding="utf-8") == "changed"
        final = await install()
        assert final.state is TaskState.DONE, final.error
        assert (new / "LICENSE.txt").read_text(encoding="utf-8") != "changed"
