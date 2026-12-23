"""The FFmpeg builds in the data folder: their ids and folders, what is installed, and taking one
out of its folder. A build is a folder with the marker ``.fetch-tools.json``:
``<data dir>/tools/builds/<id>``, or ``<data dir>/tools/ffmpeg``, which is listed with the others
and never moved. ``scripts/fetch-tools.py`` writes the same marker, so each recognises the other's
install.
"""

from __future__ import annotations

import contextlib
import functools
import json
import logging
import os
import platform as platform_module
import re
import secrets
import shutil
import struct
import sys
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, BinaryIO, cast

from reframe.models.tools import ToolBuildTrust, ToolName
from reframe.platform.childproc import user_environ
from reframe.tools.archive import FetchError, sha256_file
from reframe.tools.runner import CancelToken
from reframe.tools.versions import parse_ffmpeg_version

__all__ = [
    "BUILD_BUSY",
    "BUILD_DAMAGED",
    "BUILD_IN_USE",
    "BUILD_NOT_INSTALLED",
    "BUILD_USED_BY_JOB",
    "MARKER_NAME",
    "PATH_OVERRIDES_BUILD",
    "PLATFORMS",
    "STALE_WORK_AGE",
    "InstalledBuild",
    "build_containing",
    "build_dir",
    "builds_dir",
    "check_replaceable",
    "delete_build",
    "file_build_id",
    "find_build",
    "foreign_dir",
    "host_platform",
    "is_build_id",
    "legacy_build",
    "legacy_dir",
    "library_env",
    "library_path",
    "list_builds",
    "marker_id",
    "move_build",
    "read_marker",
    "remove_stale_work",
    "restore_interrupted",
    "restore_previous_build",
    "retry_on_permission",
    "set_aside",
    "tree_digest",
    "tree_size",
]

log = logging.getLogger(__name__)

PLATFORMS = ("linux-x64", "linux-arm64", "windows-x64")
#: The marker that ``scripts/fetch-tools.py`` writes too (same name and format).
MARKER_NAME = ".fetch-tools.json"
#: Seconds without a write after which a ``.fetch-*`` work folder is a killed fetch's.
STALE_WORK_AGE = 6 * 3600
#: Tries to move a build out of its folder: about 1.5 s for a virus scanner to let go of it.
REMOVE_ATTEMPTS = 3
#: The codes of a refused use, removal or replacement of a build.
BUILD_NOT_INSTALLED = "tools.build_not_installed"
BUILD_DAMAGED = "tools.build_damaged"
BUILD_IN_USE = "tools.build_in_use"
BUILD_USED_BY_JOB = "tools.build_used_by_job"
BUILD_BUSY = "tools.build_busy"
PATH_OVERRIDES_BUILD = "tools.path_overrides_build"
#: What ``ffmpeg -version`` prints for a release build with a date, or an archive's SHA-256: the
#: only text that becomes a folder name.
_BUILD_ID_RE = re.compile(
    r"n\d{1,3}\.\d{1,3}(?:\.\d{1,3})?(?:-\d{1,6}-g[0-9a-f]{4,40})?-\d{8}|file-[0-9a-f]{12}",
    re.ASCII,
)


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


def is_build_id(text: str) -> bool:
    return _BUILD_ID_RE.fullmatch(text) is not None


def file_build_id(sha256: str) -> str:
    """The id of a build that only its archive's SHA-256 identifies."""
    return f"file-{sha256[:12]}"


def builds_dir(data_dir: Path) -> Path:
    return Path(data_dir) / "tools" / "builds"


def build_dir(data_dir: Path, build_id: str) -> Path:
    """The folder of the build ``build_id``. :raises FetchError: it is not a build id."""
    if not is_build_id(build_id):
        raise FetchError(f"{build_id!r} is not the version of an FFmpeg release build")
    return builds_dir(data_dir) / build_id


def legacy_dir(data_dir: Path) -> Path:
    """The folder where a build is found without any setting."""
    return Path(data_dir) / "tools" / "ffmpeg"


def foreign_dir(data_dir: Path, platform: str) -> Path:
    """Where a build for another computer's ``platform`` goes: discovery never looks there."""
    return Path(data_dir) / "tools" / f"ffmpeg-{platform}"


