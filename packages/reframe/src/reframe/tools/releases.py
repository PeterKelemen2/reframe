"""The FFmpeg builds that BtbN releases on GitHub: the list, its cache, and the install of one.

Everything that GitHub answers is untrusted: a name counts only in its exact form, only a build id
becomes a folder name, every answer has a size limit, no request goes to a host outside
:data:`ALLOWED_HOSTS`, and an archive is unpacked only when it agrees with the release's own
checksums and with GitHub's digest.
"""

from __future__ import annotations

import asyncio
import calendar
import contextlib
import datetime as dt
import json
import logging
import math
import os
import posixpath
import re
import tempfile
import urllib.parse
import zlib
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import replace
from pathlib import Path

from pydantic import AwareDatetime, ValidationError

from reframe.fsretry import replace_file
from reframe.models.base import ReframeModel
from reframe.models.issues import Severity, ValidationIssue
from reframe.models.releases import ToolRelease, ToolReleaseList
from reframe.models.tasks import TaskInfo
from reframe.models.text import shown
from reframe.models.tools import ToolFetchResult
from reframe.tasks import TaskContext, TaskManager
from reframe.tools.archive import FetchError
from reframe.tools.builds import build_dir, host_platform, is_build_id
from reframe.tools.fetch import (
    DOWNLOADED_PERCENT,
    FETCH_OFFLINE,
    OFFLINE_ALTERNATIVES,
    Build,
    BuildNote,
    HttpStatusError,
    download,
    download_bytes,
    notes_for,
    transfer_progress,
    verify_file,
)
from reframe.tools.install import (
    ArchiveSource,
    BuildStore,
    in_thread,
    install_archive,
    libva_layout,
    run_install,
    thread_progress,
    use_installed,
    work_folder,
)
from reframe.tools.runner import CancelToken
from reframe.tools.versions import MIN_FFMPEG

__all__ = [
    "ALLOWED_HOSTS",
    "API_URL",
    "CHECKSUM_MISMATCH",
    "CHECKSUM_MISSING",
    "LIST_OFFLINE",
    "LIST_RATE_LIMITED",
    "LIST_UNREADABLE",
    "RELEASE_UNKNOWN",
    "ListedBuild",
    "ReleaseCatalog",
    "ReleaseIndex",
    "parse_releases",
    "release_list",
    "release_source",
    "start_install_release",
    "to_release",
]

log = logging.getLogger(__name__)

API_URL = "https://api.github.com/repos/FFmpeg-Builds/FFmpeg-Builds/releases?per_page=100"
#: The hosts of the API, of the releases' files and of the storage that these redirect to.
ALLOWED_HOSTS = frozenset(
    {
        "api.github.com",
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
    }
)
LICENSE = "GPL-3.0-or-later"
CHECKSUMS_NAME = "checksums.sha256"

#: ``ToolReleaseList.problem`` and ``TaskInfo.error_code``: GitHub cannot be reached, it takes no
#: more requests for a while, its answer has no build in it.
LIST_OFFLINE = "tools.list_offline"
LIST_RATE_LIMITED = "tools.list_rate_limited"
LIST_UNREADABLE = "tools.list_unreadable"
#: ``TaskInfo.error_code``: the list has no such build; the release has no checksum for the
#: archive; the archive, the checksums and GitHub's digest do not agree.
RELEASE_UNKNOWN = "tools.release_unknown"
CHECKSUM_MISSING = "tools.checksum_missing"
CHECKSUM_MISMATCH = "tools.checksum_mismatch"

#: How long the list is used without asking GitHub, which allows 60 requests per hour and address.
CACHE_TIME = dt.timedelta(hours=1)
#: The longest wait that an answer of GitHub can impose: its limit starts again every hour.
MAX_REFUSAL = dt.timedelta(hours=1)
CACHE_FORMAT = 1
#: Bytes of the API's answer, unpacked, and of a ``checksums.sha256``.
MAX_ANSWER = 32 << 20
MAX_CHECKSUMS = 256 << 10
#: Bytes of an archive that can be listed.
MAX_ARCHIVE = 1 << 30

