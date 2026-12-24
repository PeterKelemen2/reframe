"""The list of the FFmpeg releases and the install of one: a recorded answer of GitHub, and a local
server in its place."""

from __future__ import annotations

import datetime as dt
import gzip
import json
from collections.abc import AsyncIterator, Callable, Sequence
from pathlib import Path
from typing import Any

import pytest

from reframe import Reframe
from reframe.models import TaskInfo, TaskState, ToolFetchResult, ToolReleaseList, ValidationIssue
from reframe.tools import ENV_VARS
from reframe.tools import fetch as fetch_module
from reframe.tools import releases as releases_module
from reframe.tools.builds import PLATFORMS, build_dir, host_platform, is_build_id, read_marker
from reframe.tools.fetch import (
    FetchError,
    build_offers,
    load_manifest,
    load_notes,
    nvenc_tested_builds,
    parse_notes,
)
from reframe.tools.releases import (
    ListedBuild,
    ReleaseCatalog,
    ReleaseIndex,
    parse_releases,
    release_list,
    release_source,
)
from reframe_testing.builds import install_fake_build
from reframe_testing.fetch_server import (
    POSIX_ONLY,
    Archive,
    LocalServer,
    fake_archive,
    sha256,
    write_manifest,
)
from reframe_testing.releases import FakeReleases
from reframe_testing.scripts import load_script

RECORDED = Path(__file__).with_name("data") / "github-releases.json"
NOW = dt.datetime(2026, 12, 23, 14, 0, tzinfo=dt.UTC)


def recorded() -> Any:
    return json.loads(RECORDED.read_text(encoding="utf-8"))


def listed(platform: str) -> ToolReleaseList:
    index = ReleaseIndex(fetched_at=NOW, builds=parse_releases(recorded()))
    return release_list(index, None, platform=platform, pins=load_manifest(), notes=load_notes())


NEWEST = [
    "n9.1-56-ge31618adba-20261223",
    "n9.0.2-39-g7adfbe40dc-20261031",
    "n8.1.4-43-gfc652537fd-20261223",
    "n8.0.1-66-g27b8d1a017-20260228",
    "n7.1.5-12-g1fdbca85aa-20260731",
]
OLDER = [
    "n8.1.3-1018-g945159fc5b-20261130",
    "n8.1.3-27-g8dca1586f4-20261031",
    "n9.0.2-17-g2a571b6068-20260930",
    "n8.1.3-9-g29e619e767-20260930",
    "n8.1.2-34-g9b6c8969e0-20260731",
    "n7.1.3-42-g39ee683e8f-20260228",
    "n7.1.1-57-g1b48158a23-20250831",
    "n7.1.1-6-g48c0f071d4-20250430",
    "n7.1-184-gdc07f98934-20250131",
]
COMPAT = "n8.1.3-9-g29e619e767-20260930"


@pytest.mark.parametrize("platform", PLATFORMS)
def test_the_recorded_answer_gives_the_list(platform: str) -> None:
    found = listed(platform)
    assert [release.id for release in found.newest] == NEWEST
    # ``compat`` is no pin on ARM: it has no archive for it.
    pins = set() if platform == "linux-arm64" else {COMPAT}
    assert [release.id for release in found.older] == [id for id in OLDER if id not in pins]
    assert found.problem is None
    system, ext = {
        "linux-x64": ("linux64", "tar.xz"),
        "linux-arm64": ("linuxarm64", "tar.xz"),
        "windows-x64": ("win64", "zip"),
    }[platform]
    newest = found.newest[2]
    assert (newest.branch, newest.release_version, newest.date) == (
        "8.1",
        "8.1.4",
        dt.date(2026, 12, 23),
    )
    name = f"ffmpeg-n8.1.4-43-gfc652537fd-{system}-gpl-shared-8.1.{ext}"
    asset = next(a for a in recorded()[1]["assets"] if a["name"] == name)
    assert newest.archive_url == asset["browser_download_url"]
    assert (newest.size, f"sha256:{newest.sha256}") == (asset["size"], asset["digest"])
    assert found.older[-1].sha256 is None  # GitHub gave no digest then


