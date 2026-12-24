"""``Reframe.tools`` with several FFmpeg builds: the list, a switch, a removal, and what happens
when they and the jobs' holds come at once."""

from __future__ import annotations

import asyncio
import json
import threading
from collections.abc import Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import pytest

from reframe import Reframe
from reframe import service as service_module
from reframe.models import (
    InstalledToolBuild,
    TaskInfo,
    TaskState,
    ToolBuildSwitch,
    ToolOrigin,
    ToolSet,
    ToolStatus,
    ValidationIssue,
)
from reframe.tools import ENV_VARS
from reframe.tools.builds import build_dir, legacy_dir, set_aside
from reframe_testing import fake_tools as ft
from reframe_testing.builds import BUILD_7, BUILD_8, BUILD_9, FakeBuild, install_fake_build
from reframe_testing.fetch_server import (
    POSIX_ONLY,
    Archive,
    LocalServer,
    fake_archive,
    sha256,
    write_manifest,
)
from reframe_testing.waiting import wait_until

pytestmark = [pytest.mark.anyio, POSIX_ONLY]


@pytest.fixture
def data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """The data folder of :func:`opened`; no FFmpeg is found outside it."""
    for var in ENV_VARS.values():
        monkeypatch.delenv(var, raising=False)
    (tmp_path / "empty-path").mkdir()
    monkeypatch.setenv("PATH", str(tmp_path / "empty-path"))
    (tmp_path / "data").mkdir()
    choose(tmp_path / "data", None)
    return tmp_path / "data"


def settings_file(data: Path) -> Path:
    return data.parent / "config" / "settings.json"


def choose(data: Path, build: str | None, **tools: str) -> None:
    settings_file(data).parent.mkdir(exist_ok=True)
    document = {"encoders": {"hardware_tests": False}, "tools": {"build": build, **tools}}
    settings_file(data).write_text(json.dumps(document), encoding="utf-8")


def chosen(data: Path) -> str | None:
    saved = json.loads(settings_file(data).read_text(encoding="utf-8"))
    build: str | None = saved.get("tools", {}).get("build")
    return build


@asynccontextmanager
async def opened(data: Path) -> Any:
    app = await Reframe.create(data.parent / "config", data, cache_dir=data.parent / "cache")
    try:
        yield app
    finally:
        await app.close()


async def finished(app: Reframe, started: TaskInfo | ValidationIssue) -> TaskInfo:
    assert isinstance(started, TaskInfo), started
    return await asyncio.wait_for(app.tasks.wait(started.id), 60)


async def switch(app: Reframe, build_id: str) -> ToolBuildSwitch:
    final = await finished(app, await app.tools.use(build_id))
    assert final.state is TaskState.DONE, final.error
    value = app.tasks.value(final.id)
    assert isinstance(value, ToolBuildSwitch)
    return value


def in_use(app: Reframe) -> str | None:
    tools = app.tools.current
    assert tools is not None
    assert tools.ffmpeg.build_id == tools.ffprobe.build_id
    return tools.ffmpeg.build_id


def refusal(result: object) -> ValidationIssue:
    assert isinstance(result, ValidationIssue), result
    return result


async def test_two_builds_are_switched_both_ways_without_a_download(
    data: Path, tmp_path: Path, server: LocalServer
) -> None:
    new = fake_archive("linux-x64", tmp_path / "new", version=BUILD_9)
    old = fake_archive("linux-x64", tmp_path / "old", version=BUILD_8)
    routes = [server.add("/9.tar.xz", new), server.add("/8.tar.xz", old)]
    manifest = write_manifest(
        tmp_path / "m.toml",
        {
            "default": [Archive(server.url("/9.tar.xz"), new, "linux-x64")],
            "compat": [Archive(server.url("/8.tar.xz"), old, "linux-x64")],
        },
        versions={"default": BUILD_9, "compat": BUILD_8},
    )
    async with opened(data) as app:
        for build, build_id in (("default", BUILD_9), ("compat", BUILD_8)):
            final = await finished(app, app.tools.fetch(build=build, manifest=manifest))
            assert final.state is TaskState.DONE, final.error
            assert in_use(app) == build_id
        for build_id, before in ((BUILD_9, BUILD_8), (BUILD_8, BUILD_9), (BUILD_9, BUILD_8)):
            result = await switch(app, build_id)
            assert (result.build, result.previous, result.not_saved) == (build_id, before, None)
            tools = app.tools.current
            assert tools.ffmpeg.path == build_dir(data, build_id) / "bin" / "ffmpeg"
            assert tools.ffprobe.path == build_dir(data, build_id) / "bin" / "ffprobe"
            assert (tools.ffmpeg.version, tools.ffmpeg.origin) == (build_id, ToolOrigin.BUNDLED)
            assert chosen(data) == build_id
        assert [route.requests for route in routes] == [1, 1]
    async with opened(data) as app:  # the choice outlives the process
        await app.tools.status()
        assert in_use(app) == BUILD_9