_TAG_RE = re.compile(r"autobuild-(\d{4}-\d{2}-\d{2})-\d{2}-\d{2}", re.ASCII)
_ARCHIVE_RE = re.compile(
    r"(?P<root>ffmpeg-(?P<version>n(?P<release>(?P<branch>\d{1,3}\.\d{1,3})(?:\.\d{1,3})?)"
    r"(?:-\d{1,6}-g[0-9a-f]{4,40})?)"
    r"-(?P<system>linux64|linuxarm64|win64)-gpl-shared-(?P=branch))\.(?P<format>tar\.xz|zip)",
    re.ASCII,
)
_SYSTEMS = {
    "linux64": ("linux-x64", "tar.xz"),
    "linuxarm64": ("linux-arm64", "tar.xz"),
    "win64": ("windows-x64", "zip"),
}
_DIGEST_RE = re.compile(r"sha256:([0-9a-f]{64})", re.ASCII)
_CHECKSUM_RE = re.compile(r"([0-9a-f]{64}) [ *](.+)", re.ASCII)


class ListedBuild(ReframeModel):
    """One archive of a release, for the platform ``platform``."""

    id: str
    platform: str
    branch: str
    release_version: str
    tag: str
    date: dt.date
    month_end: bool
    """The last release of its month: BtbN keeps it for two years."""
    size: int
    url: str
    sha256: str | None
    checksums_url: str | None


class ReleaseIndex(ReframeModel):
    """What the cache file holds: every listed build, for every platform."""

    format: int = CACHE_FORMAT
    fetched_at: AwareDatetime
    builds: list[ListedBuild]

    def find(self, build_id: str, platform: str) -> ListedBuild | None:
        return next((b for b in self.builds if (b.id, b.platform) == (build_id, platform)), None)


def parse_releases(data: object) -> list[ListedBuild]:
    """The shared GPL builds from FFmpeg 7.0 on in the API's answer. Whatever does not have the
    expected form is left out."""
    dated: dict[str, Mapping[str, object]] = {}
    for release in data if isinstance(data, list) else ():
        tag = release.get("tag_name") if isinstance(release, dict) else None
        if isinstance(tag, str) and _tag_date(tag) is not None:
            dated[tag] = release
    # A tag has its date and time in it, so the names sort by time.
    tags = sorted(dated, reverse=True)
    found: dict[tuple[str, str], ListedBuild] = {}
    later_month = ""
    for tag in tags:
        date = _tag_date(tag)
        assert date is not None
        month = f"{date:%Y-%m}"
        last_day = date.day == calendar.monthrange(date.year, date.month)[1]
        is_last = month != later_month and (last_day or later_month != "")
        later_month = month
        for build in _parse_assets(tag, date, is_last, dated[tag].get("assets")):
            # Two releases of one day can have the same version: the newer one counts.
            found.setdefault((build.id, build.platform), build)
    return list(found.values())


def _tag_date(tag: str) -> dt.date | None:
    match = _TAG_RE.fullmatch(tag)
    try:
        return None if match is None else dt.date.fromisoformat(match[1])
    except ValueError:
        return None


def _parse_assets(tag: str, date: dt.date, month_end: bool, assets: object) -> list[ListedBuild]:
    files: dict[str, Mapping[str, object]] = {}
    for asset in assets if isinstance(assets, list) else ():
        name = asset.get("name") if isinstance(asset, dict) else None
        if isinstance(name, str):
            files[name] = asset
    checksums = _file_url(files.get(CHECKSUMS_NAME, {}))
    builds = []
    for name, asset in files.items():
        url, size = _file_url(asset), asset.get("size")
        match = _ARCHIVE_RE.fullmatch(name)
        if match is None or url is None or _archive_name(url) != name:
            continue
        platform, archive_format = _SYSTEMS[match["system"]]
        build_id = f"{match['version']}-{date:%Y%m%d}"
        if (
            match["format"] != archive_format
            or _branch_key(match["branch"]) < MIN_FFMPEG
            or not isinstance(size, int)
            or not 0 < size <= MAX_ARCHIVE
        ):
            continue
        digest = _DIGEST_RE.fullmatch(str(asset.get("digest")))
        builds.append(
            ListedBuild(
                id=build_id,
                platform=platform,
                branch=match["branch"],
                release_version=match["release"],
                tag=tag,
                date=date,
                month_end=month_end,
                size=size,
                url=url,
                sha256=None if digest is None else digest[1],
                checksums_url=checksums,
            )
        )
    return builds


