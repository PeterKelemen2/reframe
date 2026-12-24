"""FFmpeg releases on a local server, in the form of GitHub's API: the list, the checksums and the
archives of fake builds. Never the network."""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

import pytest

from reframe.tools import releases as releases_module
from reframe_testing import fake_tools as ft
from reframe_testing.fetch_server import LocalServer, Route, fake_archive, sha256

__all__ = ["FakeRelease", "FakeReleases"]


@dataclass
class FakeRelease:
    """One release with one archive, for linux-x64. Change it, then call
    :meth:`FakeReleases.publish`."""

    id: str
    tag: str
    name: str
    data: bytes
    archive: Route
    checksums: Route
    assets: list[dict[str, object]] = field(default_factory=list)
    """Of the archive, then of its checksums."""


class FakeReleases:
    """The releases of ``server``. With ``monkeypatch``, Reframe reads them instead of GitHub's
    until the test ends; without it, the process that serves them is not the one that reads."""

    def __init__(
        self, server: LocalServer, work: Path, monkeypatch: pytest.MonkeyPatch | None = None
    ) -> None:
        self.server = server
        self.releases: list[FakeRelease] = []
        self.api = server.add("/api", b"[]")
        self.work = work
        if monkeypatch is not None:
            monkeypatch.setattr(releases_module, "API_URL", server.url("/api"))
            monkeypatch.setattr(releases_module, "ALLOWED_HOSTS", frozenset({"127.0.0.1"}))

    def add(
        self,
        version: str = "n8.1.4-43-gfc652537fd",
        day: str = "2026-12-23",
        *,
        digest: bool = True,
        prints: str | None = None,
        rules: Sequence[ft.Rule] = (),
    ) -> FakeRelease:
        """Release ``version``. ``digest``: the API gives the archive's SHA-256. ``prints``: what
        its programs print, when it is not the build's id. ``rules``: what else they do."""
        build_id = f"{version}-{day.replace('-', '')}"
        branch = ".".join(version.removeprefix("n").split("-")[0].split(".")[:2])
        root = f"ffmpeg-{version}-linux64-gpl-shared-{branch}"
        name, tag = f"{root}.tar.xz", f"autobuild-{day}-12-40"
        data = fake_archive(
            "linux-x64",
            self.work / build_id,
            version=prints or build_id,
            root=root,
            rules=rules,
        )
        sums = f"{sha256(data)}  {name}\n{sha256(b'other')}  other.zip\n".encode()
        folder = f"/{tag}"
        release = FakeRelease(
            id=build_id,
            tag=tag,
            name=name,
            data=data,
            archive=self.server.add(f"{folder}/{name}", data),
            checksums=self.server.add(f"{folder}/checksums.sha256", sums),
            assets=[
                {
                    "name": file,
                    "size": len(content),
                    "digest": f"sha256:{sha256(content)}" if digest else None,
                    "browser_download_url": self.server.url(f"{folder}/{file}"),
                }
                for file, content in ((name, data), ("checksums.sha256", sums))
            ],
        )
        self.releases.append(release)
        self.publish()
        return release

    def publish(self) -> None:
        self.api.data = json.dumps(
            [{"tag_name": release.tag, "assets": release.assets} for release in self.releases]
        ).encode()