async def test_the_build_of_an_earlier_reframe_works_without_a_download_and_can_be_left(
    data: Path, tmp_path: Path, server: LocalServer
) -> None:
    archive = fake_archive("linux-x64", tmp_path / "work", version=BUILD_9)
    route = server.add("/9.tar.xz", archive)
    old = install_fake_build(
        data, BUILD_9, legacy=True, build="default", sha256=sha256(archive),
        trust=None, size=None, bin_dir=None, layout="bundled",
    )  # fmt: skip
    install_fake_build(data, BUILD_8)
    manifest = write_manifest(
        tmp_path / "m.toml",
        {"default": [Archive(server.url("/9.tar.xz"), archive, "linux-x64")]},
        version=BUILD_9,
    )
    async with opened(data) as app:
        tools = await app.tools.status()
        assert tools.ffmpeg.status is tools.ffprobe.status is ToolStatus.FOUND
        assert (tools.ffmpeg.path, in_use(app)) == (old.ffmpeg, BUILD_9)
        [first, second] = await app.tools.installed()
        assert (first.id, first.name, first.in_use, first.selected, first.path) == (
            BUILD_9, "default", True, False, legacy_dir(data),
        )  # fmt: skip
        assert (second.id, second.in_use) == (BUILD_8, False)

        assert (await switch(app, BUILD_8)).previous == BUILD_9
        assert (await switch(app, BUILD_9)).previous == BUILD_8
        assert app.tools.current.ffmpeg.path == old.ffmpeg
        await switch(app, BUILD_8)
        # The same version is not installed a second time: it only comes into use.
        final = await finished(app, app.tools.fetch(manifest=manifest))
        assert final.state is TaskState.DONE, final.error
        result = app.tasks.value(final.id)
        assert (result.downloaded, result.install_dir) == (False, legacy_dir(data))
        assert in_use(app) == BUILD_9
        assert route.requests == 0
        assert not build_dir(data, BUILD_9).exists()

        await switch(app, BUILD_8)
        removed = await app.tools.remove(BUILD_9)
        assert isinstance(removed, InstalledToolBuild)
        assert not legacy_dir(data).exists()


async def test_the_list_says_who_uses_each_build(data: Path) -> None:
    for build_id in (BUILD_9, BUILD_8, BUILD_7):
        install_fake_build(data, build_id)
    (build_dir(data, BUILD_7) / "bin" / "ffprobe").unlink()
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.acquire("job-1")
        await switch(app, BUILD_8)
        await app.tools.acquire("job-2")
        await app.tools.acquire("job-3")
        found = {build.id: build for build in await app.tools.installed()}
        assert list(found) == [BUILD_9, BUILD_8, BUILD_7]
        assert [build.used_by_jobs for build in found.values()] == [
            ["job-1"],
            ["job-2", "job-3"],
            [],
        ]
        assert [build.in_use for build in found.values()] == [False, True, False]
        assert [build.selected for build in found.values()] == [False, True, False]
        assert found[BUILD_7].problem == "ffprobe is missing."
        assert (found[BUILD_8].release_series, found[BUILD_8].trust) == ("8.1", "pinned")
        for job in ("job-1", "job-2", "job-3", "job-3", "never held"):
            app.tools.release(job)
        assert [build.used_by_jobs for build in await app.tools.installed()] == [[], [], []]


async def test_a_switch_names_the_encoders_that_worked_before(data: Path) -> None:
    install_fake_build(data, BUILD_9).scenario(encoders=["libx264", "libx265", "libsvtav1"])
    install_fake_build(data, BUILD_8).scenario(encoders=["libx264", "libsvtav1"])
    choose(data, BUILD_9)
    async with opened(data) as app:
        assert (await switch(app, BUILD_8)).lost_encoders == ["libx265"]
        assert app.capabilities.snapshot.ffmpeg == build_dir(data, BUILD_8) / "bin" / "ffmpeg"
        assert (await switch(app, BUILD_9)).lost_encoders == []
        assert (await switch(app, BUILD_8)).lost_encoders == ["libx265"]