def _file_url(asset: Mapping[str, object]) -> str | None:
    url = asset.get("browser_download_url")
    return url if isinstance(url, str) and url.isascii() else None


def _archive_name(url: str) -> str | None:
    """The file name at the end of ``url``, if it is the name of a listed archive."""
    try:
        name = posixpath.basename(urllib.parse.urlsplit(url).path)
    except ValueError:
        return None
    return name if _ARCHIVE_RE.fullmatch(name) else None


def _branch_key(branch: str) -> tuple[int, int]:
    major, minor = branch.split(".")
    return int(major), int(minor)


def fetch_index(cancel: CancelToken) -> ReleaseIndex:
    """Ask GitHub for the list (worker thread), with one request. :raises FetchError:"""
    # Without gzip, the answer is about 17 times as large.
    headers = {"Accept": "application/vnd.github+json", "Accept-Encoding": "gzip"}
    answer = download_bytes(
        API_URL,
        limit=MAX_ANSWER,
        cancel=cancel,
        hosts=ALLOWED_HOSTS,
        headers=headers,
        attempts=1,
    )
    try:
        builds = parse_releases(json.loads(_unzipped(answer)))
    except (ValueError, RecursionError, zlib.error) as e:
        raise FetchError(
            f"GitHub's list of the FFmpeg releases cannot be read: {e}", code=LIST_UNREADABLE
        ) from None
    if not builds:
        raise FetchError(
            "GitHub's list of the FFmpeg releases has no archive with a name that this version of "
            "Reframe knows",
            code=LIST_UNREADABLE,
        )
    return ReleaseIndex(fetched_at=dt.datetime.now(dt.UTC), builds=builds)


def _unzipped(answer: bytes) -> bytes:
    if not answer.startswith(b"\x1f\x8b"):
        return answer
    unpacker = zlib.decompressobj(wbits=zlib.MAX_WBITS | 16)
    data = unpacker.decompress(answer, MAX_ANSWER)
    if not unpacker.eof:
        raise ValueError("it is cut off or too large")
    return data


