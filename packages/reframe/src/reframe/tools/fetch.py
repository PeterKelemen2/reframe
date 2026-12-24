"""The pinned FFmpeg builds: the manifest, the download and the tasks that install one.

The work runs as the task ``tools_fetch`` (see :func:`start_fetch`, :func:`start_install_file`)
and logs its start and progress on this module's logger. Nothing is extracted before the size and
SHA-256 match. The manifest is validated as ``scripts/fetch-tools.py`` validates it, except that a
URL may also be a ``file:`` URL or an ``http:`` URL on the loopback address (tests).
"""

from __future__ import annotations

import asyncio
import contextlib
import datetime as dt
import errno
import hashlib
import http.client
import io
import logging
import platform as platform_module
import posixpath
import re
import socket
import ssl
import stat
import sys
import time
import tomllib
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Iterable, Mapping, Sequence
from contextlib import AbstractContextManager
from dataclasses import dataclass, replace
from pathlib import Path
from typing import BinaryIO

from reframe import __version__
from reframe.mediatask import TaskFailed
from reframe.models.archives import UnknownArchive
from reframe.models.releases import NvencTestedBuild, ToolBuildNote
from reframe.models.tasks import TaskInfo
from reframe.models.text import shown
from reframe.models.tools import InstalledToolBuild, ToolBuildOffer, ToolFetchResult
from reframe.tasks import TaskContext, TaskManager
from reframe.tools.archive import (
    ARCHIVE_7Z,
    ARCHIVE_AMBIGUOUS,
    ARCHIVE_INCOMPLETE,
    ARCHIVE_INVALID,
    ARCHIVE_SOURCE,
    ARCHIVE_TOO_LARGE,
    ARCHIVE_UNSAFE,
    ARCHIVE_WRONG_SYSTEM,
    CHUNK,
    DRIVE_RE,
    MAX_UNPACKED,
    FetchError,
    Stopped,
    archive_format,
    check_cancel,
    find_programs,
    safe_extract,
    sha256_file,
)
from reframe.tools.builds import (
    PLATFORMS,
    InstalledBuild,
    build_dir,
    file_build_id,
    foreign_dir,
    host_platform,
    is_build_id,
    read_marker,
    restore_interrupted,
)
from reframe.tools.install import (
    ARCHIVE_TOO_OLD,
    ArchiveSource,
    BuildStore,
    KnownArchive,
    in_thread,
    install_archive,
    libva_layout,
    run_install,
    thread_progress,
    use_installed,
    work_folder,
)
from reframe.tools.runner import CancelToken
from reframe.tools.versions import MIN_FFMPEG

__all__ = [
    "ARCHIVE_UNKNOWN",
    "DEFAULT_MANIFEST",
    "DOWNLOADED_PERCENT",
    "FETCH_OFFLINE",
    "HOST_REFUSED",
    "OFFLINE_ALTERNATIVES",
    "Build",
    "BuildNote",
    "FetchError",
    "HttpStatusError",
    "PlatformBuild",
    "build_offers",
    "choose_build",
    "describe_build",
    "download",
    "download_bytes",
    "host_platform",
    "known_archive",
    "load_manifest",
    "load_notes",
    "notes_for",
    "nvenc_tested_builds",
    "parse_manifest",
    "parse_notes",
    "pin_source",
    "safe_extract",
    "start_fetch",
    "start_install_file",
    "transfer_progress",
    "verify_file",
]

log = logging.getLogger(__name__)

#: The pinned builds, shipped with the package (a copy of ``tools/ffmpeg.toml``).
DEFAULT_MANIFEST = Path(__file__).with_name("ffmpeg.toml")
SCHEMA_VERSION = 1
FORMATS = ("tar.xz", "zip")
USER_AGENT = f"reframe/{__version__} (tools fetch)"
#: Hosts that may serve a manifest URL over plain ``http`` (tests with a local server).
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})

#: Download attempts for an error in the middle of the transfer, and for HTTP 429 / 5xx.
ATTEMPTS = 4
#: Attempts for a refused or timed-out connection: the server is most likely not there.
CONNECT_ATTEMPTS = 2
#: Socket timeout of the download (seconds without data).
SOCKET_TIMEOUT = 20.0
#: ``TaskInfo.error_code`` of a download that cannot reach the server.
FETCH_OFFLINE = "tools.fetch_offline"
#: ``TaskInfo.error_code`` of a URL or a redirect to a host that is not allowed.
HOST_REFUSED = "tools.host_refused"
#: What to do instead, appended to the message of :data:`FETCH_OFFLINE`.
OFFLINE_ALTERNATIVES = (
    "Without a connection, install the build from its archive file (downloaded on another "
    "computer), or use an FFmpeg that is already on this computer (REFRAME_FFMPEG and "
    "REFRAME_FFPROBE, or its path in the desktop app's Settings > Tools)."
)
#: ``TaskInfo.error_code`` of an archive file that no known build has, before the user allows it.
ARCHIVE_UNKNOWN = "tools.archive_unknown"
_SET_THE_PATH = (
    "set the path of the ffmpeg in it in REFRAME_FFMPEG and REFRAME_FFPROBE, or in the desktop "
    "app's Settings > Tools."
)
#: What to do instead, appended to the message of an archive file that is refused.
ARCHIVE_ALTERNATIVES = {
    ARCHIVE_7Z: f"Unpack it, then {_SET_THE_PATH}",
    ARCHIVE_AMBIGUOUS: f"Unpack it, then {_SET_THE_PATH}",
    ARCHIVE_INCOMPLETE: "Choose the archive of a build with both programs in one folder.",
    ARCHIVE_INVALID: "Download it again, or choose another file.",
    ARCHIVE_SOURCE: "Choose an archive with the finished programs.",
    ARCHIVE_TOO_LARGE: "Choose another file.",
    ARCHIVE_TOO_OLD: "Choose the archive of a newer build.",
    ARCHIVE_UNSAFE: "The archive is damaged or harmful: do not use it.",
    ARCHIVE_WRONG_SYSTEM: "Choose the archive for this computer.",
}
#: Transfer progress is logged at every this many percent.
LOG_PROGRESS_STEP = 10

