"""Installed FFmpeg builds for tests: fake tools in the folders of a data folder."""

from __future__ import annotations

import json
import os
import shutil
import struct
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from reframe.tools.builds import (
    MARKER_NAME,
    build_dir,
    host_platform,
    legacy_dir,
    tree_digest,
    tree_size,
)
from reframe_testing import fake_tools as ft

__all__ = [
    "BUILD_7",
    "BUILD_8",
    "BUILD_9",
    "FakeBuild",
    "elf_program",
    "install_fake_build",
    "program",
]

BUILD_9 = "n9.1-7-gb19b76de55-20261130"
BUILD_8 = "n8.1.3-4-gabcdef0123-20261130"
BUILD_7 = "n7.1.5-12-g1fdbca85aa-20260731"


def program(name: str) -> str:
    """The file name of a build's ``name`` on this computer."""
    return f"{name}.exe" if os.name == "nt" else name


@dataclass(frozen=True)
class FakeBuild:
    """An installed build whose programs are the fake tools."""

    id: str
    path: Path
    tools: ft.FakeTools
    """The scenario and the log of this build's programs."""

    @property
    def ffmpeg(self) -> Path:
        return self.path / "bin" / program("ffmpeg")

    @property
    def ffprobe(self) -> Path:
        return self.path / "bin" / program("ffprobe")

    def scenario(self, *rules: ft.Rule, encoders: Sequence[str] | None = None) -> None:
        """Set the rules before the version that the build prints. ``encoders``: the only
        encoders in the build."""
        found = [
            *rules,
            ft.Rule(argv_has=["-version"], actions=[ft.version(self.id)]),
        ]
        if encoders is not None:
            lines = "".join(f" V....D {name:<20} {name}\n" for name in encoders)
            text = f"Encoders:\n V..... = Video\n ------\n{lines}"
            found.append(ft.Rule(argv_has=["-encoders"], actions=[ft.stdout(text)]))
        self.tools.set_scenario(ft.Scenario(found))


def install_fake_build(
    data_dir: Path,
    build_id: str,
    *,
    legacy: bool = False,
    folder: Path | None = None,
    **marker: Any,
) -> FakeBuild:
    """An intact build in its own folder (``legacy``: in ``tools/ffmpeg``; ``folder``: there).
    ``marker`` changes the fields of its marker; ``None`` leaves one out."""
    install = folder or (legacy_dir(data_dir) if legacy else build_dir(data_dir, build_id))
    launchers = Path(tempfile.mkdtemp(prefix=f"launchers-{build_id}-", dir=_scratch(data_dir)))
    tools = ft.make_fake_tools(launchers, platform="linux")
    (install / "bin").mkdir(parents=True)
    for tool in (tools.ffmpeg, tools.ffprobe):
        shutil.copy2(tool, install / "bin" / program(tool.name))
    fields = {
        "build": "",
        "version": build_id,
        "platform": host_platform(),
        "sha256": f"{abs(hash(build_id)):064x}"[-64:],
        "trust": "pinned",
        "bin_dir": "bin",
        "size": tree_size(install),
        "files": tree_digest(install),
    } | marker
    present = {key: value for key, value in fields.items() if value is not None}
    (install / MARKER_NAME).write_text(json.dumps(present), encoding="utf-8")
    build = FakeBuild(build_id, install, tools)
    build.scenario()
    return build


def _scratch(data_dir: Path) -> Path:
    folder = data_dir.parent / "fake-builds"
    folder.mkdir(exist_ok=True)
    return folder


def elf_program(
    *, runpath: str | None = None, rpath: str | None = None, wide: bool = True
) -> bytes:
    """A program file with only what its library path is read from (``wide``: 64-bit)."""
    word = "Q" if wide else "I"
    header, ph_size = (64, 56) if wide else (52, 32)
    strings = b"\0"
    entries = []
    for tag, value in ((29, runpath), (15, rpath)):
        if value is not None:
            entries.append((tag, len(strings)))
            strings += value.encode() + b"\0"
    dynamic_at = header + 2 * ph_size
    strings_at = dynamic_at + struct.calcsize(f"<{word * 2}") * (len(entries) + 2)
    base = 0x400000
    entries += [(5, base + strings_at), (0, 0)]
    dynamic = b"".join(struct.pack(f"<{word * 2}", *entry) for entry in entries)
    total = strings_at + len(strings)

    def segment(kind: int, offset: int, size: int) -> bytes:
        if wide:
            return struct.pack("<IIQQQQQQ", kind, 4, offset, base + offset, 0, size, size, 1)
        return struct.pack("<IIIIIIII", kind, offset, base + offset, 0, size, size, 4, 1)

    ident = b"\x7fELF" + bytes([2 if wide else 1, 1, 1]) + b"\0" * 9
    head = ident + struct.pack(
        f"<HHI{word * 3}IHHHHHH", 3, 62, 1, 0, header, 0, 0, header, ph_size, 2, 0, 0, 0
    )
    return head + segment(1, 0, total) + segment(2, dynamic_at, len(dynamic)) + dynamic + strings
