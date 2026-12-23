"""The folders of the FFmpeg builds in the data folder, and the marker file in each. The marker
``.fetch-tools.json`` has the format of ``scripts/fetch-tools.py``, so each recognises the other's
install."""

from __future__ import annotations

import contextlib
import functools
import json
import logging
import os
import platform as platform_module
import shutil
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from reframe.tools.archive import FetchError, sha256_file
from reframe.tools.runner import CancelToken

__all__ = [
    "MARKER_NAME",
    "PLATFORMS",
    "STALE_WORK_AGE",
    "check_replaceable",
    "host_platform",
    "install_dir_for",
    "installed_build",
    "remove_stale_work",
    "restore_previous_build",
    "retry_on_permission",
    "tree_digest",
]

log = logging.getLogger(__name__)

PLATFORMS = ("linux-x64", "linux-arm64", "windows-x64")
#: The marker that ``scripts/fetch-tools.py`` writes too (same name and format).
MARKER_NAME = ".fetch-tools.json"
#: Seconds without a write after which a ``.fetch-*`` work folder is a killed fetch's.
STALE_WORK_AGE = 6 * 3600


def host_platform(sys_platform: str | None = None, machine: str | None = None) -> str | None:
    """The manifest platform of this computer, or ``None`` when no build is pinned for it."""
    sys_platform = sys.platform if sys_platform is None else sys_platform
    machine = (platform_module.machine() if machine is None else machine).lower()
    if machine in ("x86_64", "amd64"):
        if sys_platform.startswith("linux"):
            return "linux-x64"
        if sys_platform == "win32":
            return "windows-x64"
    if machine in ("aarch64", "arm64") and sys_platform.startswith("linux"):
        return "linux-arm64"
    return None


def install_dir_for(data_dir: Path, target: str, host: str | None) -> Path:
    """``<data dir>/tools/ffmpeg`` for this computer's platform, else
    ``<data dir>/tools/ffmpeg-<platform>`` (where discovery never looks)."""
    tools = Path(data_dir) / "tools"
    return tools / "ffmpeg" if target == host else tools / f"ffmpeg-{target}"


def installed_build(install_dir: Path) -> dict[str, Any] | None:
    """The marker of the build installed in ``install_dir``, without checking its files;
    ``None`` when there is none."""
    try:
        data = json.loads((Path(install_dir) / MARKER_NAME).read_text(encoding="utf-8"))
    except OSError, ValueError:
        return None
    return data if isinstance(data, dict) else None


def tree_digest(directory: Path, cancel: CancelToken | None = None) -> dict[str, str]:
    """Each file (SHA-256) and symbolic link (its target) under ``directory`` by relative
    POSIX path, without the marker (``scripts/fetch-tools.py`` computes the same)."""
    result: dict[str, str] = {}
    for path in sorted(directory.rglob("*")):
        rel = path.relative_to(directory).as_posix()
        if rel == MARKER_NAME:
            continue
        if path.is_symlink():
            result[rel] = "link:" + os.readlink(path)
        elif path.is_file():
            result[rel] = "sha256:" + sha256_file(path, cancel)
    return result


def check_replaceable(install_dir: Path) -> None:
    """:raises FetchError: ``install_dir`` is not a folder, or is a folder that is not empty
    and was not installed by ``reframe tools fetch`` / ``scripts/fetch-tools.py``."""
    if not install_dir.exists() and not install_dir.is_symlink():
        return
    if install_dir.is_symlink() or not install_dir.is_dir():
        raise FetchError(f"{install_dir} exists and is not a folder: move it away first")
    if (install_dir / MARKER_NAME).is_file() or not any(install_dir.iterdir()):
        return
    raise FetchError(
        f"{install_dir} holds files that reframe tools fetch did not install: it is never "
        "replaced. Move it away (or remove it) and fetch again"
    )


def retry_on_permission(
    action: Callable[[], object],
    *,
    attempts: int = 5,
    sleep: Callable[[float], object] = time.sleep,
) -> None:
    """Retry ``action``: on Windows a virus scanner (or a running ffmpeg) can hold new files."""
    for attempt in range(1, attempts + 1):
        try:
            action()
            return
        except PermissionError:
            if attempt == attempts:
                raise
            sleep(0.5 * attempt)


def restore_previous_build(install_dir: Path, platform: str) -> Path | None:
    """Put back the build that a fetch killed between the two renames of its swap left in
    ``.fetch-*/previous``: only when ``install_dir`` is missing and that build's marker
    (for ``platform``) and files are intact. Never fails; returns the folder it came from."""
    if install_dir.exists() or install_dir.is_symlink():
        return None
    found: list[tuple[float, Path]] = []
    try:
        candidates = [work / "previous" for work in install_dir.parent.glob(".fetch-*")]
    except OSError:
        return None
    for previous in candidates:
        try:
            if previous.is_symlink() or not previous.is_dir():
                continue
            marker = installed_build(previous)
            files = marker.get("files") if marker is not None else None
            if marker is None or marker.get("platform") != platform or not files:
                continue
            if tree_digest(previous) == files:
                found.append(((previous / MARKER_NAME).stat().st_mtime, previous))
        except OSError:
            continue
    if not found:
        return None
    previous = max(found)[1]
    try:
        retry_on_permission(functools.partial(previous.rename, install_dir))
    except OSError as e:
        log.warning("Cannot put back the FFmpeg build in %s: %s", previous, e.strerror or e)
        return None
    log.warning(
        "Put back the FFmpeg build that an interrupted install left in %s: %s",
        previous,
        install_dir,
    )
    return previous


def _newest_write(folder: Path) -> float:
    """The newest modification time of ``folder`` and of everything in it (links not
    followed)."""
    newest = folder.lstat().st_mtime
    for dirpath, dirnames, filenames in os.walk(folder):
        for name in (*dirnames, *filenames):
            with contextlib.suppress(OSError):
                newest = max(newest, os.lstat(os.path.join(dirpath, name)).st_mtime)
    return newest


def remove_stale_work(tools_dir: Path, *, now: float | None = None) -> list[Path]:
    """Remove the ``.fetch-*`` work folders in ``tools_dir`` that a killed fetch left behind:
    those in which nothing was written for :data:`STALE_WORK_AGE` seconds (a running fetch
    writes into its folder all the time, so a fresh folder is never removed). Never fails;
    returns the folders removed."""
    now = time.time() if now is None else now
    removed: list[Path] = []
    try:
        entries = list(tools_dir.glob(".fetch-*"))
    except OSError:
        return removed
    for entry in entries:
        try:
            if entry.is_symlink() or not entry.is_dir():
                continue
            if now - _newest_write(entry) < STALE_WORK_AGE:
                continue
        except OSError:
            continue
        shutil.rmtree(entry, ignore_errors=True)
        removed.append(entry)
    return removed
