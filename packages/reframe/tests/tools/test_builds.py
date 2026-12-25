"""``reframe.tools.builds``: ids, folders, the list of installed builds, their library path, and
taking a build out of its folder."""

from __future__ import annotations

import json
import os
import shutil
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from reframe.tools import builds as builds_module
from reframe.tools.archive import FetchError
from reframe.tools.builds import (
    MARKER_NAME,
    build_containing,
    build_dir,
    delete_build,
    file_build_id,
    find_build,
    host_platform,
    is_build_id,
    legacy_dir,
    library_env,
    library_path,
    list_builds,
    move_build,
    remove_stale_work,
    restore_interrupted,
    set_aside,
    tree_size,
)
from reframe.tools.fetch import load_manifest
from reframe_testing import media
from reframe_testing.builds import (
    BUILD_7,
    BUILD_8,
    BUILD_9,
    elf_program,
    install_fake_build,
    program,
)

FILE_BUILD = "file-0123456789ab"


@pytest.mark.parametrize(
    "text",
    [
        BUILD_9,
        BUILD_8,
        "n9.1-20261130",
        "n10.0.12-1-gabcd-20270101",
        FILE_BUILD,
        *(build.version for build in load_manifest().values()),
    ],
)
def test_a_version_with_a_date_is_a_build_id(text: str) -> None:
    assert is_build_id(text)


@pytest.mark.parametrize(
    "text",
    [
        "", ".", "..", "n9.1", "n9.1-7-gb19b76de55", "9.1-20261130", "../n9.1-20261130",
        "n9.1-20261130/..", "n9.1-20261130\n", "N9.1-20261130", "n9.1-7-gXYZW-20261130",
        "file-0123456789AB", "file-0123456789abc", ".fetch-1", "n٩.1-20261130", "7.1-essentials",
        "N-118193-g5f38c82536-20241223",
    ],
)  # fmt: skip
def test_nothing_else_is_a_build_id_or_becomes_a_folder(tmp_path: Path, text: str) -> None:
    assert not is_build_id(text)
    assert find_build(tmp_path, text) is None
    with pytest.raises(FetchError):
        build_dir(tmp_path, text)


def test_the_id_of_a_build_from_a_file() -> None:
    assert file_build_id("0123456789abcdef" * 4) == FILE_BUILD


def test_builds_are_listed_with_the_newest_ffmpeg_first(tmp_path: Path) -> None:
    older_8 = "n8.1.2-34-g9b6c8969e0-20260731"
    for build_id in (BUILD_8, BUILD_7, BUILD_9, older_8):
        install_fake_build(tmp_path, build_id)
    install_fake_build(tmp_path, FILE_BUILD, version="8.1.2-essentials", trust="unknown")
    for other in (".fetch-1", ".remove-1", "notes", "n9.1"):
        (tmp_path / "tools" / "builds" / other).mkdir()
    (tmp_path / "tools" / "builds" / "n1.1-20260101").write_text("a file")
    found = list_builds(tmp_path)
    assert [build.id for build in found] == [BUILD_9, BUILD_8, older_8, FILE_BUILD, BUILD_7]
    assert found[3].version == "8.1.2-essentials"
    assert [build.trust for build in found] == ["pinned"] * 3 + ["unknown", "pinned"]
    assert all(build.problem() is None for build in found)


def test_the_build_of_an_earlier_reframe_is_listed_where_it_is(tmp_path: Path) -> None:
    """A marker of 0.11 has no trust, size or date."""
    old = install_fake_build(
        tmp_path, BUILD_9, legacy=True, build="default", trust=None, size=None, bin_dir=None
    )
    install_fake_build(tmp_path, BUILD_8)
    [first, second] = list_builds(tmp_path)
    assert (first.id, first.path, first.name, first.trust) == (
        BUILD_9, legacy_dir(tmp_path), "default", "pinned",
    )  # fmt: skip
    assert first.problem() is None
    assert first.size() == tree_size(old.path) > 0
    assert second.id == BUILD_8
    found = find_build(tmp_path, BUILD_9)
    assert found is not None
    assert found.path == legacy_dir(tmp_path)


