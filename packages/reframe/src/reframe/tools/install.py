"""The one way an FFmpeg build is installed: a checked archive goes in, a checked build in its own
folder comes out. The archive is unpacked in a ``.fetch-*`` work folder next to that folder, gets
the packaged libva, must print its version, and is then moved into place, so a failure leaves
nothing half-installed and an installed build as it was.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import posixpath
import re
import shutil
import tempfile
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Protocol

from reframe.mediatask import TaskFailed
from reframe.models.releases import ToolRelease
from reframe.models.tools import ToolBuildSwitch, ToolBuildTrust, ToolFetchResult, ToolName
from reframe.tasks import TaskContext
from reframe.tools.archive import FetchError, Stopped, check_cancel, safe_extract, sha256_file
from reframe.tools.builds import (
    BUILD_BUSY,
    MARKER_NAME,
    build_dir,
    check_replaceable,
    foreign_dir,
    legacy_dir,
    library_env,
    marker_id,
    move_build,
    read_marker,
    remove_stale_work,
    restore_interrupted,
    restore_previous_build,
    retry_on_permission,
    tree_digest,
    tree_size,
)
from reframe.tools.runner import CancelToken, run
from reframe.tools.versions import MIN_FFMPEG, parse_ffmpeg_version

if TYPE_CHECKING:
    from reframe.tools.fetch import Build

__all__ = [
    "ARCHIVE_TOO_OLD",
    "CHECK_PERCENT",
    "EXTRACT_PERCENT",
    "LIBVA_FOLDER",
    "LIBVA_SONAMES",
    "PLACE_PERCENT",
    "ArchiveSource",
    "BuildStore",
    "KnownArchive",
    "PlaceBuild",
    "Placed",
    "add_libva",
    "check_version",
    "in_thread",
    "install_archive",
    "is_installed",
    "libva_files",
    "libva_layout",
    "packaged_libva",
    "run_install",
    "swap_into_place",
    "thread_progress",
    "to_the_end",
    "use_installed",
    "work_folder",
]

log = logging.getLogger(__name__)

#: ``TaskInfo.error_code`` of an archive with an FFmpeg before the oldest that Reframe takes.
ARCHIVE_TOO_OLD = "tools.archive_too_old"
#: Where the steps after the transfer are in the task's progress.
EXTRACT_PERCENT = 90.0
CHECK_PERCENT = 97.0
PLACE_PERCENT = 99.0
#: Tries to move the old build away: about 5 s, for a virus scanner that reads the new files.
REPLACE_ATTEMPTS = 5
#: Seconds the ``-version`` check of each binary may take.
VERSION_TIMEOUT = 60.0
#: Seconds a cancelled task waits for its worker thread to stop and clean up: longer than the
#: socket timeout of a download.
STOP_WAIT = 30.0
#: The packaged libva of the Linux app: a folder of this name in a bundled tool root.
LIBVA_FOLDER = "libva"
#: The libva libraries that the BtbN Linux build loads at run time.
LIBVA_SONAMES = ("libva.so.2", "libva-drm.so.2")
_LIBVA_FILE_RE = re.compile(r"^libva(?:-drm)?\.so\.2(?:\.\d+)*$")


@dataclass(frozen=True, slots=True)
class ArchiveSource:
    """What is known of an archive before it is unpacked."""

    archive: Path
    """Already downloaded or copied into the work folder, and checked."""
    sha256: str
    format: str
    root: str | None
    """The folder in the archive that becomes the build."""
    ffmpeg: str
    """Relative to the root."""
    ffprobe: str
    build_id: str
    version: str | None
    """What ``-version`` must print; ``None``: any FFmpeg from the oldest that Reframe takes."""
    trust: ToolBuildTrust
    name: str = ""
    """The pin's name."""
    url: str = ""

    @property
    def title(self) -> str:
        """The build in the log lines."""
        version = self.version or self.build_id
        return f"FFmpeg build {self.name!r} ({version})" if self.name else f"FFmpeg {version}"


@dataclass(frozen=True, slots=True)
class KnownArchive:
    """A build that an archive's SHA-256 identifies."""

    source: Build | ToolRelease
    """The pin, or the listed release."""
    trust: ToolBuildTrust


@dataclass(frozen=True, slots=True)
class Placed:
    """What came of an installed build."""

    switch: ToolBuildSwitch | None = None
    not_used: str | None = None