#: The task's progress at the end of the transfer.
DOWNLOADED_PERCENT = 85.0

_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
_BRANCH_RE = re.compile(r"^\d+\.\d+$")
_RELEASE_VERSION_RE = re.compile(r"^(\d+)\.(\d+)(?:\.(\d+))?$")
#: Socket errors of a computer without a network (the Windows codes too).
_OFFLINE_ERRNOS = frozenset(
    code
    for name in (
        "ENETUNREACH",
        "ENETDOWN",
        "EHOSTUNREACH",
        "EHOSTDOWN",
        "WSAENETUNREACH",
        "WSAENETDOWN",
        "WSAEHOSTUNREACH",
        "WSAEHOSTDOWN",
    )
    if (code := getattr(errno, name, None)) is not None
)


class _Mismatch(FetchError):
    """A file whose size or SHA-256 is not the pinned one; ``why`` says which."""

    def __init__(self, path: Path, why: str) -> None:
        super().__init__(f"{path.name}: {why}")
        self.why = why


class HttpStatusError(FetchError):
    """The server answered with an HTTP error status."""

    def __init__(self, message: str, *, status: int, headers: Mapping[str, str]) -> None:
        super().__init__(message)
        self.status = status
        self.headers = headers


def _not_the_archive(source: Path, build: Build, pbuild: PlatformBuild, why: str) -> FetchError:
    return FetchError(
        f"{source.name} is not the archive of the FFmpeg build {build.name!r} for "
        f"{pbuild.platform} ({pbuild.file_name}), or it is damaged: {why}"
    )


@dataclass(frozen=True, slots=True)
class PlatformBuild:
    """One downloadable archive of a build (``[builds.<name>.platforms.<platform>]``)."""

    platform: str
    url: str
    sha256: str
    size: int
    format: str
    root: str
    """The archive's top folder; its contents become the install folder."""
    bin_dir: str
    ffmpeg: str
    """Relative to the root: ``bin/ffmpeg`` (``bin/ffmpeg.exe``)."""
    ffprobe: str

    @property
    def file_name(self) -> str:
        return posixpath.basename(urllib.parse.urlsplit(self.url).path)


@dataclass(frozen=True, slots=True)
class Build:
    """One pinned FFmpeg build (``[builds.<name>]``)."""

    name: str
    version: str
    """What ``ffmpeg -version`` prints after ``ffmpeg version``."""
    release_version: str
    license: str
    source_commit: str
    platforms: Mapping[str, PlatformBuild]
    source_repository: str = ""
    build_scripts_repository: str = ""
    build_scripts_commit: str = ""
    offered: bool = False
    """The user may choose it (the first-run screen, Settings → Tools)."""
    label: str = ""
    summary: str = ""

    @property
    def branch(self) -> str:
        """The FFmpeg release branch: ``9.1``."""
        return ".".join(self.release_version.split(".")[:2])


@dataclass(frozen=True, slots=True)
class BuildNote:
    """What to know about some builds before an install (``[[notes]]``)."""

    text: str
    branches: tuple[str, ...]
    platforms: tuple[str, ...] = PLATFORMS
    builds: tuple[str, ...] = ()
    """The build ids it is for; empty: every build of the branches."""
    nvenc_tested_driver: str | None = None

    def fits(self, build_id: str, branch: str, platform: str) -> bool:
        return (
            branch in self.branches
            and platform in self.platforms
            and (not self.builds or build_id in self.builds)
        )


def _get_str(table: Mapping[str, object], key: str, where: str) -> str:
    value = table.get(key)
    if not isinstance(value, str) or not value.strip():
        raise FetchError(f"{where}.{key}: expected a non-empty string, got {value!r}")
    return value


def _get_table(table: Mapping[str, object], key: str, where: str) -> Mapping[str, object]:
    value = table.get(key)
    if not isinstance(value, dict) or not value:
        raise FetchError(f"{where}.{key}: expected a non-empty table")
    return value


def _get_rel_path(table: Mapping[str, object], key: str, where: str) -> str:
    value = _get_str(table, key, where)
    if value.startswith("/") or "\\" in value or DRIVE_RE.match(value):
        raise FetchError(f"{where}.{key}: expected a relative POSIX path, got {value!r}")
    if any(part in ("", ".", "..") for part in value.split("/")):
        raise FetchError(f"{where}.{key}: path must not contain '', '.' or '..': {value!r}")
    return value


def _check_url(url: str, where: str) -> None:
    parts = urllib.parse.urlsplit(url)
    if parts.scheme == "https" and parts.hostname:
        return
    if parts.scheme == "file":
        return
    if parts.scheme == "http" and (parts.hostname or "") in LOOPBACK_HOSTS:
        return
    raise FetchError(f"{where}.url: expected an https:// URL, got {url!r}")


