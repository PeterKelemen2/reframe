"""The batch routes: group, derive, resolve, a whole run, save a group template."""

from __future__ import annotations

import asyncio
import shutil
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import pytest

from reframe.models import JobDraft, JobSettings, JobTemplate, Preset, TaskInfo, VideoSettings
from reframe_testing.server import Api

pytestmark = pytest.mark.anyio

QUALITY = {"op": "replace", "path": "/video/rate_control/value", "value": 30}
DETECT = "detect-crops"


async def add_sources(api: Api, count: int = 2) -> list[str]:
    return [await api.add_source(f"Show S01E0{number}.mkv") for number in range(1, count + 1)]


def videos(rows: list[dict[str, Any]]) -> dict[str, tuple[str, float]]:
    """Each row's encoder and quality, by file name."""
    return {
        Path(row["path"]).name: (
            row["job"]["video"]["encoder"],
            row["job"]["video"]["rate_control"]["value"],
        )
        for row in rows
    }


async def test_group_at_a_level(api: Api) -> None:
    ids = await add_sources(api)
    response = await api.client.post("/api/batch/group", json={"source_ids": ids, "level": "loose"})
    assert response.status_code == 200
    [group] = response.json()["groups"]
    assert group["level"] == "loose"
    assert [Path(m["path"]).name for m in group["members"]] == [
        "Show S01E01.mkv",
        "Show S01E02.mkv",
    ]


async def test_derive_takes_the_chosen_sections(api: Api) -> None:
    [sid] = await add_sources(api, 1)
    path = dict(api.app.state.sources.items())[sid]
    draft = await api.reframe.jobs.draft(path)
    assert isinstance(draft, JobDraft)
    job = draft.job.model_dump(mode="json")
    job["video"]["rate_control"]["value"] = 30
    job["output"]["path"] = str(api.output / "out.mkv")
    base = {"video": {"encoder": "libx264"}, "tags": {"title": "Group"}}
    response = await api.client.post(
        "/api/batch/derive",
        json={"job": job, "source_id": sid, "sections": ["video"], "base": base},
    )
    assert response.status_code == 200
    template = response.json()
    assert template["video"]["rate_control"]["value"] == 30
    assert template["tags"]["title"] == "Group"


async def test_resolve_finds_each_override_by_source_id(api: Api) -> None:
    first, second = await add_sources(api)
    response = await api.client.post(
        "/api/batch/resolve",
        json={
            "template": "H.264 MKV 1080p",
            "source_ids": [first, second],
            "overrides": {second: [QUALITY]},
        },
    )
    assert response.status_code == 200
    rows = videos(response.json()["rows"])
    encoder, quality = rows["Show S01E01.mkv"]
    assert (encoder, quality != 30) == ("libx264", True)
    assert rows["Show S01E02.mkv"] == ("libx264", 30)


async def test_an_override_of_an_unknown_source_is_404(api: Api) -> None:
    ids = await add_sources(api, 1)
    response = await api.client.post(
        "/api/batch/resolve", json={"source_ids": ids, "overrides": {"f00d": [QUALITY]}}
    )
    assert response.status_code == 404
    assert response.json()["code"] == "source.unknown"


async def test_resolve_run_groups_and_resolves(api: Api) -> None:
    first, second = await add_sources(api)
    response = await api.client.post(
        "/api/batch/resolve-run",
        json={
            "template": {"video": {"encoder": "libx264"}},
            "source_ids": [first, second],
            "level": "strict",
            "overrides": {first: [QUALITY]},
        },
    )
    assert response.status_code == 200
    run = response.json()
    [group] = run["grouping"]["groups"]
    assert group["level"] == "strict"
    [resolution] = run["resolutions"]
    assert resolution["group"]["id"] == group["id"]
    assert videos(resolution["rows"]) == {
        "Show S01E01.mkv": ("libx264", 30),
        "Show S01E02.mkv": ("libx264", 22),
    }


