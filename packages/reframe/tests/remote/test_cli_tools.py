"""``reframe tools list``, ``use``, ``remove`` and ``fetch``: through the server that owns the data
folder, refused beside another process, and done directly when nobody owns it."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import NoReturn

import pytest

from reframe import cli
from reframe.models import JobState, TaskState
from reframe.queue.lock import LOCK_FILE, StoreLock
from reframe.remote import RemoteError, connect_tools
from reframe.remote import tools as remote_tools
from reframe.tools import ENV_VARS
from reframe.tools import fetch as fetch_module
from reframe.tools.builds import build_dir, host_platform
from reframe_testing import fake_tools as ft
from reframe_testing.builds import BUILD_7, BUILD_8, BUILD_9, install_fake_build
from reframe_testing.fetch_server import Archive, fake_archive, sha256, write_manifest
from reframe_testing.server import PROBE_RULE, ApiFactory
from reframe_testing.waiting import wait_until

from .conftest import HANG, Server, serving

pytestmark = [
    pytest.mark.anyio,
    pytest.mark.skipif(host_platform() != "linux-x64", reason="shell-script tools"),
]


@pytest.fixture
def data(tmp_path: Path, make_api: ApiFactory, monkeypatch: pytest.MonkeyPatch) -> Path:
    """The data folder with :data:`BUILD_9` (in use) and :data:`BUILD_8`; no other FFmpeg."""
    for var in ENV_VARS.values():
        monkeypatch.delenv(var)
    (tmp_path / "empty-path").mkdir()
    monkeypatch.setenv("PATH", str(tmp_path / "empty-path"))
    data = tmp_path / "data"
    data.mkdir()
    install_fake_build(data, BUILD_9, build="default")
    install_fake_build(data, BUILD_8).scenario(PROBE_RULE, encoders=["libx264"])
    settings = json.loads((tmp_path / "config" / "settings.json").read_text(encoding="utf-8"))
    settings["tools"] = {"build": BUILD_9}
    (tmp_path / "config" / "settings.json").write_text(json.dumps(settings), encoding="utf-8")
    return data


@pytest.fixture
async def owner(data: Path, make_api: ApiFactory) -> AsyncIterator[Server]:
    async with serving(make_api) as server:
        server.api.reframe.queue.list()  # takes the lock
        server.publish()
        yield server


@pytest.fixture
def no_own_reframe(monkeypatch: pytest.MonkeyPatch) -> None:
    def refused(**_options: object) -> NoReturn:
        raise AssertionError("the command did the work itself beside a server")

    monkeypatch.setattr(cli, "open_reframe", refused)


@pytest.fixture
def held(data: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Another process, which is no server, holds the queue's lock."""
    monkeypatch.setattr(remote_tools, "HELD_WAIT", 0.3)
    lock = StoreLock(data / LOCK_FILE)
    assert lock.acquire().owned
    yield
    lock.release()


def chosen(data: Path) -> str:
    settings = json.loads((data.parent / "config" / "settings.json").read_text(encoding="utf-8"))
    build: str = settings["tools"]["build"]
    return build


def in_use(server: Server) -> str | None:
    tools = server.api.reframe.tools.current
    assert tools is not None
    return tools.ffmpeg.build_id


def rows(text: str) -> dict[str, str]:
    """The lines of ``tools list`` by build id."""
    return {
        next(word for word in line.split() if word.startswith("n")): line
        for line in text.splitlines()
        if line.lstrip("* ").startswith("n")
    }


