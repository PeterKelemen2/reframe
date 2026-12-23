"""``reframe tools fetch``: download a pinned FFmpeg build of the manifest (or take its archive
file), check its size and SHA-256, and install it as the bundled build in
``<data dir>/tools/ffmpeg``, where tool discovery finds it.

The work runs as the task ``tools_fetch`` (see :func:`start_fetch`, :func:`start_install_file`)
and logs its start, progress and result on this module's logger. Nothing is extracted before
the size and SHA-256 match. A failure leaves nothing half-installed, and an installed build stays
as it was. A folder with files but no marker at the install path is never replaced.

The marker ``.fetch-tools.json`` has the format of ``scripts/fetch-tools.py``, so each recognises
the other's install. The manifest is validated as ``scripts/fetch-tools.py`` validates it, except
that a URL may also be a ``file:`` URL or an ``http:`` URL on the loopback address (tests).

A build for another platform goes to ``<data dir>/tools/ffmpeg-<platform>``: tool discovery never
looks there, so it cannot replace the build this computer uses.
"""

from __future__ import annotations

import asyncio
import contextlib
import errno
import hashlib
import http.client
import json
import logging
import platform as platform_module
import posixpath
import re
import shutil
import socket
import ssl
import stat
import sys
import tempfile
import time
import tomllib
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from pathlib import Path

from reframe import __version__
from reframe.mediatask import TaskFailed
from reframe.models.tasks import TaskInfo
from reframe.models.tools import (
    InstalledToolBuild,
    ToolBuildOffer,
    ToolBuilds,
    ToolFetchResult,
    ToolSet,
)
from reframe.tasks import TaskContext, TaskManager
from reframe.tools.archive import (
    CHUNK,
    DRIVE_RE,
    FetchError,
    Stopped,
    check_cancel,
    safe_extract,
    sha256_file,
)
from reframe.tools.builds import (
    MARKER_NAME,
    PLATFORMS,
    check_replaceable,
    host_platform,
    install_dir_for,
    installed_build,
    remove_stale_work,
    restore_previous_build,
    tree_digest,
)
from reframe.tools.install import (
    add_libva,
    check_version,
    in_thread,
    is_installed,
    libva_layout,
    swap_into_place,
    to_the_end,
)
from reframe.tools.runner import CancelToken
from reframe.tools.versions import MIN_FFMPEG