def read_marker(install_dir: Path) -> dict[str, Any] | None:
    """The marker of the build installed in ``install_dir``, without checking its files;
    ``None`` when there is none."""
    try:
        data = json.loads((Path(install_dir) / MARKER_NAME).read_text(encoding="utf-8"))
    except OSError, ValueError:
        return None
    return data if isinstance(data, dict) else None


def _text(marker: Mapping[str, Any], key: str) -> str:
    value = marker.get(key)
    return value if isinstance(value, str) else ""


def marker_id(marker: Mapping[str, Any]) -> str | None:
    """The id of the build that ``marker`` describes; ``None`` when it has no valid one."""
    if _trust(marker) == "unknown":
        build_id = file_build_id(_text(marker, "sha256"))
    else:
        build_id = _text(marker, "version")
    return build_id if is_build_id(build_id) else None


def _trust(marker: Mapping[str, Any]) -> ToolBuildTrust:
    """Only pinned builds were installed before the marker named the trust level."""
    value = marker.get("trust", "pinned")
    return cast("ToolBuildTrust", value) if value in ("pinned", "release") else "unknown"


@dataclass(frozen=True, slots=True)
class InstalledBuild:
    """One build's folder and its marker."""

    id: str
    path: Path
    marker: Mapping[str, Any]
    """Empty when the marker is missing or cannot be read."""

    @property
    def name(self) -> str:
        """The pin's name; empty for a build that was no pin."""
        return _text(self.marker, "build")

    @property
    def version(self) -> str:
        return _text(self.marker, "version") or self.id

    @property
    def sha256(self) -> str:
        return _text(self.marker, "sha256")

    @property
    def trust(self) -> ToolBuildTrust:
        return _trust(self.marker) if self.marker else "unknown"

    @property
    def release(self) -> tuple[int, int, int] | None:
        parsed = parse_ffmpeg_version(f"ffmpeg version {self.version}")
        return None if parsed is None else parsed.release

    def tool_dirs(self) -> list[Path]:
        """The folders to look for ffmpeg and ffprobe in."""
        folder = self.marker.get("bin_dir")
        if isinstance(folder, str) and ".." not in Path(folder).parts:
            return [self.path / folder]
        return [self.path / "bin", self.path]

    def program(self, tool: ToolName, *, windows: bool = sys.platform == "win32") -> Path | None:
        name = f"{tool}.exe" if windows else tool
        return next((d / name for d in self.tool_dirs() if (d / name).is_file()), None)

    def problem(self) -> str | None:
        """Why the build is damaged, by a look at its files without running them."""
        if not self.marker:
            return f"{MARKER_NAME} is missing or cannot be read."
        tools: tuple[ToolName, ...] = ("ffmpeg", "ffprobe")
        for tool in tools:
            if self.program(tool) is None:
                return f"{tool} is missing."
        files = self.marker.get("files")
        programs = {self.path.joinpath("lib"), *self.tool_dirs()}
        for rel in files if isinstance(files, dict) else ():
            file = self.path / str(rel)
            if file.parent in programs and not os.path.lexists(file):
                return f"{rel} is missing."
        return None

    def size(self) -> int:
        """Bytes on disk."""
        size = self.marker.get("size")
        if isinstance(size, int) and not isinstance(size, bool) and size >= 0:
            return size
        return tree_size(self.path)

    def newest_first(self) -> tuple[tuple[int, int, int], str, str]:
        """The sort key: the FFmpeg release, then the build's date, then when it was installed."""
        date = self.id[-8:] if self.trust != "unknown" else ""
        return self.release or (0, 0, 0), date, _text(self.marker, "installed_at")


def tree_size(folder: Path) -> int:
    total = 0
    for dirpath, _dirnames, filenames in os.walk(folder):
        for name in filenames:
            with contextlib.suppress(OSError):
                total += os.lstat(os.path.join(dirpath, name)).st_size
    return total


