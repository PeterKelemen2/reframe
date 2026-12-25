"""Unpacking an FFmpeg archive safely, and finding the programs in one that nobody described.
Every member is checked before a file is written, nothing is written outside the destination
folder, and the size, the number of members and the time are limited. Nothing here runs a
program."""

from __future__ import annotations

import bz2
import contextlib
import gzip
import hashlib
import io
import lzma
import ntpath
import os
import re
import shutil
import stat
import struct
import sys
import tarfile
import time
import zipfile
import zlib
from collections.abc import Buffer, Callable, Iterator, Mapping, Sequence
from compression import zstd
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import IO, Literal, cast

from reframe.tools.runner import CancelToken

__all__ = [
    "ARCHIVE_7Z",
    "ARCHIVE_AMBIGUOUS",
    "ARCHIVE_INCOMPLETE",
    "ARCHIVE_INVALID",
    "ARCHIVE_SOURCE",
    "ARCHIVE_TOO_LARGE",
    "ARCHIVE_UNSAFE",
    "ARCHIVE_WRONG_SYSTEM",
    "CHUNK",
    "DRIVE_RE",
    "MAX_UNPACKED",
    "FetchError",
    "FoundPrograms",
    "Stopped",
    "archive_format",
    "check_cancel",
    "find_programs",
    "member_path",
    "safe_extract",
    "sha256_file",
]

#: ``FetchError.code`` of an archive that is refused.
ARCHIVE_7Z = "tools.archive_7z"
ARCHIVE_AMBIGUOUS = "tools.archive_ambiguous"
ARCHIVE_INCOMPLETE = "tools.archive_incomplete"
ARCHIVE_INVALID = "tools.archive_invalid"
ARCHIVE_SOURCE = "tools.archive_source"
ARCHIVE_TOO_LARGE = "tools.archive_too_large"
ARCHIVE_UNSAFE = "tools.archive_unsafe"
ARCHIVE_WRONG_SYSTEM = "tools.archive_wrong_system"

CHUNK = 1 << 20
#: Bytes of all files of an archive together. The largest builds have three static programs of
#: about 200 MB each.
MAX_UNPACKED = 2 << 30
#: Files, folders and links. FFmpeg's source code, which has a message of its own, has 11 000.
MAX_MEMBERS = 20_000
#: Bytes of a tar's headers, or of a zip's directory: they are kept in memory.
MAX_HEADERS = 16 << 20
#: Seconds to read an archive once.
MAX_SECONDS = 900.0
#: Bytes that an xz file may ask for to be unpacked: it names the size itself, up to 4 GiB. BtbN's
#: builds need 256 MiB.
MAX_XZ_MEMORY = 512 << 20
MAX_NAME = 1024
#: Links followed on the way to one target before they count as a loop.
MAX_LINKS = 40
DRIVE_RE = re.compile(r"^[A-Za-z]:")


class _XzFile(io.RawIOBase):
    """An xz file, unpacked with at most :data:`MAX_XZ_MEMORY`, for which :func:`lzma.open` has no
    parameter."""

    def __init__(self, file: IO[bytes]) -> None:
        self._file = file
        self._restart()

    def _restart(self) -> None:
        self._file.seek(0)
        self._position = 0
        self._decoder = self._new_decoder()

    @staticmethod
    def _new_decoder() -> lzma.LZMADecompressor:
        return lzma.LZMADecompressor(lzma.FORMAT_XZ, memlimit=MAX_XZ_MEMORY)

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self._position

    def seek(self, offset: int, whence: int = os.SEEK_SET) -> int:
        if whence == os.SEEK_CUR:
            offset += self._position
        elif whence != os.SEEK_SET:
            raise io.UnsupportedOperation("seek from the end")
        if offset < self._position:
            self._restart()
        while self._position < offset and self._next(min(CHUNK, offset - self._position)):
            pass
        return self._position

    def readinto(self, buffer: Buffer) -> int:
        view = memoryview(buffer).cast("B")
        data = self._next(len(view))
        view[: len(data)] = data
        return len(data)

    def _next(self, size: int) -> bytes:
        """Up to ``size`` bytes; none only at the end of the file."""
        while size:
            packed = b""
            if self._decoder.eof:  # another stream can follow, after zeros
                packed = self._decoder.unused_data.lstrip(b"\0")
                while not packed:
                    packed = self._file.read(CHUNK)
                    if not packed:
                        return b""
                    packed = packed.lstrip(b"\0")
                self._decoder = self._new_decoder()
            elif self._decoder.needs_input:
                packed = self._file.read(CHUNK)
                if not packed:
                    raise EOFError("the file ends too early")
            try:
                data = self._decoder.decompress(packed, size)
            except lzma.LZMAError as e:
                if "limit" not in str(e):
                    raise
                raise _too_large(
                    f"it needs more than {MAX_XZ_MEMORY >> 20} MiB of memory to unpack"
                ) from None
            if data:
                self._position += len(data)
                return data
        return b""

    def close(self) -> None:
        self._file.close()
        super().close()


