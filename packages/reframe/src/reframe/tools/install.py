"""Installing an FFmpeg build from an unpacked archive: the packaged libva, the version check and
the move into place."""

from __future__ import annotations

import asyncio
import contextlib
import os
import re
import shutil
from collections.abc import Awaitable, Callable, Sequence
from pathlib import Path

from reframe.tools.archive import FetchError, Stopped, sha256_file
from reframe.tools.builds import installed_build, retry_on_permission, tree_digest
from reframe.tools.runner import CancelToken, run

__all__ = [
    "LIBVA_FOLDER",
    "LIBVA_SONAMES",
    "add_libva",
    "check_version",
    "in_thread",
    "is_installed",
    "libva_files",
    "libva_layout",
    "packaged_libva",
    "swap_into_place",
    "to_the_end",
]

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


def is_installed(
    install_dir: Path,
    sha256: str,
    cancel: CancelToken | None = None,
    *,
    libva: Path | None = None,
) -> bool:
    """The archive with this ``sha256`` is installed in ``install_dir``, every file still has the
    hash recorded at install time and, with ``libva``, its ``lib/`` has that packaged libva."""
    marker = installed_build(install_dir)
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
    try:
        if old:
            retry_on_permission(lambda: install_dir.rename(aside))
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
            "it and fetch again"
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


async def check_version(executable: Path, tool: str, version: str, cancel: CancelToken) -> None:
    """``<tool> -version`` must print ``<tool> version <version>`` on its first line."""
    result = await run([str(executable), "-version"], timeout=VERSION_TIMEOUT, cancel=cancel)
    if result.cancelled or cancel.cancelled:
        raise asyncio.CancelledError
    lines = result.stdout.decode("utf-8", "replace").splitlines()
    first = lines[0].strip() if lines else ""
    if result.ok and first.split()[:3] == [tool, "version", version]:
        return
    if not result.started:
        why = f"it does not start ({result.error})"
    elif result.timed_out:
        why = f"it did not answer within {VERSION_TIMEOUT:g} s"
    elif not result.ok:
        stderr = " ".join(result.stderr.decode("utf-8", "replace").split())[:300]
        why = f"exit code {result.returncode}" + (f": {stderr}" if stderr else "")
    else:
        why = f"it prints {first[:200]!r}, expected '{tool} version {version}'"
    raise FetchError(f"the downloaded {tool} does not work on this computer: {why}")
