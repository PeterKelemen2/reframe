"""The FFmpeg build manager: the release list, installs by version and from a file, what a web
client may install and choose, and the access checks of those routes."""

from __future__ import annotations

import asyncio
import hashlib
import json
import threading
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest

from reframe.models import AppSettings, TaskInfo
from reframe.service import ToolsService
from reframe.tasks import TaskContext
from reframe.tools import ENV_VARS
from reframe.tools import builds as builds_module
from reframe.tools.fetch import load_manifest
from reframe_testing import fake_tools as ft
from reframe_testing.builds import BUILD_7, BUILD_8, BUILD_9, install_fake_build
from reframe_testing.fetch_server import (
    POSIX_ONLY,
    LocalServer,
    local_server,
    tar_file,
    tar_xz,
)
from reframe_testing.releases import FakeReleases
from reframe_testing.server import Api, ApiFactory
from reframe_testing.waiting import wait_until

pytestmark = pytest.mark.anyio

INSTALLED = "/api/system/tools/installed"


@pytest.fixture
def server() -> Iterator[LocalServer]:
    yield from local_server()


@pytest.fixture
def releases(server: LocalServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> FakeReleases:
    return FakeReleases(server, tmp_path / "releases", monkeypatch)


def _no_tools_found(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Discovery finds only installed builds: no override and an empty ``PATH``."""
    for var in ENV_VARS.values():
        monkeypatch.delenv(var, raising=False)
    empty = tmp_path / "empty-path"
    empty.mkdir(exist_ok=True)
    monkeypatch.setenv("PATH", str(empty))


def _data_dir(tmp_path: Path) -> Path:
    folder = tmp_path / "data"
    folder.mkdir(exist_ok=True)
    return folder


async def _ended(api: Api, response: Any) -> dict[str, Any]:
    """The task of a ``202`` answer, ended, as a client reads it."""
    assert response.status_code == 202, response.text
    task_id = response.json()["task_id"]
    await api.reframe.tasks.wait(task_id)
    task: dict[str, Any] = (await api.client.get(f"/api/tasks/{task_id}")).json()
    return task


async def _build_in_use(api: Api) -> str | None:
    tools = (await api.client.get("/api/system")).json()["tools"]
    build_id: str | None = tools["ffmpeg"]["build_id"]
    return build_id


async def _installed_ids(api: Api) -> list[str]:
    return [build["id"] for build in (await api.client.get(INSTALLED)).json()]


# -- releases --------------------------------------------------------------------------------


@POSIX_ONLY
async def test_releases_are_listed_installed_used_and_removed(
    make_api: ApiFactory,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    releases: FakeReleases,
) -> None:
    _no_tools_found(monkeypatch, tmp_path)
    newer = releases.add()
    older = releases.add("n7.1.5-20-gabcdef0123", "2026-12-20")
    async with make_api() as api:
        response = await api.client.get("/api/system/tools/releases")
        listed = response.json()
        assert response.status_code == 200, response.text
        assert [release["id"] for release in listed["newest"]] == [newer.id, older.id]
        assert (listed["problem"], listed["fetched_at"] is None) == (None, False)
        await api.client.get("/api/system/tools/releases")
        assert releases.api.requests == 1
        await api.client.get("/api/system/tools/releases?refresh=true")
        assert releases.api.requests == 2

        response = await api.client.post("/api/system/tools/install", json={"id": newer.id})
        task = await _ended(api, response)
        assert (task["kind"], task["state"], task["error"]) == ("tools_fetch", "done", None)
        assert task["result"]["id"] == newer.id
        assert await _build_in_use(api) == newer.id

        body = {"id": older.id, "use": False}
        task = await _ended(api, await api.client.post("/api/system/tools/install", json=body))
        assert (task["state"], task["result"]["switch"]) == ("done", None)
        assert await _build_in_use(api) == newer.id

        task = await _ended(api, await api.client.post(f"{INSTALLED}/{older.id}/use"))
        assert (task["result"]["build"], task["result"]["previous"]) == (older.id, newer.id)
        assert await _build_in_use(api) == older.id

        assert (await api.client.delete(f"{INSTALLED}/{newer.id}")).status_code == 204
        assert await _installed_ids(api) == [older.id]


async def test_a_list_that_github_does_not_give_is_a_200_with_the_problem(
    api: Api, releases: FakeReleases
) -> None:
    releases.api.fail = [500]
    response = await api.client.get("/api/system/tools/releases")
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["newest"], body["older"], body["fetched_at"]) == ([], [], None)
    assert body["problem"]["code"].startswith("tools.list_")


def _record_fetch(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, bool]]:
    """``ToolsService.fetch`` only records the build and ``use`` it was asked for."""
    asked: list[tuple[str, bool]] = []

    async def nothing(_ctx: TaskContext) -> None:
        return None

    def fetch(
        self: ToolsService, *, build: str = "default", use: bool = True, **_: Any
    ) -> TaskInfo:
        asked.append((build, use))
        return self._tasks.start("tools_fetch", nothing)

    monkeypatch.setattr(ToolsService, "fetch", fetch)
    return asked


async def test_the_version_of_an_offered_pin_installs_that_pin_and_use_is_passed_on(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = _record_fetch(monkeypatch)
    pins = load_manifest()
    body = {"id": pins["default"].version, "use": False}
    assert (await api.client.post("/api/system/tools/install", json=body)).status_code == 202
    body = {"build": "compat", "use": False}
    assert (await api.client.post("/api/system/tools/fetch", json=body)).status_code == 202
    body = {"build": "compat"}
    assert (await api.client.post("/api/system/tools/fetch", json=body)).status_code == 202
    assert asked == [("default", False), ("compat", False), ("compat", True)]


@pytest.mark.parametrize(
    "text",
    [
        "",
        "latest",
        "../../etc/passwd",
        f"{BUILD_8}/../..",
        f"{BUILD_8}\0",
        f"{BUILD_8}\n",
        "https://example.invalid/ffmpeg-n8.1-linux64-gpl-shared-8.1.tar.xz",
        "n8.1-" + "9" * 100_000,
    ],
    ids=["empty", "word", "parts", "below", "nul", "newline", "url", "long"],
)
async def test_text_that_is_no_build_id_is_refused_before_anything_starts(
    api: Api, releases: FakeReleases, text: str
) -> None:
    response = await api.client.post("/api/system/tools/install", json={"id": text})
    problem = response.json()
    assert (response.status_code, problem["code"]) == (422, "tools.release_unknown")
    assert len(problem["title"]) < 200
    assert api.reframe.tasks.list() == []
    assert releases.api.requests == 0


@pytest.mark.parametrize(
    "body",
    [
        {"id": BUILD_8, "url": "https://example.invalid/ffmpeg.tar.xz"},
        {"url": "https://example.invalid/ffmpeg.tar.xz"},
    ],
)
async def test_an_install_cannot_name_a_url(api: Api, body: dict[str, str]) -> None:
    response = await api.client.post("/api/system/tools/install", json=body)
    assert (response.status_code, response.json()["code"]) == (422, "request.invalid")
    assert api.reframe.tasks.list() == []


@POSIX_ONLY
async def test_a_version_that_the_list_does_not_have_fails_the_task(
    api: Api, releases: FakeReleases
) -> None:
    releases.add()
    response = await api.client.post("/api/system/tools/install", json={"id": BUILD_7})
    task = await _ended(api, response)
    assert (task["state"], task["error_code"]) == ("failed", "tools.release_unknown")


# -- archive files ---------------------------------------------------------------------------


@dataclass(frozen=True)
class OwnArchive:
    """An FFmpeg archive that no pin and no release has."""

    path: Path
    sha256: str
    programs: ft.FakeTools
    """What the archive's ffmpeg and ffprobe record when they run."""


def _own_archive(folder: Path, work: Path) -> OwnArchive:
    says = ft.Rule(argv_has=["-version"], actions=[ft.version("8.1.3-Jellyfin")])
    programs = ft.make_fake_tools(work / "own-launchers", ft.Scenario([says]), platform="linux")
    data = tar_xz(
        [
            (tar_file("own/ffmpeg", 0o755), programs.ffmpeg.read_bytes()),
            (tar_file("own/ffprobe", 0o755), programs.ffprobe.read_bytes()),
        ]
    )
    path = folder / "own-ffmpeg.tar.xz"
    path.write_bytes(data)
    return OwnArchive(path, hashlib.sha256(data).hexdigest(), programs)


def _nothing_installed(api: Api, archive: OwnArchive) -> None:
    assert archive.programs.calls() == []
    builds = builds_module.builds_dir(api.reframe.data_dir)
    assert not builds.is_dir() or list(builds.iterdir()) == []


@POSIX_ONLY
@pytest.mark.parametrize("extra", [{}, {"sha256": "SHA256"}, {"build": "default"}])
async def test_a_web_client_cannot_install_an_unknown_archive_from_a_media_folder(
    api: Api, tmp_path: Path, extra: dict[str, str]
) -> None:
    archive = _own_archive(api.media, tmp_path)
    if "sha256" in extra:
        extra = {"sha256": archive.sha256}
    body = {"path": str(archive.path), **extra}
    task = await _ended(api, await api.client.post("/api/system/tools/install-file", json=body))
    assert task["state"] == "failed"
    if "build" not in extra:
        assert task["error_code"] == "tools.archive_unknown"
        assert task["error_data"] == {
            "file_name": archive.path.name,
            "size": archive.path.stat().st_size,
            "sha256": archive.sha256,
        }
    _nothing_installed(api, archive)


@POSIX_ONLY
@pytest.mark.parametrize("where", ["media", "outside", "missing"])
async def test_allow_unknown_is_refused_in_web_mode_before_the_file_is_looked_at(
    api: Api, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, where: str
) -> None:
    folder = api.outside if where == "outside" else api.media
    archive = _own_archive(folder, tmp_path)
    path = folder / "gone.tar.xz" if where == "missing" else archive.path
    calls: list[object] = []
    monkeypatch.setattr(api.reframe.tools, "install_file", lambda *a, **k: calls.append(a))
    body = {"path": str(path), "allow_unknown": True, "sha256": archive.sha256}
    response = await api.client.post("/api/system/tools/install-file", json=body)
    problem = response.json()
    assert (response.status_code, problem["code"]) == (403, "tools.archive_unknown")
    assert "reframe tools install --file" in problem["detail"]
    assert "REFRAME_FFMPEG" in problem["detail"]
    assert calls == []
    assert api.reframe.tasks.list() == []
    _nothing_installed(api, archive)


@POSIX_ONLY
async def test_the_desktop_installs_an_unknown_archive_only_with_consent_for_that_file(
    make_api: ApiFactory, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _no_tools_found(monkeypatch, tmp_path)
    async with make_api(mode="desktop") as api:
        archive = _own_archive(api.outside, tmp_path)
        body: dict[str, Any] = {"path": str(archive.path)}
        task = await _ended(api, await api.client.post("/api/system/tools/install-file", json=body))
        assert (task["error_code"], task["error_data"]["sha256"]) == (
            "tools.archive_unknown",
            archive.sha256,
        )

        body["allow_unknown"] = True
        response = await api.client.post("/api/system/tools/install-file", json=body)
        problem = response.json()
        assert (response.status_code, problem["code"]) == (422, "request.invalid")
        assert [error["loc"] for error in problem["errors"]] == [["body", "sha256"]]

        body["sha256"] = hashlib.sha256(b"another file").hexdigest()
        task = await _ended(api, await api.client.post("/api/system/tools/install-file", json=body))
        assert (task["error_code"], task["error_data"]["sha256"]) == (
            "tools.archive_unknown",
            archive.sha256,
        )
        _nothing_installed(api, archive)

        body |= {"sha256": task["error_data"]["sha256"], "use": False}
        task = await _ended(api, await api.client.post("/api/system/tools/install-file", json=body))
        assert (task["state"], task["error"]) == ("done", None)
        [build] = (await api.client.get(INSTALLED)).json()
        assert (build["id"], build["trust"], build["selected"]) == (
            f"file-{archive.sha256[:12]}",
            "unknown",
            False,
        )


@pytest.mark.parametrize("sha256", ["", "abc", "g" * 64])
async def test_a_text_that_is_no_sha256_is_refused(
    make_api: ApiFactory, monkeypatch: pytest.MonkeyPatch, sha256: str
) -> None:
    async with make_api(mode="desktop") as api:
        calls: list[object] = []
        monkeypatch.setattr(api.reframe.tools, "install_file", lambda *a, **k: calls.append(a))
        body = {"path": str(api.media / "a.zip"), "allow_unknown": True, "sha256": sha256}
        response = await api.client.post("/api/system/tools/install-file", json=body)
    assert (response.status_code, response.json()["code"]) == (422, "request.invalid")
    assert calls == []


async def test_the_openapi_document_has_what_the_build_tasks_end_with(api: Api) -> None:
    schemas = api.app.openapi()["components"]["schemas"]
    assert set(schemas["UnknownArchive"]["required"]) == {"file_name", "size", "sha256"}
    assert {"switch", "not_used"} <= set(schemas["ToolFetchResult"]["properties"])
    assert {"lost_encoders", "not_saved"} <= set(schemas["ToolBuildSwitch"]["properties"])


# -- choosing a build ------------------------------------------------------------------------


def _choose(build_id: str) -> list[dict[str, str]]:
    return [{"op": "add", "path": "/tools/build", "value": build_id}]


@POSIX_ONLY
async def test_a_web_client_chooses_an_installed_build_and_removes_the_choice(
    make_api: ApiFactory, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _no_tools_found(monkeypatch, tmp_path)
    install_fake_build(_data_dir(tmp_path), BUILD_9, legacy=True)
    install_fake_build(_data_dir(tmp_path), BUILD_8)
    async with make_api() as api:
        response = await api.client.put("/api/settings", json=_choose(BUILD_8))
        assert response.status_code == 200, response.text
        assert response.json()["settings"]["tools"]["build"] == BUILD_8

        def switched() -> bool:
            tools = api.reframe.tools.current
            return tools is not None and tools.ffmpeg.build_id == BUILD_8

        await wait_until(switched)
        whole = [{"op": "replace", "path": "/tools", "value": {"build": BUILD_9}}]
        response = await api.client.put("/api/settings", json=whole)
        assert response.status_code == 200, response.text
        remove = [{"op": "remove", "path": "/tools/build"}]
        response = await api.client.put("/api/settings", json=remove)
        assert response.status_code == 200, response.text
        assert api.reframe.settings.get().tools.build is None


@pytest.mark.parametrize(
    "value",
    [
        BUILD_7,
        BUILD_8,
        "",
        "../builds/" + BUILD_9,
        "DATA/tools/builds/" + BUILD_9,
        f"{BUILD_9}\0",
        "https://example.invalid/ffmpeg.tar.xz",
        "n8.1-" + "9" * 100_000,
    ],
    ids=["not-installed", "damaged", "empty", "parts", "path", "nul", "url", "long"],
)
@POSIX_ONLY
async def test_a_web_client_cannot_choose_anything_but_an_intact_installed_build(
    make_api: ApiFactory, tmp_path: Path, value: str
) -> None:
    install_fake_build(_data_dir(tmp_path), BUILD_9)
    install_fake_build(_data_dir(tmp_path), BUILD_8).ffprobe.unlink()
    async with make_api() as api:
        value = value.replace("DATA", str(api.reframe.data_dir))
        response = await api.client.put("/api/settings", json=_choose(value))
        problem = response.json()
        assert (response.status_code, problem["code"]) == (403, "settings.tools_forbidden")
        assert "installed FFmpeg build" in problem["detail"]
        assert api.reframe.settings.get().tools.build is None


@POSIX_ONLY
async def test_an_installed_build_does_not_let_a_path_through(
    make_api: ApiFactory, tmp_path: Path
) -> None:
    install_fake_build(_data_dir(tmp_path), BUILD_9)
    async with make_api() as api:
        patch = [*_choose(BUILD_9), {"op": "add", "path": "/tools/ffmpeg", "value": "/bin/sh"}]
        response = await api.client.put("/api/settings", json=patch)
        problem = response.json()
        assert (response.status_code, problem["code"]) == (403, "settings.tools_forbidden")
        assert "REFRAME_FFMPEG" in problem["detail"]
        assert api.reframe.settings.get().tools.model_dump(exclude_none=True) == {}


@POSIX_ONLY
async def test_a_build_cannot_be_chosen_while_it_is_removed(
    make_api: ApiFactory, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _no_tools_found(monkeypatch, tmp_path)
    install_fake_build(_data_dir(tmp_path), BUILD_9, legacy=True)
    install_fake_build(_data_dir(tmp_path), BUILD_8)
    entered, release = threading.Event(), threading.Event()

    def slow_set_aside(folder: Path) -> Path:
        entered.set()
        release.wait(10)
        return builds_module.set_aside(folder)

    monkeypatch.setattr("reframe.service.set_aside", slow_set_aside)
    async with make_api() as api:
        delete = asyncio.ensure_future(api.client.delete(f"{INSTALLED}/{BUILD_8}"))
        await wait_until(entered.is_set)
        put = asyncio.ensure_future(api.client.put("/api/settings", json=_choose(BUILD_8)))
        early, _ = await asyncio.wait({put}, timeout=0.5)
        release.set()
        assert not early
        assert (await delete).status_code == 204
        response = await put
        assert (response.status_code, response.json()["code"]) == (403, "settings.tools_forbidden")
        assert api.reframe.settings.get().tools.build is None


@POSIX_ONLY
async def test_a_build_cannot_be_removed_while_it_is_chosen(
    make_api: ApiFactory, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _no_tools_found(monkeypatch, tmp_path)
    install_fake_build(_data_dir(tmp_path), BUILD_9, legacy=True)
    install_fake_build(_data_dir(tmp_path), BUILD_8)
    entered, release = threading.Event(), threading.Event()
    async with make_api() as api:
        store = api.reframe.settings._store
        real_write = store.write

        def slow_write(settings: AppSettings) -> Any:
            entered.set()
            release.wait(10)
            return real_write(settings)

        monkeypatch.setattr(store, "write", slow_write)
        put = asyncio.ensure_future(api.client.put("/api/settings", json=_choose(BUILD_8)))
        await wait_until(entered.is_set)
        delete = asyncio.ensure_future(api.client.delete(f"{INSTALLED}/{BUILD_8}"))
        early, _ = await asyncio.wait({delete}, timeout=0.5)
        release.set()
        assert not early
        assert (await put).status_code == 200
        response = await delete
        assert (response.status_code, response.json()["code"]) == (409, "tools.build_in_use")


@POSIX_ONLY
async def test_use_is_refused_while_a_path_in_the_settings_decides(
    make_api: ApiFactory, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _no_tools_found(monkeypatch, tmp_path)
    install_fake_build(_data_dir(tmp_path), BUILD_8)
    file = tmp_path / "config" / "settings.json"
    own = {"tools": {"ffmpeg": str(tmp_path / "own" / "ffmpeg")}}
    file.write_text(json.dumps(json.loads(file.read_text("utf-8")) | own), encoding="utf-8")
    async with make_api() as api:
        response = await api.client.post(f"{INSTALLED}/{BUILD_8}/use")
        problem = response.json()
        assert (response.status_code, problem["code"]) == (409, "tools.path_overrides_build")
        assert "Settings > Tools" in problem["title"]
        assert api.reframe.tasks.list("tools_use") == []


@pytest.mark.parametrize(
    "build_id",
    ["%00", f"{BUILD_8}%00", "..%5C..%5Cetc", "x" * 5000],
    ids=["nul", "nul-after", "parts", "long"],
)
async def test_an_id_that_is_no_build_is_not_installed(api: Api, build_id: str) -> None:
    for method, path in (("POST", f"{INSTALLED}/{build_id}/use"), ("DELETE", INSTALLED)):
        path = path if method == "POST" else f"{path}/{build_id}"
        response = await api.client.request(method, path)
        assert (response.status_code, response.json()["code"]) == (404, "tools.build_not_installed")
    assert api.reframe.tasks.list() == []


# -- access ----------------------------------------------------------------------------------

ROUTES: list[tuple[str, str, dict[str, Any] | None]] = [
    ("GET", "/api/system/tools/releases?refresh=true", None),
    ("POST", "/api/system/tools/install", {"id": BUILD_8}),
    ("POST", "/api/system/tools/fetch", {"build": "default"}),
    ("POST", "/api/system/tools/install-file", {"path": "/tmp/a.zip"}),
    ("GET", INSTALLED, None),
    ("POST", f"{INSTALLED}/{BUILD_8}/use", None),
    ("DELETE", f"{INSTALLED}/{BUILD_8}", None),
]


@pytest.mark.parametrize(("method", "path", "body"), ROUTES)
async def test_the_build_routes_need_the_token_and_refuse_another_sites_requests(
    make_api: ApiFactory,
    tmp_path: Path,
    releases: FakeReleases,
    method: str,
    path: str,
    body: dict[str, Any] | None,
) -> None:
    build = install_fake_build(_data_dir(tmp_path), BUILD_8)
    async with make_api() as api:
        response = await api.anonymous.request(method, path, json=body)
        assert (response.status_code, response.json()["code"]) == (401, "auth.required")
        wrong = {"Authorization": "Bearer not-the-token"}
        response = await api.anonymous.request(method, path, json=body, headers=wrong)
        assert (response.status_code, response.json()["code"]) == (401, "auth.invalid")
        if method != "GET":
            foreign = {"Origin": "https://evil.example"}
            response = await api.client.request(method, path, json=body, headers=foreign)
            assert (response.status_code, response.json()["code"]) == (403, "request.origin")
        assert api.reframe.tasks.list() == []
        assert build.path.is_dir()
        assert releases.api.requests == 0