__all__ = [
    "DEFAULT_MANIFEST",
    "FETCH_OFFLINE",
    "Build",
    "FetchError",
    "PlatformBuild",
    "choose_build",
    "download",
    "host_platform",
    "load_manifest",
    "offered_builds",
    "parse_manifest",
    "safe_extract",
    "start_fetch",
    "start_install_file",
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
#: What to do instead, appended to the message of :data:`FETCH_OFFLINE`.
OFFLINE_ALTERNATIVES = (
    "Without a connection, install the build from its archive file (downloaded on another "
    "computer), or use an FFmpeg that is already on this computer (its path in Settings > "
    "Tools, or REFRAME_FFMPEG and REFRAME_FFPROBE)."
)
#: Transfer progress is logged at every this many percent.
LOG_PROGRESS_STEP = 10

#: Progress ranges of the steps (percent of the task).
_DOWNLOAD = (0.0, 85.0)
_EXTRACT = 90.0
_CHECK = 97.0

_SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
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


def load_manifest(path: Path | None = None) -> dict[str, Build]:
    """The builds of the manifest ``path`` (default: :data:`DEFAULT_MANIFEST`).

    :raises FetchError: the file cannot be read, is not TOML, or has a bad field.
    """
    path = DEFAULT_MANIFEST if path is None else Path(path)
    try:
        with path.open("rb") as f:
            data = tomllib.load(f)
    except OSError as e:
        raise FetchError(f"cannot read the manifest {path}: {e.strerror or e}") from e
    except tomllib.TOMLDecodeError as e:
        raise FetchError(f"the manifest {path} is not valid TOML: {e}") from e
    try:
        return parse_manifest(data)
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
) -> None:
    """Download ``url`` to ``dest`` (worker thread). Errors in the middle of the transfer and
    HTTP 429 / 5xx are retried with back-off, a refused or timed-out connection once, and no
    name resolution, an unreachable network and a TLS failure never. A response longer than
    ``size`` stops at once (a wrong or hostile server cannot fill the disk) and is not retried.
    A server that cannot be reached at all is a :class:`FetchError` with the code
    :data:`FETCH_OFFLINE`."""
    for attempt in range(1, attempts + 1):
        error: Exception
        connected = False
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=timeout) as response:
                connected = True
                with dest.open("wb") as f:
                    written = 0
                    # read1 returns what has arrived, so a slow server does not keep a cancel
                    # waiting for a whole block.
                    while chunk := response.read1(CHUNK):
                        check_cancel(cancel)
                        written += len(chunk)
                        if written > size:
                            raise FetchError(
                                f"{url}: the download is larger than the pinned size of "
                                f"{size} bytes"
                            )
                        f.write(chunk)
                        if progress is not None:
                            progress(written)
                    check_cancel(cancel)
            return
        except FetchError, Stopped:
            dest.unlink(missing_ok=True)
            raise
        except urllib.error.HTTPError as e:
            limit = attempts if e.code == 429 or e.code >= 500 else 1
            error = e
            e.close()  # an HTTPError holds the response body open
        except ValueError as e:  # a URL that urllib cannot open
            limit = 1
            error = e
        except (OSError, http.client.HTTPException) as e:  # URLError is an OSError
            limit = attempts if connected else _connect_attempts(e, attempts)
            error = e
        dest.unlink(missing_ok=True)
        if attempt >= limit:
            why = _offline_reason(error)
            if why is not None:
                host = urllib.parse.urlsplit(url).hostname or url
                raise FetchError(
                    f"cannot reach the download server {host} ({why}; {attempt} attempt(s))",
                    code=FETCH_OFFLINE,
                )
            raise FetchError(f"the download failed after {attempt} attempt(s): {url}: {error}")
        _sleep(2.0**attempt, cancel)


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
    size and SHA-256 (a file that changes meanwhile cannot slip through). :raises FetchError:"""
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
        actual = digest.hexdigest()
        if actual != sha256:
            raise _Mismatch(source, f"the SHA-256 is {actual}, expected {sha256}")
    except BaseException:
        dest.unlink(missing_ok=True)
        raise


def _write_marker(folder: Path, build: Build, pbuild: PlatformBuild, cancel: CancelToken) -> None:
    marker = {
        "build": build.name,
        "version": build.version,
        "platform": pbuild.platform,
        "url": pbuild.url,
        "sha256": pbuild.sha256,
        "layout": "bundled",
        "files": tree_digest(folder, cancel),
    }
    (folder / MARKER_NAME).write_text(json.dumps(marker, indent=1), encoding="utf-8")


@dataclass(slots=True)
class _Job:
    """One fetch: what to install, where, and how to report."""

    build: Build
    pbuild: PlatformBuild
    install_dir: Path
    native: bool
    ctx: TaskContext
    loop: asyncio.AbstractEventLoop
    source: Path | None = None
    """The archive file to install instead of the download."""
    libva: Path | None = None
    """The packaged libva folder whose libraries go into the build's ``lib/``."""
    #: The new build is in place (set by the worker thread right after the swap).
    swapped: bool = False
    #: The last transfer percentage logged.
    logged: int = 0

    def report(self, percent: float | None, message: str) -> None:
        """Progress from the worker thread (thread-safe)."""
        with contextlib.suppress(RuntimeError):  # the loop is closed: nobody listens
            self.loop.call_soon_threadsafe(self.ctx.progress, percent, message)

    def start_line(self) -> str:
        build, pbuild = self.build, self.pbuild
        links = _source_links(build)
        source = f"; source: {links[0]}" if links else ""
        origin = f"from the file {self.source}" if self.source else f"from {pbuild.url}"
        return (
            f"FFmpeg build {build.name!r} ({build.version}, {pbuild.platform}, "
            f"{_mebibytes(pbuild.size)}): installing {origin} into {self.install_dir}. "
            f"Licence {build.license}{source}"
        )

    def _log_transfer(self, done: int) -> None:
        percent = int(100 * min(done / self.pbuild.size, 1.0))
        step = percent - percent % LOG_PROGRESS_STEP
        if step > self.logged:
            self.logged = step
            what = "downloaded" if self.source is None else "copied"
            log.info(
                "FFmpeg build %r: %s %d %% (%s of %s)",
                self.build.name,
                what,
                step,
                _mebibytes(done),
                _mebibytes(self.pbuild.size),
            )

    def prepare(self, work: Path) -> Path:
        """Worker thread: the archive (downloaded, or copied from the file) checked in ``work``,
        then extracted, with the packaged libva added. The extracted root folder."""
        pbuild, cancel = self.pbuild, self.ctx.cancel
        if self.source is None:
            archive = work / (pbuild.file_name or f"ffmpeg.{pbuild.format}")
            message = f"Downloading {archive.name}"
        else:
            (work / "archive").mkdir()
            archive = work / "archive" / self.source.name
            message = f"Checking {self.source.name}"
        self.report(0.0, message)
        start, end = _DOWNLOAD
        last = [-1]

        def progress(done: int) -> None:
            percent = start + (end - start) * min(done / pbuild.size, 1.0)
            if int(percent) != last[0]:
                last[0] = int(percent)
                self.report(percent, message)
            self._log_transfer(done)

        if self.source is None:
            download(pbuild.url, archive, size=pbuild.size, cancel=cancel, progress=progress)
            self.report(end, "Checking the size and SHA-256")
            verify_file(archive, pbuild.sha256, pbuild.size, cancel)
        else:
            try:
                copy_checked(
                    self.source,
                    archive,
                    sha256=pbuild.sha256,
                    size=pbuild.size,
                    cancel=cancel,
                    progress=progress,
                )
            except _Mismatch as e:
                raise _not_the_archive(self.source, self.build, pbuild, e.why) from None
        self.report(_EXTRACT, f"Extracting {archive.name}")
        staging = work / "extract"
        staging.mkdir()
        safe_extract(archive, pbuild.format, pbuild.root, staging, cancel)
        archive.unlink()
        root = staging / pbuild.root
        for tool in (pbuild.ffmpeg, pbuild.ffprobe):
            if not (root / tool).is_file():
                raise FetchError(f"{tool} is not in the archive under {pbuild.root}/")
        if self.libva is not None:
            add_libva(root, self.libva)
            log.info(
                "FFmpeg build %r: added the packaged libva from %s", self.build.name, self.libva
            )
        return root

    def install(self, root: Path, work: Path) -> None:
        """Worker thread: the marker, then the swap."""
        self.report(_CHECK + 1, f"Installing into {self.install_dir}")
        _write_marker(root, self.build, self.pbuild, self.ctx.cancel)
        check_cancel(self.ctx.cancel)
        swap_into_place(root, self.install_dir, work / "previous")
        self.swapped = True