def _parse_platform(name: str, table: Mapping[str, object], where: str) -> PlatformBuild:
    if name not in PLATFORMS:
        raise FetchError(f"{where}: unknown platform {name!r} (expected one of {PLATFORMS})")
    url = _get_str(table, "url", where)
    _check_url(url, where)
    sha256 = _get_str(table, "sha256", where)
    if not _SHA256_RE.match(sha256):
        raise FetchError(f"{where}.sha256: expected 64 lowercase hex digits, got {sha256!r}")
    size = table.get("size")
    if not isinstance(size, int) or isinstance(size, bool) or size <= 0:
        raise FetchError(f"{where}.size: expected a positive integer, got {size!r}")
    fmt = _get_str(table, "format", where)
    if fmt not in FORMATS:
        raise FetchError(f"{where}.format: expected one of {FORMATS}, got {fmt!r}")
    if not urllib.parse.urlsplit(url).path.endswith("." + fmt):
        raise FetchError(f"{where}.url: does not end with .{fmt}: {url!r}")
    root = _get_rel_path(table, "root", where)
    if "/" in root:
        raise FetchError(f"{where}.root: expected one folder name, got {root!r}")
    bin_dir = _get_rel_path(table, "bin_dir", where)
    tools: dict[str, str] = {}
    for tool in ("ffmpeg", "ffprobe"):
        path = _get_rel_path(table, tool, where)
        if posixpath.dirname(path) != bin_dir:
            raise FetchError(f"{where}.{tool}: {path!r} is not in bin_dir {bin_dir!r}")
        tools[tool] = path
    return PlatformBuild(
        platform=name,
        url=url,
        sha256=sha256,
        size=size,
        format=fmt,
        root=root,
        bin_dir=bin_dir,
        ffmpeg=tools["ffmpeg"],
        ffprobe=tools["ffprobe"],
    )


def _parse_build(name: str, table: Mapping[str, object]) -> Build:
    where = f"builds.{name}"
    version = _get_str(table, "version", where)
    if any(ch.isspace() for ch in version):
        raise FetchError(f"{where}.version: must not contain spaces: {version!r}")
    release_version = _get_str(table, "release_version", where)
    match = _RELEASE_VERSION_RE.match(release_version)
    if match is None:
        raise FetchError(f"{where}.release_version: expected X.Y[.Z], got {release_version!r}")
    if (int(match[1]), int(match[2])) < MIN_FFMPEG:
        minimum = ".".join(map(str, MIN_FFMPEG))
        raise FetchError(f"{where}.release_version: {release_version} is below {minimum}")
    for key in ("license", "source_repository", "source_commit", "release_tag"):
        _get_str(table, key, where)
    platforms: dict[str, PlatformBuild] = {}
    for platform_name, platform_table in _get_table(table, "platforms", where).items():
        if not isinstance(platform_table, dict):
            raise FetchError(f"{where}.platforms.{platform_name}: expected a table")
        platforms[platform_name] = _parse_platform(
            platform_name, platform_table, f"{where}.platforms.{platform_name}"
        )
    offered = table.get("offered", False)
    if not isinstance(offered, bool):
        raise FetchError(f"{where}.offered: expected true or false")
    label = _get_str(table, "label", where) if offered else str(table.get("label", ""))
    summary = _get_str(table, "summary", where) if offered else str(table.get("summary", ""))
    return Build(
        name=name,
        version=version,
        release_version=release_version,
        license=_get_str(table, "license", where),
        source_commit=_get_str(table, "source_commit", where),
        platforms=platforms,
        source_repository=_get_str(table, "source_repository", where),
        build_scripts_repository=str(table.get("build_scripts_repository", "")),
        build_scripts_commit=str(table.get("build_scripts_commit", "")),
        offered=offered,
        label=label,
        summary=summary,
    )


def parse_manifest(data: Mapping[str, object]) -> dict[str, Build]:
    """Validate the parsed TOML of a manifest; the builds by name. :raises FetchError:"""
    schema_version = data.get("schema_version")
    if schema_version != SCHEMA_VERSION:
        raise FetchError(f"schema_version: expected {SCHEMA_VERSION}, got {schema_version!r}")
    builds: dict[str, Build] = {}
    for name, table in _get_table(data, "builds", "manifest").items():
        if not isinstance(table, dict):
            raise FetchError(f"builds.{name}: expected a table")
        builds[name] = _parse_build(name, table)
    if "default" not in builds:
        raise FetchError("builds.default: missing (the recommended build)")
    return builds


def _get_list(
    table: Mapping[str, object], key: str, where: str, valid: Callable[[str], object], what: str
) -> tuple[str, ...]:
    """The list ``key`` of ``valid`` strings; empty when it is not there."""
    values = table.get(key, [])
    if not isinstance(values, list) or (key in table and not values):
        raise FetchError(f"{where}.{key}: expected a non-empty list")
    for value in values:
        if not isinstance(value, str) or not valid(value):
            raise FetchError(f"{where}.{key}: expected {what}, got {value!r}")
    return tuple(values)


def parse_notes(data: Mapping[str, object]) -> list[BuildNote]:
    """The notes of a manifest's parsed TOML. :raises FetchError:"""
    tables = data.get("notes", [])
    if not isinstance(tables, list):
        raise FetchError("notes: expected an array of tables")
    notes = []
    for number, table in enumerate(tables):
        where = f"notes[{number}]"
        if not isinstance(table, dict):
            raise FetchError(f"{where}: expected a table")
        branches = _get_list(table, "branches", where, _BRANCH_RE.match, "a release branch (X.Y)")
        if not branches:
            raise FetchError(f"{where}.branches: missing")
        platforms = _get_list(
            table, "platforms", where, PLATFORMS.__contains__, f"one of {PLATFORMS}"
        )
        driver = "nvenc_tested_driver"
        notes.append(
            BuildNote(
                text=_get_str(table, "text", where),
                branches=branches,
                platforms=platforms or PLATFORMS,
                builds=_get_list(table, "builds", where, is_build_id, "a build id"),
                nvenc_tested_driver=_get_str(table, driver, where) if driver in table else None,
            )
        )
    return notes


def notes_for(
    notes: Iterable[BuildNote], build_id: str, branch: str, platform: str
) -> list[ToolBuildNote]:
    return [
        ToolBuildNote(text=note.text, nvenc_tested_driver=note.nvenc_tested_driver)
        for note in notes
        if note.fits(build_id, branch, platform)
    ]


