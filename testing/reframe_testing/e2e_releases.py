"""The FFmpeg releases of the end-to-end tests, on a local server in a process of its own: a
manifest with the two pins, a list of releases with their archives, and an archive that no list
knows. The programs of every build are fakes that print the build's version and pass the rest to
the real FFmpeg.

Prints one JSON line with the addresses, the files and the build ids, then serves until its
standard input ends or it is stopped: a stopped one is the network being off. Each request's path
is appended to ``<work>/requests.log`` before its answer.
"""

from __future__ import annotations

import argparse
import io
import json
import shutil
import subprocess
import sys
import zipfile
from collections.abc import Sequence
from pathlib import Path

from reframe_testing import fake_tools as ft
from reframe_testing.fetch_server import (
    Archive,
    LocalServer,
    fake_archive,
    write_manifest,
)
from reframe_testing.releases import FakeReleases

__all__ = ["main"]

RECOMMENDED = "n9.1-7-gb19b76de55-20261130"
COMPAT = "n8.1.3-9-g29e619e767-20260930"
#: The encoder that the newest 8.1 release does not have.
LOST_ENCODER = "libsvtav1"
UNKNOWN_ARCHIVE = "ffmpeg-9.0-essentials_build.zip"

_NOTES = """
[[notes]]
branches = ["8.1"]
text = "NVIDIA NVENC needs driver 570 or newer."

[[notes]]
branches = ["8.1"]
builds = ["n8.1.4-43-gfc652537fd-20261223"]
text = "NVIDIA NVENC encodes H.264 and H.265 with this build."
nvenc_tested_driver = "580.159.04"
"""


def _real(name: str) -> str:
    found = shutil.which(name)
    if found is None:
        raise SystemExit(f"e2e_releases: no {name} on PATH")
    return found


def _without(ffmpeg: str, encoder: str) -> str:
    """``ffmpeg -encoders`` of the real FFmpeg without ``encoder``."""
    run = subprocess.run(
        [ffmpeg, "-hide_banner", "-encoders"], capture_output=True, text=True, check=True
    )
    lines = run.stdout.splitlines(keepends=True)
    kept = [line for line in lines if line.split()[1:2] != [encoder]]
    if len(kept) == len(lines):
        raise SystemExit(f"e2e_releases: {ffmpeg} has no {encoder} to leave out")
    return "".join(kept)


def _unknown_zip(path: Path, work: Path, passthrough: Sequence[ft.Rule]) -> None:
    """A build for this computer under the name of one of gyan.dev's Windows zips."""
    version = "9.0-essentials_build-www.gyan.dev"
    says = ft.Rule(argv_has=["-version"], actions=[ft.version(version)])
    tools = ft.make_fake_tools(
        work / "unknown", ft.Scenario([says, *passthrough]), platform="linux"
    )
    root = path.name.removesuffix(".zip")
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        for name, program in (("ffmpeg", tools.ffmpeg), ("ffprobe", tools.ffprobe)):
            info = zipfile.ZipInfo(f"{root}/bin/{name}")
            info.external_attr = 0o100755 << 16
            archive.writestr(info, program.read_bytes())
        # Not the name alone, which gives the entry the current time and the archive a new SHA-256.
        archive.writestr(zipfile.ZipInfo(f"{root}/LICENSE.txt"), "GPL")
    path.write_bytes(data.getvalue())


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--work", type=Path, required=True, help="an empty folder of this run")
    work: Path = parser.parse_args().work.resolve()

    ffmpeg, ffprobe = _real("ffmpeg"), _real("ffprobe")
    passthrough = [
        ft.Rule(tool="ffmpeg", actions=[ft.exec_program(ffmpeg)]),
        ft.Rule(tool="ffprobe", actions=[ft.exec_program(ffprobe)]),
    ]

    log = work / "requests.log"
    log.touch()

    def record(path: str) -> None:
        with log.open("a", encoding="utf-8") as file:
            file.write(f"{path}\n")

    server = LocalServer(on_request=record)

    pins: dict[str, list[Archive]] = {}
    for name, version in (("default", RECOMMENDED), ("compat", COMPAT)):
        data = fake_archive("linux-x64", work / name, version=version, rules=passthrough)
        url = f"/pins/{name}.tar.xz"
        server.add(url, data)
        pins[name] = [Archive(server.url(url), data, "linux-x64")]
    manifest = write_manifest(
        work / "ffmpeg.toml",
        pins,
        versions={"default": RECOMMENDED, "compat": COMPAT},
        release_versions={"default": "9.1", "compat": "8.1.3"},
        labels={"default": "Recommended", "compat": "Compatibility"},
        offered={"default", "compat"},
    )
    manifest.write_text(manifest.read_text(encoding="utf-8") + _NOTES, encoding="utf-8")

    releases = FakeReleases(server, work)
    fewer = ft.Rule(argv_has=["-encoders"], actions=[ft.stdout(_without(ffmpeg, LOST_ENCODER))])
    newest = releases.add("n8.1.4-43-gfc652537fd", "2026-12-23", rules=[fewer, *passthrough])
    # The last build of November: listed under *Older builds*.
    older = releases.add("n8.1.3-4-gabcdef0123", "2026-11-30", rules=passthrough)
    releases.add("n7.1.5-12-g1fdbca85aa", "2026-07-31", rules=passthrough)

    unknown = work / UNKNOWN_ARCHIVE
    _unknown_zip(unknown, work, passthrough)

    ready = {
        "api": server.url("/api"),
        "manifest": str(manifest),
        "archive": str(unknown),
        "log": str(log),
        "recommended": RECOMMENDED,
        "compat": COMPAT,
        "newest": newest.id,
        "older": older.id,
        "newestArchive": f"/{newest.tag}/{newest.name}",
        "lostEncoder": LOST_ENCODER,
    }
    print(json.dumps(ready), flush=True)
    try:
        sys.stdin.read()
    finally:
        server.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
