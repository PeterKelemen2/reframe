"""Unpacking an FFmpeg archive safely: every member is checked before a file is written, and
nothing is written outside the destination folder."""

from __future__ import annotations

import hashlib
import lzma
import os
import re
import shutil
import stat
import tarfile
import zipfile
from collections.abc import Mapping
from pathlib import Path, PurePosixPath
from typing import Literal

from reframe.tools.runner import CancelToken

__all__ = [
    "CHUNK",
    "DRIVE_RE",
    "FetchError",
    "Stopped",
    "check_cancel",
    "member_path",
    "safe_extract",
    "sha256_file",
]

_TAR_MODES: dict[str, Literal["r:xz", "r:bz2"]] = {"tar.xz": "r:xz", "tar.bz2": "r:bz2"}
CHUNK = 1 << 20
#: Links followed in a row inside an archive before the chain counts as a loop.
MAX_LINK_DEPTH = 40
DRIVE_RE = re.compile(r"^[A-Za-z]:")


class FetchError(Exception):
    """An expected failure: a bad manifest, a download error, a checksum mismatch, an unsafe
    or broken archive, a build that does not run. The task ends ``failed`` with the text and
    ``code`` as its ``error_code``."""

    def __init__(self, message: str, *, code: str | None = None) -> None:
        super().__init__(message)
        self.code = code


def check_cancel(cancel: CancelToken) -> None:
    if cancel.cancelled:
        raise Stopped


class Stopped(Exception):
    """The worker thread saw the cancel token (the task is being cancelled)."""


def sha256_file(path: Path, cancel: CancelToken | None = None) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(CHUNK):
            if cancel is not None:
                check_cancel(cancel)
            digest.update(chunk)
    return digest.hexdigest()


def member_path(name: str, root: str | None) -> PurePosixPath:
    """The safe relative path of an archive member. Every member must be inside the folder
    ``root`` (``None``: an archive without a top folder); absolute paths, drive letters,
    backslashes, NUL, ``..`` and ``:`` (NTFS streams) are refused. :raises FetchError:"""
    if not name or name.startswith("/") or "\\" in name or "\x00" in name or DRIVE_RE.match(name):
        raise FetchError(f"unsafe archive member name: {name!r}")
    parts = [part for part in name.split("/") if part not in ("", ".")]
    if not parts or any(part == ".." or ":" in part for part in parts):
        raise FetchError(f"unsafe archive member name: {name!r}")
    if root is not None and parts[0] != root:
        raise FetchError(f"archive member {name!r} is outside the folder {root!r}")
    return PurePosixPath(*parts)


def _check_link_target(member: PurePosixPath, link: str, root: str) -> None:
    """A link's text must be relative; where it points is checked by :func:`_check_links`."""
    if not link or link.startswith("/") or "\\" in link or "\x00" in link or DRIVE_RE.match(link):
        raise FetchError(f"the link {member} -> {link!r} is absolute")


def _check_links(paths: list[PurePosixPath], links: Mapping[PurePosixPath, str], root: str) -> None:
    """Every link resolves inside ``root``, following the archive's other links as the file
    system does. A path that leaves ``root`` on the way is refused even when it comes back by
    the folder's name, because the folder is renamed when it is installed. A chain of more than
    :data:`MAX_LINK_DEPTH` links (a loop), and a member inside a linked folder (it would be
    written where the link points), are refused too. :raises FetchError:"""
    by_text = {member.as_posix(): text for member, text in links.items()}
    for path in paths:
        for parent in path.parents:
            if parent in links:
                raise FetchError(f"the archive member {path} is inside the link {parent}")

    def resolve(parent: list[str], text: str, depth: int) -> list[str] | None:
        if depth > MAX_LINK_DEPTH:
            return None
        parts = list(parent)
        for name in text.split("/"):
            if name in ("", "."):
                continue
            if name == "..":
                parts.pop()
                if not parts:  # above the root folder
                    return None
                continue
            parts.append(name)
            target = by_text.get("/".join(parts))
            if target is not None:
                resolved = resolve(parts[:-1], target, depth + 1)
                if resolved is None:
                    return None
                parts = resolved
                if not parts:
                    return None
        return parts

    for member, text in links.items():
        resolved = resolve(list(member.parent.parts), text, 0)
        if not resolved or resolved[0] != root:
            raise FetchError(f"the link {member} -> {text!r} points outside {root!r} (or loops)")


def _extract_tar(
    archive: Path, mode: Literal["r:xz", "r:bz2"], root: str, dest: Path, cancel: CancelToken
) -> None:
    with tarfile.open(archive, mode) as tf:
        members = tf.getmembers()
        links: dict[PurePosixPath, str] = {}
        paths = []
        for m in members:
            path = member_path(m.name, root)
            paths.append(path)
            if m.issym():
                _check_link_target(path, m.linkname, root)
                links[path] = m.linkname
            elif m.islnk():
                member_path(m.linkname, root)
            elif not (m.isfile() or m.isdir()):
                raise FetchError(f"unsupported archive member type: {m.name!r}")
        _check_links(paths, links, root)
        # The "data" filter repeats the checks above and drops setuid, setgid and group and
        # other write bits; it keeps the executable bits.
        for m in members:
            check_cancel(cancel)
            tf.extract(m, dest, filter="data")


def _extract_zip(archive: Path, root: str | None, dest: Path, cancel: CancelToken) -> None:
    with zipfile.ZipFile(archive) as zf:
        infos = zf.infolist()
        paths = []
        for info in infos:
            path = member_path(info.filename, root)
            if stat.S_ISLNK(info.external_attr >> 16):
                raise FetchError(f"symbolic link in the zip archive: {info.filename!r}")
            paths.append(path)
        for info, path in zip(infos, paths, strict=True):
            check_cancel(cancel)
            target = dest.joinpath(*path.parts)
            if info.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as src, target.open("wb") as dst:
                shutil.copyfileobj(src, dst, CHUNK)
            mode = (info.external_attr >> 16) & 0o777
            if os.name == "posix" and mode & 0o111:
                target.chmod(0o755)


def safe_extract(
    archive: Path, fmt: str, root: str | None, dest: Path, cancel: CancelToken
) -> None:
    """Extract ``archive`` (``tar.xz``, ``tar.bz2`` or ``zip``) into ``dest``; every member is
    checked before a file is written. Only a zip archive may lack a top folder (``root``
    ``None``): a tar's links are checked against it. :raises FetchError: an unsafe member, or
    an archive that cannot be read."""
    try:
        if fmt in _TAR_MODES:
            if root is None:
                raise FetchError(f"{archive.name}: a {fmt} archive needs a top folder")
            _extract_tar(archive, _TAR_MODES[fmt], root, dest, cancel)
        elif fmt == "zip":
            _extract_zip(archive, root, dest, cancel)
        else:  # pragma: no cover - the manifest parser allows only these
            raise FetchError(f"unsupported archive format {fmt!r}")
    except (tarfile.TarError, zipfile.BadZipFile, EOFError, lzma.LZMAError) as e:
        raise FetchError(f"{archive.name} is not a valid {fmt} archive: {e}") from e