def test_every_listed_version_can_be_a_folder() -> None:
    builds = parse_releases(recorded())
    assert len(builds) > 50
    assert [build.id for build in builds if not is_build_id(build.id)] == []


def test_of_two_releases_on_one_day_the_later_one_counts() -> None:
    builds = [b for b in parse_releases(recorded()) if b.id == "n9.1-53-gc00b149001-20261216"]
    assert sorted(b.platform for b in builds) == sorted(PLATFORMS)
    assert {b.tag for b in builds} == {"autobuild-2026-12-16-13-58"}


def asset(version: str = "n8.1.4-43-gfc652537fd", branch: str = "8.1", **changes: Any) -> Any:
    name = changes.get("name", f"ffmpeg-{version}-linux64-gpl-shared-{branch}.tar.xz")
    return {
        "name": name,
        "size": 5,
        "digest": f"sha256:{'a' * 64}",
        "browser_download_url": f"https://github.com/x/{name}",
    } | changes


@pytest.mark.parametrize(
    ("days", "month_ends"),
    [
        (["2026-12-23", "2026-12-22", "2026-11-30"], ["2026-11-30"]),
        (["2026-12-31", "2026-12-30"], ["2026-12-31"]),
        (["2027-01-02", "2026-12-29", "2026-12-28"], ["2026-12-29"]),
    ],
)
def test_the_last_release_of_a_month_is_known(days: list[str], month_ends: list[str]) -> None:
    data = [{"tag_name": f"autobuild-{day}-12-40", "assets": [asset()]} for day in reversed(days)]
    assert [str(b.date) for b in parse_releases(data) if b.month_end] == month_ends


TAG = "autobuild-2026-12-23-12-40"


@pytest.mark.parametrize(
    "data",
    [
        None,
        {"message": "Not Found"},
        [None, 5, {"tag_name": None}, {"tag_name": TAG}, {"tag_name": TAG, "assets": [None, {}]}],
        [{"tag_name": "latest", "assets": [asset()]}],
        [{"tag_name": "autobuild-2026-13-41-12-40", "assets": [asset()]}],
        [{"tag_name": f"{TAG}/..", "assets": [asset()]}],
        *(
            [{"tag_name": TAG, "assets": [bad]}]
            for bad in (
                asset("N-130592-g2f9b44c128"),
                asset("n6.1.2-21-gac60bc2bb0", "6.1"),
                asset(branch="9.1"),
                asset("n8.1/../../x"),
                asset(name="ffmpeg-n8.1.4-linux64-gpl-8.1.tar.xz"),
                asset(name="ffmpeg-n8.1.4-linux64-gpl-shared-8.1.zip"),
                asset(name="ffmpeg-n8.1.4-win64-gpl-shared-8.1.tar.xz"),
                asset(size=0),
                asset(size="5"),
                asset(size=1 << 40),
                asset(browser_download_url="https://github.com/x/other.tar.xz"),
                asset(browser_download_url=None),
                asset(browser_download_url="https://[github.com/x"),
            )
        ),
    ],
)
def test_what_has_another_form_is_left_out(data: object) -> None:
    assert parse_releases(data) == []
    good = {"tag_name": "autobuild-2026-12-22-12-40", "assets": [asset()]}
    if isinstance(data, list):
        assert len(parse_releases([*data, good])) == 1


# The cache and the problems


