"""Tool and encoder status, tool discovery, the FFmpeg builds, shutdown."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

from fastapi import Request, Response
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ConfigDict, Field

from reframe.applog import logs_dir
from reframe.diagnostics import home_relative
from reframe.models import (
    AppWarningEvent,
    CapabilitySnapshot,
    InstalledToolBuild,
    ToolBuilds,
    ToolReleaseList,
    ToolSet,
    ValidationIssue,
)
from reframe.models.text import shown
from reframe.service import Reframe
from reframe.tasks import TaskContext
from reframe.tools.builds import BUILD_NOT_INSTALLED, is_build_id
from reframe.tools.fetch import ARCHIVE_UNKNOWN
from reframe.tools.releases import RELEASE_UNKNOWN
from reframe_server import security
from reframe_server.api import JsonTextResponse, TaskAccepted, accepted, api_router
from reframe_server.config import AuthMode, ServerMode
from reframe_server.deps import ConfigDep, ReframeDep
from reframe_server.errors import ProblemError, issue_problem

router = api_router("system")


class SystemInfo(BaseModel):
    """What this server runs on and with."""

    model_config = ConfigDict(extra="forbid", use_attribute_docstrings=True)

    mode: ServerMode
    """``desktop``: the client is the desktop app on this computer; ``web``: a browser."""
    auth: AuthMode
    platform: str
    """The server's ``sys.platform``: ``linux``, ``win32``, ``darwin``."""
    container: bool
    """The server runs in a container (the Docker image): it offers no *Sleep* and no *Shut
    down* when the queue is done."""
    tools: ToolSet
    """Each tool's status, path and version, after discovery."""
    problems: list[AppWarningEvent]
    """Start-up problems of the settings and preset files (a damaged, newer or unreadable
    file), later failed saves, and a wrong, skipped or failed start-up download of
    ``REFRAME_FFMPEG_BUILD`` (``tools.build_unknown``, ``tools.fetch_skipped``,
    ``tools.fetch_failed``)."""
    settings_read_only: bool
    """The settings file is newer than this server or unreadable: changes are not saved."""


class DiagnosticsReport(BaseModel):
    """What a bug report needs, for **Copy diagnostics**."""

    model_config = ConfigDict(extra="forbid", use_attribute_docstrings=True)

    text: str
    """The report as plain text: the app version, the OS, each tool's version and build flags,
    each encoder's status with its reason, and the settings without secrets. Paths under the
    user's home folder start with ``~``."""
    logs_dir: str
    """The folder of ``reframe.log``, the job logs and the desktop's sidecar log (``~`` for the
    home folder)."""


class FetchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", use_attribute_docstrings=True)

    build: str = "default"
    """An offered build of the pinned FFmpeg manifest."""
    use: bool = True
    """Use the build once it is installed."""


class InstallRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", use_attribute_docstrings=True)

    id: str
    """The ``id`` of a release of ``GET /api/system/tools/releases``, or the ``version`` of an
    offered build."""
    use: bool = True
    """Use the build once it is installed."""


class InstallFileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", use_attribute_docstrings=True)

    path: str
    """The archive file on the server (web mode: inside a media root)."""
    build: str | None = None
    """The offered build that the archive must be. ``None``: the file's SHA-256 tells which
    build it is."""
    use: bool = True
    """Use the build once it is installed."""
    allow_unknown: bool = False
    """Install an archive that Reframe does not know. Desktop mode only, with ``sha256``."""
    sha256: str | None = Field(default=None, pattern="^[0-9a-fA-F]{64}$")
    """Install only the file with this SHA-256: the one of the ``UnknownArchive`` that the user
    agreed to."""


async def _offered(reframe: Reframe, build: str) -> None:
    """:raises ProblemError: 422 unless ``build`` is offered; the CLI takes any manifest build."""
    names = [offer.name for offer in (await reframe.tools.builds()).builds]
    if build not in names:
        raise ProblemError(
            422,
            "tools.build_not_offered",
            f"{build!r} is not an FFmpeg build that Reframe offers",
            f"The offered builds are {', '.join(names) or 'none'}.",
        )