class PlaceBuild(Protocol):
    async def __call__(
        self,
        ctx: TaskContext,
        build_id: str,
        put: Callable[[], Awaitable[None]] | None,
        *,
        use: bool,
    ) -> Placed:
        """Run ``put()``, which moves the build into its folder, while no job can take that
        folder (``None``: the build is already there), then run discovery. With ``use`` the build
        becomes the one in use. :raises FetchError: a job uses the folder."""
        ...


@dataclass(frozen=True, slots=True)
class BuildStore:
    """Where installs go and how a build comes into use."""

    data_dir: Path
    place: PlaceBuild
    libva: Path | None = None
    """A packaged libva folder: a Linux build for this computer gets its libraries."""


async def run_install(
    what: str, ctx: TaskContext, steps: Awaitable[ToolFetchResult], *, hints: dict[str, str]
) -> ToolFetchResult:
    """Await ``steps``, the body of an install task: an expected failure is logged and ends the
    task with its message and code. ``hints`` adds a sentence to the message of a code."""
    try:
        return await steps
    except FetchError as e:
        message = str(e)
        if e.code in hints:
            message = f"{message}. {hints[e.code]}"
        log.error("%s failed: %s", what, message)
        raise TaskFailed(message, code=e.code) from None
    except OSError as e:  # the data folder cannot be written, the disk is full, …
        where = f" ({e.filename})" if e.filename else ""
        message = f"{e.strerror or e}{where}"
        log.error("%s failed: %s", what, message)
        raise TaskFailed(message) from None
    except asyncio.CancelledError:
        if ctx.cancelled:
            log.info("%s was cancelled: nothing was installed", what)
        raise


@contextlib.asynccontextmanager
async def work_folder(store: BuildStore, cancel: CancelToken) -> AsyncIterator[Path]:
    """A new ``.fetch-*`` folder on the disk of the builds, removed at the end; what earlier
    installs and removals left behind is removed first."""
    parent = store.data_dir / "tools" / "builds"

    def create() -> Path:
        parent.mkdir(parents=True, exist_ok=True)
        for folder in (parent.parent, parent):
            remove_stale_work(folder)
        return Path(tempfile.mkdtemp(prefix=".fetch-", dir=parent))

    work = await asyncio.to_thread(create)
    try:
        yield work
    finally:
        # Removing the work folder is never cut off by a cancel (it is quick, local).
        await to_the_end(asyncio.to_thread(lambda: shutil.rmtree(work, ignore_errors=True)), cancel)


def thread_progress(ctx: TaskContext) -> Callable[[float | None, str], None]:
    """``ctx.progress`` for a worker thread."""
    loop = asyncio.get_running_loop()

    def report(percent: float | None, message: str) -> None:
        with contextlib.suppress(RuntimeError):  # the loop is closed: nobody listens
            loop.call_soon_threadsafe(ctx.progress, percent, message)

    return report


async def use_installed(
    ctx: TaskContext,
    store: BuildStore,
    source: ArchiveSource,
    *,
    platform: str,
    native: bool,
    use: bool,
    check: Callable[[], Awaitable[None]] | None = None,
) -> ToolFetchResult | None:
    """The result when the build of ``source`` is already installed and intact, in its folder or
    in the one that needs no setting; ``None`` when it must be installed. ``check`` runs before an
    installed build is used, for an archive file that is not checked yet. :raises FetchError: the
    build's folder holds other files."""
    cancel = ctx.cancel
    libva = _libva_for(store, platform, native)
    if native:
        await asyncio.to_thread(restore_interrupted, store.data_dir, platform)
        folders = [build_dir(store.data_dir, source.build_id)]
        legacy = legacy_dir(store.data_dir)
        marker = await asyncio.to_thread(read_marker, legacy)
        if marker is not None and marker_id(marker) == source.build_id:
            folders.append(legacy)
    else:
        folders = [foreign_dir(store.data_dir, platform)]
        await asyncio.to_thread(restore_previous_build, folders[0], platform)
    for folder in folders:
        ctx.progress(None, f"Checking the build in {folder}")
        if await in_thread(
            cancel, lambda folder=folder: is_installed(folder, source.sha256, cancel, libva=libva)
        ):
            if check is not None:
                await check()
            placed = Placed()
            if native:
                placed = await store.place(ctx, source.build_id, None, use=use)
            log.info(
                "%s is already installed in %s and every file is intact: nothing to do",
                source.title,
                folder,
            )
            return _result(source, platform, folder, source.version or "", placed, new=False)
    await asyncio.to_thread(check_replaceable, folders[0])
    return None


