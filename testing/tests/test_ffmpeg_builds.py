"""scripts/ffmpeg-builds.py: the helper of the weekly FFmpeg workflow. Never the network."""

from __future__ import annotations

import datetime as dt
import shutil
import threading
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from reframe.tools.releases import ListedBuild, ReleaseCatalog, ReleaseIndex
from reframe_testing import media
from reframe_testing.builds import BUILD_7, elf_program, install_fake_build
from reframe_testing.fetch_server import LocalServer, local_server
from reframe_testing.releases import FakeReleases
from reframe_testing.scripts import load_script

script = load_script("ffmpeg-builds.py")


@pytest.fixture
def server() -> Iterator[LocalServer]:
    yield from local_server()


@pytest.fixture
def pins_server() -> Iterator[str]:
    """Answers HEAD: ``/pin`` redirects to 100 bytes, anything else is gone."""

    class Handler(BaseHTTPRequestHandler):
        def do_HEAD(self) -> None:
            if self.path == "/pin":
                self.send_response(302)
                self.send_header("Location", "/file")
            elif self.path == "/file":
                self.send_response(200)
                self.send_header("Content-Length", "100")
            else:
                self.send_response(404)
            self.end_headers()

        def log_message(self, format: str, *args: object) -> None:
            pass

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.05})
    thread.start()
    try:
        yield f"http://127.0.0.1:{httpd.server_address[1]}"
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(10)


def test_a_pinned_archive_is_followed_to_its_size(pins_server: str) -> None:
    assert script.pin_problem(f"{pins_server}/pin", 100, pause=0) is None
    assert script.pin_problem(f"{pins_server}/pin", 101, pause=0) == (
        "it has 100 bytes, pinned are 101"
    )
    assert "404" in script.pin_problem(f"{pins_server}/gone", 100, pause=0)


def _index(*builds: tuple[str, str, str]) -> ReleaseIndex:
    return ReleaseIndex(
        fetched_at=dt.datetime.now(dt.UTC),
        builds=[
            ListedBuild(
                id=build_id,
                platform=script.PLATFORM,
                branch=branch,
                release_version=branch,
                tag=f"autobuild-{day}-12-00",
                date=dt.date.fromisoformat(day),
                month_end=True,
                size=1,
                url="https://example.invalid/a.tar.xz",
                sha256=None,
                checksums_url=None,
            )
            for branch, day, build_id in builds
        ],
    )


def test_the_matrix_has_the_newest_build_of_each_branch() -> None:
    index = _index(
        ("7.1", "2026-07-31", "n7.1.5-20260731"),
        ("8.1", "2026-12-23", "n8.1.4-20261223"),
        ("8.1", "2026-09-30", "n8.1.3-20260930"),
    )
    assert script.newest_builds(index) == [
        {"branch": "8.1", "id": "n8.1.4-20261223"},
        {"branch": "7.1", "id": "n7.1.5-20260731"},
    ]


@pytest.mark.anyio
async def test_a_used_up_request_limit_is_waited_out(
    server: LocalServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = FakeReleases(server, tmp_path, monkeypatch)
    fake.add()
    fake.api.fail = [403]
    fake.api.fail_headers = {"retry-after": "1"}
    monkeypatch.setattr(script, "RETRY_PAUSE", 0.2)

    index = await script.read_list(ReleaseCatalog(tmp_path / "cache"), wait=30)

    assert [b.id for b in index.builds] == [fake.releases[0].id]
    assert fake.api.requests == 2  # nothing was asked while the limit lasted


@pytest.mark.anyio
async def test_a_request_limit_longer_than_the_wait_fails_with_its_message(
    server: LocalServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = FakeReleases(server, tmp_path, monkeypatch)
    fake.add()
    fake.api.fail = [403]
    fake.api.fail_headers = {"retry-after": "3000"}

    with pytest.raises(SystemExit, match="accepts no more requests"):
        await script.read_list(ReleaseCatalog(tmp_path / "cache"), wait=0)


def test_only_up_to_date_fixtures_are_kept_for_another_ffmpeg(tmp_path: Path) -> None:
    recipes = media.build_recipes()
    good, stale = list(recipes.values())[:2]
    for recipe in (good, stale):
        for output in recipe.outputs:
            (tmp_path / output).parent.mkdir(parents=True, exist_ok=True)
            (tmp_path / output).write_bytes(b"x")
    fixtures = {
        good.name: {"hash": good.fingerprint("ffmpeg version A"), "ffmpeg": "ffmpeg version A"},
        stale.name: {"hash": "of an older recipe", "ffmpeg": "ffmpeg version A"},
    }
    (tmp_path / media.MANIFEST_NAME).write_text(
        script.json.dumps({"version": 1, "fixtures": fixtures}), encoding="utf-8"
    )

    assert script.keep_fixtures(tmp_path, "ffmpeg version B") == 1

    assert media.is_up_to_date(good, tmp_path, "ffmpeg version B")
    assert not media.is_up_to_date(stale, tmp_path, "ffmpeg version B")


@pytest.mark.skipif(shutil.which("sh") is None, reason="the fake build is a shell script")
def test_the_env_of_a_build_with_a_broken_library_path_has_its_libraries(
    tmp_path: Path,
) -> None:
    data = tmp_path / "data"
    build = install_fake_build(data, BUILD_7)
    (build.path / "lib").mkdir()
    (build.path / "lib" / "libavutil.so.59").write_bytes(b"")
    build.ffmpeg.write_bytes(elf_program(rpath="-Wl:../lib"))

    lines = script.shell_env(data, BUILD_7)

    assert f'export PATH={build.path / "bin"}:"$PATH"' in lines
    assert any(line.startswith(f"export LD_LIBRARY_PATH={build.path / 'lib'}") for line in lines)

    build.ffmpeg.write_bytes(elf_program(rpath="$ORIGIN/../lib"))
    assert not any("LD_LIBRARY_PATH" in line for line in script.shell_env(data, BUILD_7))
