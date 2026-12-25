"""Finding the programs in an FFmpeg archive that nobody described, what is refused, and the
limits of what is read. The archives are made here; no program in them runs."""

from __future__ import annotations

import bz2
import gzip
import io
import lzma
import random
import struct
import tarfile
import warnings
import zipfile
import zlib
from collections.abc import Callable, Sequence
from compression import zstd
from pathlib import Path

import pytest

from reframe.tools import archive as archive_module
from reframe.tools.archive import (
    ARCHIVE_7Z,
    ARCHIVE_AMBIGUOUS,
    ARCHIVE_INCOMPLETE,
    ARCHIVE_INVALID,
    ARCHIVE_SOURCE,
    ARCHIVE_TOO_LARGE,
    ARCHIVE_UNSAFE,
    ARCHIVE_WRONG_SYSTEM,
    FetchError,
    FoundPrograms,
    Stopped,
    archive_format,
    find_programs,
    safe_extract,
)
from reframe.tools.runner import CancelToken
from reframe_testing.builds import elf_program
from reframe_testing.fetch_server import POSIX_ONLY, tar_dir, tar_file, tar_link

Entry = tuple[tarfile.TarInfo, bytes | None]

COMPRESS: dict[str, Callable[[bytes], bytes]] = {
    "tar.xz": lzma.compress,
    "tar.gz": gzip.compress,
    "tar.bz2": bz2.compress,
    "tar.zst": zstd.compress,
}
LINUX = elf_program()


def elf(machine: int, *, wide: bool = True, osabi: int = 0) -> bytes:
    data = bytearray(elf_program(wide=wide))
    data[7] = osabi
    data[18:20] = struct.pack("<H", machine)
    return bytes(data)


def pe(machine: int) -> bytes:
    head = b"MZ".ljust(60, b"\0") + struct.pack("<I", 128)
    return head.ljust(128, b"\0") + b"PE\0\0" + struct.pack("<H", machine) + bytes(200)