class ReleaseCatalog:
    """The list of the releases and its cache file ``<folder>/releases.json``. Only :meth:`load`
    asks GitHub; the other methods read the file, whatever its age, and block."""

    def __init__(
        self,
        folder: Path,
        *,
        clock: Callable[[], dt.datetime] = lambda: dt.datetime.now(dt.UTC),
    ) -> None:
        self.path = Path(folder) / "releases.json"
        self._clock = clock
        self._lock = asyncio.Lock()
        self._refused_until: dt.datetime | None = None

    async def load(
        self, *, refresh: bool = False
    ) -> tuple[ReleaseIndex | None, ValidationIssue | None]:
        """The list, from GitHub when the cached one is older than :data:`CACHE_TIME` or with
        ``refresh``, and why it is old or missing when GitHub gave none."""
        async with self._lock:
            cached = await asyncio.to_thread(self.cached)
            if cached is not None and not refresh and self._is_fresh(cached):
                return cached, None
            now = self._clock()
            if self._refused_until is not None and now < self._refused_until:
                return cached, _issue(LIST_RATE_LIMITED, _refused_text(self._refused_until, now))
            cancel = CancelToken()
            try:
                index = await in_thread(cancel, fetch_index, cancel)
            except FetchError as e:
                issue = self._problem(e)
                log.info("The list of the FFmpeg releases was not read: %s", issue.message)
                return cached, issue
            index = index.model_copy(update={"fetched_at": self._clock()})
            await asyncio.to_thread(self._store, index)
            return index, None

    def cached(self) -> ReleaseIndex | None:
        try:
            index = ReleaseIndex.model_validate_json(self.path.read_bytes())
        except OSError, ValidationError:
            return None
        return index if index.format == CACHE_FORMAT else None

    def find(self, build_id: str, platform: str) -> ListedBuild | None:
        index = self.cached()
        return None if index is None else index.find(build_id, platform)

    def known(self, sha256: str, platform: str) -> ListedBuild | None:
        """The build for ``platform`` whose archive has this SHA-256."""
        index = self.cached()
        builds: Iterable[ListedBuild] = () if index is None else index.builds
        return next((b for b in builds if (b.sha256, b.platform) == (sha256, platform)), None)

    def _is_fresh(self, index: ReleaseIndex) -> bool:
        age = self._clock() - index.fetched_at
        return dt.timedelta(0) <= age < CACHE_TIME  # the clock can have been set back

    def _store(self, index: ReleaseIndex) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=self.path.parent, prefix=".tmp-", suffix=".json")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    f.write(index.model_dump_json())
                replace_file(Path(tmp), self.path)
            except BaseException:
                with contextlib.suppress(OSError):
                    os.unlink(tmp)
                raise
        except OSError as e:
            log.warning("The list of the FFmpeg releases cannot be saved in %s: %s", self.path, e)

    def _problem(self, error: FetchError) -> ValidationIssue:
        if isinstance(error, HttpStatusError):
            now = self._clock()
            until = _refusal_end(error, now)
            if until is not None:
                self._refused_until = until
                return _issue(LIST_RATE_LIMITED, _refused_text(until, now))
            if error.status == 404:
                return _issue(
                    LIST_UNREADABLE, f"GitHub has no list of the FFmpeg releases: {error}"
                )
        code = error.code or LIST_OFFLINE
        return _issue(LIST_OFFLINE if code == FETCH_OFFLINE else code, str(error))


def _refusal_end(error: HttpStatusError, now: dt.datetime) -> dt.datetime | None:
    """When GitHub takes requests again, if ``error`` says that there were too many."""
    if error.status not in (403, 429):
        return None
    headers = {name.lower(): value.strip() for name, value in error.headers.items()}
    until = None
    with contextlib.suppress(ValueError, OverflowError, OSError):
        if "retry-after" in headers:
            until = now + dt.timedelta(seconds=int(headers["retry-after"]))
        elif headers.get("x-ratelimit-remaining") == "0":
            reset = int(headers.get("x-ratelimit-reset", ""))
            until = dt.datetime.fromtimestamp(reset, dt.UTC)
    if until is None:
        limited = error.status == 429 or headers.get("x-ratelimit-remaining") == "0"
        return now + MAX_REFUSAL if limited else None
    return min(max(until, now), now + MAX_REFUSAL)


def _refused_text(until: dt.datetime, now: dt.datetime) -> str:
    minutes = max(1, math.ceil((until - now).total_seconds() / 60))
    end = until + dt.timedelta(seconds=59)  # the full minute after it
    return (
        "GitHub accepts no more requests from this network until "
        f"{end.astimezone(dt.UTC):%H:%M} UTC (in {minutes} min)"
    )


def _issue(code: str, message: str) -> ValidationIssue:
    return ValidationIssue(severity=Severity.WARNING, code=code, message=f"{message}.")


def to_release(build: ListedBuild, notes: Sequence[BuildNote]) -> ToolRelease:
    return ToolRelease(
        id=build.id,
        branch=build.branch,
        release_version=build.release_version,
        date=build.date,
        size=build.size,
        license=LICENSE,
        archive_url=build.url,
        sha256=build.sha256,
        notes=notes_for(notes, build.id, build.branch, build.platform),
    )


