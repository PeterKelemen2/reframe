"""``replace``: a job of the queue gets new settings at its place."""

from __future__ import annotations

import pytest

from reframe.models import JobSettings, JobState
from reframe.queue import JobInvalidError, JobStateError, UnknownJobError
from reframe.queue.service import OUTPUT_CLAIMED
from reframe_testing import fake_tools as ft

from .conftest import Harness, encode_rule, queue_at

pytestmark = pytest.mark.anyio


def with_quality(job: JobSettings, crf: int) -> JobSettings:
    changed = job.model_copy(deep=True)
    changed.preset_name = f"crf {crf}"
    return changed


def ids(h: Harness) -> list[str]:
    return [job.id for job in h.queue.list()]


async def test_a_waiting_job_keeps_its_place_and_output_and_gets_the_new_settings(
    harness: Harness,
) -> None:
    h = harness
    first, old, last = [await h.queue.add(h.job(name)) for name in ("First", "Second", "Third")]
    new = await h.queue.replace(old.id, with_quality(old.settings, 30))
    assert ids(h) == [first.id, new.id, last.id]
    assert (new.state, new.position, new.settings.preset_name) == (JobState.WAITING, 1, "crf 30")
    assert new.settings.output.path == old.settings.output.path
    assert h.queue.get(old.id) is None


async def test_the_saved_queue_holds_only_the_new_job(harness: Harness) -> None:
    h = harness
    old = await h.queue.add(h.job())
    new = await h.queue.replace(old.id, with_quality(old.settings, 30))
    await h.queue.close()
    again = queue_at(h)
    try:
        assert [(job.id, job.settings.preset_name) for job in again.list()] == [(new.id, "crf 30")]
    finally:
        await again.close()


async def test_a_failed_job_waits_again_with_the_new_settings_and_its_log_goes(
    harness: Harness,
) -> None:
    h = harness
    h.scenario(encode_rule(exit_code=1))
    failed = await h.run_one(h.job())
    assert failed.state is JobState.FAILED
    assert failed.log_path is not None
    assert failed.log_path.exists()
    await h.queue.stop()
    new = await h.queue.replace(failed.id, with_quality(failed.settings, 30))
    assert (new.state, new.error, new.started_at) == (JobState.WAITING, None, None)
    assert not failed.log_path.exists()


async def test_a_running_or_done_job_is_not_replaced(harness: Harness) -> None:
    h = harness
    h.scenario(encode_rule(ft.hang()))
    running = await h.queue.add(h.job())
    h.queue.start()
    await h.running_process(running.id)
    with pytest.raises(JobStateError, match="running"):
        await h.queue.replace(running.id, with_quality(running.settings, 30))
    assert ids(h) == [running.id]
    await h.queue.cancel(running.id)


async def test_an_unknown_job_is_not_replaced(harness: Harness) -> None:
    with pytest.raises(UnknownJobError):
        await harness.queue.replace("gone", harness.job())


async def test_settings_with_errors_leave_the_job_as_it_was(harness: Harness) -> None:
    h = harness
    old = await h.queue.add(h.job("Old"))
    other = await h.queue.add(h.job("Other"))
    broken = old.settings.model_copy(deep=True)
    broken.output.path = old.settings.source.path
    with pytest.raises(JobInvalidError) as refused:
        await h.queue.replace(old.id, broken)
    assert refused.value.issues
    taken = old.settings.model_copy(deep=True)
    taken.output.path = other.settings.output.path
    with pytest.raises(JobInvalidError) as claimed:
        await h.queue.replace(old.id, taken)
    assert OUTPUT_CLAIMED in [issue.code for issue in claimed.value.issues]
    assert ids(h) == [old.id, other.id]
    kept = h.queue.get(old.id)
    assert kept is not None
    assert (kept.state, kept.settings) == (JobState.WAITING, old.settings)


async def test_a_started_job_that_is_replaced_still_runs(harness: Harness) -> None:
    """The start named the old id; another waiting job stays as it is."""
    h = harness
    h.scenario(encode_rule(ft.hang()))
    running, old, idle = [await h.queue.add(h.job(name)) for name in ("Runs", "Old", "Idle")]
    h.queue.start(job_ids=[running.id, old.id])
    await h.running_process(running.id)
    new = await h.queue.replace(old.id, with_quality(old.settings, 30))
    assert h.queue.only == [running.id, new.id]
    await h.queue.cancel(running.id)
    await h.running_process(new.id)
    waiting = h.queue.get(idle.id)
    assert waiting is not None
    assert waiting.state is JobState.WAITING
    await h.queue.cancel(new.id)