class Clock:
    def __init__(self) -> None:
        self.now = NOW

    def __call__(self) -> dt.datetime:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def github(server: LocalServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> FakeReleases:
    monkeypatch.setattr(fetch_module, "_sleep", lambda _seconds, _cancel: None)
    return FakeReleases(server, tmp_path / "releases", monkeypatch)


@pytest.fixture
def catalog(tmp_path: Path, github: FakeReleases, clock: Clock) -> ReleaseCatalog:
    github.api.data = RECORDED.read_bytes()
    return ReleaseCatalog(tmp_path / "cache", clock=clock)


@pytest.mark.anyio
async def test_the_list_is_cached_for_an_hour(
    tmp_path: Path, catalog: ReleaseCatalog, github: FakeReleases, clock: Clock
) -> None:
    index, problem = await catalog.load()
    assert index is not None
    assert problem is None
    assert index.fetched_at == NOW
    assert "gzip" in github.api.asked["accept-encoding"]
    clock.now += dt.timedelta(minutes=59)
    again, _ = await ReleaseCatalog(tmp_path / "cache", clock=clock).load()
    assert again == index
    assert github.api.requests == 1
    await catalog.load(refresh=True)
    assert github.api.requests == 2
    clock.now += dt.timedelta(minutes=61)
    index, _ = await catalog.load()
    assert github.api.requests == 3
    assert index is not None
    assert index.fetched_at == clock.now
    clock.now -= dt.timedelta(days=1)  # the clock was wrong
    await catalog.load()
    assert github.api.requests == 4


@pytest.mark.anyio
@pytest.mark.parametrize("content", [b"{", b'{"format": 99, "fetched_at": 0, "builds": []}'])
async def test_a_damaged_cache_file_is_read_again(
    catalog: ReleaseCatalog, github: FakeReleases, content: bytes
) -> None:
    catalog.path.parent.mkdir(parents=True)
    catalog.path.write_bytes(content)
    index, problem = await catalog.load()
    assert index is not None
    assert problem is None
    assert ReleaseIndex.model_validate_json(catalog.path.read_bytes()) == index


def fails(status: int, **headers: str) -> Callable[[FakeReleases], None]:
    def change(github: FakeReleases) -> None:
        github.api.fail = [status] * 9
        github.api.fail_headers = {name.replace("_", "-"): value for name, value in headers.items()}

    return change


def answers(data: bytes) -> Callable[[FakeReleases], None]:
    def change(github: FakeReleases) -> None:
        github.api.data = data

    return change


def closed(github: FakeReleases) -> None:
    github.server.close()


RESET = str(int((NOW + dt.timedelta(minutes=25)).timestamp()))


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("change", "code", "says"),
    [
        (closed, "tools.list_offline", "cannot reach the download server 127.0.0.1"),
        (fails(502), "tools.list_offline", "HTTP Error 502"),
        (fails(403), "tools.list_offline", "HTTP Error 403"),
        (
            fails(403, X_RateLimit_Remaining="0", X_RateLimit_Reset=RESET),
            "tools.list_rate_limited",
            "until 14:25 UTC (in 25 min)",
        ),
        (fails(403, Retry_After="90"), "tools.list_rate_limited", "until 14:02 UTC (in 2 min)"),
        (fails(429), "tools.list_rate_limited", "until 15:00 UTC (in 60 min)"),
        (
            fails(429, X_RateLimit_Remaining="0", X_RateLimit_Reset="99999999999999999"),
            "tools.list_rate_limited",
            "until 15:00 UTC",
        ),
        (fails(404), "tools.list_unreadable", "HTTP Error 404"),
        (answers(b"<html>"), "tools.list_unreadable", "cannot be read"),
        (answers(b"[" * 200_000), "tools.list_unreadable", "cannot be read"),
        (answers(b"[]"), "tools.list_unreadable", "no archive with a name"),
        (answers(gzip.compress(b"[]")[:-9]), "tools.list_unreadable", "cannot be read"),
    ],
)
async def test_without_an_answer_the_old_list_stays_with_the_problem(
    catalog: ReleaseCatalog,
    github: FakeReleases,
    change: Callable[[FakeReleases], None],
    code: str,
    says: str,
) -> None:
    good, _ = await catalog.load()
    assert good is not None
    change(github)
    index, problem = await catalog.load(refresh=True)
    assert index == good
    assert problem is not None
    assert problem.code == code
    assert says in problem.message
    catalog.path.unlink()
    index, problem = await catalog.load()
    assert index is None
    assert problem is not None
    assert problem.code == code
    # One request each time, and none while GitHub refuses.
    if change is not closed:
        assert github.api.requests == (2 if code == "tools.list_rate_limited" else 3)