def nvenc_tested_builds(notes: Iterable[BuildNote], platform: str | None) -> list[NvencTestedBuild]:
    """The builds for ``platform`` that a note names with a tried NVIDIA driver, the newest FFmpeg
    first."""
    found = {}
    for note in notes:
        if note.nvenc_tested_driver is not None and platform in note.platforms:
            for build_id in note.builds:
                branch = ".".join(build_id.removeprefix("n").split("-")[0].split(".")[:2])
                found[build_id] = NvencTestedBuild(
                    id=build_id, branch=branch, driver=note.nvenc_tested_driver
                )
    return sorted(
        found.values(), key=lambda b: tuple(int(part) for part in b.branch.split(".")), reverse=True
    )


def load_manifest(path: Path | None = None) -> dict[str, Build]:
    """The builds of the manifest ``path`` (default: :data:`DEFAULT_MANIFEST`).

    :raises FetchError: the file cannot be read, is not TOML, or has a bad field.
    """
    return _load(path, parse_manifest)


def load_notes(path: Path | None = None) -> list[BuildNote]:
    """The notes of the manifest ``path``, as :func:`load_manifest` reads its builds."""
    return _load(path, parse_notes)


def _load[T](path: Path | None, parse: Callable[[Mapping[str, object]], T]) -> T:
    path = DEFAULT_MANIFEST if path is None else Path(path)
    try:
        with path.open("rb") as f:
            data = tomllib.load(f)
    except OSError as e:
        raise FetchError(f"cannot read the manifest {path}: {e.strerror or e}") from e
    except tomllib.TOMLDecodeError as e:
        raise FetchError(f"the manifest {path} is not valid TOML: {e}") from e
    try:
        return parse(data)
    except FetchError as e:
        raise FetchError(f"{path}: {e}") from e


#: ``progress(done_bytes)``, called from the worker thread.
_Progress = Callable[[int], None]


def download(
    url: str,
    dest: Path,
    *,
    size: int,
    cancel: CancelToken,
    progress: _Progress | None = None,
    attempts: int = ATTEMPTS,
    timeout: float = SOCKET_TIMEOUT,
    hosts: frozenset[str] | None = None,
) -> None:
    """Download ``url`` to ``dest`` (worker thread). Errors in the middle of the transfer and
    HTTP 429 / 5xx are retried with back-off, a refused or timed-out connection once, and no
    name resolution, an unreachable network and a TLS failure never. A response longer than
    ``size`` stops at once (a wrong or hostile server cannot fill the disk) and is not retried.
    A server that cannot be reached at all is a :class:`FetchError` with the code
    :data:`FETCH_OFFLINE`. With ``hosts``, no request goes to another host or without HTTPS,
    not even after a redirect: that is a :class:`FetchError` with the code
    :data:`HOST_REFUSED`."""
    try:
        _get(
            url,
            lambda: dest.open("wb"),
            limit=size,
            limit_text=f"expected size of {size} bytes",
            cancel=cancel,
            progress=progress,
            attempts=attempts,
            timeout=timeout,
            hosts=hosts,
        )
    except BaseException:
        dest.unlink(missing_ok=True)
        raise


def download_bytes(
    url: str,
    *,
    limit: int,
    cancel: CancelToken,
    hosts: frozenset[str],
    headers: Mapping[str, str] | None = None,
    attempts: int = ATTEMPTS,
) -> bytes:
    """The answer of ``url``, of at most ``limit`` bytes, with the rules of :func:`download`."""
    buffer = io.BytesIO()

    def sink() -> AbstractContextManager[BinaryIO]:
        buffer.seek(0)
        buffer.truncate()
        return contextlib.nullcontext(buffer)

    _get(
        url,
        sink,
        limit=limit,
        limit_text=f"limit of {limit} bytes",
        cancel=cancel,
        attempts=attempts,
        hosts=hosts,
        headers=headers,
    )
    return buffer.getvalue()


def _get(
    url: str,
    sink: Callable[[], AbstractContextManager[BinaryIO]],
    *,
    limit: int,
    limit_text: str,
    cancel: CancelToken,
    progress: _Progress | None = None,
    attempts: int = ATTEMPTS,
    timeout: float = SOCKET_TIMEOUT,
    hosts: frozenset[str] | None = None,
    headers: Mapping[str, str] | None = None,
) -> None:
    """:func:`download` into ``sink()``, which gives an empty file for each attempt."""
    for attempt in range(1, attempts + 1):
        error: Exception
        connected = False
        try:
            request = urllib.request.Request(
                url, headers={"User-Agent": USER_AGENT, **(headers or {})}
            )
            with _open(request, timeout, hosts) as response:
                connected = True
                with sink() as f:
                    written = 0
                    # read1 returns what has arrived, so a slow server does not keep a cancel
                    # waiting for a whole block.
                    while chunk := response.read1(CHUNK):
                        check_cancel(cancel)
                        written += len(chunk)
                        if written > limit:
                            raise FetchError(f"{url}: the download is larger than the {limit_text}")
                        f.write(chunk)
                        if progress is not None:
                            progress(written)
                    check_cancel(cancel)
            return
        except FetchError, Stopped:
            raise
        except urllib.error.HTTPError as e:
            e.close()  # an HTTPError holds the response body open
            if hosts is not None and 300 <= e.code < 400:
                # urllib follows no redirect to a file or in a loop.
                raise FetchError(
                    f"{url} redirects to an address that is refused", code=HOST_REFUSED
                ) from None
            limit_attempts = attempts if e.code == 429 or e.code >= 500 else 1
            error = e
        except ValueError as e:  # a URL that urllib cannot open
            limit_attempts = 1
            error = e
        except (OSError, http.client.HTTPException) as e:  # URLError is an OSError
            limit_attempts = attempts if connected else _connect_attempts(e, attempts)
            error = e
        if attempt >= limit_attempts:
            why = _offline_reason(error)
            if why is not None:
                host = urllib.parse.urlsplit(url).hostname or url
                raise FetchError(
                    f"cannot reach the download server {host} ({why}; {attempt} attempt(s))",
                    code=FETCH_OFFLINE,
                )
            message = f"the download failed after {attempt} attempt(s): {url}: {error}"
            if isinstance(error, urllib.error.HTTPError):
                raise HttpStatusError(message, status=error.code, headers=dict(error.headers))
            raise FetchError(message)
        _sleep(2.0**attempt, cancel)