_TAR_OPENERS: dict[str, Callable[[Path], object]] = {
    "tar.xz": lambda path: io.BufferedReader(_XzFile(path.open("rb")), CHUNK),
    "tar.gz": gzip.open,
    "tar.bz2": bz2.open,
    "tar.zst": zstd.open,
}
_MAGIC = {
    b"PK\x03\x04": "zip",
    b"PK\x05\x06": "zip",
    b"\xfd7zXZ\x00": "tar.xz",
    b"\x1f\x8b": "tar.gz",
    b"BZh": "tar.bz2",
    b"\x28\xb5\x2f\xfd": "tar.zst",
}
_7Z_MAGIC = b"7z\xbc\xaf\x27\x1c"
#: What a damaged archive raises besides an ``OSError`` without an error number. ``RuntimeError``:
#: a zip method that Python lacks; ``ValueError`` and ``OverflowError``: numbers out of range.
_BROKEN = (
    tarfile.TarError,
    zipfile.BadZipFile,
    EOFError,
    lzma.LZMAError,
    zlib.error,
    zstd.ZstdError,
    struct.error,
    ValueError,
    OverflowError,
    RuntimeError,
)

#: The bit of an encrypted entry in ``ZipInfo.flag_bits``.
_ZIP_ENCRYPTED = 1