async def test_the_build_in_use_can_be_used_again(data: Path) -> None:
    install_fake_build(data, BUILD_9)
    choose(data, BUILD_9)
    async with opened(data) as app:
        assert await switch(app, BUILD_9) == ToolBuildSwitch(
            build=BUILD_9, previous=BUILD_9, lost_encoders=[]
        )


async def test_a_switch_that_cannot_be_saved_lasts_until_the_end(data: Path) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    newer = '{"schema_version": 999, "tools": {"build": "something else"}}'
    settings_file(data).write_text(newer, encoding="utf-8")
    async with opened(data) as app:
        await switch(app, BUILD_9)
        result = await switch(app, BUILD_8)
        assert "newer" in (result.not_saved or "")
        assert in_use(app) == BUILD_8
    assert settings_file(data).read_text(encoding="utf-8") == newer


def _damage(build: FakeBuild) -> None:
    build.ffprobe.unlink()


def _break(build: FakeBuild) -> None:
    build.tools.set_scenario(ft.Scenario([ft.Rule(exit_code=127, actions=[ft.stderr("no lib\n")])]))


@pytest.mark.parametrize(
    ("damage", "message"),
    [(_damage, "is damaged: ffprobe is missing. Install it again."), (_break, "no lib")],
    ids=["file-missing", "does-not-run"],
)
async def test_a_damaged_build_is_not_used(
    data: Path, damage: Callable[[FakeBuild], None], message: str
) -> None:
    install_fake_build(data, BUILD_9)
    damage(install_fake_build(data, BUILD_8))
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()
        issue = refusal(await app.tools.use(BUILD_8))
        assert (issue.code, issue.path) == ("tools.build_damaged", "tools.build")
        assert message in issue.message
        assert (in_use(app), chosen(data)) == (BUILD_9, BUILD_9)
        assert app.tasks.list("tools_use") == []


@pytest.mark.parametrize("build_id", [BUILD_7, "../../etc", ""])
async def test_a_build_that_is_not_installed_is_neither_used_nor_removed(
    data: Path, build_id: str
) -> None:
    install_fake_build(data, BUILD_9)
    async with opened(data) as app:
        assert refusal(await app.tools.use(build_id)).code == "tools.build_not_installed"
        assert refusal(await app.tools.remove(build_id)).code == "tools.build_not_installed"


async def test_an_environment_variable_overrides_a_build(
    data: Path, monkeypatch: pytest.MonkeyPatch, fake_tools: ft.FakeTools
) -> None:
    install_fake_build(data, BUILD_9)
    monkeypatch.setenv("REFRAME_FFMPEG", str(fake_tools.ffmpeg))
    async with opened(data) as app:
        issue = refusal(await app.tools.use(BUILD_9))
        assert issue.code == "tools.path_overrides_build"
        assert "REFRAME_FFMPEG decides" in issue.message
        assert issue.fixes == []
        assert chosen(data) is None


async def test_a_settings_path_overrides_a_build_until_its_fix_removes_it(
    data: Path, fake_tools: ft.FakeTools
) -> None:
    install_fake_build(data, BUILD_9)
    choose(data, None, ffmpeg=str(fake_tools.ffmpeg), ffprobe=str(fake_tools.ffprobe))
    async with opened(data) as app:
        issue = refusal(await app.tools.use(BUILD_9))
        assert (issue.code, len(issue.fixes)) == ("tools.path_overrides_build", 2)
        assert "Settings > Tools" in issue.message
        for fix in issue.fixes:
            assert fix.target == "settings"
            await app.settings.update(fix.patch)
        await switch(app, BUILD_9)
        assert in_use(app) == BUILD_9