def test_a_build_in_its_own_folder_comes_before_the_same_one_in_tools_ffmpeg(
    tmp_path: Path,
) -> None:
    own = install_fake_build(tmp_path, BUILD_9)
    install_fake_build(tmp_path, BUILD_9, legacy=True)
    [found] = list_builds(tmp_path)
    assert found.path == own.path


def test_a_folder_that_the_user_put_into_tools_ffmpeg_is_not_listed(tmp_path: Path) -> None:
    build = install_fake_build(tmp_path, BUILD_9, legacy=True)
    (build.path / MARKER_NAME).unlink()
    assert list_builds(tmp_path) == []
    (build.path / MARKER_NAME).write_text('{"version": "my own"}')
    assert list_builds(tmp_path) == []


@pytest.mark.parametrize(
    ("damage", "problem"),
    [
        (lambda build: (build / "bin" / program("ffprobe")).unlink(), "ffprobe is missing."),
        (lambda build: shutil.rmtree(build / "bin"), "ffmpeg is missing."),
        (lambda build: (build / MARKER_NAME).unlink(), f"{MARKER_NAME} is missing"),
        (lambda build: (build / MARKER_NAME).write_text("{"), "cannot be read."),
        (lambda build: (build / "lib" / "libavutil.so.60").unlink(), "lib/libavutil.so.60 is"),
    ],
    ids=["ffprobe", "bin", "marker", "broken-marker", "library"],
)
def test_a_damaged_build_is_listed_with_its_problem(
    tmp_path: Path, damage: Callable[[Path], None], problem: str
) -> None:
    build = install_fake_build(tmp_path, BUILD_9)
    (build.path / "lib").mkdir()
    (build.path / "lib" / "libavutil.so.60").write_bytes(b"x")
    marker = json.loads((build.path / MARKER_NAME).read_text())
    marker["files"]["lib/libavutil.so.60"] = "sha256:…"
    (build.path / MARKER_NAME).write_text(json.dumps(marker))
    [intact] = list_builds(tmp_path)
    assert intact.problem() is None
    damage(build.path)
    [found] = list_builds(tmp_path)
    assert found.id == BUILD_9
    assert problem in (found.problem() or "")


def test_a_marker_cannot_name_programs_outside_the_build(tmp_path: Path) -> None:
    install_fake_build(tmp_path, BUILD_9, bin_dir="../../elsewhere")
    [build] = list_builds(tmp_path)
    assert build.tool_dirs() == [build.path / "bin", build.path]


def test_the_build_of_a_program_is_found_through_links(tmp_path: Path) -> None:
    data = tmp_path / "data"
    build = install_fake_build(data, BUILD_9)
    old = install_fake_build(data, BUILD_8, legacy=True)
    link = tmp_path / "ffmpeg"
    link.symlink_to(build.ffmpeg)
    for path, build_id in ((build.ffmpeg, BUILD_9), (link, BUILD_9), (old.ffmpeg, BUILD_8)):
        found = build_containing(data, path)
        assert found is not None
        assert found.id == build_id
    assert build_containing(data, tmp_path / "own" / "ffmpeg") is None
    assert build_containing(data, data / "tools" / "builds") is None


def _program(tmp_path: Path, data: bytes, *, libraries: bool = True) -> Path:
    folder = tmp_path / "build"
    (folder / "bin").mkdir(parents=True)
    (folder / "lib").mkdir()
    if libraries:
        (folder / "lib" / "libavutil.so.60.1").write_bytes(b"x")
    program = folder / "bin" / "ffmpeg"
    program.write_bytes(data)
    return program