def _open(
    request: urllib.request.Request, timeout: float, hosts: frozenset[str] | None
) -> http.client.HTTPResponse:
    if hosts is None:
        response: http.client.HTTPResponse = urllib.request.urlopen(request, timeout=timeout)
    else:
        opener = urllib.request.build_opener(_HostGuard(hosts))
        response = opener.open(request, timeout=timeout)
    return response


class _HostGuard(urllib.request.BaseHandler):
    """Refuses a request to a host that is not in ``hosts`` before it is sent. urllib runs it
    for each request, also for the one that follows a redirect."""

    def __init__(self, hosts: frozenset[str]) -> None:
        self.hosts = hosts

    def http_request(self, request: urllib.request.Request) -> urllib.request.Request:
        url = request.full_url
        if not _is_allowed(url, self.hosts):
            target = urllib.parse.urlsplit(url)
            raise FetchError(
                f"the download was refused: {shown(f'{target.scheme}://{target.netloc}')} is not "
                "an HTTPS address of GitHub",
                code=HOST_REFUSED,
            )
        return request

    https_request = ftp_request = file_request = data_request = http_request


def _is_allowed(url: str, hosts: frozenset[str]) -> bool:
    parts = urllib.parse.urlsplit(url)
    if parts.hostname not in hosts:
        return False
    if parts.scheme == "http":  # tests with a local server
        return parts.hostname in LOOPBACK_HOSTS
    return parts.scheme == "https" and parts.netloc.lower() == parts.hostname


def _connect_attempts(error: BaseException, attempts: int) -> int:
    """The attempts of a download whose connection failed with ``error``: another try cannot
    help without name resolution, without a route or with a failed TLS handshake."""
    reason = error.reason if isinstance(error, urllib.error.URLError) else error
    if isinstance(reason, (ssl.SSLError, socket.gaierror)) or (
        isinstance(reason, OSError) and reason.errno in _OFFLINE_ERRNOS
    ):
        return 1
    if isinstance(reason, (ConnectionRefusedError, TimeoutError)):
        return min(attempts, CONNECT_ATTEMPTS)
    return attempts


def _offline_reason(error: BaseException) -> str | None:
    """The reason text when ``error`` says that the server cannot be reached (no network or
    name resolution, a refused or timed-out connection); ``None`` for any other error."""
    if isinstance(error, urllib.error.HTTPError):
        return None
    reason = error.reason if isinstance(error, urllib.error.URLError) else error
    if not isinstance(reason, OSError):
        return None
    if isinstance(reason, (socket.gaierror, ConnectionRefusedError, TimeoutError)) or (
        reason.errno in _OFFLINE_ERRNOS
    ):
        return reason.strerror or str(reason) or type(reason).__name__
    return None


def _sleep(seconds: float, cancel: CancelToken) -> None:
    """A sleep in the worker thread that ends early (``Stopped``) at a cancel."""
    deadline = time.monotonic() + seconds
    while (left := deadline - time.monotonic()) > 0:
        check_cancel(cancel)
        time.sleep(min(left, 0.05))
    check_cancel(cancel)


def verify_file(path: Path, sha256: str, size: int, cancel: CancelToken | None = None) -> None:
    """:raises FetchError: unless ``path`` has exactly the pinned size and SHA-256."""
    actual_size = path.stat().st_size
    if actual_size != size:
        raise _Mismatch(path, f"the size is {actual_size} bytes, expected {size}")
    actual = sha256_file(path, cancel)
    if actual != sha256:
        raise _Mismatch(path, f"the SHA-256 is {actual}, expected {sha256}")


def archive_size(path: Path) -> int:
    """The size of the archive file ``path``. :raises FetchError: it does not exist, is not a
    file or cannot be read."""
    try:
        info = path.stat()
    except FileNotFoundError:
        raise FetchError(f"{path}: the file does not exist") from None
    except OSError as e:
        raise FetchError(f"{path}: cannot read it: {e.strerror or e}") from None
    if not stat.S_ISREG(info.st_mode):
        raise FetchError(f"{path} is not a file")
    return info.st_size


def _copy_hashed(
    source: Path, dest: Path, *, size: int, cancel: CancelToken, progress: _Progress | None = None
) -> str:
    """Copy ``source`` to ``dest`` (worker thread); the SHA-256 of what was copied, so a file that
    changes meanwhile cannot slip through. :raises FetchError: that is not ``size`` bytes."""
    digest = hashlib.sha256()
    written = 0
    try:
        with source.open("rb") as src, dest.open("wb") as dst:
            while chunk := src.read(CHUNK):
                check_cancel(cancel)
                written += len(chunk)
                if written > size:
                    raise _Mismatch(source, f"the file is larger than {size} bytes")
                digest.update(chunk)
                dst.write(chunk)
                if progress is not None:
                    progress(written)
        if written != size:
            raise _Mismatch(source, f"the size is {written} bytes, expected {size}")
    except BaseException:
        dest.unlink(missing_ok=True)
        raise
    return digest.hexdigest()


def copy_checked(
    source: Path,
    dest: Path,
    *,
    sha256: str,
    size: int,
    cancel: CancelToken,
    progress: _Progress | None = None,
) -> None:
    """Copy ``source`` to ``dest`` (worker thread); what was copied must have exactly the pinned
    size and SHA-256. :raises FetchError:"""
    actual = _copy_hashed(source, dest, size=size, cancel=cancel, progress=progress)
    if actual != sha256:
        dest.unlink(missing_ok=True)
        raise _Mismatch(source, f"the SHA-256 is {actual}, expected {sha256}")