def release_list(
    index: ReleaseIndex | None,
    problem: ValidationIssue | None,
    *,
    platform: str | None,
    pins: Mapping[str, Build],
    notes: Sequence[BuildNote],
) -> ToolReleaseList:
    """What of ``index`` a client sees: the builds for ``platform``, without the offered pins."""
    if index is None:
        return ToolReleaseList(problem=problem)
    builds = [build for build in index.builds if build.platform == platform]
    if not builds and problem is None:
        problem = _issue(LIST_UNREADABLE, "The list has no FFmpeg build for this computer")
    newest: dict[str, ListedBuild] = {}
    for build in sorted(builds, key=lambda b: b.tag, reverse=True):
        newest.setdefault(build.branch, build)
    first = {build.id for build in newest.values()}
    pinned = {pin.version for pin in pins.values() if pin.offered and platform in pin.platforms}

    def releases(chosen: Iterable[ListedBuild]) -> Iterator[ToolRelease]:
        return (to_release(build, notes) for build in chosen if build.id not in pinned)

    older = [build for build in builds if build.month_end and build.id not in first]
    older.sort(key=lambda b: (b.date, _branch_key(b.branch)), reverse=True)
    return ToolReleaseList(
        newest=list(
            releases(sorted(newest.values(), key=lambda b: _branch_key(b.branch), reverse=True))
        ),
        older=list(releases(older)),
        fetched_at=index.fetched_at,
        problem=problem,
    )


def release_source(build_id: str, url: str, sha256: str, archive: Path) -> ArchiveSource:
    """What is known of the file ``archive``, whose SHA-256 is the one of the listed build
    ``build_id`` at ``url``. :raises FetchError: it is no listed build's URL."""
    match = _ARCHIVE_RE.fullmatch(_archive_name(url) or "")
    if match is None:
        raise FetchError(f"{shown(url)} is not the address of an FFmpeg build")
    exe = ".exe" if match["system"] == "win64" else ""
    return ArchiveSource(
        archive=archive,
        sha256=sha256,
        format=match["format"],
        root=match["root"],
        ffmpeg=f"bin/ffmpeg{exe}",
        ffprobe=f"bin/ffprobe{exe}",
        build_id=build_id,
        version=build_id,
        trust="release",
        url=url,
    )


def _checksum(build: ListedBuild, name: str, cancel: CancelToken) -> str:
    """Worker thread: the SHA-256 of the archive ``name`` in the checksums of its release."""
    where = f"the release {build.tag}"
    if build.checksums_url is None:
        raise FetchError(
            f"{where} has no {CHECKSUMS_NAME}, so the archive cannot be checked",
            code=CHECKSUM_MISSING,
        )
    try:
        text = download_bytes(
            build.checksums_url, limit=MAX_CHECKSUMS, cancel=cancel, hosts=ALLOWED_HOSTS
        )
    except FetchError as e:
        if e.code is not None:
            raise
        raise FetchError(
            f"the {CHECKSUMS_NAME} of {where} cannot be read, so the archive cannot be checked: "
            f"{e}",
            code=CHECKSUM_MISSING,
        ) from None
    for line in text.decode("utf-8", "replace").splitlines():
        match = _CHECKSUM_RE.fullmatch(line)
        if match is not None and match[2] == name:
            return match[1]
    raise FetchError(
        f"the {CHECKSUMS_NAME} of {where} has no line for {name}, so the archive cannot be checked",
        code=CHECKSUM_MISSING,
    )


