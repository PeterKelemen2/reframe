"""Which FFmpeg a job ran with: in its plan and its log, also after a switch and a restart."""

from __future__ import annotations

import pytest

from reframe.models import JobState
from reframe.service import Reframe
from reframe.tools.builds import host_platform
from reframe_testing import fake_tools as ft
from reframe_testing.builds import BUILD_8, BUILD_9

from .conftest import encode_rule
from .test_build_hold import ENCODERS, Builds, builds
from .test_facade import PROBE

__all__ = ["builds"]

pytestmark = [
    pytest.mark.anyio,
    pytest.mark.skipif(host_platform() != "linux-x64", reason="shell-script tools"),
]


async def test_a_finished_job_keeps_its_version_after_a_switch_and_a_restart(
    builds: Builds,
) -> None:
    b = builds
    ended = await b.end(await b.start(b.job()))
    assert ended.state is JobState.DONE, ended.error
    assert ended.log_path is not None
    lines = ended.log_path.read_text(encoding="utf-8").splitlines()
    version_line = next(i for i, line in enumerate(lines) if f"FFmpeg {BUILD_9}" in line)
    assert lines[version_line].endswith(f"FFmpeg {BUILD_9}, build {BUILD_9}")
    assert version_line < next(i for i, line in enumerate(lines) if "Probing" in line)

    await b.use(b.old)
    await b.app.close()
    b.app = await Reframe.create(b.root / "config", b.root / "data", cache_dir=b.root / "cache")
    try:
        assert (await b.app.tools.status()).ffmpeg.build_id == BUILD_8
        [job] = [job for job in b.app.queue.list() if job.id == ended.id]
        assert job.plan is not None
        assert (job.plan.ffmpeg_version, job.plan.ffmpeg_build_id) == (BUILD_9, BUILD_9)
    finally:
        await b.app.close()


async def test_a_retried_job_that_fails_before_planning_shows_no_version(builds: Builds) -> None:
    b = builds
    b.new.scenario(PROBE, encode_rule(ft.stderr("no\n"), exit_code=1), encoders=ENCODERS)
    failed = await b.end(await b.start(b.job()))
    assert failed.plan is not None
    (b.root / "media" / "Show.mkv").unlink()
    await b.app.queue.retry(failed.id)
    b.app.queue.start(job_ids=[failed.id])
    ended = await b.end(failed.id)
    assert ended.state is JobState.FAILED
    assert ended.plan is None