@router.get("/system")
async def info(request: Request, reframe: ReframeDep, config: ConfigDep) -> SystemInfo:
    """Tool statuses and versions, platform, mode and the settings and preset problems.
    Waits for a tool discovery that is running."""
    settings = reframe.settings
    tools = await reframe.tools.status()
    # The preset store reads presets.json at its first use.
    problems = await asyncio.to_thread(lambda: [*settings.problems, *reframe.presets.problems])
    autofetch = getattr(request.app.state, "autofetch", None)
    if autofetch is not None:
        problems += autofetch.problems
    return SystemInfo(
        mode=config.mode,
        auth=config.auth_mode,
        platform=sys.platform,
        container=config.container,
        tools=tools,
        problems=problems,
        settings_read_only=settings.read_only,
    )


@router.get("/diagnostics")
async def diagnostics(reframe: ReframeDep, config: ConfigDep) -> DiagnosticsReport:
    """The diagnostics report for a bug report. Waits for a tool discovery that is running;
    never waits for an encoder detection (the report gives each encoder's status now)."""
    text = await reframe.diagnostics(server={"Mode": config.mode, "Login": config.auth_mode})
    return DiagnosticsReport(text=text, logs_dir=home_relative(str(logs_dir(reframe.data_dir))))


@router.get("/system/encoders")
async def encoders(reframe: ReframeDep) -> CapabilitySnapshot:
    """Every encoder's status now; never waits for a running detection
    (``capabilities.changed`` events follow it)."""
    return reframe.capabilities.snapshot


@router.post("/system/encoders/rescan", status_code=202, response_model=TaskAccepted)
async def rescan_encoders(reframe: ReframeDep) -> JsonTextResponse:
    """Detect the encoders again without the cache: a task whose result is the
    :class:`CapabilitySnapshot`. Hardware test encodes can take many seconds."""
    capabilities = reframe.capabilities

    async def work(_ctx: TaskContext) -> CapabilitySnapshot:
        return await capabilities.rescan()

    return accepted(reframe.tasks.start("encoders_rescan", work, message="Detecting encoders"))


@router.post("/system/tools/rescan")
async def rescan_tools(reframe: ReframeDep) -> ToolSet:
    """Run tool discovery again and answer its result."""
    return await reframe.tools.rescan()


@router.post("/system/tools/fetch", status_code=202, response_model=TaskAccepted)
async def fetch_tools(reframe: ReframeDep, body: FetchRequest | None = None) -> JsonTextResponse:
    """Download, check and install an offered FFmpeg build beside the others and use it: a task
    whose result is a ``ToolFetchResult``. A build that is not offered is refused (422,
    ``tools.build_not_offered``). A download server that cannot be reached ends the task
    ``failed`` with ``error_code`` ``tools.fetch_offline``."""
    request = body or FetchRequest()
    await _offered(reframe, request.build)
    return accepted(reframe.tools.fetch(build=request.build, use=request.use))


@router.get("/system/tools/builds")
async def tool_builds(reframe: ReframeDep) -> ToolBuilds:
    """The FFmpeg builds the user may download or install from a file, and the installed build
    that the settings choose (``outdated`` when this release pins another version)."""
    return await reframe.tools.builds()