def _mebibytes(size: int) -> str:
    return f"{size / 2**20:.1f} MiB"


def _describe(build: str | None, platform: str | None, source: Path | None) -> str:
    """The fetch in the log lines: ``FFmpeg download of build 'default'``."""
    if source is not None:
        return f"FFmpeg install from the file {source}"
    return f"FFmpeg download of build {build!r}" + (f" for {platform}" if platform else "")


async def _fetch(
    ctx: TaskContext,
    *,
    data_dir: Path,
    rescan: Callable[[], Awaitable[ToolSet]],
    build: str | None,
    platform: str | None,
    manifest: Path | None,
    source: Path | None = None,
    libva: Path | None = None,
) -> ToolFetchResult:
    what = _describe(build, platform, source)
    try:
        return await _fetch_steps(
            ctx,
            data_dir=data_dir,
            rescan=rescan,
            build=build,
            platform=platform,
            manifest=manifest,
            source=source,
            libva=libva,
        )
    except FetchError as e:
        message = str(e)
        if e.code == FETCH_OFFLINE:
            message = f"{message}. {OFFLINE_ALTERNATIVES}"
        log.error("%s failed: %s", what, message)
        raise TaskFailed(message, code=e.code) from None
    except OSError as e:  # the data folder cannot be written, the disk is full, …
        where = f" ({e.filename})" if e.filename else ""
        message = f"{e.strerror or e}{where}"
        log.error("%s failed: %s", what, message)
        raise TaskFailed(message) from None
    except asyncio.CancelledError:
        if not ctx.cancelled:
            raise
        log.info("%s was cancelled: nothing was installed", what)
        raise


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