def _start_line(build: Build, pbuild: PlatformBuild, source: Path | None, install_dir: Path) -> str:
    links = _source_links(build)
    code = f"; source: {links[0]}" if links else ""
    origin = f"from the file {source}" if source else f"from {pbuild.url}"
    return (
        f"FFmpeg build {build.name!r} ({build.version}, {pbuild.platform}, "
        f"{_mebibytes(pbuild.size)}): installing {origin} into {install_dir}. "
        f"Licence {build.license}{code}"
    )


def transfer_progress(
    what: str, size: int, message: str, report: Callable[[float | None, str], None]
) -> _Progress:
    """A callback for the bytes that have arrived, of ``size``: it reports the task's progress
    with ``message`` and logs ``what`` at every :data:`LOG_PROGRESS_STEP` percent."""
    last = logged = 0
    report(0.0, message)

    def progress(done: int) -> None:
        nonlocal last, logged
        part = min(done / size, 1.0)
        percent = DOWNLOADED_PERCENT * part
        if int(percent) != last:
            last = int(percent)
            report(percent, message)
        step = int(100 * part)
        step -= step % LOG_PROGRESS_STEP
        if step > logged:
            logged = step
            log.info("%s %d %% (%s of %s)", what, step, _mebibytes(done), _mebibytes(size))

    return progress


def _transfer(
    build: Build,
    pbuild: PlatformBuild,
    source: Path | None,
    work: Path,
    report: Callable[[float | None, str], None],
    cancel: CancelToken,
) -> Path:
    """Worker thread: the archive in ``work``, downloaded or copied from the file ``source``,
    and checked."""
    if source is None:
        archive = work / (pbuild.file_name or f"ffmpeg.{pbuild.format}")
        message = f"Downloading {archive.name}"
    else:
        (work / "archive").mkdir()
        archive = work / "archive" / source.name
        message = f"Checking {source.name}"
    progress = transfer_progress(
        f"FFmpeg build {build.name!r}: {'downloaded' if source is None else 'copied'}",
        pbuild.size,
        message,
        report,
    )
    if source is None:
        download(pbuild.url, archive, size=pbuild.size, cancel=cancel, progress=progress)
        report(DOWNLOADED_PERCENT, "Checking the size and SHA-256")
        verify_file(archive, pbuild.sha256, pbuild.size, cancel)
        return archive
    try:
        copy_checked(
            source,
            archive,
            sha256=pbuild.sha256,
            size=pbuild.size,
            cancel=cancel,
            progress=progress,
        )
    except _Mismatch as e:
        raise _not_the_archive(source, build, pbuild, e.why) from None
    return archive


def _mebibytes(size: int) -> str:
    return f"{size / 2**20:.1f} MiB"


def _describe(build: str | None, platform: str | None, source: Path | None) -> str:
    """The fetch in the log lines: ``FFmpeg download of build 'default'``."""
    if source is not None:
        return f"FFmpeg install from the file {source}"
    return f"FFmpeg download of build {build!r}" + (f" for {platform}" if platform else "")


def choose_build(
    builds: Mapping[str, Build], name: str | None, target: str, source: Path | None
) -> Build:
    """The build ``name``; for an archive file without a name, the offered build whose archive
    for ``target`` has the file's name. :raises FetchError:"""
    if name is not None or source is None:
        name = "default" if name is None else name
        chosen = builds.get(name)
        if chosen is None:
            raise FetchError(
                f"the manifest has no build {name!r} (it has {', '.join(sorted(builds))})"
            )
        return chosen
    offered = [b for b in builds.values() if b.offered and target in b.platforms]
    matches = [b for b in offered if b.platforms[target].file_name == source.name]
    if not matches:
        names = ", ".join(sorted({b.platforms[target].file_name for b in offered}))
        raise FetchError(
            f"{source.name} is not the file name of an offered build's archive for {target} "
            f"({names}): name the build it is"
        )
    if len({b.platforms[target].sha256 for b in matches}) > 1:
        names = ", ".join(b.name for b in matches)
        raise FetchError(f"{source.name} is the archive of several builds ({names}): name one")
    return matches[0]


def pin_source(build: Build, pbuild: PlatformBuild, archive: Path) -> ArchiveSource:
    """What the manifest knows of the archive file ``archive`` of ``pbuild``."""
    return ArchiveSource(
        archive=archive,
        sha256=pbuild.sha256,
        format=pbuild.format,
        root=pbuild.root,
        ffmpeg=pbuild.ffmpeg,
        ffprobe=pbuild.ffprobe,
        build_id=build.version,
        version=build.version,
        trust="pinned",
        name=build.name,
        url=pbuild.url,
    )


