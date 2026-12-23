"""Subtitle files that a browser sent. They are in the data folder: a media root may be
read-only, and a job in the queue reads its file long after the upload."""

from __future__ import annotations

import contextlib
import hashlib
import ntpath
import os
import re
import shutil
import tempfile
import time
from collections.abc import AsyncIterator, Collection
from pathlib import Path

from reframe import paths
from reframe_server.config import ServerConfig
from reframe_server.errors import ProblemError

__all__ = ["MAX_SUBTITLE_BYTES", "prune", "read_limited", "save", "subtitle_folder"]

MAX_SUBTITLE_BYTES = 64 * 1024 * 1024
"""A PGS file of a long film is about 40 MB."""
KEEP_SECONDS = 30 * 24 * 3600
_MAX_NAME_BYTES = 200
_FORBIDDEN = re.compile(r'[<>:"|?*\x00-\x1f\x7f]')


def subtitle_folder(config: ServerConfig) -> Path:
    """Resolved: it is compared with the paths that jobs keep."""
    return ((config.data_dir or paths.data_dir()) / "uploads" / "subtitles").resolve()


async def read_limited(chunks: AsyncIterator[bytes]) -> bytes:
    """The whole body, or a 413 problem as soon as it is too long."""
    data = bytearray()
    async for chunk in chunks:
        data += chunk
        if len(data) > MAX_SUBTITLE_BYTES:
            raise ProblemError(
                413,
                "subtitles.too_large",
                "The subtitle file is too large",
                f"A file may have {MAX_SUBTITLE_BYTES // (1024 * 1024)} MB at most.",
            )
    return bytes(data)


def _file_name(name: str) -> str:
    # The name gives the format, the language and the flags, so it is kept as far as it can be.
    clean = _FORBIDDEN.sub("_", name).strip().rstrip(". ")
    if (
        not clean
        or clean.startswith(".")
        or "/" in clean
        or "\\" in clean
        or len(os.fsencode(clean)) > _MAX_NAME_BYTES
        or ntpath.isreserved(clean)
    ):
        raise ProblemError(422, "subtitles.bad_name", "The file name is not valid")
    return clean


def save(folder: Path, name: str, data: bytes) -> Path:
    """Writes ``data`` below ``folder`` under its own ``name``. The same file sent again is the
    same path."""
    file_name = _file_name(name)
    target = folder / hashlib.sha256(data).hexdigest()[:24] / file_name
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(dir=target.parent, prefix=".upload-")
        try:
            with os.fdopen(handle, "wb") as file:
                file.write(data)
            os.replace(temporary, target)
        except OSError:
            with contextlib.suppress(OSError):
                os.unlink(temporary)
            raise
    except OSError as exc:
        raise ProblemError(
            507, "subtitles.not_saved", "The file could not be saved on the server", exc.strerror
        ) from None
    return target


def prune(folder: Path, used: Collection[Path], *, now: float | None = None) -> None:
    """Removes the uploads that are older than :data:`KEEP_SECONDS` and not in ``used``."""
    oldest = (time.time() if now is None else now) - KEEP_SECONDS
    kept = {path.parent for path in used}
    try:
        uploads = list(folder.iterdir())
    except OSError:
        return
    for upload in uploads:
        if upload in kept:
            continue
        with contextlib.suppress(OSError):
            if upload.stat().st_mtime < oldest:
                shutil.rmtree(upload)