_PROGRAMS = ("ffmpeg", "ffprobe")
#: Enough of a program for its system and processor.
_HEAD = 4096
_LABELS = {
    "linux-x64": "Linux x64",
    "linux-arm64": "Linux arm64",
    "windows-x64": "Windows x64",
}
#: The processor by the word size and machine of an ELF file, and by the machine of a PE file.
_ELF_MACHINES = {(2, 62): "x64", (2, 183): "arm64", (1, 3): "x86 (32-bit)", (1, 40): "ARM (32-bit)"}
_PE_MACHINES = {0x8664: "x64", 0xAA64: "arm64", 0x14C: "x86 (32-bit)"}
_ELF_FREEBSD = 9
_MACH_O = (b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe", b"\xca\xfe\xba\xbe")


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


def _unsafe(message: str) -> FetchError:
    return FetchError(message, code=ARCHIVE_UNSAFE)


def _too_large(message: str) -> FetchError:
    return FetchError(message, code=ARCHIVE_TOO_LARGE)


def member_path(name: str, root: str | None) -> PurePosixPath:
    """The safe relative path of an archive member. Every member must be inside the folder
    ``root`` (``None``: an archive without a top folder); absolute paths, drive letters,
    backslashes, NUL, ``..``, ``:`` (NTFS streams) and names that Windows reserves are refused,
    on every system. :raises FetchError:"""
    if not name or name.startswith("/") or "\\" in name or "\x00" in name or DRIVE_RE.match(name):
        raise _unsafe(f"unsafe archive member name: {name[:MAX_NAME]!r}")
    if len(name) > MAX_NAME:
        raise _unsafe(f"unsafe archive member name: {name[:80]!r}… is too long")
    parts = [part for part in name.split("/") if part not in ("", ".")]
    # isreserved() takes "a:" for a drive and does not look at it.
    if not parts or any(p == ".." or ":" in p or ntpath.isreserved(p) for p in parts):
        raise _unsafe(f"unsafe archive member name: {name!r}")
    if root is not None and parts[0] != root:
        raise _unsafe(f"archive member {name!r} is outside the folder {root!r}")
    return PurePosixPath(*parts)


class _LimitedReader(io.RawIOBase):
    """The bytes of an archive (a tar's after decompression), read in steps that see a cancel
    and the end of the time. While ``budget`` is set, no more than that is read into memory."""

    def __init__(self, raw: IO[bytes], cancel: CancelToken) -> None:
        self._raw = raw
        self._cancel = cancel
        self._deadline = time.monotonic() + MAX_SECONDS
        self.budget: int | None = MAX_HEADERS

    def check(self) -> None:
        check_cancel(self._cancel)
        if time.monotonic() > self._deadline:
            raise _too_large(f"it takes longer than {MAX_SECONDS / 60:g} minutes to read")

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def read(self, size: int | None = -1) -> bytes:
        self.check()
        size = -1 if size is None else size
        if self.budget is None:
            return self._raw.read(size)
        limit = self.budget + 1
        data = self._raw.read(limit if size < 0 else min(size, limit))
        self.budget -= len(data)
        if self.budget < 0:
            raise _too_large(f"its list of files is larger than {MAX_HEADERS >> 20} MiB")
        return data

    def seek(self, offset: int, whence: int = os.SEEK_SET) -> int:
        # A seek in compressed data decompresses everything on the way.
        if whence == os.SEEK_SET:
            while offset - self._raw.tell() > 16 * CHUNK:
                self.check()
                at = self._raw.tell()
                if self._raw.seek(16 * CHUNK, os.SEEK_CUR) == at:
                    break
        self.check()
        return self._raw.seek(offset, whence)

    def tell(self) -> int:
        return self._raw.tell()

    def close(self) -> None:
        self._raw.close()
        super().close()


@dataclass(slots=True)
class _Member:
    path: PurePosixPath
    kind: Literal["file", "dir", "link", "hardlink"]
    info: tarfile.TarInfo | zipfile.ZipInfo
    link: str = ""
    """Where a link points, as the archive says it."""
    head: bytes = b""
    """The start of a file that has the name of a program."""


@dataclass(slots=True)
class _Contents:
    """The members of an archive, checked while they are read and by :meth:`check`."""

    root: str | None
    members: list[_Member] = field(default_factory=list)
    _sizes: dict[PurePosixPath, int] = field(default_factory=dict)
    _count: int = 0
    _total: int = 0

    def add(
        self,
        info: tarfile.TarInfo | zipfile.ZipInfo,
        name: str,
        kind: Literal["file", "dir", "link", "hardlink"],
        *,
        size: int = 0,
        link: str = "",
    ) -> _Member | None:
        """``None`` for an entry of the archive's top itself (``./``)."""
        self._count += 1
        if self._count > MAX_MEMBERS:
            raise _too_large(f"it has more than {MAX_MEMBERS} files")
        if kind == "dir" and not name.startswith("/") and set(name.split("/")) <= {"", "."}:
            return None
        path = member_path(name, self.root)
        if kind == "link":
            _check_link_target(path, link)
        elif kind == "hardlink":
            target = member_path(link, self.root)
            if target not in self._sizes:
                raise _unsafe(f"the link {path} -> {link!r} points at no file before it")
            size = self._sizes[target]  # copied where the file system has no hard links
        self._total += size
        if self._total > MAX_UNPACKED:
            raise _too_large(f"it is larger than {MAX_UNPACKED >> 30} GiB when unpacked")
        if kind == "file":
            self._sizes[path] = size
        member = _Member(path, kind, info, link)
        self.members.append(member)
        return member

    def check(self, tick: Callable[[], None]) -> None:
        """Every path is there once, in folders that are folders, and every link stays inside.
        :raises FetchError:"""
        kinds: dict[str, str] = {}
        for member in self.members:
            key = _key(member.path)
            if key in kinds and (kinds[key], member.kind) != ("dir", "dir"):
                raise _unsafe(f"the archive has {member.path} twice")
            kinds[key] = member.kind
        for member in self.members:
            tick()
            for parent in member.path.parents:
                kind = kinds.get(_key(parent), "dir")
                if kind != "dir":
                    what = "file" if kind == "file" else "link"
                    raise _unsafe(f"the archive member {member.path} is inside the {what} {parent}")
        links = {str(m.path): m.link for m in self.members if m.kind == "link"}
        for path in links:
            tick()
            if _resolve(PurePosixPath(path), links, self.root) is None:
                raise _unsafe(
                    f"the link {path} -> {links[path]!r} points outside "
                    f"{'the archive' if self.root is None else repr(self.root)} (or loops)"
                )


def _key(path: PurePosixPath) -> str:
    """The same for two names of one file on this system."""
    return os.path.normcase(str(path))


def _check_link_target(member: PurePosixPath, link: str) -> None:
    """A link's text must be relative; where it points is checked by :func:`_resolve`."""
    if not link or link.startswith("/") or "\\" in link or "\x00" in link or DRIVE_RE.match(link):
        raise _unsafe(f"the link {member} -> {link[:MAX_NAME]!r} is absolute")
    if len(link) > MAX_NAME:
        raise _unsafe(f"the target of the link {member} is too long")


def _resolve(
    link: PurePosixPath, links: Mapping[str, str], root: str | None
) -> PurePosixPath | None:
    """Where ``link`` points, following the archive's other links as the file system does.
    ``None``: outside ``root``, or more than :data:`MAX_LINKS` links (a loop). A path that leaves
    ``root`` on the way is refused even when it comes back by the folder's name, because the
    folder is renamed when it is installed."""
    top = 0 if root is None else 1
    followed = 0

    def walk(parent: Sequence[str], text: str) -> list[str] | None:
        nonlocal followed
        followed += 1
        if followed > MAX_LINKS:
            return None
        parts = list(parent)
        for name in text.split("/"):
            if name in ("", "."):
                continue
            if name == "..":
                if len(parts) <= top:
                    return None
                parts.pop()
                continue
            parts.append(name)
            target = links.get("/".join(parts))
            if target is not None:
                resolved = walk(parts[:-1], target)
                if resolved is None:
                    return None
                parts = resolved
        return parts

    parts = walk(link.parent.parts, links[str(link)])
    return None if parts is None else PurePosixPath(*parts)


class _Tar:
    def __init__(self, archive: Path, fmt: str, root: str | None, cancel: CancelToken) -> None:
        self.reader = _LimitedReader(cast("IO[bytes]", _TAR_OPENERS[fmt](archive)), cancel)
        try:
            self._tar = tarfile.TarFile(fileobj=cast("IO[bytes]", self.reader))
            self.contents = _Contents(root)
            for info in self._tar:
                self._add(info)
            self.reader.budget = None
        except BaseException:
            self.reader.close()
            raise

    def _add(self, info: tarfile.TarInfo) -> None:
        # Each member has a copy of the archive's global headers.
        info.pax_headers = {}
        if info.issym():
            self.contents.add(info, info.name, "link", link=info.linkname)
        elif info.islnk():
            self.contents.add(info, info.name, "hardlink", link=info.linkname)
        elif info.isdir():
            self.contents.add(info, info.name, "dir")
        elif info.isfile() and not info.issparse():
            member = self.contents.add(info, info.name, "file", size=info.size)
            if member is not None and member.path.stem in _PROGRAMS:
                file = self._tar.extractfile(info)
                assert file is not None
                member.head = file.read(_HEAD)
        else:
            raise _unsafe(f"unsupported archive member type: {info.name!r}")

    def extract(self, member: _Member, dest: Path) -> None:
        # The "data" filter repeats the checks above and drops setuid, setgid and group and
        # other write bits; it keeps the executable bits.
        self._tar.extract(cast("tarfile.TarInfo", member.info), dest, filter="data")


#: Python before 3.14.8 unpacks a whole bzip2, LZMA or Zstandard member at the first read.
_ZIP_READS_ARE_BOUNDED = sys.version_info >= (3, 14, 8)
_PLAIN_ZIP = (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)


class _Zip:
    def __init__(self, archive: Path, root: str | None, cancel: CancelToken) -> None:
        self.reader = _LimitedReader(archive.open("rb"), cancel)
        try:
            self._zip = zipfile.ZipFile(cast("IO[bytes]", self.reader))
            self.reader.budget = None
            self.contents = _Contents(root)
            for info in self._zip.infolist():
                self._add(info)
        except BaseException:
            self.reader.close()
            raise

    def _add(self, info: zipfile.ZipInfo) -> None:
        kind = stat.S_IFMT(info.external_attr >> 16)
        if kind == stat.S_IFLNK:
            raise _unsafe(f"symbolic link in the zip archive: {info.filename!r}")
        if kind not in (0, stat.S_IFREG, stat.S_IFDIR):
            raise _unsafe(f"unsupported archive member type: {info.filename!r}")
        if info.is_dir():
            self.contents.add(info, info.filename, "dir")
            return
        if info.flag_bits & _ZIP_ENCRYPTED:
            raise FetchError("it is protected by a password", code=ARCHIVE_INVALID)
        if not _ZIP_READS_ARE_BOUNDED and info.compress_type not in _PLAIN_ZIP:
            raise FetchError(
                "it is packed with a method that this version of Python cannot open safely. "
                "Update Python to 3.14.8 or newer",
                code=ARCHIVE_INVALID,
            )
        member = self.contents.add(info, info.filename, "file", size=info.file_size)
        if member is not None and member.path.stem in _PROGRAMS:
            with self._zip.open(info) as file:
                member.head = file.read(_HEAD)

    def extract(self, member: _Member, dest: Path) -> None:
        info = cast("zipfile.ZipInfo", member.info)
        target = dest.joinpath(*member.path.parts)
        if member.kind == "dir":
            target.mkdir(parents=True, exist_ok=True)
            return
        target.parent.mkdir(parents=True, exist_ok=True)
        with self._zip.open(info) as src, target.open("wb") as dst:
            shutil.copyfileobj(src, dst, CHUNK)
        if os.name == "posix" and (info.external_attr >> 16) & 0o111:
            target.chmod(0o755)


@contextlib.contextmanager
def _opened(
    archive: Path, fmt: str, root: str | None, cancel: CancelToken
) -> Iterator[_Tar | _Zip]:
    """The archive with its members read. What the body finds wrong with it becomes a
    :class:`FetchError` with the archive's name too."""
    try:
        opened = _Zip(archive, root, cancel) if fmt == "zip" else _Tar(archive, fmt, root, cancel)
        with contextlib.closing(opened.reader):
            yield opened
    except FetchError as e:
        raise FetchError(f"{archive.name}: {e}", code=e.code) from None
    except (*_BROKEN, OSError) as e:
        if isinstance(e, OSError) and e.errno is not None:  # the disk, not the archive
            raise
        raise FetchError(
            f"{archive.name} is not a valid {fmt} archive: {e}", code=ARCHIVE_INVALID
        ) from e


def safe_extract(
    archive: Path, fmt: str, root: str | None, dest: Path, cancel: CancelToken
) -> None:
    """Extract ``archive`` (its format as :func:`archive_format` names it) into ``dest``; every
    member is checked before a file is written. ``root``: the top folder that every member must
    be in. :raises FetchError: an unsafe member, an archive that is too large or that cannot be
    read."""
    with _opened(archive, fmt, root, cancel) as opened:
        opened.contents.check(opened.reader.check)
        for member in opened.contents.members:
            check_cancel(cancel)
            opened.extract(member, dest)


def archive_format(path: Path) -> str:
    """``zip``, ``tar.xz``, ``tar.gz``, ``tar.bz2`` or ``tar.zst``, by the first bytes of the
    file whatever its name is. :raises FetchError: anything else."""
    with path.open("rb") as f:
        start = f.read(8)
    if start.startswith(_7Z_MAGIC):
        raise FetchError(f"{path.name} is a 7z archive, which Reframe cannot open", code=ARCHIVE_7Z)
    for magic, fmt in _MAGIC.items():
        if start.startswith(magic):
            return fmt
    raise FetchError(
        f"{path.name} is not a zip file or a compressed tar archive (xz, gz, bz2, zstd)",
        code=ARCHIVE_INVALID,
    )


@dataclass(frozen=True, slots=True)
class FoundPrograms:
    """Where ffmpeg and ffprobe are in an archive."""

    root: str | None
    """The one folder that everything is in, if there is one."""
    ffmpeg: str
    """Relative to the root."""
    ffprobe: str


def find_programs(archive: Path, fmt: str, platform: str, cancel: CancelToken) -> FoundPrograms:
    """The one folder of ``archive`` with both programs, for a computer of ``platform``. Nothing
    is written and nothing runs. :raises FetchError: why the archive cannot be installed here."""
    name = archive.name
    with _opened(archive, fmt, None, cancel) as opened:
        contents = opened.contents
        root = contents.root = _top_folder(contents.members)
        contents.check(opened.reader.check)
    files = {m.path: m for m in contents.members if m.kind == "file"}
    pairs = _pairs(files)
    if not pairs:  # a program can be a link to a file with another name
        pairs = _pairs({m.path: m for m in contents.members if m.kind != "dir"})
    if not pairs:
        raise _incomplete(name, files)
    if len(pairs) > 1:
        folders = ", ".join(sorted({str(pair[0].parent) for pair in pairs})[:5])
        raise FetchError(
            f"{name} has more than one ffmpeg with an ffprobe (in {folders})",
            code=ARCHIVE_AMBIGUOUS,
        )
    [pair] = pairs
    for path in pair:
        found = _system(files[path].head) if path in files else None
        if found is None and (path.suffix == ".exe") != platform.startswith("windows"):
            found = "Windows" if path.suffix else "another system than Windows"
        if found is not None and found != _LABELS[platform]:
            raise FetchError(
                f"{name} is an FFmpeg build for {found}, and this computer needs one for "
                f"{_LABELS[platform]}",
                code=ARCHIVE_WRONG_SYSTEM,
            )
    ffmpeg, ffprobe = (str(path if root is None else path.relative_to(root)) for path in pair)
    return FoundPrograms(root, ffmpeg, ffprobe)


def _top_folder(members: Sequence[_Member]) -> str | None:
    tops = {member.path.parts[0] for member in members}
    if len(tops) != 1 or any(len(m.path.parts) == 1 and m.kind != "dir" for m in members):
        return None
    return tops.pop()


def _pairs(files: Mapping[PurePosixPath, _Member]) -> list[tuple[PurePosixPath, PurePosixPath]]:
    """Each ffmpeg that has an ffprobe next to it, with that ffprobe."""
    return [
        (path, probe)
        for path in files
        if path.name in ("ffmpeg", "ffmpeg.exe")
        and (probe := path.with_name("ffprobe" + path.suffix)) in files
    ]


def _incomplete(name: str, files: Mapping[PurePosixPath, _Member]) -> FetchError:
    """Why no folder has both programs."""
    names = {path.name.removesuffix(".exe") for path in files}
    found = [program for program in _PROGRAMS if program in names]
    if not found and any(
        path.name == "configure" and path.with_name("libavcodec") / "avcodec.h" in files
        for path in files
    ):
        return FetchError(
            f"{name} is the source code of FFmpeg, not a build of it", code=ARCHIVE_SOURCE
        )
    if not found:
        why = "has no ffmpeg and no ffprobe in it"
    elif len(found) == 1:
        [other] = set(_PROGRAMS) - set(found)
        why = f"has {found[0]} in it, but no {other}"
    else:
        why = "has ffmpeg and ffprobe in two different folders"
    return FetchError(f"{name} {why}", code=ARCHIVE_INCOMPLETE)


def _system(head: bytes) -> str | None:
    """The system and processor of the program that starts with ``head``; ``None`` when it is no
    program file that this knows, such as a script."""
    if head.startswith(b"\x7fELF") and len(head) >= 20:
        order = ">H" if head[5] == 2 else "<H"
        [machine] = struct.unpack(order, head[18:20])
        system = "FreeBSD" if head[7] == _ELF_FREEBSD else "Linux"
        return f"{system} {_ELF_MACHINES.get((head[4], machine), 'on another processor')}"
    if head.startswith(_MACH_O):
        return "macOS"
    if head.startswith(b"MZ") and len(head) >= 64:
        [at] = struct.unpack("<I", head[60:64])
        if head[at : at + 4] == b"PE\0\0" and len(head) >= at + 6:
            [machine] = struct.unpack("<H", head[at + 4 : at + 6])
            return f"Windows {_PE_MACHINES.get(machine, 'on another processor')}"
    return None