@pytest.mark.anyio
async def test_github_is_asked_again_after_the_time_of_its_refusal(
    catalog: ReleaseCatalog, github: FakeReleases, clock: Clock
) -> None:
    github.api.fail = [403]
    github.api.fail_headers = {"Retry-After": "90"}
    await catalog.load()
    clock.now += dt.timedelta(seconds=91)
    index, problem = await catalog.load()
    assert index is not None
    assert problem is None


@pytest.mark.anyio
async def test_the_answer_has_a_size_limit(
    catalog: ReleaseCatalog, github: FakeReleases, monkeypatch: pytest.MonkeyPatch
) -> None:
    raw = RECORDED.read_bytes()
    github.api.data = gzip.compress(raw)
    index, _ = await catalog.load()
    assert index is not None
    monkeypatch.setattr(releases_module, "MAX_ANSWER", len(raw) - 1)
    _, problem = await catalog.load(refresh=True)
    assert problem is not None
    assert "cut off or too large" in problem.message
    github.api.data = raw
    _, problem = await catalog.load(refresh=True)
    assert problem is not None
    assert "larger than the limit" in problem.message


# The install


@pytest.fixture
async def app(
    tmp_path: Path, github: FakeReleases, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[Reframe]:
    for var in ENV_VARS.values():
        monkeypatch.delenv(var, raising=False)
    (tmp_path / "empty-path").mkdir()
    monkeypatch.setenv("PATH", str(tmp_path / "empty-path"))
    app = await Reframe.create(tmp_path / "config", tmp_path / "data", cache_dir=tmp_path / "cache")
    yield app
    await app.close()


async def finished(app: Reframe, info: TaskInfo) -> TaskInfo:
    assert info.kind == "tools_fetch"
    return await app.tasks.wait(info.id)


def left(app: Reframe) -> list[Path]:
    """What an install left in the data folder, without the empty folder of the builds."""
    tools = app.data_dir / "tools"
    return [path for path in tools.rglob("*") if path != tools / "builds"]


@POSIX_ONLY
@pytest.mark.anyio
@pytest.mark.parametrize("digest", [True, False])
async def test_a_listed_build_is_checked_installed_and_used(
    app: Reframe, github: FakeReleases, digest: bool
) -> None:
    release = github.add(digest=digest)
    found = await app.tools.releases()
    assert [r.id for r in found.newest] == [release.id]
    final = await finished(app, app.tools.install(release.id))
    assert final.state is TaskState.DONE, final.error
    result = app.tasks.value(final.id)
    assert isinstance(result, ToolFetchResult)
    folder = build_dir(app.data_dir, release.id)
    assert (result.id, result.build, result.install_dir) == (release.id, "", folder)
    marker = read_marker(folder)
    assert marker is not None
    assert (marker["trust"], marker["sha256"]) == ("release", sha256(release.data))
    [installed] = await app.tools.installed()
    assert (installed.trust, installed.in_use, installed.name) == ("release", True, None)
    assert (github.api.requests, release.checksums.requests, release.archive.requests) == (1, 1, 1)
    # Again: only what is needed to know that it is the same build.
    final = await finished(app, app.tools.install(release.id))
    assert final.state is TaskState.DONE, final.error
    again = app.tasks.value(final.id)
    assert isinstance(again, ToolFetchResult)
    assert not again.downloaded
    assert (release.checksums.requests, release.archive.requests) == (1 if digest else 2, 1)


Broken = Callable[[FakeReleases, Any], None]


def another_archive(_github: FakeReleases, release: Any) -> None:
    release.archive.data = release.data[:-1] + b"?"


def another_digest(_github: FakeReleases, release: Any) -> None:
    release.assets[0]["digest"] = f"sha256:{'0' * 64}"


def no_checksums(_github: FakeReleases, release: Any) -> None:
    del release.assets[1]


def checksums_are_gone(_github: FakeReleases, release: Any) -> None:
    release.checksums.fail = [404]


def no_line(_github: FakeReleases, release: Any) -> None:
    release.checksums.data = f"{sha256(release.data)}  other.tar.xz\n".encode()


def endless_checksums(_github: FakeReleases, release: Any) -> None:
    release.checksums.data = b"x" * (releases_module.MAX_CHECKSUMS + 1)


def archive_is_gone(_github: FakeReleases, release: Any) -> None:
    release.archive.fail = [404]


def archive_elsewhere(github: FakeReleases, release: Any) -> None:
    github.server.add("/elsewhere", release.data)
    release.archive.redirect = github.server.url("/elsewhere").replace("127.0.0.1", "localhost")


def checksums_elsewhere(github: FakeReleases, release: Any) -> None:
    github.server.add("/elsewhere", release.checksums.data)
    release.checksums.redirect = github.server.url("/elsewhere").replace("127.0.0.1", "localhost")


def archive_in_a_file(_github: FakeReleases, release: Any) -> None:
    release.archive.redirect = "file:///etc/hostname"


def archive_by_ftp(github: FakeReleases, release: Any) -> None:
    release.archive.redirect = github.server.url("/elsewhere").replace("http://", "ftp://")


def url_of_a_file(github: FakeReleases, release: Any) -> None:
    file = github.work / release.name
    file.write_bytes(release.data)
    release.assets[0]["browser_download_url"] = file.as_uri()


def url_elsewhere(github: FakeReleases, release: Any) -> None:
    github.server.add("/elsewhere", release.data)
    release.assets[0]["browser_download_url"] = f"https://example.invalid/{release.name}"


@POSIX_ONLY
@pytest.mark.anyio
@pytest.mark.parametrize(
    ("break_it", "code", "says"),
    [
        (another_archive, "tools.checksum_mismatch", "the SHA-256 is"),
        (another_digest, "tools.checksum_mismatch", f"GitHub gives the SHA-256 {'0' * 64}"),
        (no_checksums, "tools.checksum_missing", "has no checksums.sha256"),
        (checksums_are_gone, "tools.checksum_missing", "cannot be read"),
        (no_line, "tools.checksum_missing", "has no line for ffmpeg-n8.1.4"),
        (endless_checksums, "tools.checksum_missing", "larger than the limit"),
        (archive_is_gone, "tools.release_unknown", "GitHub no longer has FFmpeg n8.1.4"),
        (archive_elsewhere, "tools.host_refused", "'http://localhost:"),
        (checksums_elsewhere, "tools.host_refused", "'http://localhost:"),
        (archive_in_a_file, "tools.host_refused", "redirects to an address that is refused"),
        (archive_by_ftp, "tools.host_refused", "'ftp://127.0.0.1:"),
        (url_of_a_file, "tools.host_refused", "'file://'"),
        (url_elsewhere, "tools.host_refused", "'https://example.invalid'"),
    ],
)
async def test_an_archive_that_cannot_be_trusted_installs_nothing_and_says_why(
    app: Reframe,
    github: FakeReleases,
    monkeypatch: pytest.MonkeyPatch,
    break_it: Broken,
    code: str,
    says: str,
) -> None:
    def unpack(*_args: object, **_options: object) -> None:
        raise AssertionError("it was unpacked")

    monkeypatch.setattr("reframe.tools.install.safe_extract", unpack)
    release = github.add()
    break_it(github, release)
    github.publish()
    final = await finished(app, app.tools.install(release.id))
    assert (final.state, final.error_code) == (TaskState.FAILED, code)
    assert says in (final.error or "")
    assert left(app) == []
    elsewhere = github.server.routes.get("/elsewhere")
    assert elsewhere is None or elsewhere.requests == 0


@POSIX_ONLY
@pytest.mark.anyio
async def test_a_redirect_between_allowed_hosts_is_followed(
    app: Reframe, github: FakeReleases
) -> None:
    release = github.add()
    moved = github.server.add("/moved", release.data)
    release.archive.redirect = github.server.url("/moved")
    final = await finished(app, app.tools.install(release.id))
    assert final.state is TaskState.DONE, final.error
    assert moved.requests == 1


@pytest.mark.parametrize(
    ("url", "allowed"),
    [
        ("https://github.com/x", True),
        ("https://release-assets.githubusercontent.com/x?sig=1", True),
        ("http://github.com/x", False),
        ("ftp://github.com/x", False),
        ("https://github.com:8443/x", False),
        ("https://user@github.com/x", False),
        ("https://github.com.example.org/x", False),
        ("https://github.com@example.org/x", False),
        ("https://example.org\\@github.com/x", False),
        ("https://raw.githubusercontent.com/x", False),
        ("http://127.0.0.1:80/x", False),
        ("file:///x", False),
    ],
)
def test_only_https_to_githubs_hosts_is_allowed(url: str, allowed: bool) -> None:
    assert fetch_module._is_allowed(url, releases_module.ALLOWED_HOSTS) is allowed


@POSIX_ONLY
@pytest.mark.anyio
async def test_a_build_that_prints_another_version_is_not_installed(
    app: Reframe, github: FakeReleases
) -> None:
    release = github.add(prints="n8.1.4-43-gfc652537fd-20261224")
    final = await finished(app, app.tools.install(release.id))
    assert final.state is TaskState.FAILED
    assert "expected 'ffmpeg version n8.1.4-43-gfc652537fd-20261223'" in (final.error or "")
    assert left(app) == []


@POSIX_ONLY
@pytest.mark.anyio
async def test_a_build_in_the_old_list_installs_without_a_new_one(
    app: Reframe, github: FakeReleases
) -> None:
    release = github.add()
    await app.tools.releases()
    path = app.cache_dir / "tools" / "releases.json"
    old = json.loads(path.read_text(encoding="utf-8")) | {"fetched_at": "2026-01-01T00:00:00Z"}
    path.write_text(json.dumps(old), encoding="utf-8")
    final = await finished(app, app.tools.install(release.id, use=False))
    assert final.state is TaskState.DONE, final.error
    assert github.api.requests == 1
    assert app.settings.get().tools.build is None


@POSIX_ONLY
@pytest.mark.anyio
@pytest.mark.parametrize(
    ("build_id", "requests"),
    [("n8.1.4-43-gfc652537fd-20991231", 1), ("../../etc", 0), ("8.1", 0), ("", 0)],
)
async def test_an_unknown_version_is_refused(
    app: Reframe, github: FakeReleases, build_id: str, requests: int
) -> None:
    github.add()
    final = await finished(app, app.tools.install(build_id))
    assert (final.state, final.error_code) == (TaskState.FAILED, "tools.release_unknown")
    assert github.api.requests == requests


@POSIX_ONLY
@pytest.mark.anyio
async def test_an_install_without_a_list_says_why(app: Reframe, github: FakeReleases) -> None:
    release = github.add()
    github.api.fail = [429]
    final = await finished(app, app.tools.install(release.id))
    assert (final.state, final.error_code) == (TaskState.FAILED, "tools.list_rate_limited")


@POSIX_ONLY
@pytest.mark.anyio
async def test_a_damaged_build_that_a_job_of_another_process_uses_is_not_replaced(
    app: Reframe, github: FakeReleases
) -> None:
    release = github.add()
    install_fake_build(app.data_dir, release.id, sha256="0" * 64)

    async def held(build_id: str) -> Sequence[str]:
        return ["theirs"] if build_id == release.id else []

    final = await finished(app, app.tools.install(release.id, held=held))
    assert final.error_code == "tools.build_used_by_job"


@pytest.fixture
def pin(server: LocalServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[str, bytes]:
    """The version and the archive of the only pinned build."""
    version = "n9.1-7-gb19b76de55-20261130"
    data = fake_archive("linux-x64", tmp_path / "pin", version=version)
    server.add("/pin.tar.xz", data)
    manifest = write_manifest(
        tmp_path / "pins.toml",
        {"default": [Archive(server.url("/pin.tar.xz"), data, "linux-x64")]},
        version=version,
        offered=["default"],
    )
    monkeypatch.setattr(fetch_module, "DEFAULT_MANIFEST", manifest)
    return version, data


@POSIX_ONLY
@pytest.mark.anyio
@pytest.mark.parametrize("by_version", [True, False])
async def test_a_pinned_build_installs_with_the_api_blocked(
    app: Reframe, github: FakeReleases, pin: tuple[str, bytes], by_version: bool
) -> None:
    github.api.fail = [500] * 9
    found = await app.tools.releases()
    assert found.fetched_at is None
    assert isinstance(found.problem, ValidationIssue)
    assert [offer.version for offer in (await app.tools.builds()).builds] == [pin[0]]
    requests = github.api.requests
    info = app.tools.install(pin[0]) if by_version else app.tools.fetch()
    final = await finished(app, info)
    assert final.state is TaskState.DONE, final.error
    [installed] = await app.tools.installed()
    assert (installed.id, installed.trust, installed.name) == (pin[0], "pinned", "default")
    assert github.api.requests == requests


@POSIX_ONLY
@pytest.mark.anyio
async def test_the_sha256_of_a_pin_or_of_a_listed_archive_is_known_without_the_network(
    app: Reframe, github: FakeReleases, pin: tuple[str, bytes]
) -> None:
    release = github.add()
    assert app.tools._known_archive(sha256(release.data)) is None
    await app.tools.releases()
    github.api.fail = [500] * 9
    known = app.tools._known_archive(sha256(release.data))
    assert known is not None
    assert known.trust == "release"
    [same] = (await app.tools.releases()).newest
    assert known.source == same
    pinned = app.tools._known_archive(sha256(pin[1]))
    assert pinned is not None
    assert (pinned.trust, pinned.source) == ("pinned", load_manifest()["default"])
    assert app.tools._known_archive("0" * 64) is None
    assert github.api.requests == 1


def test_the_files_of_a_windows_build_have_their_extension() -> None:
    release = listed("windows-x64").newest[0]
    source = release_source(release.id, release.archive_url, "0" * 64, Path("a.zip"))
    assert (source.format, source.ffmpeg, source.ffprobe) == (
        "zip",
        "bin/ffmpeg.exe",
        "bin/ffprobe.exe",
    )
    assert source.root == "ffmpeg-n9.1-56-ge31618adba-win64-gpl-shared-9.1"


# The notes


def test_a_note_shows_on_its_branches_platforms_and_builds() -> None:
    notes = parse_notes(
        {
            "notes": [
                {"branches": ["8.1", "9.0"], "text": "A", "nvenc_tested_driver": "580.159"},
                {"branches": ["8.1"], "platforms": ["windows-x64"], "text": "B"},
                {"branches": ["7.1"], "builds": ["n7.1.5-12-g1fdbca85aa-20260731"], "text": "C"},
            ]
        }
    )

    def texts(build: ListedBuild) -> str:
        return "".join(n.text for n in releases_module.to_release(build, notes).notes)

    shown = {(b.branch, b.platform, b.id[-8:]): texts(b) for b in parse_releases(recorded())}
    assert shown["8.1", "linux-x64", "20261223"] == "A"
    assert shown["8.1", "windows-x64", "20261223"] == "AB"
    assert shown["9.1", "windows-x64", "20261223"] == ""
    assert shown["7.1", "linux-x64", "20260731"] == "C"
    assert shown["7.1", "linux-x64", "20260228"] == ""


@pytest.mark.parametrize(
    "note",
    [
        {"text": "A"},
        {"text": "A", "branches": []},
        {"text": "A", "branches": "8.1"},
        {"text": "A", "branches": ["8"]},
        {"branches": ["8.1"]},
        {"text": "A", "branches": ["8.1"], "platforms": ["macos"]},
        {"text": "A", "branches": ["8.1"], "builds": ["8.1.4"]},
        {"text": "A", "branches": ["8.1"], "nvenc_tested_driver": 580},
        "A",
    ],
)
def test_a_bad_note_is_a_manifest_error(note: object) -> None:
    with pytest.raises(FetchError, match=r"notes\[0\]"):
        parse_notes({"notes": [note]})


def test_the_pins_have_their_date_and_the_notes_of_their_branch() -> None:
    offers = {o.name: o for o in build_offers(load_manifest(), load_notes(), platform="linux-x64")}
    assert offers["compat"].date == dt.date(2026, 9, 30)
    texts = [note.text for note in offers["compat"].notes]
    assert any("stall" in text for text in texts)
    assert not any("Detelecine" in text for text in texts)
    windows = {
        o.name: o for o in build_offers(load_manifest(), load_notes(), platform="windows-x64")
    }
    assert any("Detelecine" in note.text for note in windows["compat"].notes)
    assert not any("stall" in note.text for note in windows["default"].notes)


def test_the_builds_with_a_tried_nvidia_driver_are_known_by_platform() -> None:
    def tried(platform: str) -> list[tuple[str, str]]:
        return [(b.branch, b.driver) for b in nvenc_tested_builds(load_notes(), platform)]

    assert tried("windows-x64") == [("8.1", "582.78"), ("7.1", "566.36")]
    assert tried("linux-x64") == [("8.1", "580.159.04"), ("7.1", "580.159.04")]
    assert tried("linux-arm64") == []


def test_a_build_with_a_tried_driver_can_still_be_downloaded() -> None:
    """BtbN deletes a daily build after two weeks; the hint must not send a user to one."""
    pins = {build.version for build in load_manifest().values()}
    for note in load_notes():
        for build in note.builds if note.nvenc_tested_driver is not None else ():
            day = dt.date.fromisoformat(build[-8:])
            assert build in pins or (day + dt.timedelta(days=1)).day == 1, build


def test_the_script_accepts_a_manifest_with_notes() -> None:
    script = load_script("fetch-tools.py", "fetch_tools_script")
    assert load_notes()
    assert sorted(script.load_manifest()) == sorted(load_manifest())


@pytest.mark.skipif(host_platform() is None, reason="no build for this computer")
@pytest.mark.anyio
async def test_the_facade_lists_the_builds_for_this_computer(
    app: Reframe, github: FakeReleases
) -> None:
    github.api.data = RECORDED.read_bytes()
    found = await app.tools.releases()
    assert [release.id for release in found.newest] == NEWEST
    host = host_platform()
    assert host is not None
    assert found.newest[0].archive_url == listed(host).newest[0].archive_url


@POSIX_ONLY
@pytest.mark.anyio
async def test_a_renamed_archive_of_a_listed_build_is_installed_without_a_question(
    app: Reframe, github: FakeReleases, tmp_path: Path
) -> None:
    release = github.add()
    archive = tmp_path / "download (1)"
    archive.write_bytes(release.data)
    # Before Reframe has a list, it cannot know the file.
    final = await finished(app, app.tools.install_file(archive))
    assert (final.state, final.error_code) == (TaskState.FAILED, "tools.archive_unknown")
    await app.tools.releases()
    final = await finished(app, app.tools.install_file(archive))
    assert final.state is TaskState.DONE, final.error
    result = app.tasks.value(final.id)
    assert isinstance(result, ToolFetchResult)
    folder = build_dir(app.data_dir, release.id)
    assert (result.id, result.version, result.install_dir) == (release.id, release.id, folder)
    marker = read_marker(folder)
    assert marker is not None
    assert (marker["trust"], marker["url"]) == (
        "release",
        release.assets[0]["browser_download_url"],
    )
    assert (github.api.requests, release.archive.requests) == (1, 0)