@pytest.mark.parametrize("wide", [True, False])
@pytest.mark.parametrize(
    ("paths", "expected"),
    [
        ({"rpath": "-Wl:../lib"}, "-Wl:../lib"),
        ({"runpath": "$ORIGIN/../lib"}, "$ORIGIN/../lib"),
        ({"runpath": "$ORIGIN/../lib", "rpath": "/other"}, "$ORIGIN/../lib"),
        ({}, ""),
    ],
)
def test_the_library_path_is_read_from_the_file(
    tmp_path: Path, wide: bool, paths: dict[str, str], expected: str
) -> None:
    program = _program(tmp_path, elf_program(wide=wide, **paths))
    assert library_path(program) == expected


@pytest.mark.parametrize(
    "data",
    [b"", b"#!/bin/sh\n", b"\x7fELF", b"\x7fELF fake", elf_program(rpath="x")[:150], b"MZ" * 200],
    ids=["empty", "script", "magic", "text", "cut", "windows"],
)
def test_a_file_that_is_no_readable_elf_program_has_no_library_path(
    tmp_path: Path, data: bytes
) -> None:
    program = _program(tmp_path, data)
    assert library_path(program) is None
    assert library_env(program.parents[1], program, environ={}, platform="linux") == {}
    assert library_path(tmp_path / "missing") is None


def test_every_cut_of_a_program_is_read_without_an_error(tmp_path: Path) -> None:
    data = elf_program(rpath="-Wl:../lib")
    program = tmp_path / "ffmpeg"
    for length in range(len(data)):
        program.write_bytes(data[:length])
        found = library_path(program)
        assert found is None or "-Wl:../lib".startswith(found)
    for at in range(16, 176):
        program.write_bytes(data[:at] + b"\xff" * 8 + data[at + 8 :])
        library_path(program)


def test_a_build_with_a_broken_library_path_gets_its_own_libraries_first(tmp_path: Path) -> None:
    program = _program(tmp_path, elf_program(rpath="-Wl:../lib"))
    folder = program.parents[1]
    lib = str(folder / "lib")
    assert library_env(folder, program, environ={}, platform="linux") == {"LD_LIBRARY_PATH": lib}
    own = {"LD_LIBRARY_PATH": "/opt/own/lib"}
    assert library_env(folder, program, environ=own, platform="linux") == {
        "LD_LIBRARY_PATH": f"{lib}:/opt/own/lib"
    }
    assert library_env(folder, program, environ={}, platform="win32") == {}


@pytest.mark.parametrize(
    ("data", "libraries"),
    [
        (elf_program(runpath="$ORIGIN/../lib"), True),
        (elf_program(rpath="${ORIGIN}/../lib"), True),
        (elf_program(rpath="-Wl:../lib"), False),
    ],
    ids=["runpath", "braces", "static"],
)
def test_a_build_that_finds_its_libraries_gets_no_variable(
    tmp_path: Path, data: bytes, libraries: bool
) -> None:
    program = _program(tmp_path, data, libraries=libraries)
    assert library_env(program.parents[1], program, environ={}, platform="linux") == {}


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="ELF programs")
def test_the_library_path_of_real_programs() -> None:
    assert library_path(Path(os.path.realpath("/bin/sh"))) is not None
    pinned = media.find_ffmpeg()
    if pinned is None or ".tools" not in Path(pinned).parts:
        pytest.skip("needs the pinned FFmpeg in .tools")
    program = Path(os.path.realpath(pinned))
    assert library_path(program) == "$ORIGIN/../lib"
    assert library_env(program.parents[1], program, environ={}) == {}


def test_a_removal_that_was_cut_off_is_finished_by_the_next_install(tmp_path: Path) -> None:
    build = install_fake_build(tmp_path, BUILD_9)
    aside = set_aside(build.path)
    assert aside.parent == build.path.parent
    assert aside.name.startswith(".remove-")
    assert not build.path.exists()
    assert list_builds(tmp_path) == []  # a crash here: the build is gone, its files are not
    assert remove_stale_work(build.path.parent) == [aside]
    assert not aside.exists()