def find_build(data_dir: Path, build_id: str) -> InstalledBuild | None:
    """The installed build ``build_id``; a damaged one too (:meth:`InstalledBuild.problem`)."""
    if not is_build_id(build_id):
        return None
    folder = builds_dir(data_dir) / build_id
    if folder.is_dir():
        return InstalledBuild(build_id, folder, read_marker(folder) or {})
    legacy = legacy_build(data_dir)
    return legacy if legacy is not None and legacy.id == build_id else None


def legacy_build(data_dir: Path) -> InstalledBuild | None:
    """The build in :func:`legacy_dir`. A folder without a marker is a build that the user put
    there: discovery uses it, but it is not listed."""
    folder = legacy_dir(data_dir)
    marker = read_marker(folder)
    build_id = None if marker is None else marker_id(marker)
    if marker is None or build_id is None:
        return None
    return InstalledBuild(build_id, folder, marker)


def list_builds(data_dir: Path) -> list[InstalledBuild]:
    """Every installed build, the newest FFmpeg release first. Reads each marker; never fails."""
    found: dict[str, InstalledBuild] = {}
    try:
        names = sorted(entry.name for entry in builds_dir(data_dir).iterdir() if entry.is_dir())
    except OSError:
        names = []
    for name in names:
        build = find_build(data_dir, name)
        if build is not None:
            found[build.id] = build
    legacy = legacy_build(data_dir)
    if legacy is not None:
        found.setdefault(legacy.id, legacy)
    return sorted(found.values(), key=InstalledBuild.newest_first, reverse=True)


def build_containing(data_dir: Path, program: Path) -> InstalledBuild | None:
    """The installed build whose folder has ``program`` in it, whoever chose that path."""
    real = Path(os.path.realpath(program))
    folder = Path(os.path.realpath(builds_dir(data_dir)))
    if real.is_relative_to(folder) and real != folder:
        return find_build(data_dir, real.relative_to(folder).parts[0])
    if real.is_relative_to(os.path.realpath(legacy_dir(data_dir))):
        return legacy_build(data_dir)
    return None


_PT_LOAD, _PT_DYNAMIC = 1, 2
_DT_NULL, _DT_STRTAB, _DT_RPATH, _DT_RUNPATH = 0, 5, 15, 29
#: More than any program has: a damaged file cannot make the reader take much memory.
_MAX_HEADERS, _MAX_DYNAMIC, _MAX_PATH = 256, 1 << 16, 1 << 12


def library_path(program: Path) -> str | None:
    """The library path (``DT_RUNPATH``, else ``DT_RPATH``) in the ELF file ``program``: empty
    when it has none, ``None`` when the file is not a readable ELF file."""
    try:
        with program.open("rb") as f:
            return _elf_library_path(f)
    except OSError, struct.error, ValueError, OverflowError:
        return None


def _elf_library_path(f: BinaryIO) -> str | None:
    ident = f.read(16)
    if ident[:4] != b"\x7fELF" or ident[4:5] not in (b"\1", b"\2"):
        return None
    wide = ident[4] == 2
    order = ">" if ident[5:6] == b"\2" else "<"
    word = "Q" if wide else "I"

    def unpack(fmt: str, offset: int) -> tuple[int, ...]:
        fmt = order + fmt
        f.seek(offset)
        return struct.unpack(fmt, f.read(struct.calcsize(fmt)))

    phoff = unpack(word, 32 if wide else 28)[0]
    phentsize, phnum = unpack("HH", 54 if wide else 42)
    loads: list[tuple[int, int, int]] = []
    dynamic: tuple[int, int] | None = None
    for index in range(min(phnum, _MAX_HEADERS)):
        at = phoff + index * phentsize
        if wide:
            kind, _flags, offset, vaddr, _paddr, size = unpack("IIQQQQ", at)
        else:
            kind, offset, vaddr, _paddr, size = unpack("IIIII", at)
        if kind == _PT_LOAD:
            loads.append((vaddr, offset, size))
        elif kind == _PT_DYNAMIC:
            dynamic = offset, size
    if dynamic is None:
        return ""  # a static program
    entry = struct.calcsize(order + word * 2)
    count = min(dynamic[1], _MAX_DYNAMIC) // entry
    values: dict[int, int] = {}
    for index in range(count):
        tag, value = unpack(word * 2, dynamic[0] + index * entry)
        if tag == _DT_NULL:
            break
        values.setdefault(tag, value)
    name = values.get(_DT_RUNPATH, values.get(_DT_RPATH))
    strings = values.get(_DT_STRTAB)
    if name is None or strings is None:
        return ""
    for vaddr, offset, size in loads:
        if vaddr <= strings < vaddr + size:
            f.seek(offset + strings - vaddr + name)
            return f.read(_MAX_PATH).split(b"\0", 1)[0].decode("utf-8", "replace")
    return None