@pytest.mark.parametrize("route", ["resolve", "resolve-run"])
async def test_the_jobs_of_a_template_name_the_preset_it_came_from(api: Api, route: str) -> None:
    ids = await add_sources(api)
    preset = api.reframe.presets.find("H.264 MKV 1080p")
    assert preset is not None
    template = {"video": {"encoder": "libx264"}}

    async def presets_of(preset_id: str | None) -> set[tuple[str | None, str | None]]:
        body = {"template": template, "source_ids": ids, "preset_id": preset_id}
        response = await api.client.post(f"/api/batch/{route}", json=body)
        assert response.status_code == 200
        answer = response.json()
        rows = answer["rows"] if route == "resolve" else answer["resolutions"][0]["rows"]
        assert len(rows) == 2
        return {(row["job"]["preset_id"], row["job"]["preset_name"]) for row in rows}

    assert await presets_of(preset.id) == {(preset.id, preset.name)}
    assert await presets_of("no-such-preset") == {(None, None)}
    assert await presets_of(None) == {(None, None)}


@pytest.mark.parametrize(
    ("route", "method"), [("resolve", "resolve"), ("resolve-run", "resolve_batch")]
)
async def test_the_answered_resolves_never_detect_the_crop(
    api: Api, monkeypatch: pytest.MonkeyPatch, route: str, method: str
) -> None:
    asked: list[bool] = []
    real = getattr(api.reframe.batch, method)

    async def spy(*args: Any, **kwargs: Any) -> Any:
        asked.append(kwargs.get("detect_crop", False))
        return await real(*args, **kwargs)

    monkeypatch.setattr(api.reframe.batch, method, spy)
    body: dict[str, Any] = {"source_ids": await add_sources(api, 1)}
    response = await api.client.post(f"/api/batch/{route}", json=body)
    assert response.status_code == 200
    assert asked == [False]
    response = await api.client.post(f"/api/batch/{route}", json={**body, "detect_crop": True})
    assert response.status_code == 422


async def ended(api: Api, response: Any) -> TaskInfo:
    """The task of a ``202`` answer, once it has ended."""
    assert response.status_code == 202, response.text
    task_id = response.json()["task_id"]
    assert response.headers["location"] == f"/api/tasks/{task_id}"
    await asyncio.wait_for(api.reframe.tasks.wait(task_id), 60)
    return TaskInfo.model_validate((await api.client.get(f"/api/tasks/{task_id}")).json())