async def install_archive(
    ctx: TaskContext,
    store: BuildStore,
    source: ArchiveSource,
    work: Path,
    *,
    platform: str,
    native: bool,
    use: bool,
) -> ToolFetchResult:
    """Install the checked archive ``source`` from the work folder ``work``. A build that is not
    ``native`` (for another computer's ``platform``) is neither run nor used. A cancel that comes
    once the build is in place no longer undoes it."""
    cancel = ctx.cancel
    report = thread_progress(ctx)
    libva = _libva_for(store, platform, native)
    if native:
        install_dir = build_dir(store.data_dir, source.build_id)
    else:
        install_dir = foreign_dir(store.data_dir, platform)
    root = await in_thread(cancel, _unpack, source, work, libva, report, cancel)
    version = source.version or ""
    if native:
        ctx.progress(CHECK_PERCENT, "Checking ffmpeg -version and ffprobe -version")
        version = await check_version(root, source.ffmpeg, "ffmpeg", source.version, cancel)
        await check_version(root, source.ffprobe, "ffprobe", source.version, cancel)
    report(CHECK_PERCENT + 1, f"Installing into {install_dir}")
    await in_thread(cancel, _write_marker, root, source, platform, version, cancel)
    moved = False

    def move() -> None:
        nonlocal moved
        if is_installed(install_dir, source.sha256, cancel, libva=libva):
            return  # another install of the same build was faster
        check_replaceable(install_dir)
        check_cancel(cancel)
        swap_into_place(root, install_dir, work / "previous")
        moved = True

    async def put() -> None:
        try:
            await in_thread(cancel, move)
        except asyncio.CancelledError:
            if not moved:
                raise
            _go_on()

    placed = Placed()
    try:
        if native:
            placed = await store.place(ctx, source.build_id, put, use=use)
        else:
            await put()
    except asyncio.CancelledError:
        if not moved or not cancel.cancelled:
            raise
        _go_on()
    before = " before the cancel" if cancel.cancelled else ""
    checks = "" if source.trust == "unknown" else "the size and SHA-256 of the archive, "
    checks += "ffmpeg -version and ffprobe -version" if native else f"but not run ({platform})"
    log.info("Installed %s into %s%s; checked: %s", source.title, install_dir, before, checks)
    if before:
        # The task ends ``cancelled`` (the task manager sees the token), with this message.
        ctx.progress(100.0, f"Installed FFmpeg {version} into {install_dir}{before}")
    return _result(source, platform, install_dir, version, placed, new=True)


def _go_on() -> None:
    """Take back the cancel of the running task: what it was to stop has already happened."""
    current = asyncio.current_task()
    if current is not None and current.cancelling():
        current.uncancel()


def _libva_for(store: BuildStore, platform: str, native: bool) -> Path | None:
    return store.libva if native and platform.startswith("linux") else None


def _result(
    source: ArchiveSource,
    platform: str,
    folder: Path,
    version: str,
    placed: Placed,
    *,
    new: bool,
) -> ToolFetchResult:
    return ToolFetchResult(
        id=source.build_id,
        build=source.name,
        platform=platform,
        version=version,
        install_dir=folder,
        ffmpeg=folder.joinpath(*source.ffmpeg.split("/")),
        ffprobe=folder.joinpath(*source.ffprobe.split("/")),
        downloaded=new,
        switch=placed.switch,
        not_used=placed.not_used,
    )


def _unpack(
    source: ArchiveSource,
    work: Path,
    libva: Path | None,
    report: Callable[[float | None, str], None],
    cancel: CancelToken,
) -> Path:
    """Worker thread: the build's folder in ``work``, with the packaged libva."""
    report(EXTRACT_PERCENT, f"Extracting {source.archive.name}")
    staging = work / "extract"
    staging.mkdir()
    safe_extract(source.archive, source.format, source.root, staging, cancel)
    source.archive.unlink()
    root = staging if source.root is None else staging / source.root
    for tool in (source.ffmpeg, source.ffprobe):
        if not (root / tool).is_file():
            where = "" if source.root is None else f" under {source.root}/"
            raise FetchError(f"{tool} is not in the archive{where}")
    if libva is not None:
        add_libva(root, libva)
        log.info("%s: added the packaged libva from %s", source.title, libva)
    return root