def _transfer(
    build: ListedBuild,
    archive: Path,
    sha256: str,
    report: Callable[[float | None, str], None],
    cancel: CancelToken,
) -> None:
    """Worker thread: download the archive of ``build`` to ``archive`` and check it."""
    message = f"Downloading {archive.name}"
    progress = transfer_progress(f"FFmpeg {build.id}: downloaded", build.size, message, report)
    try:
        download(
            build.url,
            archive,
            size=build.size,
            cancel=cancel,
            progress=progress,
            hosts=ALLOWED_HOSTS,
        )
    except HttpStatusError as e:
        if e.status != 404:
            raise
        raise FetchError(
            f"GitHub no longer has FFmpeg {build.id}: read the list again", code=RELEASE_UNKNOWN
        ) from None
    report(DOWNLOADED_PERCENT, "Checking the size and SHA-256")
    try:
        verify_file(archive, sha256, build.size, cancel)
    except FetchError as e:
        raise FetchError(str(e), code=CHECKSUM_MISMATCH) from None


async def _look_up(catalog: ReleaseCatalog, build_id: str) -> ListedBuild:
    """The build in the cached list, however old, else in a new one. :raises FetchError:"""
    platform = host_platform()
    if platform is not None and is_build_id(build_id):
        build = await asyncio.to_thread(catalog.find, build_id, platform)
        if build is not None:
            return build
        index, problem = await catalog.load()
        build = None if index is None else index.find(build_id, platform)
        if build is not None:
            return build
        if problem is not None:
            raise FetchError(problem.message.removesuffix("."), code=problem.code)
    raise FetchError(
        f"the list of the FFmpeg releases has no build {shown(build_id)} for this computer",
        code=RELEASE_UNKNOWN,
    )


async def _install_release(
    ctx: TaskContext, store: BuildStore, catalog: ReleaseCatalog, build_id: str, *, use: bool
) -> ToolFetchResult:
    cancel = ctx.cancel
    ctx.progress(None, "Looking for the release")
    build = await _look_up(catalog, build_id)
    install_dir = build_dir(store.data_dir, build.id)
    source = release_source(build.id, build.url, build.sha256 or "", Path())
    name = f"{source.root}.{source.format}"
    if store.libva is not None:
        await asyncio.to_thread(libva_layout, store.libva)  # broken: fails before the download

    async def checksum() -> str:
        ctx.progress(None, f"Reading the {CHECKSUMS_NAME} of the release")
        return await in_thread(cancel, _checksum, build, name, cancel)

    # With GitHub's digest, an installed build is recognised without a request.
    expected = None if build.sha256 else await checksum()
    source = replace(source, sha256=build.sha256 or expected or "")
    done = await use_installed(ctx, store, source, platform=build.platform, native=True, use=use)
    if done is not None:
        return done
    log.info(
        "FFmpeg %s (%s): installing from %s into %s. Licence %s",
        build.id,
        build.platform,
        build.url,
        install_dir,
        LICENSE,
    )
    if expected is None:
        expected = await checksum()
    if expected != source.sha256:
        raise FetchError(
            f"{name}: GitHub gives the SHA-256 {source.sha256}, but the release's "
            f"{CHECKSUMS_NAME} has {expected}",
            code=CHECKSUM_MISMATCH,
        )
    async with work_folder(store, cancel) as work:
        archive = work / name
        await in_thread(cancel, _transfer, build, archive, expected, thread_progress(ctx), cancel)
        return await install_archive(
            ctx,
            store,
            replace(source, archive=archive),
            work,
            platform=build.platform,
            native=True,
            use=use,
        )


def start_install_release(
    tasks: TaskManager,
    store: BuildStore,
    catalog: ReleaseCatalog,
    build_id: str,
    *,
    use: bool = True,
) -> TaskInfo:
    """Task ``tools_fetch``: the listed build ``build_id`` for this computer, downloaded, checked
    and installed as :func:`~reframe.tools.fetch.start_fetch` installs a pinned one."""

    async def fn(ctx: TaskContext) -> ToolFetchResult:
        steps = _install_release(ctx, store, catalog, build_id, use=use)
        what = f"FFmpeg install of {shown(build_id)}"
        return await run_install(what, ctx, steps, hints={FETCH_OFFLINE: OFFLINE_ALTERNATIVES})

    return tasks.start("tools_fetch", fn, message=f"Installing FFmpeg {shown(build_id)}")