async def test_detecting_the_crops_is_a_task_with_progress_per_file_that_cancel_stops(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    ids = await add_sources(api)
    measuring = asyncio.Event()
    given: dict[str, Any] = {}
    real = api.reframe.batch.resolve_batch

    async def measure(*args: Any, **kwargs: Any) -> Any:
        if not kwargs.get("detect_crop"):
            return await real(*args, **kwargs)
        given.update(kwargs)
        kwargs["progress"](api.media / "Show S01E02.mkv", 2, 2)
        measuring.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(api.reframe.batch, "resolve_batch", measure)
    response = await api.client.post(f"/api/batch/{DETECT}", json={"source_ids": ids})
    assert response.status_code == 202, response.text
    task_id = response.json()["task_id"]
    await asyncio.wait_for(measuring.wait(), 10)
    running = (await api.client.get(f"/api/tasks/{task_id}")).json()
    assert (running["kind"], running["state"], running["progress"], running["message"]) == (
        "batch_cropdetect",
        "running",
        50.0,
        "Detecting the crop: file 2 of 2",
    )
    cancelled = await api.client.post(f"/api/tasks/{task_id}/cancel")
    assert cancelled.json() == {"cancelled": True}
    task = await asyncio.wait_for(api.reframe.tasks.wait(task_id), 10)
    assert (task.state, task.result) == ("cancelled", None)
    assert given["cancel"].cancelled


@pytest.mark.needs_ffmpeg
async def test_the_task_result_is_the_run_with_the_crop_detected_in_each_file(
    api: Api, fixture_media: Callable[[str], Path]
) -> None:
    letterbox = api.add_fixture("letterbox", fixture_media)
    ids = []
    for number in (1, 2):
        copy = api.media / f"Box S01E0{number}.mkv"
        shutil.copyfile(letterbox, copy)
        await api.reframe.sources.probe(copy)
        ids.append(api.app.state.sources.add(copy))
    body = {"template": {"dimensions": {"crop": {"mode": "auto"}}}, "source_ids": ids}
    answered = (await api.client.post("/api/batch/resolve-run", json=body)).json()
    [plain] = answered["resolutions"]
    assert [row["job"]["dimensions"]["crop"]["rect"] for row in plain["rows"]] == [None, None]

    task = await ended(api, await api.client.post(f"/api/batch/{DETECT}", json=body))
    assert task.state == "done", task.error
    run: Any = task.result
    [group] = run["grouping"]["groups"]
    [resolution] = run["resolutions"]
    assert resolution["group"]["id"] == group["id"]
    rows = resolution["rows"]
    assert [Path(row["path"]).name for row in rows] == ["Box S01E01.mkv", "Box S01E02.mkv"]
    bars = {"top": 22, "bottom": 24, "left": 0, "right": 0}
    assert [row["job"]["dimensions"]["crop"] for row in rows] == [
        {"mode": "auto", "rect": bars, "detection_error": None}
    ] * 2


async def test_save_preset(api: Api) -> None:
    template = {"video": {"encoder": "libx264"}}
    response = await api.client.post(
        "/api/batch/save-preset", json={"template": template, "name": "Season", "category": "TV"}
    )
    assert response.status_code == 201
    preset = response.json()
    assert response.headers["location"] == f"/api/presets/{preset['id']}"
    stored = (await api.client.get(response.headers["location"])).json()
    assert (stored["name"], stored["category"], stored["video"]["encoder"]) == (
        "Season",
        "TV",
        "libx264",
    )


@pytest.mark.parametrize("route", ["resolve", "resolve-run", DETECT])
async def test_a_row_saved_outside_the_output_roots_is_an_error(api: Api, route: str) -> None:
    ids = await add_sources(api)
    response = await api.client.post(f"/api/batch/{route}", json={"source_ids": ids})
    if route == DETECT:
        body: Any = (await ended(api, response)).result
    else:
        assert response.status_code == 200
        body = response.json()
    rows = body["rows"] if route == "resolve" else body["resolutions"][0]["rows"]
    assert len(rows) == 2
    for row in rows:
        assert row["issues"][-1]["code"] == "output.folder_required"
        assert row["status"] == "error"


async def test_a_row_saved_in_an_output_root_has_no_folder_issue(api: Api) -> None:
    ids = await add_sources(api, 1)
    template = {"naming": {"output_folder_mode": "fixed", "output_folder": str(api.output)}}
    response = await api.client.post(
        "/api/batch/resolve", json={"template": template, "source_ids": ids}
    )
    [row] = response.json()["rows"]
    assert row["job"]["output"]["path"] == str(api.output / "Show S01E01.mkv")
    assert "output.folder_required" not in [issue["code"] for issue in row["issues"]]


@pytest.mark.parametrize("route", ["resolve", "resolve-run"])
async def test_an_output_path_of_a_files_override(api: Api, route: str) -> None:
    [sid] = await add_sources(api, 1)
    inside = str(api.output / "Mine.mkv")
    response = await api.client.post(
        f"/api/batch/{route}",
        json={
            "source_ids": [sid],
            "overrides": {sid: [{"op": "replace", "path": "/job/output/path", "value": inside}]},
        },
    )
    assert response.status_code == 200
    body = response.json()
    [row] = body["rows"] if route == "resolve" else body["resolutions"][0]["rows"]
    assert row["job"]["output"]["path"] == inside
    assert "output.folder_required" not in [issue["code"] for issue in row["issues"]]

    outside = str(api.outside / "Mine.mkv")
    response = await api.client.post(
        f"/api/batch/{route}",
        json={
            "source_ids": [sid],
            "overrides": {sid: [{"op": "replace", "path": "/job/output/path", "value": outside}]},
        },
    )
    assert response.status_code == 403
    assert response.json()["code"] == "path.outside_roots"


def outside_subtitle_if(api: Api, encoder: str) -> list[dict[str, Any]]:
    """An override that adds a subtitle outside the roots when the job encodes with
    ``encoder``."""
    return [
        {"op": "test", "path": "/job/video/encoder", "value": encoder},
        {
            "op": "add",
            "path": "/job/subtitles/-",
            "value": {"source": {"path": str(api.outside / "x.srt")}},
        },
    ]


def validated(api: Api, monkeypatch: pytest.MonkeyPatch) -> list[JobSettings]:
    """The jobs the facade validates from now on."""
    jobs: list[JobSettings] = []
    real = api.reframe.jobs.validate

    async def spy(job: JobSettings, *args: Any, **kwargs: Any) -> Any:
        jobs.append(job)
        return await real(job, *args, **kwargs)

    monkeypatch.setattr(api.reframe.jobs, "validate", spy)
    return jobs


def before_service(
    api: Api, monkeypatch: pytest.MonkeyPatch, step: Callable[[], Awaitable[object]]
) -> None:
    """``step`` runs just before each batch resolution of the service."""
    for name in ("resolve", "resolve_batch"):
        real = getattr(api.reframe.batch, name)

        async def spy(*args: Any, _real: Any = real, **kwargs: Any) -> Any:
            await step()
            return await _real(*args, **kwargs)

        monkeypatch.setattr(api.reframe.batch, name, spy)


@pytest.mark.parametrize(
    ("template", "encoder"),
    [
        ({"video": {"encoder": "libx264"}}, "libx264"),
        ("H.264 MKV 1080p", "libx264"),
        ("No Such Preset", "libx265"),
        (None, "libx265"),
    ],
)
async def test_an_override_is_jailed_as_the_template_applies_it(
    api: Api, monkeypatch: pytest.MonkeyPatch, template: object, encoder: str
) -> None:
    """The patch adds a file outside the roots only when its test op passes, that is with the
    template the batch service uses: the file never reaches the service's validation."""
    [sid] = await add_sources(api, 1)
    seen = validated(api, monkeypatch)
    for route in ("resolve", "resolve-run", DETECT):
        response = await api.client.post(
            f"/api/batch/{route}",
            json={
                "template": template,
                "source_ids": [sid],
                "overrides": {sid: outside_subtitle_if(api, encoder)},
            },
        )
        assert response.status_code == 403, response.text
        assert response.json()["code"] == "path.outside_roots"
    assert seen == []
    assert api.reframe.tasks.list("batch_cropdetect") == []


@pytest.mark.parametrize("route", ["resolve", "resolve-run", DETECT])
async def test_an_override_that_a_changed_preset_lets_out_is_refused(
    api: Api, monkeypatch: pytest.MonkeyPatch, route: str
) -> None:
    """The preset changes just before the service resolves: the test op fails under the old
    preset and passes under the new one, and the outside file never reaches validation."""
    [sid] = await add_sources(api, 1)
    preset = await api.reframe.presets.create(
        JobTemplate(video=VideoSettings(encoder="libx264")), "Mine"
    )
    assert isinstance(preset, Preset)
    changed = preset.model_copy(
        update={"video": preset.video.model_copy(update={"encoder": "libx265"})}
    )
    before_service(api, monkeypatch, lambda: api.reframe.presets.save(changed))
    seen = validated(api, monkeypatch)
    response = await api.client.post(
        f"/api/batch/{route}",
        json={
            "template": "Mine",
            "source_ids": [sid],
            "overrides": {sid: outside_subtitle_if(api, "libx265")},
        },
    )
    assert response.status_code == 403, response.text
    assert response.json()["code"] == "path.outside_roots"
    assert seen == []


async def test_an_override_that_a_preset_changed_since_the_request_lets_out_fails_the_task(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The request passes the jail and the preset changes before the task resolves: the task's
    own resolution refuses the outside file."""
    [sid] = await add_sources(api, 1)
    preset = await api.reframe.presets.create(
        JobTemplate(video=VideoSettings(encoder="libx264")), "Mine"
    )
    assert isinstance(preset, Preset)
    changed = preset.model_copy(
        update={"video": preset.video.model_copy(update={"encoder": "libx265"})}
    )
    resolves: list[bool] = []
    real = api.reframe.batch.resolve_batch

    async def change_before_the_task(*args: Any, **kwargs: Any) -> Any:
        resolves.append(kwargs.get("detect_crop", False))
        if kwargs.get("detect_crop"):
            await api.reframe.presets.save(changed)
        return await real(*args, **kwargs)

    monkeypatch.setattr(api.reframe.batch, "resolve_batch", change_before_the_task)
    seen = validated(api, monkeypatch)
    response = await api.client.post(
        f"/api/batch/{DETECT}",
        json={
            "template": "Mine",
            "source_ids": [sid],
            "overrides": {sid: outside_subtitle_if(api, "libx265")},
        },
    )
    task = await ended(api, response)
    assert (task.state, task.error_code) == ("failed", "path.outside_roots")
    assert resolves == [False, True]
    assert [job.video.encoder for job in seen] == ["libx264"]


async def test_derive_takes_a_job_saved_outside_the_output_roots(api: Api) -> None:
    [sid] = await add_sources(api, 1)
    job = {
        "source": {"path": str(api.media / "Show S01E01.mkv")},
        "output": {"path": str(api.media / "Show S01E01 (1).mkv")},
    }
    response = await api.client.post(
        "/api/batch/derive", json={"job": job, "source_id": sid, "sections": ["video"]}
    )
    assert response.status_code == 200