@pytest.mark.usefixtures("no_own_reframe")
async def test_use_and_remove_through_the_server(
    owner: Server, data: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await cli.run_tools_use(BUILD_8) == cli.EXIT_OK
    out, err = capsys.readouterr()
    assert out.splitlines()[-1] == f"FFmpeg {BUILD_8} is in use."
    assert (in_use(owner), chosen(data)) == (BUILD_8, BUILD_8)
    [warning] = err.splitlines()
    assert warning.startswith("warning: ")
    assert "libx265" in warning
    assert "libx264" not in warning
    assert warning.endswith(f'"reframe tools use {BUILD_9}" goes back.')

    assert await cli.run_tools_use(BUILD_8) == cli.EXIT_OK
    assert f"FFmpeg {BUILD_8} is already in use." in capsys.readouterr().out

    assert await cli.run_tools_remove(BUILD_9) == cli.EXIT_OK
    assert capsys.readouterr().out.splitlines() == [f"Removed FFmpeg {BUILD_9}."]
    assert not build_dir(data, BUILD_9).exists()


@pytest.mark.usefixtures("owner", "no_own_reframe")
async def test_a_refusal_of_the_server_is_one_line(
    data: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await cli.run_tools_remove(BUILD_9) == cli.EXIT_FAILED
    assert capsys.readouterr().err.splitlines() == [
        f"error: FFmpeg {BUILD_9} is in use: use another build first."
    ]
    assert await cli.run_tools_use(BUILD_7) == cli.EXIT_FAILED
    assert capsys.readouterr().err.splitlines() == [
        f"error: No FFmpeg build '{BUILD_7}' is installed. \"reframe tools list\" shows the "
        "installed builds."
    ]
    (build_dir(data, BUILD_8) / "bin" / "ffprobe").unlink()
    assert await cli.run_tools_use(BUILD_8) == cli.EXIT_FAILED
    assert "is damaged: ffprobe is missing" in capsys.readouterr().err


@pytest.mark.usefixtures("no_own_reframe")
async def test_the_list_through_the_server_shows_the_jobs(
    owner: Server, capsys: pytest.CaptureFixture[str]
) -> None:
    app = owner.api.reframe
    build = _fake_of(BUILD_9, owner)
    build.set_scenario(HANG)
    job = await app.queue.add(await owner.job())
    app.queue.start(job_ids=[job.id])
    await wait_until(lambda: "-progress" in str(build.calls("ffmpeg")))
    await app.tools.acquire("another")
    assert await cli.run_tools_use(BUILD_8) == cli.EXIT_OK
    capsys.readouterr()
    assert await cli.run_tools_list(as_json=False) == cli.EXIT_OK
    out = capsys.readouterr().out
    found = rows(out)
    assert list(found) == [BUILD_9, BUILD_8]
    assert found[BUILD_9].split()[:4] == [BUILD_9, "9.1", "default", "pinned"]
    assert found[BUILD_9].endswith("used by 2 jobs")
    assert found[BUILD_8].startswith(f"*  {BUILD_8}  8.1     —")
    assert out.splitlines()[-1] == "* in use · 2 builds"

    assert await cli.run_tools_list(as_json=True) == cli.EXIT_OK
    listed = json.loads(capsys.readouterr().out)
    assert [entry["used_by_jobs"] for entry in listed] == [[job.id, "another"], []]
    assert listed[0]["path"] == str(build_dir(owner.data_dir, BUILD_9))

    assert await cli.run_tools_remove(BUILD_9) == cli.EXIT_FAILED
    assert "2 jobs that are running or paused uses it" not in (err := capsys.readouterr().err)
    assert "2 jobs that are running or paused use it" in err
    await app.queue.cancel(job.id)
    [ended] = await app.queue.wait([job.id])
    assert ended.state is JobState.CANCELLED
    app.tools.release("another")


def _fake_of(build_id: str, server: Server) -> ft.FakeTools:
    [folder] = (server.data_dir.parent / "fake-builds").glob(f"launchers-{build_id}-*")
    return ft.FakeTools(
        directory=folder,
        ffmpeg=folder / "ffmpeg",
        ffprobe=folder / "ffprobe",
        scenario_path=folder / "scenario.json",
        log_dir=folder / "calls.d",
    )


@pytest.mark.usefixtures("no_own_reframe")
async def test_an_interrupted_switch_says_what_is_in_use(
    owner: Server, capsys: pytest.CaptureFixture[str]
) -> None:
    slow = _fake_of(BUILD_8, owner)
    slow.set_scenario(
        ft.Scenario(
            [
                ft.Rule(argv_has=["-version"], actions=[ft.version(BUILD_8)]),
                ft.Rule(argv_has=["-encoders"], actions=[ft.hang()]),
            ]
        )
    )
    await owner.api.reframe.capabilities.wait()
    command = asyncio.ensure_future(cli.run_tools_use(BUILD_8))
    await wait_until(lambda: any("-encoders" in argv for argv in slow.calls("ffmpeg")))
    assert owner.api.hub.connections == 1  # it keeps an idle server running
    command.cancel()  # what asyncio.run does on Ctrl+C
    assert await asyncio.wait_for(command, 30) == cli.EXIT_INTERRUPTED
    assert capsys.readouterr().err.splitlines() == [f"Interrupted: FFmpeg {BUILD_8} is in use."]
    [task] = owner.api.reframe.tasks.list("tools_use")
    assert task.state is TaskState.CANCELLED
    await owner.api.reframe.tools.use(BUILD_9)
    await wait_until(lambda: in_use(owner) == BUILD_9)
    assert slow.kill_leftovers() == []


async def test_a_server_that_does_not_know_the_routes(
    owner: Server,
    data: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(remote_tools, "_ROUTE", "/api/system/tools/gone")
    for command in (cli.run_tools_use(BUILD_8), cli.run_tools_remove(BUILD_8)):
        assert await command == cli.EXIT_FAILED
        [error] = capsys.readouterr().err.splitlines()
        assert error.startswith("error: Reframe 0.0.0 (pid ") or "does not know" in error
        assert error.endswith("does not know this command: close it and try again.")
    assert (in_use(owner), build_dir(data, BUILD_8).is_dir()) == (BUILD_9, True)
    # The list needs no server: only the jobs are missing.
    assert await cli.run_tools_list(as_json=False) == cli.EXIT_OK
    out, err = capsys.readouterr()
    assert list(rows(out)) == [BUILD_9, BUILD_8]
    assert err.startswith("warning: the jobs that use a build are not shown: ")


@pytest.mark.usefixtures("held")
async def test_beside_another_process_nothing_is_changed(
    data: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    for command in (cli.run_tools_use(BUILD_8), cli.run_tools_remove(BUILD_8)):
        assert await command == cli.EXIT_FAILED
        [error] = capsys.readouterr().err.splitlines()
        assert error.startswith("error: another Reframe process (pid ")
        assert "uses this data folder" in error
    assert (chosen(data), build_dir(data, BUILD_8).is_dir()) == (BUILD_9, True)
    assert await cli.run_tools_list(as_json=False) == cli.EXIT_OK
    out, err = capsys.readouterr()
    assert list(rows(out)) == [BUILD_9, BUILD_8]
    assert "another Reframe process" in err


async def test_without_an_owner_the_command_does_it_itself(
    data: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await connect_tools(data) is None
    assert not (data / LOCK_FILE).exists()
    assert await cli.run_tools_use(BUILD_8) == cli.EXIT_OK
    assert f"FFmpeg {BUILD_8} is in use." in capsys.readouterr().out
    assert chosen(data) == BUILD_8
    assert await cli.run_tools_remove(BUILD_8) == cli.EXIT_FAILED
    assert "is in use" in capsys.readouterr().err
    assert await cli.run_tools_remove(BUILD_9) == cli.EXIT_OK
    capsys.readouterr()
    assert await cli.run_tools_list(as_json=True) == cli.EXIT_OK
    [build] = json.loads(capsys.readouterr().out)
    assert (build["id"], build["in_use"], build["selected"]) == (BUILD_8, True, True)


async def test_a_choice_that_the_command_cannot_save_is_an_error(
    data: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    settings = data.parent / "config" / "settings.json"
    settings.write_text('{"schema_version": 999}', encoding="utf-8")
    assert await cli.run_tools_use(BUILD_8) == cli.EXIT_FAILED
    assert f"the choice of FFmpeg {BUILD_8} could not be saved" in capsys.readouterr().err


async def test_an_empty_list(
    data: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("REFRAME_DATA_DIR", str(tmp_path / "other-data"))
    assert await cli.run_tools_list(as_json=False) == cli.EXIT_OK
    assert "No FFmpeg build is installed" in capsys.readouterr().out


class Pin:
    """An offered build :data:`BUILD_7` in a file, as the packaged manifest has it."""

    def __init__(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        data = fake_archive("linux-x64", tmp_path / "work", version=BUILD_7)
        self.archive = tmp_path / "ffmpeg-7.tar.xz"
        self.archive.write_bytes(data)
        self.sha256 = sha256(data)
        manifest = write_manifest(
            tmp_path / "m.toml",
            {"default": [Archive(self.archive.as_uri(), data, "linux-x64")]},
            version=BUILD_7,
            offered=["default"],
        )
        monkeypatch.setattr(fetch_module, "DEFAULT_MANIFEST", manifest)


@pytest.fixture
def pin(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Pin:
    return Pin(tmp_path, monkeypatch)


async def test_a_fetch_beside_a_server_installs_here_and_the_server_switches(
    owner: Server, data: Path, pin: Pin, capsys: pytest.CaptureFixture[str]
) -> None:
    await owner.api.reframe.tools.acquire("job")
    assert await cli.run_tools_fetch(build="default", platform=None) == cli.EXIT_OK
    out = capsys.readouterr().out.splitlines()
    assert f"Installed FFmpeg {BUILD_7} into {build_dir(data, BUILD_7)}." in out
    assert out[-1] == f"FFmpeg {BUILD_7} is in use."
    assert (in_use(owner), chosen(data)) == (BUILD_7, BUILD_7)
    # A damaged build that a job of the server uses is not replaced under it.
    await owner.api.reframe.tools.acquire("another job")
    (build_dir(data, BUILD_7) / "LICENSE.txt").write_text("changed")
    assert await cli.run_tools_fetch(build="default", platform=None) == cli.EXIT_FAILED
    assert "cannot be replaced: a job that is running or paused uses it" in capsys.readouterr().err
    assert (build_dir(data, BUILD_7) / "LICENSE.txt").read_text() == "changed"


async def test_a_fetch_beside_a_server_with_an_override_says_that_it_is_not_used(
    owner: Server,
    pin: Pin,
    fake_tools: ft.FakeTools,
    capsys: pytest.CaptureFixture[str],
) -> None:
    path = str(fake_tools.ffmpeg)
    await owner.api.reframe.settings.update([{"op": "add", "path": "/tools/ffmpeg", "value": path}])
    assert await cli.run_tools_fetch(build="default", platform=None) == cli.EXIT_OK
    assert capsys.readouterr().err.startswith(
        f"warning: FFmpeg {BUILD_7} is not used: A path in Settings > Tools decides"
    )


@pytest.mark.usefixtures("held")
async def test_a_fetch_beside_another_process_installs_and_says_how_to_go_on(
    data: Path, pin: Pin, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await cli.run_tools_fetch(build="default", platform=None) == cli.EXIT_FAILED
    [error] = capsys.readouterr().err.splitlines()
    assert error.startswith(
        f"error: FFmpeg {BUILD_7} is installed, but not in use: another Reframe process (pid "
    )
    assert error.endswith(f'then run "reframe tools use {BUILD_7}".')
    assert chosen(data) == BUILD_9
    assert build_dir(data, BUILD_7).is_dir()


async def test_a_connection_that_is_lost_is_an_error(owner: Server) -> None:
    tools = await connect_tools(owner.data_dir)
    assert tools is not None
    try:
        await tools._queue._http.aclose()
        tools._queue._http = type(tools._queue._http)(base_url="http://127.0.0.1:9")
        with pytest.raises(RemoteError, match="cannot be reached"):
            await tools.installed()
    finally:
        await tools.close()
