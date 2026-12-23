"""A job keeps the FFmpeg build that it starts with, whatever happens to the builds meanwhile."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator, Sequence
from pathlib import Path

import pytest

from reframe.models import (
    AverageBitrate,
    InstalledToolBuild,
    JobSettings,
    JobState,
    QueueJob,
    TaskInfo,
    TaskState,
    ValidationIssue,
)
from reframe.service import Reframe
from reframe.tools import ENV_VARS
from reframe.tools.builds import host_platform
from reframe_testing import fake_tools as ft
from reframe_testing.builds import BUILD_8, BUILD_9, FakeBuild, install_fake_build
from reframe_testing.waiting import wait_until

from .conftest import draft, encode_rule, recorded
from .test_facade import PROBE

pytestmark = [
    pytest.mark.anyio,
    pytest.mark.skipif(host_platform() != "linux-x64", reason="shell-script tools"),
]

ENCODERS = ["libx264", "libx265", "aac"]


class Builds:
    """A Reframe with two installed builds; :attr:`new` is in use."""

    def __init__(self, app: Reframe, root: Path, new: FakeBuild, old: FakeBuild) -> None:
        self.app = app
        self.root = root
        self.new = new
        self.old = old

    def job(self, name: str = "Movie", encoder: str = "libx264", **video: object) -> JobSettings:
        source = recorded("multitrack.mkv", self.root / "media" / "Show.mkv")
        job = draft(source, self.root / "out" / f"{name}.mkv", **video)
        job.video.encoder = encoder
        return job

    async def start(self, job: JobSettings) -> str:
        added = await self.app.queue.add(job)
        self.app.queue.start(job_ids=[added.id])
        return added.id

    async def end(self, job_id: str) -> QueueJob:
        [ended] = await self.app.queue.wait([job_id])
        return ended

    async def use(self, build: FakeBuild) -> None:
        started = await self.app.tools.use(build.id)
        assert isinstance(started, TaskInfo), started
        final = await self.app.tasks.wait(started.id)
        assert final.state is TaskState.DONE, final.error

    async def holders(self, build: FakeBuild) -> list[str]:
        installed = await self.app.tools.installed()
        return next(info.used_by_jobs for info in installed if info.id == build.id)


def encodes(build: FakeBuild) -> list[Sequence[str]]:
    """The encode steps that ran with the programs of ``build``."""
    return [argv for argv in build.tools.calls("ffmpeg") if "-progress" in argv]


def passes(build: FakeBuild) -> list[str]:
    return [argv[argv.index("-pass:v:0") + 1] for argv in encodes(build)]


@pytest.fixture
async def builds(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[Builds]:
    for var in ENV_VARS.values():
        monkeypatch.delenv(var, raising=False)
    data = tmp_path / "data"
    data.mkdir()
    for name in ("config", "media", "out"):
        (tmp_path / name).mkdir()
    (tmp_path / "media" / "Show.mkv").write_bytes(b"not really matroska")
    new, old = (install_fake_build(data, build_id) for build_id in (BUILD_9, BUILD_8))
    for build in (new, old):
        build.scenario(PROBE, encoders=ENCODERS)
    settings = {
        "encoders": {"hardware_tests": False},
        "queue": {"sleep_inhibit": False},
        "tools": {"build": BUILD_9},
    }
    (tmp_path / "config" / "settings.json").write_text(json.dumps(settings), encoding="utf-8")
    app = await Reframe.create(tmp_path / "config", data, cache_dir=tmp_path / "cache")
    try:
        yield Builds(app, tmp_path, new, old)
    finally:
        await app.close()
        assert app.tools._holds == {}
        assert new.tools.kill_leftovers() == old.tools.kill_leftovers() == []


async def test_both_passes_run_with_the_build_that_the_job_started_with(builds: Builds) -> None:
    b = builds
    go_on = b.root / "go-on"
    b.new.scenario(
        PROBE,
        ft.Rule(argv_has=["-pass:v:0", "1"], actions=[ft.progress(), ft.wait_for(go_on)]),
        encoders=ENCODERS,
    )
    job_id = await b.start(b.job(rate_control=AverageBitrate(kbps=500, two_pass=True)))
    await wait_until(lambda: len(encodes(b.new)) == 1)
    assert await b.holders(b.new) == [job_id]

    await b.use(b.old)
    tools = b.app.tools.current
    assert tools is not None
    assert tools.ffmpeg.build_id == BUILD_8
    refused = await b.app.tools.remove(BUILD_9)
    assert isinstance(refused, ValidationIssue)
    assert refused.code == "tools.build_used_by_job"

    assert passes(b.new) == ["1"]
    probes = len(b.new.tools.calls("ffprobe"))
    go_on.touch()
    ended = await b.end(job_id)
    assert ended.state is JobState.DONE, ended.error
    assert passes(b.new) == ["1", "2"]
    assert encodes(b.old) == []
    # The check of the output too.
    checked = b.new.tools.calls("ffprobe")[probes:]
    assert [argv for argv in checked if any(".part" in arg for arg in argv)]

    after = await b.end(await b.start(b.job("Next")))
    assert after.state is JobState.DONE, after.error
    assert (len(encodes(b.new)), len(encodes(b.old))) == (2, 1)
    assert isinstance(await b.app.tools.remove(BUILD_9), InstalledToolBuild)


async def test_a_job_that_starts_after_a_switch_is_checked_with_the_new_builds_encoders(
    builds: Builds,
) -> None:
    b = builds
    b.new.scenario(PROBE, encoders=["libx264", "aac"])
    b.old.scenario(PROBE, encoders=["libx265", "aac"])
    await b.app.capabilities.wait()
    started = await b.app.tools.use(BUILD_8)
    assert isinstance(started, TaskInfo)
    await wait_until(lambda: b.app.tools.current.ffmpeg.build_id == BUILD_8)  # type: ignore[union-attr]
    # The switch still compares the encoders of the two builds.
    ended = await b.end(await b.start(b.job(encoder="libx265")))
    assert ended.state is JobState.DONE, ended.error
    assert len(encodes(b.old)) == 1


async def test_a_paused_job_keeps_its_build_and_a_cancelled_one_gives_it_back(
    builds: Builds,
) -> None:
    b = builds
    hang = encode_rule(ft.progress(blocks=1, end=False), ft.hang())
    b.new.scenario(PROBE, hang, encoders=ENCODERS)
    job_id = await b.start(b.job())
    await wait_until(lambda: len(encodes(b.new)) == 1)
    await b.app.queue.pause(job_id)
    await b.use(b.old)
    assert await b.holders(b.new) == [job_id]
    assert isinstance(await b.app.tools.remove(BUILD_9), ValidationIssue)
    await b.app.queue.cancel(job_id)
    assert (await b.end(job_id)).state is JobState.CANCELLED
    assert await b.holders(b.new) == []


async def test_a_failed_job_gives_its_build_back(builds: Builds) -> None:
    b = builds
    b.new.scenario(PROBE, encode_rule(ft.stderr("no\n"), exit_code=1), encoders=ENCODERS)
    ended = await b.end(await b.start(b.job()))
    assert ended.state is JobState.FAILED
    assert await b.holders(b.new) == []


async def test_a_close_gives_the_builds_back(builds: Builds) -> None:
    """The fixture checks it, once the interrupted job has ended."""
    b = builds
    hang = encode_rule(ft.progress(blocks=1, end=False), ft.hang())
    b.new.scenario(PROBE, hang, encoders=ENCODERS)
    job_id = await b.start(b.job())
    await wait_until(lambda: len(encodes(b.new)) == 1)
    assert await b.holders(b.new) == [job_id]


async def test_two_jobs_hold_two_builds(builds: Builds) -> None:
    b = builds
    hang = encode_rule(ft.progress(blocks=1, end=False), ft.hang())
    for build in (b.new, b.old):
        build.scenario(PROBE, hang, encoders=ENCODERS)
    await b.app.settings.update([{"op": "add", "path": "/queue/parallel_jobs", "value": 2}])
    first = await b.start(b.job("First"))
    await wait_until(lambda: len(encodes(b.new)) == 1)
    await b.use(b.old)
    second = await b.start(b.job("Second"))
    await wait_until(lambda: len(encodes(b.old)) == 1)
    assert (await b.holders(b.new), await b.holders(b.old)) == ([first], [second])
    await b.use(b.new)
    refused = await b.app.tools.remove(BUILD_8)
    assert isinstance(refused, ValidationIssue)
    assert refused.code == "tools.build_used_by_job"
    await b.app.queue.cancel()