def library_env(
    folder: Path,
    program: Path,
    *,
    environ: Mapping[str, str] | None = None,
    platform: str | None = None,
) -> dict[str, str]:
    """``LD_LIBRARY_PATH`` for a Linux build in ``folder`` whose ``program`` does not look for its
    libraries next to itself; empty for any other. Read from the file: with the same FFmpeg major
    version in the system such a build starts, with the system's libraries."""
    platform = sys.platform if platform is None else platform
    lib = folder / "lib"
    if not platform.startswith("linux") or not any(lib.glob("libavutil.so*")):
        return {}
    path = library_path(program)
    if path is None or "$ORIGIN" in path or "${ORIGIN}" in path:
        return {}
    own = user_environ(environ, platform=platform).get("LD_LIBRARY_PATH", "")
    return {"LD_LIBRARY_PATH": f"{lib}:{own}" if own else str(lib)}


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


def restore_previous_build(
    install_dir: Path, platform: str, build_id: str | None = None
) -> Path | None:
    """Put back the build that a fetch killed between the two renames of its swap left in
    ``.fetch-*/previous``: only when ``install_dir`` is missing and that build's marker
    (for ``platform``, and ``build_id`` when it is given) and files are intact. Never fails;
    returns the folder it came from."""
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
            marker = read_marker(previous)
            files = marker.get("files") if marker is not None else None
            if marker is None or marker.get("platform") != platform or not files:
                continue
            if build_id is not None and marker_id(marker) != build_id:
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


def restore_interrupted(data_dir: Path, platform: str) -> None:
    """:func:`restore_previous_build` for every build of this computer (blocking)."""
    restore_previous_build(legacy_dir(data_dir), platform)
    folder = builds_dir(data_dir)
    markers = [read_marker(work / "previous") for work in folder.glob(".fetch-*")]
    for build_id in {marker_id(marker) for marker in markers if marker is not None}:
        if build_id is not None:
            restore_previous_build(folder / build_id, platform, build_id)


def move_build(
    folder: Path, target: Path, *, attempts: int = REMOVE_ATTEMPTS, platform: str | None = None
) -> None:
    """Rename the folder of an installed build, whole or not at all. :raises OSError: it cannot
    be moved; on Windows, because a program in it runs."""

    def move() -> None:
        if (sys.platform if platform is None else platform) == "win32":
            for path in folder.rglob("*"):
                if path.suffix.lower() in (".exe", ".dll"):
                    # Windows refuses to open the file of a running program for writing. Whether
                    # it refuses to rename the folder depends on the handles that are open.
                    with path.open("r+b"):
                        pass
        folder.rename(target)

    retry_on_permission(move, attempts=attempts)


def set_aside(folder: Path) -> Path:
    """:func:`move_build` to a ``.remove-*`` name next to it; returns that path."""
    aside = folder.with_name(f".remove-{secrets.token_hex(4)}")
    move_build(folder, aside)
    return aside


def delete_build(aside: Path) -> None:
    """Delete what :func:`set_aside` moved. What cannot be deleted goes with the next install."""
    if aside.is_symlink():
        with contextlib.suppress(OSError):
            aside.unlink()
    else:
        shutil.rmtree(aside, ignore_errors=True)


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
    writes into its folder all the time, so a fresh folder is never removed); and the
    ``.remove-*`` folders of removals that did not finish. Never fails; returns the folders
    removed."""
    now = time.time() if now is None else now
    removed: list[Path] = []
    with contextlib.suppress(OSError):
        for entry in list(tools_dir.glob(".remove-*")):
            delete_build(entry)
            removed.append(entry)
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