async def test_a_fetch_beside_an_override_installs_chooses_and_says_so(
    data: Path,
    tmp_path: Path,
    server: LocalServer,
    fake_tools: ft.FakeTools,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("REFRAME_FFMPEG", str(fake_tools.ffmpeg))
    archive = fake_archive("linux-x64", tmp_path / "work", version=BUILD_9)
    server.add("/9.tar.xz", archive)
    manifest = write_manifest(
        tmp_path / "m.toml",
        {"default": [Archive(server.url("/9.tar.xz"), archive, "linux-x64")]},
        version=BUILD_9,
    )
    async with opened(data) as app:
        final = await finished(app, app.tools.fetch(manifest=manifest))
        assert final.state is TaskState.DONE, final.error
        result = app.tasks.value(final.id)
        assert result.switch is None
        assert "REFRAME_FFMPEG decides" in result.not_used
        assert app.tools.current.ffmpeg.path == fake_tools.ffmpeg
        assert chosen(data) == BUILD_9
        # The build that the settings choose stays, although an override decides.
        issue = refusal(await app.tools.remove(BUILD_9))
        assert issue.code == "tools.build_in_use"
        assert "the settings choose" in issue.message


async def test_an_install_without_use_leaves_the_build_in_use(
    data: Path, tmp_path: Path, server: LocalServer
) -> None:
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_8)
    archive = fake_archive("linux-x64", tmp_path / "work", version=BUILD_9)
    server.add("/9.tar.xz", archive)
    manifest = write_manifest(
        tmp_path / "m.toml",
        {"default": [Archive(server.url("/9.tar.xz"), archive, "linux-x64")]},
        version=BUILD_9,
    )
    async with opened(data) as app:
        final = await finished(app, app.tools.fetch(manifest=manifest, use=False))
        assert final.state is TaskState.DONE, final.error
        result = app.tasks.value(final.id)
        assert (result.downloaded, result.switch, result.not_used) == (True, None, None)
        assert (in_use(app), chosen(data)) == (BUILD_8, BUILD_8)
        assert [build.id for build in await app.tools.installed()] == [BUILD_9, BUILD_8]


async def test_a_removal_deletes_the_folder(data: Path) -> None:
    build = install_fake_build(data, BUILD_9)
    other = install_fake_build(data, BUILD_8)
    choose(data, BUILD_8)
    async with opened(data) as app:
        removed = await app.tools.remove(BUILD_9)
        assert isinstance(removed, InstalledToolBuild)
        assert (removed.id, removed.path) == (BUILD_9, build.path)
        assert [path.name for path in build.path.parent.iterdir()] == [other.path.name]
        assert [found.id for found in await app.tools.installed()] == [BUILD_8]
        assert refusal(await app.tools.remove(BUILD_9)).code == "tools.build_not_installed"


async def test_the_build_in_use_is_not_removed(data: Path) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8, legacy=True)
    async with opened(data) as app:
        # In use without a setting, then because the settings choose it.
        issue = refusal(await app.tools.remove(BUILD_8))
        assert (issue.code, legacy_dir(data).is_dir()) == ("tools.build_in_use", True)
        await switch(app, BUILD_9)
        issue = refusal(await app.tools.remove(BUILD_9))
        assert issue.code == "tools.build_in_use"
        assert build_dir(data, BUILD_9).is_dir()
        assert app.tools.current.ffmpeg.usable


async def test_a_build_that_a_job_uses_is_not_removed_until_the_job_ends(data: Path) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.acquire("job")
        await switch(app, BUILD_8)
        issue = refusal(await app.tools.remove(BUILD_9))
        assert issue.code == "tools.build_used_by_job"
        assert issue.message.startswith(
            f"FFmpeg {BUILD_9} cannot be removed: a job that is running"
        )
        assert build_dir(data, BUILD_9).is_dir()
        app.tools.release("job")
        assert isinstance(await app.tools.remove(BUILD_9), InstalledToolBuild)