async def _fetch_steps(
    ctx: TaskContext,
    *,
    data_dir: Path,
    rescan: Callable[[], Awaitable[ToolSet]],
    build: str | None,
    platform: str | None,
    manifest: Path | None,
    source: Path | None,
    libva: Path | None,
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
    install_dir = install_dir_for(data_dir, target, host)
    native = target == host
    if not (native and target.startswith("linux")):
        libva = None
    if libva is not None:
        await asyncio.to_thread(libva_layout, libva)  # a broken one fails before the download
    job = _Job(
        chosen,
        pbuild,
        install_dir,
        native,
        ctx,
        asyncio.get_running_loop(),
        source=source,
        libva=libva,
    )
    log.info("%s", job.start_line())
    if source is not None and size != pbuild.size:
        # Refused before anything is copied or extracted.
        why = f"the size is {size} bytes, expected {pbuild.size}"
        raise _not_the_archive(source, chosen, pbuild, why)

    def result(downloaded: bool) -> ToolFetchResult:
        return ToolFetchResult(
            build=chosen.name,
            platform=target,
            version=chosen.version,
            install_dir=install_dir,
            ffmpeg=install_dir.joinpath(*pbuild.ffmpeg.split("/")),
            ffprobe=install_dir.joinpath(*pbuild.ffprobe.split("/")),
            downloaded=downloaded,
        )

    ctx.progress(None, f"Checking the build in {install_dir}")
    await asyncio.to_thread(restore_previous_build, install_dir, target)
    if await in_thread(
        cancel, lambda: is_installed(install_dir, pbuild.sha256, cancel, libva=libva)
    ):
        if source is not None:
            ctx.progress(None, f"Checking the SHA-256 of {source.name}")
            try:
                await in_thread(cancel, verify_file, source, pbuild.sha256, pbuild.size, cancel)
            except _Mismatch as e:
                raise _not_the_archive(source, chosen, pbuild, e.why) from None
        if native:
            ctx.progress(_CHECK + 2, "Running tool discovery")
            await rescan()
        log.info(
            "FFmpeg build %r (%s) is already installed in %s and every file is intact: "
            "nothing to do",
            chosen.name,
            chosen.version,
            install_dir,
        )
        return result(downloaded=False)
    check_replaceable(install_dir)
    install_dir.parent.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(remove_stale_work, install_dir.parent)
    work = Path(tempfile.mkdtemp(prefix=".fetch-", dir=install_dir.parent))
    try:
        root = await in_thread(cancel, job.prepare, work)
        if native:
            ctx.progress(_CHECK, "Checking ffmpeg -version and ffprobe -version")
            await check_version(root / pbuild.ffmpeg, "ffmpeg", chosen.version, cancel)
            await check_version(root / pbuild.ffprobe, "ffprobe", chosen.version, cancel)
        try:
            await in_thread(cancel, job.install, root, work)
        except asyncio.CancelledError:
            if not job.swapped:
                raise
            # The cancel came after the swap: the new build is installed, so the steps after
            # it still run.
            current = asyncio.current_task()
            if current is not None and current.cancelling():
                current.uncancel()
    finally:
        # Removing the work folder is never cut off by a cancel (it is quick, local).
        await to_the_end(asyncio.to_thread(lambda: shutil.rmtree(work, ignore_errors=True)), cancel)
    if native:
        ctx.progress(_CHECK + 2, "Running tool discovery")
        await to_the_end(rescan(), cancel)
    checks = "the size and SHA-256 of the archive" + (
        ", ffmpeg -version and ffprobe -version" if native else f" (not run: it is for {target})"
    )
    log.info(
        "Installed FFmpeg build %r (%s) into %s%s; checked: %s",
        chosen.name,
        chosen.version,
        install_dir,
        " before the cancel" if cancel.cancelled else "",
        checks,
    )
    if cancel.cancelled:
        # The task ends ``cancelled`` (the task manager sees the token), with this message.
        ctx.progress(
            100.0,
            f"Installed FFmpeg {chosen.version} into {install_dir} before the cancel",
        )
    return result(downloaded=True)


def start_fetch(
    tasks: TaskManager,
    *,
    data_dir: Path,
    rescan: Callable[[], Awaitable[ToolSet]],
    build: str = "default",
    platform: str | None = None,
    manifest: Path | None = None,
    libva: Path | None = None,
) -> TaskInfo:
    """Task ``tools_fetch``: the build ``build`` of ``manifest`` (default: the pinned manifest
    shipped with Reframe) for ``platform`` (``None``: this one), downloaded with progress,
    verified, installed into ``data_dir / "tools" / "ffmpeg"``; then ``rescan()`` (tool
    discovery). Result: :class:`~reframe.models.ToolFetchResult`. A download or checksum
    failure ends the task ``failed`` with the reason (``error_code`` :data:`FETCH_OFFLINE`
    when the server cannot be reached); nothing half-installed is left. ``libva``: a packaged
    libva folder, whose libraries a Linux build for this computer gets in its ``lib/``."""

    async def fn(ctx: TaskContext) -> ToolFetchResult:
        return await _fetch(
            ctx,
            data_dir=Path(data_dir),
            rescan=rescan,
            build=build,
            platform=platform,
            manifest=manifest,
            libva=libva,
        )

    label = f"FFmpeg build {build!r}" + (f" for {platform}" if platform else "")
    return tasks.start("tools_fetch", fn, message=f"Fetching the {label}")


def start_install_file(
    tasks: TaskManager,
    *,
    data_dir: Path,
    rescan: Callable[[], Awaitable[ToolSet]],
    archive: Path,
    build: str | None = None,
    manifest: Path | None = None,
    libva: Path | None = None,
) -> TaskInfo:
    """Task ``tools_fetch`` for an archive file of a build for this computer: checked like a
    download (size and SHA-256 against the manifest entry of ``build``; ``None``: the offered
    build whose archive has the file's name) before anything is extracted, then installed as
    :func:`start_fetch` installs a download."""

    async def fn(ctx: TaskContext) -> ToolFetchResult:
        return await _fetch(
            ctx,
            data_dir=Path(data_dir),
            rescan=rescan,
            build=build,
            platform=None,
            manifest=manifest,
            source=Path(archive),
            libva=libva,
        )

    name = Path(archive).name
    return tasks.start("tools_fetch", fn, message=f"Installing the FFmpeg archive {name}")


def offered_builds(
    data_dir: Path, *, manifest: Path | None = None, platform: str | None = None
) -> ToolBuilds:
    """The offered builds of ``manifest`` and the build installed in ``data_dir``. Reads two
    small files: call it from a worker thread in async code. :raises FetchError: a bad
    manifest."""
    builds = load_manifest(manifest)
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
        )

    offers = [offer(build) for build in builds.values() if build.offered]
    installed: InstalledToolBuild | None = None
    if host is not None:
        marker = installed_build(install_dir_for(Path(data_dir), host, host))
        if marker is not None and isinstance(marker.get("build"), str):
            name, version = marker["build"], str(marker.get("version", ""))
            pinned = builds.get(name)
            outdated = pinned is not None and pinned.version != version
            installed = InstalledToolBuild(name=name, version=version, outdated=outdated)
    return ToolBuilds(builds=offers, installed=installed)


def _source_links(build: Build) -> list[str]:
    links = []
    if build.source_repository:
        links.append(f"{build.source_repository.rstrip('/')}/commit/{build.source_commit}")
    if build.build_scripts_repository and build.build_scripts_commit:
        scripts = build.build_scripts_repository.rstrip("/")
        links.append(f"{scripts}/tree/{build.build_scripts_commit}")
    return links