def _write_marker(
    folder: Path, source: ArchiveSource, platform: str, version: str, cancel: CancelToken
) -> None:
    marker = {
        "build": source.name,
        "version": version,
        "platform": platform,
        "url": source.url,
        "sha256": source.sha256,
        "layout": "bundled",
        "trust": source.trust,
        "bin_dir": posixpath.dirname(source.ffmpeg),
        "installed_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "size": tree_size(folder),
        "files": tree_digest(folder, cancel),
    }
    (folder / MARKER_NAME).write_text(json.dumps(marker, indent=1), encoding="utf-8")


def is_installed(
    install_dir: Path,
    sha256: str,
    cancel: CancelToken | None = None,
    *,
    libva: Path | None = None,
) -> bool:
    """The archive with this ``sha256`` is installed in ``install_dir``, every file still has the
    hash recorded at install time and, with ``libva``, its ``lib/`` has that packaged libva."""
    marker = read_marker(install_dir)
    if marker is None or marker.get("sha256") != sha256:
        return False
    files = marker.get("files")
    if not isinstance(files, dict) or not files:
        return False
    if libva is not None and any(
        files.get(rel) != value for rel, value in libva_files(libva, cancel).items()
    ):
        return False
    return tree_digest(install_dir, cancel) == files


def packaged_libva(roots: Sequence[Path], data_dir: Path) -> Path | None:
    """The packaged libva folder: ``<root>/libva`` of the first of ``roots`` (the bundled tool
    roots) that has one, leaving out ``<data dir>/tools``; ``None`` when there is none."""
    own = Path(data_dir) / "tools"
    for root in roots:
        if Path(root) == own:
            continue
        folder = Path(root) / LIBVA_FOLDER
        if folder.is_dir():
            return folder
    return None


def libva_layout(libva: Path) -> dict[str, str | None]:
    """The libva libraries of the folder ``libva`` by name: the target of a link to another of
    them, else ``None`` (copied as a file). :raises FetchError: a soname is missing, or links
    loop or leave the folder."""
    names = {entry.name: entry for entry in libva.iterdir() if _LIBVA_FILE_RE.match(entry.name)}
    layout: dict[str, str | None] = {}
    for name, entry in sorted(names.items()):
        _check_libva_links(libva, name)
        target = os.readlink(entry) if entry.is_symlink() else None
        if target is not None and target in names:
            layout[name] = target
        elif entry.is_file():
            layout[name] = None  # a file, or a link to another file of the folder: its content
    while dangling := [name for name, target in layout.items() if target and target not in layout]:
        for name in dangling:
            del layout[name]
    for soname in LIBVA_SONAMES:
        if soname not in layout:
            raise FetchError(f"the packaged libva in {libva} has no {soname}")
    return layout


def _check_libva_links(libva: Path, name: str) -> None:
    """:raises FetchError: the links from ``name`` loop or leave the folder ``libva``."""
    chain = [name]
    while (libva / chain[-1]).is_symlink():
        target = os.readlink(libva / chain[-1])
        if target in ("", ".", "..") or "/" in target or "\\" in target:
            raise FetchError(
                f"the packaged libva in {libva} is broken: the link {chain[-1]} -> {target!r} "
                "leaves the folder"
            )
        if target in chain:
            raise FetchError(
                f"the packaged libva in {libva} is broken: its links loop: "
                + " -> ".join([*chain, target])
            )
        chain.append(target)


def libva_files(libva: Path, cancel: CancelToken | None = None) -> dict[str, str]:
    """What :func:`add_libva` adds to a build, as :func:`tree_digest` records it."""
    return {
        f"lib/{name}": f"link:{target}"
        if target is not None
        else "sha256:" + sha256_file(libva / name, cancel)
        for name, target in libva_layout(libva).items()
    }


def add_libva(root: Path, libva: Path) -> None:
    """Copy the libva libraries of the folder ``libva`` into ``root/lib``, each link as a link
    (the layout of the bundled Linux build). :raises FetchError: a soname is missing, or links
    loop or leave the folder (nothing is copied)."""
    layout = libva_layout(libva)
    lib = root / "lib"
    lib.mkdir(exist_ok=True)
    for name, target in layout.items():
        dest = lib / name
        if dest.is_symlink() or dest.exists():
            dest.unlink()
        if target is None:
            shutil.copyfile(libva / name, dest)
        else:
            dest.symlink_to(target)