async def test_a_build_whose_folder_cannot_be_moved_is_not_removed(
    data: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Windows: a program that runs in the folder keeps it in its place."""
    build = install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_8)

    def in_use_by_windows(_folder: Path) -> Path:
        raise PermissionError(13, "The process cannot access the file")

    monkeypatch.setattr(service_module, "set_aside", in_use_by_windows)
    async with opened(data) as app:
        issue = refusal(await app.tools.remove(BUILD_9))
        assert issue.code == "tools.build_busy"
        assert "The process cannot access the file" in issue.message
        assert [found.problem for found in await app.tools.installed()] == [None, None]
        await switch(app, BUILD_9)
        assert app.tools.current.ffmpeg.path == build.ffmpeg


async def test_an_install_does_not_replace_a_damaged_build_that_a_job_uses(
    data: Path, tmp_path: Path, server: LocalServer
) -> None:
    archive = fake_archive("linux-x64", tmp_path / "work", version=BUILD_9)
    server.add("/9.tar.xz", archive)
    manifest = write_manifest(
        tmp_path / "m.toml",
        {"default": [Archive(server.url("/9.tar.xz"), archive, "linux-x64")]},
        version=BUILD_9,
    )
    build = install_fake_build(data, BUILD_9, sha256="0" * 64)
    choose(data, BUILD_9)

    async def another_process(build_id: str) -> list[str]:
        return ["theirs"] if build_id == BUILD_9 else []

    async with opened(data) as app:
        await app.tools.acquire("job")
        final = await finished(app, app.tools.fetch(manifest=manifest))
        assert (final.state, final.error_code) == (TaskState.FAILED, "tools.build_used_by_job")
        assert "cannot be replaced" in (final.error or "")
        app.tools.release("job")
        final = await finished(app, app.tools.fetch(manifest=manifest, held=another_process))
        assert final.error_code == "tools.build_used_by_job"
        assert not (build.path / "LICENSE.txt").exists()
        final = await finished(app, app.tools.fetch(manifest=manifest))
        assert final.state is TaskState.DONE, final.error
        assert (build.path / "LICENSE.txt").is_file()
        assert in_use(app) == BUILD_9


async def ticks(count: int) -> None:
    for _ in range(count):
        await asyncio.sleep(0)


def consistent(app: Reframe, data: Path) -> None:
    """The build in use exists, is the one that the settings choose, and runs."""
    build_id = in_use(app)
    assert build_id is not None
    assert app.settings.get().tools.build == build_id == chosen(data)
    assert build_dir(data, build_id).is_dir()
    assert app.tools.current is not None
    assert app.tools.current.ffmpeg.usable


@pytest.mark.parametrize("delay", [0, 1, 3, 8, 20, 60])
@pytest.mark.parametrize("first", ["use", "remove"])
async def test_a_switch_to_a_build_that_is_being_removed(
    data: Path, delay: int, first: str
) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()

        async def use() -> bool:
            await ticks(0 if first == "use" else delay)
            started = await app.tools.use(BUILD_8)
            if isinstance(started, ValidationIssue):
                assert started.code in ("tools.build_not_installed", "tools.build_damaged")
                return False
            final = await finished(app, started)
            assert final.state is TaskState.DONE or final.error_code == "tools.build_not_installed"
            return final.state is TaskState.DONE

        async def remove() -> bool:
            await ticks(delay if first == "use" else 0)
            result = await app.tools.remove(BUILD_8)
            if isinstance(result, ValidationIssue):
                assert result.code == "tools.build_in_use"
                return False
            return True

        used, removed = await asyncio.gather(use(), remove())
        assert used != removed
        assert build_dir(data, BUILD_8).exists() is used
        consistent(app, data)


async def test_a_switch_whose_build_was_removed_before_it_began_fails(
    data: Path, tmp_path: Path
) -> None:
    go_on = tmp_path / "go-on"
    install_fake_build(data, BUILD_9).scenario(
        ft.Rule(argv_has=["-encoders"], actions=[ft.wait_for(go_on)])
    )
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_9)
    async with opened(data) as app:
        started = await app.tools.use(BUILD_8)  # waits for the encoders of the build in use
        assert isinstance(await app.tools.remove(BUILD_8), InstalledToolBuild)
        go_on.touch()
        final = await finished(app, started)
        assert (final.state, final.error_code) == (TaskState.FAILED, "tools.build_not_installed")
        consistent(app, data)
        assert in_use(app) == BUILD_9


async def test_a_cancel_while_the_choice_is_saved_does_not_split_the_switch(data: Path) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()
        save = app.tools._choose
        started: list[str] = []

        async def save_then_cancel(build_id: str) -> str | None:
            result: str | None = await save(build_id)
            app.tasks.cancel(started[0])
            await asyncio.sleep(0)
            return result

        app.tools._choose = save_then_cancel
        info = await app.tools.use(BUILD_8)
        assert isinstance(info, TaskInfo)
        started.append(info.id)
        assert (await finished(app, info)).state is TaskState.CANCELLED
        consistent(app, data)
        assert in_use(app) == BUILD_8


async def test_a_switch_compares_the_encoders_of_the_new_build_without_an_event(
    data: Path,
) -> None:
    """The detection of the new build has started when the switch is made: a job that starts
    then waits for it."""
    install_fake_build(data, BUILD_9).scenario(encoders=["libx264", "libx265"])
    install_fake_build(data, BUILD_8).scenario(encoders=["libx264"])
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.capabilities.wait()
        app.capabilities._watcher.cancel()
        assert (await switch(app, BUILD_8)).lost_encoders == ["libx265"]


@pytest.mark.parametrize("delay", [0, 1, 2, 4, 8, 15, 40])
async def test_a_job_that_starts_during_a_switch_keeps_one_build_that_stays(
    data: Path, delay: int
) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()
        started = await app.tools.use(BUILD_8)

        async def job() -> ToolSet:
            await ticks(delay)
            tools: ToolSet = await app.tools.acquire("job")
            return tools

        tools, _ = await asyncio.gather(job(), finished(app, started))
        held = tools.ffmpeg.build_id
        assert held == tools.ffprobe.build_id
        issue = refusal(await app.tools.remove(held))
        assert issue.code == "tools.build_used_by_job"
        assert tools.ffmpeg.path is not None
        assert tools.ffmpeg.path.is_file()


async def test_a_job_waits_for_a_switch_that_has_begun(data: Path) -> None:
    install_fake_build(data, BUILD_9)
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()
        async with app.tools._lock:
            job = asyncio.ensure_future(app.tools.acquire("job"))
            await ticks(30)
            assert not job.done()
        assert (await job).ffmpeg.build_id == BUILD_9


async def test_a_switch_compares_again_after_another_one_came_first(
    data: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    install_fake_build(data, BUILD_9).scenario(encoders=["libx264", "libx265"])
    install_fake_build(data, BUILD_8).scenario(encoders=["libx264", "libsvtav1"])
    install_fake_build(data, BUILD_7).scenario(encoders=["libx264"])
    choose(data, BUILD_9)
    async with opened(data) as app:
        compare = app.tools._available_encoders
        found: list[list[str]] = []

        async def compared(ctx: Any) -> Any:
            tools, before = await compare(ctx)
            found.append(before)
            if len(found) == 1:
                async with app.tools._lock:
                    await app.tools._switch(BUILD_8, use=True)
            return tools, before

        monkeypatch.setattr(app.tools, "_available_encoders", compared)
        result = await switch(app, BUILD_7)
    assert result.previous == BUILD_8
    assert result.lost_encoders == ["libsvtav1"]


async def test_switches_at_once_end_with_one_of_them(data: Path) -> None:
    for build_id in (BUILD_9, BUILD_8, BUILD_7):
        install_fake_build(data, build_id)
    choose(data, BUILD_9)
    async with opened(data) as app:
        started = [await app.tools.use(build_id) for build_id in (BUILD_8, BUILD_7, BUILD_9) * 2]
        ends = [await finished(app, info) for info in started]
        assert [final.state for final in ends] == [TaskState.DONE] * 6, [e.error for e in ends]
        consistent(app, data)


@pytest.mark.parametrize("delay", [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144])
async def test_a_cancelled_switch_leaves_one_build_in_use(data: Path, delay: int) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()
        started = await app.tools.use(BUILD_8)
        assert isinstance(started, TaskInfo)
        await ticks(delay)
        await asyncio.sleep(delay / 1000)
        app.tasks.cancel(started.id)
        final = await finished(app, started)
        assert final.state in (TaskState.CANCELLED, TaskState.DONE)
        consistent(app, data)
        await switch(app, BUILD_9)  # nothing is left locked
        assert isinstance(await app.tools.remove(BUILD_8), InstalledToolBuild)


async def test_a_cancel_while_the_encoders_are_checked_leaves_the_switch(data: Path) -> None:
    install_fake_build(data, BUILD_9)
    slow = install_fake_build(data, BUILD_8)
    slow.scenario(ft.Rule(argv_has=["-encoders"], actions=[ft.hang()]))
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()
        started = await app.tools.use(BUILD_8)
        assert isinstance(started, TaskInfo)
        await wait_until(lambda: in_use(app) == BUILD_8)
        await asyncio.sleep(0.05)
        app.tasks.cancel(started.id)
        final = await finished(app, started)
        assert final.state is TaskState.CANCELLED
        assert final.message == f"FFmpeg {BUILD_8} is in use; its encoders were not compared"
        consistent(app, data)
        assert in_use(app) == BUILD_8
    assert slow.tools.kill_leftovers() == []


@pytest.mark.parametrize("delay", [0, 1, 2, 3, 5, 8, 13, 30])
async def test_a_cancelled_removal_is_done_or_not_begun(data: Path, delay: int) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()
        call = asyncio.ensure_future(app.tools.remove(BUILD_8))
        await ticks(delay)
        call.cancel()
        await asyncio.wait({call})
    # Closed: a removal that had begun has ended.
    names = [path.name for path in (data / "tools" / "builds").iterdir()]
    assert names in ([BUILD_9], [BUILD_9, BUILD_8], [BUILD_8, BUILD_9])


async def test_a_removal_that_has_begun_ends_although_its_caller_is_cancelled(
    data: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    install_fake_build(data, BUILD_9)
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_9)
    begun, go_on = threading.Event(), threading.Event()

    def slow(folder: Path) -> Path:
        begun.set()
        assert go_on.wait(30)
        return set_aside(folder)

    monkeypatch.setattr(service_module, "set_aside", slow)
    async with opened(data) as app:
        call = asyncio.ensure_future(app.tools.remove(BUILD_8))
        await wait_until(begun.is_set)
        call.cancel()
        await asyncio.wait({call})
        assert call.cancelled()
        go_on.set()
    assert [path.name for path in (data / "tools" / "builds").iterdir()] == [BUILD_9]


@pytest.mark.parametrize("step", ["Extracting", "Checking ffmpeg", "Installing", "Running tool"])
async def test_a_cancelled_install_leaves_no_half_build(
    data: Path, tmp_path: Path, server: LocalServer, step: str
) -> None:
    install_fake_build(data, BUILD_8)
    choose(data, BUILD_8)
    archive = fake_archive("linux-x64", tmp_path / "work", version=BUILD_9)
    server.add("/9.tar.xz", archive)
    manifest = write_manifest(
        tmp_path / "m.toml",
        {"default": [Archive(server.url("/9.tar.xz"), archive, "linux-x64")]},
        version=BUILD_9,
    )
    async with opened(data) as app:
        await app.tools.status()
        publish = app.events.publish
        started: list[str] = []

        def cancel_at_step(event: Any) -> None:
            publish(event)
            task = getattr(event, "task", None)
            if task is not None and (task.message or "").startswith(step):
                app.tasks.cancel(started[0])

        app.events.publish = cancel_at_step
        info = app.tools.fetch(manifest=manifest)
        started.append(info.id)
        final = await finished(app, info)
        assert final.state is TaskState.CANCELLED
        consistent(app, data)
        found = {build.id: build.problem for build in await app.tools.installed()}
        installed = build_dir(data, BUILD_9).exists()
        assert found == {BUILD_8: None} | ({BUILD_9: None} if installed else {})
        assert in_use(app) == (BUILD_9 if installed else BUILD_8)
        assert not list((data / "tools" / "builds").glob(".fetch-*"))
        assert installed or step != "Running tool"


async def test_a_close_waits_for_the_removal_and_ends_the_switch(data: Path) -> None:
    for build_id in (BUILD_9, BUILD_8, BUILD_7):
        install_fake_build(data, build_id)
    choose(data, BUILD_9)
    async with opened(data) as app:
        await app.tools.status()
        removal = asyncio.ensure_future(app.tools.remove(BUILD_7))
        started = await app.tools.use(BUILD_8)
        assert isinstance(started, TaskInfo)
    await asyncio.wait({removal})
    assert chosen(data) in (BUILD_9, BUILD_8)
    left = {path.name for path in (data / "tools" / "builds").iterdir()}
    assert left == {BUILD_9, BUILD_8}


async def test_a_settings_change_that_chooses_a_build_runs_discovery(data: Path) -> None:
    """What the *Use* fix of a missing build does."""
    install_fake_build(data, BUILD_9)
    choose(data, BUILD_8)
    async with opened(data) as app:
        tools = await app.tools.status()
        assert (tools.ffmpeg.status, tools.ffmpeg.build_id) == (ToolStatus.MISSING, None)
        assert BUILD_8 in (tools.ffmpeg.reason or "")
        [fix] = tools.ffmpeg.fixes
        await app.settings.update(fix.patch)
        await wait_until(lambda: in_use(app) == BUILD_9)
        consistent(app, data)