def test_a_build_folder_that_is_a_link_is_removed_and_its_target_kept(tmp_path: Path) -> None:
    real = install_fake_build(tmp_path, BUILD_9, folder=tmp_path / "elsewhere")
    link = build_dir(tmp_path, BUILD_9)
    link.parent.mkdir(parents=True)
    link.symlink_to(real.path, target_is_directory=True)
    delete_build(set_aside(link))
    assert not link.is_symlink()
    assert real.ffmpeg.is_file()


def test_a_build_that_cannot_be_moved_stays_whole(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """What Windows does while a program in the folder runs."""
    build = install_fake_build(tmp_path, BUILD_9)
    tries: list[Path] = []

    def in_use(self: Path, _target: Path) -> Path:
        tries.append(self)
        raise PermissionError(13, "The process cannot access the file")

    monkeypatch.setattr(Path, "rename", in_use)
    monkeypatch.setattr(time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(builds_module.retry_on_permission, "__kwdefaults__",
                        {"attempts": 5, "sleep": lambda _seconds: None})  # fmt: skip
    with pytest.raises(PermissionError):
        set_aside(build.path)
    assert tries == [build.path] * builds_module.REMOVE_ATTEMPTS
    [found] = list_builds(tmp_path)
    assert found.problem() is None


def test_on_windows_a_build_whose_program_runs_is_not_moved(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Windows refuses to open the file of a running program for writing."""
    folder = tmp_path / "build"
    (folder / "bin").mkdir(parents=True)
    for name in ("ffmpeg.exe", "avcodec-62.dll", "LICENSE.txt"):
        (folder / "bin" / name).write_bytes(b"MZ")
    monkeypatch.setattr(builds_module.retry_on_permission, "__kwdefaults__",
                        {"attempts": 5, "sleep": lambda _seconds: None})  # fmt: skip
    plain = Path.open
    running = {"avcodec-62.dll"}

    def windows_open(self: Path, mode: str = "r", *args: Any, **kwargs: Any) -> Any:
        if self.name in running and mode == "r+b":
            raise PermissionError(13, "The process cannot access the file")
        return plain(self, mode, *args, **kwargs)

    monkeypatch.setattr(Path, "open", windows_open)
    with pytest.raises(PermissionError):
        move_build(folder, tmp_path / "aside", platform="win32")
    assert folder.is_dir()
    assert not (tmp_path / "aside").exists()
    move_build(folder, tmp_path / "aside", platform="linux")
    running.clear()
    move_build(tmp_path / "aside", folder, platform="win32")
    assert (folder / "bin" / "ffmpeg.exe").read_bytes() == b"MZ"


@pytest.mark.skipif(host_platform() is None, reason="no build is pinned for this computer")
def test_each_build_that_a_killed_swap_left_aside_is_put_back_to_its_own_folder(
    tmp_path: Path,
) -> None:
    host = host_platform()
    assert host is not None
    builds = tmp_path / "tools" / "builds"
    for index, build_id in enumerate((BUILD_9, BUILD_8)):
        build = install_fake_build(tmp_path, build_id)
        work = builds / f".fetch-{index}"
        work.mkdir()
        build.path.rename(work / "previous")
    # A build whose folder exists again is not put back over it.
    kept = install_fake_build(tmp_path, BUILD_7)
    (builds / ".fetch-3").mkdir()
    shutil.copytree(kept.path, builds / ".fetch-3" / "previous")
    restore_interrupted(tmp_path, host)
    assert [build.id for build in list_builds(tmp_path)] == [BUILD_9, BUILD_8, BUILD_7]
    assert all(build.problem() is None for build in list_builds(tmp_path))
    assert (builds / ".fetch-3" / "previous").is_dir()