def swap_into_place(new: Path, install_dir: Path, aside: Path) -> None:
    """Move ``new`` to ``install_dir``; an old build is moved to ``aside`` first (removed with
    the work folder) and moved back if the new one cannot be moved, or by
    :func:`restore_previous_build` after a kill."""
    old = install_dir.exists() or install_dir.is_symlink()
    code = None
    try:
        if old:
            code = BUILD_BUSY
            move_build(install_dir, aside, attempts=REPLACE_ATTEMPTS)
            code = None
        try:
            retry_on_permission(lambda: new.rename(install_dir))
        except OSError:
            if old:
                with contextlib.suppress(OSError):
                    aside.rename(install_dir)
            raise
    except OSError as e:
        raise FetchError(
            f"cannot replace {install_dir}: {e.strerror or e}. Close the programs that use "
            "it and fetch again",
            code=code,
        ) from e


async def in_thread[T](cancel: CancelToken, fn: Callable[..., T], *args: object) -> T:
    """``fn(*args)`` in a worker thread that watches ``cancel``. When the task is cancelled,
    wait (at most :data:`STOP_WAIT`) for the thread to stop, so that the temporary files can be
    removed after it."""
    future = asyncio.ensure_future(asyncio.to_thread(fn, *args))
    # The exception of a thread that ends after a cancel is not wanted by anyone.
    future.add_done_callback(lambda f: f.cancelled() or f.exception())
    try:
        # Not shield(): it reports an exception of the thread after a cancel to the loop.
        await asyncio.wait({future})  # a cancel of this wait leaves the thread running
    except asyncio.CancelledError:
        cancel.cancel()
        await asyncio.wait({future}, timeout=STOP_WAIT)
        raise
    try:
        return future.result()
    except Stopped:
        raise asyncio.CancelledError from None


async def to_the_end[T](aw: Awaitable[T], cancel: CancelToken) -> tuple[T, bool]:
    """Await ``aw`` to its end even when the task is cancelled meanwhile (the step after the
    swap: the new build is in place). Returns its value and whether a cancel came; a cancel
    also sets ``cancel``, so that the task still ends ``cancelled``."""
    inner = asyncio.ensure_future(aw)
    cancelled = False
    while True:
        try:
            value = await asyncio.shield(inner)
        except asyncio.CancelledError:
            if inner.cancelled():
                raise  # ``aw`` itself was cancelled
            cancelled = True
            cancel.cancel()
            current = asyncio.current_task()
            if current is not None:
                current.uncancel()
            continue
        return value, cancelled


async def check_version(
    root: Path, program: str, tool: ToolName, version: str | None, cancel: CancelToken
) -> str:
    """The version that ``program`` of the build in ``root`` prints. :raises FetchError: it does
    not run, is not ``tool``, or prints another version than ``version`` (``None``: is older than
    Reframe takes)."""
    executable = root.joinpath(*program.split("/"))
    env = await asyncio.to_thread(library_env, root, executable)
    result = await run(
        [str(executable), "-version"], timeout=VERSION_TIMEOUT, cancel=cancel, extra_env=env
    )
    if result.cancelled or cancel.cancelled:
        raise asyncio.CancelledError
    output = result.stdout.decode("utf-8", "replace")
    parsed = parse_ffmpeg_version(output) if result.ok else None
    if parsed is not None and parsed.tool == tool:
        if version is None:
            if parsed.series is not None and parsed.series < MIN_FFMPEG:
                minimum = ".".join(map(str, MIN_FFMPEG))
                raise FetchError(
                    f"FFmpeg {parsed.version} is too old: Reframe needs {minimum} or newer",
                    code=ARCHIVE_TOO_OLD,
                )
            return parsed.version
        if parsed.version == version:
            return version
    if not result.started:
        why = f"it does not start ({result.error})"
    elif result.timed_out:
        why = f"it did not answer within {VERSION_TIMEOUT:g} s"
    elif not result.ok:
        stderr = " ".join(result.stderr.decode("utf-8", "replace").split())[:300]
        why = f"exit code {result.returncode}" + (f": {stderr}" if stderr else "")
    else:
        first = next(iter(output.splitlines()), "").strip()
        why = f"it prints {first[:200]!r}, expected '{tool} version {version or '…'}'"
    raise FetchError(f"the downloaded {tool} does not work on this computer: {why}")