@router.post("/system/tools/install-file", status_code=202, response_model=TaskAccepted)
async def install_tools_file(
    reframe: ReframeDep, config: ConfigDep, body: InstallFileRequest
) -> JsonTextResponse:
    """Install an FFmpeg archive file from the server's disk, checked like a download, and use
    it: a task whose result is a ``ToolFetchResult``. Web mode: the path must be inside a media
    root. A build that is not offered is refused (422, ``tools.build_not_offered``).

    An archive that is no pinned or listed build ends the task with ``error_code``
    ``tools.archive_unknown`` and an ``UnknownArchive`` as ``error_data``, before any program of
    it runs. Desktop mode: ask the user, then send the request again with ``allow_unknown`` and
    that ``sha256`` (without it: 422). Web mode: ``allow_unknown`` is 403
    ``tools.archive_unknown``."""
    # Before the path is looked at: a web client must not choose which program the server runs.
    if body.allow_unknown and config.mode == "web":
        raise ProblemError(
            403,
            ARCHIVE_UNKNOWN,
            "A web client cannot install an FFmpeg archive that Reframe does not know",
            "On the server, run “reframe tools install --file ARCHIVE --allow-unknown”, or "
            "unpack the archive and set REFRAME_FFMPEG and REFRAME_FFPROBE to its programs.",
        )
    if body.allow_unknown and body.sha256 is None:
        # Consent is for one file.
        missing = {"type": "missing", "loc": ("body", "sha256"), "msg": "Field required"}
        raise RequestValidationError([missing])
    path: Path = security.jail_read(config, body.path)
    if body.build is not None:
        await _offered(reframe, body.build)
    return accepted(
        reframe.tools.install_file(
            path,
            build=body.build,
            use=body.use,
            allow_unknown=body.allow_unknown,
            sha256=body.sha256,
        )
    )


@router.get("/system/tools/releases")
async def tool_releases(reframe: ReframeDep, refresh: bool = False) -> ToolReleaseList:
    """The released FFmpeg builds for this computer that are no offered ones. Asks GitHub when
    the last answer is more than an hour old, or with ``refresh``; can take 20 seconds. When
    GitHub gives no list, the answer is still a 200: ``problem`` says why, and the list is the
    old one, or empty without ``fetched_at``."""
    return await reframe.tools.releases(refresh=refresh)


@router.post("/system/tools/install", status_code=202, response_model=TaskAccepted)
async def install_release(reframe: ReframeDep, body: InstallRequest) -> JsonTextResponse:
    """Download, check and install a released FFmpeg build beside the others: a ``tools_fetch``
    task whose result is a ``ToolFetchResult``. An ``id`` that is not the version of a build is
    refused (422, ``tools.release_unknown``); a version that the list does not have ends the
    task with that ``error_code``."""
    if not is_build_id(body.id):
        raise ProblemError(
            422, RELEASE_UNKNOWN, f"{shown(body.id)} is not the version of an FFmpeg build"
        )
    return accepted(reframe.tools.install(body.id, use=body.use))


def _build_refused(issue: ValidationIssue) -> ProblemError:
    return issue_problem(issue, 404 if issue.code == BUILD_NOT_INSTALLED else 409)


@router.get("/system/tools/installed")
async def installed_builds(reframe: ReframeDep) -> list[InstalledToolBuild]:
    """Every installed FFmpeg build, the newest release first. Waits for a tool discovery that
    is running."""
    return await reframe.tools.installed()


@router.post("/system/tools/installed/{build_id}/use", status_code=202, response_model=TaskAccepted)
async def use_build(reframe: ReframeDep, build_id: str) -> JsonTextResponse:
    """Use an installed FFmpeg build; running jobs go on with theirs. A task whose result is a
    ``ToolBuildSwitch``. Refused with 404 (``tools.build_not_installed``) or 409
    (``tools.build_damaged``, ``tools.path_overrides_build``)."""
    started = await reframe.tools.use(build_id)
    if isinstance(started, ValidationIssue):
        raise _build_refused(started)
    return accepted(started)


@router.delete("/system/tools/installed/{build_id}", status_code=204)
async def remove_build(request: Request, reframe: ReframeDep, build_id: str) -> Response:
    """Delete an installed FFmpeg build. Refused with 404 (``tools.build_not_installed``) or 409
    (``tools.build_in_use``, ``tools.build_used_by_job``, ``tools.build_busy``)."""
    async with request.app.state.build_lock:
        removed = await reframe.tools.remove(build_id)
    if isinstance(removed, ValidationIssue):
        raise _build_refused(removed)
    return Response(status_code=204)


@router.post("/system/shutdown", status_code=204)
async def shutdown(request: Request, config: ConfigDep) -> Response:
    """Stop the server gracefully (desktop mode only: a web server is stopped by its host)."""
    if config.mode != "desktop":
        raise ProblemError(
            403, "system.desktop_only", "Only the desktop app can shut the server down"
        )
    request.app.state.request_shutdown()
    return Response(status_code=204)
