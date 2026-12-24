"""What the weekly FFmpeg workflow needs around Reframe's own list and install commands. Linux.

list            read the release list; print the newest build of each branch for the matrix
pins            check that every pinned archive can still be downloaded
env ID          print the shell lines that put the installed build ID in front of PATH
keep-fixtures   let the FFmpeg on PATH use the test media that another build made
"""

from __future__ import annotations

import argparse
import asyncio
import json
import shlex
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Sequence
from pathlib import Path

from reframe import paths
from reframe.tools.builds import find_build, library_env
from reframe.tools.fetch import Build, load_manifest
from reframe.tools.releases import LIST_RATE_LIMITED, ReleaseCatalog, ReleaseIndex, release_list

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "testing"))

from reframe_testing import media

PLATFORM = "linux-x64"
#: GitHub counts 60 requests per hour and address, and its runners share addresses.
LIMIT_WAIT = 65 * 60
RETRY_PAUSE = 60.0
USER_AGENT = "reframe-ffmpeg-builds/1"
ATTEMPTS = 3


def newest_builds(index: ReleaseIndex) -> list[dict[str, str]]:
    """The newest build of each branch that the list offers; pinned ones too."""
    found = release_list(index, None, platform=PLATFORM, pins={}, notes=[])
    return [{"branch": release.branch, "id": release.id} for release in found.newest]


async def read_list(catalog: ReleaseCatalog, wait: float) -> ReleaseIndex:
    """A list that GitHub gave now. A used-up request limit is waited out for up to ``wait``
    seconds: the catalog does not ask GitHub again before the limit ends."""
    deadline = time.monotonic() + wait
    while True:
        index, problem = await catalog.load(refresh=True)
        if problem is None and index is not None:
            return index
        assert problem is not None
        if problem.code != LIST_RATE_LIMITED or time.monotonic() >= deadline:
            raise SystemExit(f"error: {problem.message}")
        print(problem.message, file=sys.stderr, flush=True)
        await asyncio.sleep(RETRY_PAUSE)


def archive_size(url: str) -> int:
    """The size of the file at ``url``, from a request for its first byte."""
    request = urllib.request.Request(url, headers={"Range": "bytes=0-0", "User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        if response.status == 206:
            return int(response.headers["Content-Range"].rpartition("/")[2])
        return int(response.headers["Content-Length"])


def pin_problem(url: str, size: int, *, pause: float = 10.0) -> str | None:
    for attempt in range(1, ATTEMPTS + 1):
        try:
            found = archive_size(url)
        except (OSError, TypeError, ValueError) as e:
            gone = isinstance(e, urllib.error.HTTPError) and e.code in (403, 404, 410)
            if gone or attempt == ATTEMPTS:
                return str(e)
            time.sleep(pause)
        else:
            return None if found == size else f"it has {found} bytes, pinned are {size}"
    return None


def check_pins(builds: dict[str, Build], *, pause: float = 10.0) -> int:
    pins: dict[str, tuple[int, str]] = {}
    for name, build in builds.items():
        for platform, archive in build.platforms.items():
            pins.setdefault(archive.url, (archive.size, f"{name} {platform}"))
    failed = 0
    for url, (size, what) in pins.items():
        problem = pin_problem(url, size, pause=pause)
        failed += problem is not None
        print(f"{what}: {problem or 'ok'}  {url}")
    return 1 if failed else 0


def shell_env(data_dir: Path, build_id: str) -> list[str]:
    build = find_build(data_dir, build_id)
    if build is None:
        raise SystemExit(f"error: no installed build {build_id} in {data_dir}")
    folder = build.path / "bin"
    lines = [
        f'export PATH={shlex.quote(str(folder))}:"$PATH"',
        f"export REFRAME_TEST_TOOLS_DIR={shlex.quote(str(folder))}",
    ]
    for name, value in library_env(build.path, folder / "ffmpeg").items():
        lines.append(f"export {name}={shlex.quote(value)}")
    return lines


def keep_fixtures(media_dir: Path, version_line: str) -> int:
    """Mark the up-to-date fixtures in ``media_dir`` as made by the FFmpeg that prints
    ``version_line``, so that the tests do not make them again with it."""
    path = media_dir / media.MANIFEST_NAME
    manifest = json.loads(path.read_text(encoding="utf-8"))
    recipes = media.build_recipes()
    kept = 0
    for name, entry in manifest["fixtures"].items():
        recipe = recipes.get(name)
        if recipe is not None and entry["hash"] == recipe.fingerprint(entry["ffmpeg"]):
            entry["hash"] = recipe.fingerprint(version_line)
            entry["ffmpeg"] = version_line
            kept += 1
    path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return kept


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ffmpeg-builds.py", description=__doc__.split("\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list")
    commands.add_parser("pins")
    commands.add_parser("env").add_argument("id")
    commands.add_parser("keep-fixtures")
    args = parser.parse_args(argv)

    if args.command == "list":
        catalog = ReleaseCatalog(paths.cache_dir() / "tools")
        builds = newest_builds(asyncio.run(read_list(catalog, LIMIT_WAIT)))
        for build in builds:
            print(f"{build['branch']}: {build['id']}", file=sys.stderr)
        print(f"builds={json.dumps(builds, separators=(',', ':'))}")
        return 0
    if args.command == "pins":
        return check_pins(load_manifest())
    if args.command == "env":
        print("\n".join(shell_env(paths.data_dir(), args.id)))
        return 0
    ffmpeg = media.find_ffmpeg()
    if ffmpeg is None:
        raise SystemExit("error: no ffmpeg found")
    said = subprocess.run(
        [ffmpeg, "-hide_banner", "-version"], capture_output=True, text=True, check=True
    ).stdout
    print(f"ffmpeg: {ffmpeg}\n{said}")
    kept = keep_fixtures(media.DEFAULT_MEDIA_DIR, media.ffmpeg_version(ffmpeg))
    print(f"{kept} fixtures of the media folder kept")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