def tar(entries: Sequence[Entry]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tf:
        for info, data in entries:
            if data is not None:
                info.size = len(data)
            tf.addfile(info, None if data is None else io.BytesIO(data))
    return buf.getvalue()


def zipped(files: dict[str, bytes], method: int = zipfile.ZIP_DEFLATED) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", method) as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buf.getvalue()


def build(folder: str = "build/bin/", program: bytes = LINUX, suffix: str = "") -> list[Entry]:
    return [(tar_file(f"{folder}{name}{suffix}", 0o755), program) for name in ("ffmpeg", "ffprobe")]


def write(tmp_path: Path, data: bytes, name: str = "some file") -> Path:
    path = tmp_path / name
    path.write_bytes(data)
    return path


def find(path: Path, platform: str = "linux-x64") -> FoundPrograms:
    return find_programs(path, archive_format(path), platform, CancelToken())


def refusal(tmp_path: Path, data: bytes, platform: str = "linux-x64") -> tuple[str | None, str]:
    with pytest.raises(FetchError) as caught:
        find(write(tmp_path, data), platform)
    return caught.value.code, str(caught.value)


@pytest.mark.parametrize("fmt", [*COMPRESS, "zip"])
def test_each_format_is_known_by_its_content_and_unpacked(tmp_path: Path, fmt: str) -> None:
    files = {"build/bin/ffmpeg": LINUX, "build/bin/ffprobe": LINUX, "build/doc/a.txt": b"text"}
    if fmt == "zip":
        data = zipped(files)
    else:
        data = COMPRESS[fmt](tar([(tar_file(name, 0o755), body) for name, body in files.items()]))
    path = write(tmp_path, data, "wrong-name.7z")
    assert archive_format(path) == fmt
    found = find(path)
    assert found == FoundPrograms("build", "bin/ffmpeg", "bin/ffprobe")
    dest = tmp_path / "out"
    dest.mkdir()
    safe_extract(path, fmt, found.root, dest, CancelToken())
    unpacked = {p.relative_to(dest).as_posix(): p.read_bytes() for p in dest.rglob("*.*")}
    assert unpacked == {"build/doc/a.txt": b"text"}
    assert (dest / "build" / "bin" / "ffmpeg").read_bytes() == LINUX


@pytest.mark.parametrize(
    ("entries", "expected"),
    [
        (build("build/bin/"), FoundPrograms("build", "bin/ffmpeg", "bin/ffprobe")),
        (build("build/"), FoundPrograms("build", "ffmpeg", "ffprobe")),
        (build("a/usr/lib/x/"), FoundPrograms("a", "usr/lib/x/ffmpeg", "usr/lib/x/ffprobe")),
        # Nothing but the two programs, as jellyfin-ffmpeg's portable archives.
        (build(""), FoundPrograms(None, "ffmpeg", "ffprobe")),
        # What "tar -c ." writes.
        (
            [(tar_dir("."), None), (tar_dir("./bin"), None), *build("./bin/")],
            FoundPrograms("bin", "ffmpeg", "ffprobe"),
        ),
        (
            [*build("build/bin/"), (tar_file("README"), b"")],
            FoundPrograms(None, "build/bin/ffmpeg", "build/bin/ffprobe"),
        ),
    ],
    ids=["bin", "one-folder", "deep", "flat", "dot", "beside-a-file"],
)
def test_the_programs_are_found_in_any_folder(
    tmp_path: Path, entries: list[Entry], expected: FoundPrograms
) -> None:
    path = write(tmp_path, gzip.compress(tar(entries)))
    assert find(path) == expected
    dest = tmp_path / "out"
    dest.mkdir()
    safe_extract(path, "tar.gz", expected.root, dest, CancelToken())
    root = dest if expected.root is None else dest / expected.root
    assert (root / expected.ffmpeg).is_file()
    assert (root / expected.ffprobe).is_file()


def test_a_program_can_be_a_link_and_a_real_one_goes_before_links(tmp_path: Path) -> None:
    linked = [
        (tar_file("b/bin/ffmpeg-9", 0o755), LINUX),
        (tar_link("b/bin/ffmpeg", "ffmpeg-9"), None),
        (tar_file("b/bin/ffprobe", 0o755), LINUX),
    ]
    expected = FoundPrograms("b", "bin/ffmpeg", "bin/ffprobe")
    assert find(write(tmp_path, gzip.compress(tar(linked)))) == expected
    twice = [
        *build("b/bin/"),
        (tar_link("b/ffmpeg", "bin/ffmpeg"), None),
        (tar_link("b/ffprobe", "bin/ffprobe"), None),
    ]
    assert find(write(tmp_path, gzip.compress(tar(twice)))) == expected


@pytest.mark.parametrize("platform", ["linux-x64", "linux-arm64", "windows-x64"])
def test_a_build_for_this_computer_is_taken(tmp_path: Path, platform: str) -> None:
    program = {"linux-x64": elf(62, osabi=3), "linux-arm64": elf(183), "windows-x64": pe(0x8664)}
    suffix = ".exe" if platform.startswith("windows") else ""
    entries = build(program=program[platform], suffix=suffix)
    found = find(write(tmp_path, gzip.compress(tar(entries))), platform)
    assert found == FoundPrograms("build", f"bin/ffmpeg{suffix}", f"bin/ffprobe{suffix}")


@pytest.mark.parametrize(
    ("program", "suffix", "platform", "system"),
    [
        (elf(183), "", "linux-x64", "Linux arm64"),
        (elf(62), "", "linux-arm64", "Linux x64"),
        (elf(3, wide=False), "", "linux-x64", "Linux x86 (32-bit)"),
        (elf(243), "", "linux-x64", "Linux on another processor"),
        (elf(62, osabi=9), "", "linux-x64", "FreeBSD x64"),
        (b"\xcf\xfa\xed\xfe" + bytes(60), "", "linux-x64", "macOS"),
        (pe(0x8664), ".exe", "linux-x64", "Windows x64"),
        (b"MZ no header", ".exe", "linux-x64", "Windows"),
        (pe(0xAA64), ".exe", "windows-x64", "Windows arm64"),
        (pe(0x14C), ".exe", "windows-x64", "Windows x86 (32-bit)"),
        (elf(62), "", "windows-x64", "Linux x64"),
        (b"#!/bin/sh\n", "", "windows-x64", "another system than Windows"),
    ],
)
def test_a_build_for_another_computer_is_refused(
    tmp_path: Path, program: bytes, suffix: str, platform: str, system: str
) -> None:
    data = gzip.compress(tar(build(program=program, suffix=suffix)))
    wanted = {
        "linux-x64": "Linux x64",
        "linux-arm64": "Linux arm64",
        "windows-x64": "Windows x64",
    }[platform]
    assert refusal(tmp_path, data, platform) == (
        ARCHIVE_WRONG_SYSTEM,
        f"some file is an FFmpeg build for {system}, and this computer needs one for {wanted}",
    )


def test_one_program_for_another_computer_is_enough_to_refuse(tmp_path: Path) -> None:
    entries = [(tar_file("ffmpeg"), LINUX), (tar_file("ffprobe"), elf(183))]
    assert refusal(tmp_path, gzip.compress(tar(entries)))[0] == ARCHIVE_WRONG_SYSTEM


SOURCE = {"ffmpeg-9.1/configure": b"#!/bin/sh", "ffmpeg-9.1/libavcodec/avcodec.h": b"/* */"}


@pytest.mark.parametrize(
    ("files", "code", "message"),
    [
        ({"a/readme": b""}, ARCHIVE_INCOMPLETE, "has no ffmpeg and no ffprobe in it"),
        ({"a/ffmpeg": LINUX}, ARCHIVE_INCOMPLETE, "has ffmpeg in it, but no ffprobe"),
        ({"a/ffprobe.exe": b"MZ"}, ARCHIVE_INCOMPLETE, "has ffprobe in it, but no ffmpeg"),
        (
            {"a/ffmpeg": LINUX, "b/ffprobe": LINUX},
            ARCHIVE_INCOMPLETE,
            "has ffmpeg and ffprobe in two different folders",
        ),
        (
            {f"{d}/{name}": LINUX for d in ("a/x", "a/y") for name in ("ffmpeg", "ffprobe")},
            ARCHIVE_AMBIGUOUS,
            "has more than one ffmpeg with an ffprobe (in a/x, a/y)",
        ),
        (SOURCE, ARCHIVE_SOURCE, "is the source code of FFmpeg, not a build of it"),
        # The headers of a build are no source code.
        (
            {"a/include/libavcodec/avcodec.h": b""},
            ARCHIVE_INCOMPLETE,
            "has no ffmpeg and no ffprobe in it",
        ),
    ],
)
@pytest.mark.parametrize("fmt", ["zip", "tar"])
def test_an_archive_that_is_no_single_build_is_refused(
    tmp_path: Path, files: dict[str, bytes], code: str, message: str, fmt: str
) -> None:
    if fmt == "zip":
        data = zipped(files)
    else:
        data = gzip.compress(tar([(tar_file(name), body) for name, body in files.items()]))
    assert refusal(tmp_path, data) == (code, f"some file {message}")


@pytest.mark.parametrize(
    ("data", "code", "message"),
    [
        (b"7z\xbc\xaf\x27\x1c\0\4" + bytes(40), ARCHIVE_7Z, "a 7z archive"),
        (b"", ARCHIVE_INVALID, "is not a zip file or a compressed tar"),
        (b"<html>not found</html>", ARCHIVE_INVALID, "is not a zip file or a compressed tar"),
        (tar(build()), ARCHIVE_INVALID, "is not a zip file or a compressed tar"),
        (lzma.compress(b"only text"), ARCHIVE_INVALID, "is not a valid tar.xz archive"),
        (zipped({"a": b"x"})[:-10], ARCHIVE_INVALID, "is not a valid zip archive"),
    ],
    ids=["7z", "empty", "web-page", "plain-tar", "no-tar", "cut-zip"],
)
def test_what_is_no_readable_archive_is_refused(
    tmp_path: Path, data: bytes, code: str, message: str
) -> None:
    found, text = refusal(tmp_path, data)
    assert (found, message in text) == (code, True), text


@pytest.mark.parametrize("fmt", COMPRESS)
def test_an_incomplete_download_is_refused(tmp_path: Path, fmt: str) -> None:
    data = COMPRESS[fmt](tar(build(program=random.Random(1).randbytes(9000))))
    code, message = refusal(tmp_path, data[:-3000])
    assert (code, f"some file is not a valid {fmt} archive" in message) == (ARCHIVE_INVALID, True)


def test_a_zip_method_that_python_does_not_have_is_refused(tmp_path: Path) -> None:
    data = bytearray(zipped({"ffmpeg": LINUX, "ffprobe": LINUX}))
    for signature, at in ((b"PK\x03\x04", 8), (b"PK\x01\x02", 10)):
        data[data.index(signature) + at] = 9  # Deflate64
    assert refusal(tmp_path, bytes(data))[0] == ARCHIVE_INVALID


def test_an_encrypted_zip_is_refused(tmp_path: Path) -> None:
    data = bytearray(zipped({"ffmpeg": LINUX, "ffprobe": LINUX}))
    at = -1
    while (at := data.find(b"PK\x01\x02", at + 1)) >= 0:
        data[at + 8] |= 1
    code, message = refusal(tmp_path, bytes(data))
    assert (code, "protected by a password" in message) == (ARCHIVE_INVALID, True)


def test_an_older_python_opens_only_zips_that_it_can_read_in_parts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(archive_module, "_ZIP_READS_ARE_BOUNDED", False)
    files = {"ffmpeg": LINUX, "ffprobe": LINUX}
    for method in (zipfile.ZIP_BZIP2, zipfile.ZIP_LZMA, zipfile.ZIP_ZSTANDARD):
        code, message = refusal(tmp_path, zipped(files, method))
        assert (code, "Update Python" in message) == (ARCHIVE_INVALID, True)
    path = write(tmp_path, zipped(files))
    assert find_programs(path, "zip", "linux-x64", CancelToken()).ffmpeg == "ffmpeg"


def test_a_damaged_file_in_a_zip_is_found_while_it_is_unpacked(tmp_path: Path) -> None:
    data = bytearray(zipped({"a.txt": b"some text"}, zipfile.ZIP_STORED))
    data[data.index(b"some text")] ^= 1
    path = write(tmp_path, bytes(data))
    with pytest.raises(FetchError, match="is not a valid zip archive: Bad CRC-32") as caught:
        safe_extract(path, "zip", None, tmp_path, CancelToken())
    assert caught.value.code == ARCHIVE_INVALID


def special(name: str, kind: bytes) -> tarfile.TarInfo:
    info = tarfile.TarInfo(name)
    info.type = kind
    return info


UNSAFE: dict[str, list[Entry]] = {
    "parent": [(tar_file("build/../../evil"), b"x")],
    "absolute": [(tar_file("/tmp/evil"), b"x")],
    "drive": [(tar_file("C:/evil"), b"x")],
    "backslash": [(tar_file("build\\..\\evil"), b"x")],
    "stream": [(tar_file("build/bin/a:b"), b"x")],
    "device-name": [(tar_file("build/NUL.txt"), b"x")],
    "trailing-dot": [(tar_file("build/evil."), b"x")],
    "wildcard": [(tar_file("build/a*"), b"x")],
    "long-name": [(tar_file("build/" + "a/" * 600), b"x")],
    "link-out": [(tar_link("build/x", "../../evil"), None)],
    "link-out-of-the-folder": [(tar_link("build/x", "../build/bin"), None)],
    "link-absolute": [(tar_link("build/x", "/etc/passwd"), None)],
    "link-loop": [(tar_link("build/x", "y"), None), (tar_link("build/y", "x"), None)],
    "hardlink-out": [(tar_link("build/x", "../../evil", hard=True), None)],
    "hardlink-to-nothing": [(tar_link("build/x", "build/nothing", hard=True), None)],
    "member-in-a-link": [(tar_link("build/x", "bin"), None), (tar_file("build/x/a"), b"x")],
    "member-in-a-file": [(tar_file("build/bin/ffmpeg/x"), b"x")],
    "duplicate": [(tar_file("build/./bin/ffmpeg"), b"another")],
    "file-and-folder": [(tar_dir("build/bin/ffmpeg"), None)],
    "device": [(special("build/dev", tarfile.CHRTYPE), None)],
    "fifo": [(special("build/pipe", tarfile.FIFOTYPE), None)],
    "sparse": [(special("build/sparse", tarfile.GNUTYPE_SPARSE), b"")],
}


@pytest.mark.parametrize("case", sorted(UNSAFE))
def test_an_unsafe_member_is_refused_before_anything_is_written(tmp_path: Path, case: str) -> None:
    data = gzip.compress(tar([*build(), *UNSAFE[case]]))
    assert refusal(tmp_path, data)[0] == ARCHIVE_UNSAFE
    dest = tmp_path / "a" / "out"
    dest.mkdir(parents=True)
    with pytest.raises(FetchError) as caught:
        safe_extract(tmp_path / "some file", "tar.gz", "build", dest, CancelToken())
    assert caught.value.code == ARCHIVE_UNSAFE
    assert list((tmp_path / "a").rglob("*")) == [dest]


@pytest.mark.parametrize("mode", [0o120777, 0o020666])
def test_a_link_or_device_in_a_zip_is_refused(tmp_path: Path, mode: int) -> None:
    buf = io.BytesIO(zipped({"ffmpeg": LINUX, "ffprobe": LINUX}))
    with zipfile.ZipFile(buf, "a") as zf:
        info = zipfile.ZipInfo("x")
        info.create_system = 3
        info.external_attr = mode << 16
        zf.writestr(info, "../../evil")
    assert refusal(tmp_path, buf.getvalue())[0] == ARCHIVE_UNSAFE


def test_a_duplicate_in_a_zip_is_refused(tmp_path: Path) -> None:
    buf = io.BytesIO(zipped({"ffmpeg": LINUX, "ffprobe": LINUX}))
    with warnings.catch_warnings(action="ignore"), zipfile.ZipFile(buf, "a") as zf:
        zf.writestr("ffmpeg", b"another")
    assert refusal(tmp_path, buf.getvalue())[0] == ARCHIVE_UNSAFE


@POSIX_ONLY
def test_links_without_a_top_folder_stay_inside_the_archive(tmp_path: Path) -> None:
    good = [(tar_file("lib/a.so.1"), b"x"), (tar_link("bin/a.so", "../lib/a.so.1"), None)]
    path = write(tmp_path, gzip.compress(tar(good)))
    dest = tmp_path / "a" / "out"
    dest.mkdir(parents=True)
    safe_extract(path, "tar.gz", None, dest, CancelToken())
    assert (dest / "bin" / "a.so").read_bytes() == b"x"
    write(tmp_path, gzip.compress(tar([(tar_link("bin/a.so", "../../b"), None)])))
    with pytest.raises(FetchError, match="points outside the archive"):
        safe_extract(path, "tar.gz", None, dest, CancelToken())


def test_links_that_multiply_are_refused_quickly(tmp_path: Path) -> None:
    """Each link goes through the next one many times: 60 ** 30 steps without a limit."""
    entries: list[Entry] = [(tar_dir("b/d"), None)]
    entries += [(tar_link(f"b/l{i}", f"l{i + 1}/../" * 60 + "d"), None) for i in range(30)]
    entries.append((tar_link("b/l30", "d"), None))
    assert refusal(tmp_path, gzip.compress(tar(entries)))[0] == ARCHIVE_UNSAFE


def _claims(size: int) -> bytes:
    """The header of a file of ``size`` bytes, and nothing after it."""
    info = tar_file("build/huge")
    info.size = size
    return info.tobuf()


def test_an_archive_that_is_too_large_when_unpacked_is_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = gzip.compress(_claims(archive_module.MAX_UNPACKED + 1))
    code, message = refusal(tmp_path, data)
    assert (code, message) == (
        ARCHIVE_TOO_LARGE,
        "some file: it is larger than 2 GiB when unpacked",
    )
    monkeypatch.setattr(archive_module, "MAX_UNPACKED", 3 * len(LINUX) - 1)
    files = {"ffmpeg": LINUX, "ffprobe": LINUX}
    find(write(tmp_path, zipped(files)))
    assert refusal(tmp_path, zipped(files | {"x": LINUX}))[0] == ARCHIVE_TOO_LARGE
    # A hard link counts as a copy.
    linked = [*build(""), (tar_link("x", "ffmpeg", hard=True), None)]
    assert refusal(tmp_path, gzip.compress(tar(linked)))[0] == ARCHIVE_TOO_LARGE


def test_too_many_members_are_refused(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(archive_module, "MAX_MEMBERS", 2)
    find(write(tmp_path, gzip.compress(tar(build()))))
    data = gzip.compress(tar([*build(), (tar_file("build/x"), b"")]))
    assert refusal(tmp_path, data)[0] == ARCHIVE_TOO_LARGE


@pytest.mark.parametrize("fmt", ["pax", "zip"])
def test_a_huge_list_of_files_is_not_read_into_memory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, fmt: str
) -> None:
    monkeypatch.setattr(archive_module, "MAX_HEADERS", 1 << 20)
    if fmt == "pax":
        header = special("x", tarfile.XHDTYPE)
        header.size = 7 << 30
        data = gzip.compress(header.tobuf() + bytes(4 << 20))
    else:
        data = zipped({f"{i:0200}": b"" for i in range(5000)})
    code, message = refusal(tmp_path, data)
    assert (code, "list of files is larger than 1 MiB" in message) == (ARCHIVE_TOO_LARGE, True)


def _asks_for(data: bytes, size_code: int) -> bytes:
    """The xz file ``data`` with another dictionary size in the header of its first block."""
    length = (data[12] + 1) * 4
    header = bytearray(data[12 : 12 + length])
    header[header.index(b"\x21\x01") + 2] = size_code
    header[-4:] = struct.pack("<I", zlib.crc32(header[:-4]))
    return data[:12] + header + data[12 + length :]


def test_an_xz_file_cannot_ask_for_any_amount_of_memory(tmp_path: Path) -> None:
    data = lzma.compress(tar(build()))
    # 256 MiB is what BtbN's builds ask for.
    assert find(write(tmp_path, _asks_for(data, 32))).root == "build"
    code, message = refusal(tmp_path, _asks_for(data, 35))
    assert (code, "more than 512 MiB of memory" in message) == (ARCHIVE_TOO_LARGE, True)


def test_an_xz_file_of_several_streams_is_read_to_its_end(tmp_path: Path) -> None:
    data = tar([*build(program=LINUX + bytes(3 << 20)), (tar_file("build/x"), b"end")])
    cut = len(data) // 2
    path = write(tmp_path, lzma.compress(data[:cut]) + bytes(8) + lzma.compress(data[cut:]))
    dest = tmp_path / "out"
    dest.mkdir()
    safe_extract(path, "tar.xz", find(path).root, dest, CancelToken())
    assert (dest / "build" / "x").read_bytes() == b"end"
    assert (dest / "build/bin/ffprobe").read_bytes() == LINUX + bytes(3 << 20)


def test_reading_takes_a_limited_time_and_ends_at_a_cancel(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = write(tmp_path, gzip.compress(tar(build())))
    cancel = CancelToken()
    cancel.cancel()
    with pytest.raises(Stopped):
        find_programs(path, "tar.gz", "linux-x64", cancel)
    monkeypatch.setattr(archive_module, "MAX_SECONDS", -1.0)
    code, message = refusal(tmp_path, path.read_bytes())
    assert (code, "to read" in message) == (ARCHIVE_TOO_LARGE, True)