async def _install_pin(
    ctx: TaskContext,
    store: BuildStore,
    *,
    build: str | None,
    platform: str | None,
    manifest: Path | None,
    source: Path | None,
    use: bool,
) -> ToolFetchResult:
    cancel = ctx.cancel
    ctx.progress(None, "Reading the manifest")
    builds = await asyncio.to_thread(load_manifest, manifest)
    host = host_platform()
    target = platform or host
    if target is None:
        raise FetchError(
            f"no FFmpeg build is pinned for this computer ({sys.platform}, "
            f"{platform_module.machine()}); the manifest has {', '.join(PLATFORMS)}"
        )
    size = None if source is None else await asyncio.to_thread(archive_size, source)
    chosen = choose_build(builds, build, target, source)
    pbuild = chosen.platforms.get(target)
    if pbuild is None:
        raise FetchError(f"the build {chosen.name!r} has no archive for {target}")
    native = target == host
    if native:
        install_dir = build_dir(store.data_dir, chosen.version)
    else:
        install_dir = foreign_dir(store.data_dir, target)
    if store.libva is not None and native:
        await asyncio.to_thread(libva_layout, store.libva)  # broken: fails before the download
    log.info("%s", _start_line(chosen, pbuild, source, install_dir))
    if source is not None and size != pbuild.size:
        # Refused before anything is copied or extracted.
        why = f"the size is {size} bytes, expected {pbuild.size}"
        raise _not_the_archive(source, chosen, pbuild, why)

    async def check_file() -> None:
        assert source is not None
        ctx.progress(None, f"Checking the SHA-256 of {source.name}")
        try:
            await in_thread(cancel, verify_file, source, pbuild.sha256, pbuild.size, cancel)
        except _Mismatch as e:
            raise _not_the_archive(source, chosen, pbuild, e.why) from None

    known = pin_source(chosen, pbuild, source or Path(pbuild.file_name))
    done = await use_installed(
        ctx,
        store,
        known,
        platform=target,
        native=native,
        use=use,
        check=None if source is None else check_file,
    )
    if done is not None:
        return done
    async with work_folder(store, cancel) as work:
        report = thread_progress(ctx)
        archive = await in_thread(cancel, _transfer, chosen, pbuild, source, work, report, cancel)
        return await install_archive(
            ctx,
            store,
            replace(known, archive=archive),
            work,
            platform=target,
            native=native,
            use=use,
        )


def start_fetch(
    tasks: TaskManager,
    store: BuildStore,
    *,
    build: str = "default",
    platform: str | None = None,
    manifest: Path | None = None,
    use: bool = True,
) -> TaskInfo:
    """Task ``tools_fetch``: the build ``build`` of ``manifest`` (default: the pinned manifest
    shipped with Reframe) for ``platform`` (``None``: this one), downloaded with progress,
    verified, installed into a folder of its own in ``store``; with ``use`` it becomes the build
    in use. Result: :class:`~reframe.models.ToolFetchResult`. A download or checksum failure ends
    the task ``failed`` with the reason (``error_code`` :data:`FETCH_OFFLINE` when the server
    cannot be reached)."""

    async def fn(ctx: TaskContext) -> ToolFetchResult:
        steps = _install_pin(
            ctx, store, build=build, platform=platform, manifest=manifest, source=None, use=use
        )
        what = _describe(build, platform, None)
        return await run_install(what, ctx, steps, hints={FETCH_OFFLINE: OFFLINE_ALTERNATIVES})

    label = f"FFmpeg build {build!r}" + (f" for {platform}" if platform else "")
    return tasks.start("tools_fetch", fn, message=f"Fetching the {label}")


def _known_source(found: KnownArchive, platform: str, sha256: str, archive: Path) -> ArchiveSource:
    """What is known of the archive file ``archive``, which is ``found``."""
    from reframe.tools.releases import release_source  # that module imports this one

    build = found.source
    if isinstance(build, Build):
        return pin_source(build, build.platforms[platform], archive)
    return release_source(build.id, build.archive_url, sha256, archive)


def _archive_kind(source: Path) -> tuple[int, str]:
    """Worker thread: the size and format of the archive file ``source``. :raises FetchError:"""
    size = archive_size(source)
    fmt = archive_format(source)
    if size > MAX_UNPACKED:
        raise FetchError(
            f"{source.name} is larger than {MAX_UNPACKED >> 30} GiB", code=ARCHIVE_TOO_LARGE
        )
    return size, fmt


async def _install_file(
    ctx: TaskContext,
    store: BuildStore,
    source: Path,
    *,
    known: Callable[[str], KnownArchive | None],
    use: bool,
    allow_unknown: bool,
    sha256: str | None,
) -> ToolFetchResult:
    cancel = ctx.cancel
    host = host_platform()
    if host is None:
        raise FetchError(
            f"an FFmpeg archive can be installed on {', '.join(PLATFORMS)}, not on this computer "
            f"({sys.platform}, {platform_module.machine()}): unpack it, then {_SET_THE_PATH}"
        )
    message = f"Checking {source.name}"
    ctx.progress(None, message)
    size, fmt = await asyncio.to_thread(_archive_kind, source)
    log.info("FFmpeg archive file %s (%s): checking it", source, _mebibytes(size))
    # Before the work folder, which removes what old installs left behind.
    await asyncio.to_thread(restore_interrupted, store.data_dir, host)
    async with work_folder(store, cancel) as work:
        report = thread_progress(ctx)
        # Everything from here on reads this copy, whatever happens to the file.
        archive = work / "archive" / source.name

        def copy() -> str:
            archive.parent.mkdir()
            return _copy_hashed(
                source,
                archive,
                size=size,
                cancel=cancel,
                progress=transfer_progress(f"{source.name}: copied", size, message, report),
            )

        try:
            digest = await in_thread(cancel, copy)
        except _Mismatch:
            raise FetchError(
                f"{source.name} changed while it was read", code=ARCHIVE_INVALID
            ) from None
        unknown = UnknownArchive(file_name=source.name, size=size, sha256=digest)
        if sha256 is not None and digest != sha256.strip().lower():
            raise _unknown_archive(
                unknown, f"{source.name} is not the file that was allowed: its SHA-256 is {digest}"
            )
        found = await in_thread(cancel, known, digest)
        if found is not None:
            build = _known_source(found, host, digest, archive)
        else:
            report(DOWNLOADED_PERCENT, f"Looking for ffmpeg and ffprobe in {source.name}")
            programs = await in_thread(cancel, find_programs, archive, fmt, host, cancel)
            if not allow_unknown:
                raise _unknown_archive(
                    unknown,
                    f"Reframe does not know {source.name} ({_mebibytes(size)}, SHA-256 {digest}), "
                    "so it cannot tell who made it. Install it only if you trust its source.",
                )
            build = ArchiveSource(
                archive=archive,
                sha256=digest,
                format=fmt,
                root=programs.root,
                ffmpeg=programs.ffmpeg,
                ffprobe=programs.ffprobe,
                build_id=file_build_id(digest),
                version=None,
                trust="unknown",
            )
        log.info("%s is %s (%s)", source.name, build.title, build.trust)
        done = await use_installed(ctx, store, build, platform=host, native=True, use=use)
        if done is None:
            return await install_archive(
                ctx, store, build, work, platform=host, native=True, use=use
            )
        if not done.version:  # the archive does not tell it, the installed build does
            marker = await asyncio.to_thread(read_marker, done.install_dir) or {}
            done = done.model_copy(update={"version": str(marker.get("version") or done.id)})
        return done


def _unknown_archive(archive: UnknownArchive, message: str) -> TaskFailed:
    """The question to the user as the end of the task. No error for the log."""
    return TaskFailed(message, code=ARCHIVE_UNKNOWN, data=archive.model_dump(mode="json"))


def start_install_file(
    tasks: TaskManager,
    store: BuildStore,
    *,
    archive: Path,
    known: Callable[[str], KnownArchive | None],
    build: str | None = None,
    manifest: Path | None = None,
    use: bool = True,
    allow_unknown: bool = False,
    sha256: str | None = None,
) -> TaskInfo:
    """Task ``tools_fetch`` for an archive file of a build for this computer, installed as
    :func:`start_fetch` installs a download. ``known`` tells the build that has a SHA-256
    (blocking). Any other archive ends the task with ``error_code`` :data:`ARCHIVE_UNKNOWN` and
    an :class:`~reframe.models.UnknownArchive` as ``error_data``, before a program of it runs,
    unless ``allow_unknown``; an archive that cannot be installed is refused before that question.
    ``sha256``: only the file with this SHA-256. ``build``: only the archive that ``manifest``
    has for this build."""
    source = Path(archive)

    async def fn(ctx: TaskContext) -> ToolFetchResult:
        if build is None:
            steps = _install_file(
                ctx,
                store,
                source,
                known=known,
                use=use,
                allow_unknown=allow_unknown,
                sha256=sha256,
            )
        else:
            steps = _install_pin(
                ctx, store, build=build, platform=None, manifest=manifest, source=source, use=use
            )
        return await run_install(
            _describe(build, None, source), ctx, steps, hints=ARCHIVE_ALTERNATIVES
        )

    return tasks.start("tools_fetch", fn, message=f"Installing the FFmpeg archive {source.name}")


def known_archive(sha256: str, builds: Mapping[str, Build]) -> KnownArchive | None:
    """The pin for this computer whose archive has this SHA-256; an offered one first."""
    pin = _known_pin(sha256, builds)
    return None if pin is None else KnownArchive(pin, "pinned")


def _known_pin(sha256: str, builds: Mapping[str, Build]) -> Build | None:
    host = host_platform()
    if host is None:
        return None
    pins = sorted(builds.values(), key=lambda build: not build.offered)
    for build in pins:
        pbuild = build.platforms.get(host)
        if pbuild is not None and pbuild.sha256 == sha256:
            return build
    return None


def describe_build(
    build: InstalledBuild,
    pins: Mapping[str, Build],
    *,
    in_use: bool = False,
    selected: bool = False,
    used_by_jobs: Sequence[str] = (),
) -> InstalledToolBuild:
    """``build`` for a client. Reads the build's folder: call it from a worker thread."""
    name, trust = build.name or None, build.trust
    pin = _known_pin(build.sha256, pins) if build.sha256 else None
    if pin is not None:  # maybe under another name than when it was installed
        name, trust = pin.name, "pinned"
    pinned = None if name is None else pins.get(name)
    release = build.release
    return InstalledToolBuild(
        id=build.id,
        name=name,
        label=pinned.label or None if pinned is not None else None,
        version=build.version,
        release_series=None if release is None else f"{release[0]}.{release[1]}",
        trust=trust,
        outdated=pinned is not None and pinned.version != build.version,
        size=build.size(),
        path=build.path,
        in_use=in_use,
        selected=selected,
        used_by_jobs=list(used_by_jobs),
        problem=build.problem(),
    )


def build_offers(
    pins: Mapping[str, Build], notes: Sequence[BuildNote] = (), *, platform: str | None = None
) -> list[ToolBuildOffer]:
    """The builds of ``pins`` that the user may choose, for ``platform`` (default: this one)."""
    host = host_platform() if platform is None else platform

    def offer(build: Build) -> ToolBuildOffer:
        archive = build.platforms.get(host) if host is not None else None
        return ToolBuildOffer(
            name=build.name,
            label=build.label,
            summary=build.summary,
            version=build.version,
            release_version=build.release_version,
            license=build.license,
            source_links=_source_links(build),
            size=None if archive is None else archive.size,
            archive_url=None if archive is None else archive.url,
            sha256=None if archive is None else archive.sha256,
            date=_build_date(build.version),
            notes=[]
            if archive is None
            else notes_for(notes, build.version, build.branch, archive.platform),
        )

    return [offer(build) for build in pins.values() if build.offered]


def _build_date(version: str) -> dt.date | None:
    """The date at the end of a build's version."""
    if not is_build_id(version):
        return None
    try:
        return dt.date.fromisoformat(version[-8:])
    except ValueError:
        return None


def _source_links(build: Build) -> list[str]:
    links = []
    if build.source_repository:
        links.append(f"{build.source_repository.rstrip('/')}/commit/{build.source_commit}")
    if build.build_scripts_repository and build.build_scripts_commit:
        scripts = build.build_scripts_repository.rstrip("/")
        links.append(f"{scripts}/tree/{build.build_scripts_commit}")
    return links
