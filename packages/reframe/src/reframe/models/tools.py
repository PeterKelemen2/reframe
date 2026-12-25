"""External tool status: which ffmpeg and ffprobe are used.

Produced by :func:`reframe.tools.discover_tools`. A missing, broken or too old tool is data
(:class:`ToolStatus` plus a reason and fixes), never an exception.
"""

from __future__ import annotations

import datetime as dt
from enum import StrEnum
from pathlib import Path
from typing import Literal

from pydantic import Field

from reframe.models.base import ReframeModel
from reframe.models.issues import Fix
from reframe.models.releases import NvencTestedBuild, ToolBuildNote
from reframe.models.text import DisplayText

__all__ = [
    "InstalledToolBuild",
    "ToolBuildOffer",
    "ToolBuildSwitch",
    "ToolBuildTrust",
    "ToolBuilds",
    "ToolFetchResult",
    "ToolInfo",
    "ToolName",
    "ToolOrigin",
    "ToolSet",
    "ToolStatus",
]

#: The external tools Reframe uses.
ToolName = Literal["ffmpeg", "ffprobe"]

#: What an installed build's archive was checked against. ``pinned``: a SHA-256 inside Reframe,
#: which is tested with this build. ``release``: the checksums of its own release. ``unknown``:
#: nothing.
ToolBuildTrust = Literal["pinned", "release", "unknown"]


class ToolOrigin(StrEnum):
    """Where the tool path came from, in discovery order."""

    ENV = "env"
    """An environment variable (``REFRAME_FFMPEG`` …). Read-only in the UI."""
    SETTINGS = "settings"
    """A path in Settings → Tools."""
    BUNDLED = "bundled"
    """A build that Reframe installed (:attr:`ToolInfo.build_id` says which), or one at a bundled
    location."""
    PATH = "path"
    """Found on ``PATH`` (only used when there is no bundled build of the tool)."""


class ToolStatus(StrEnum):
    FOUND = "found"
    """The tool runs and is new enough."""
    MISSING = "missing"
    """No binary at the configured path, or not found anywhere."""
    TOO_OLD = "too_old"
    """It runs, but its version is below the minimum."""
    BROKEN = "broken"
    """The file exists but does not run, times out, fails ``-version``, or is not that tool."""


class ToolInfo(ReframeModel):
    """The result of discovering one tool.

    When ``origin`` is ``env`` or ``settings`` and the status is not ``found``, Reframe does
    **not** fall back to the bundled build: ``reason`` says why, and ``fixes`` offers
    "Use bundled" (a patch on ``AppSettings`` that removes the Settings path). An environment
    override cannot be changed in the app, so it has no fix, and the reason says so.
    """

    name: ToolName
    status: ToolStatus
    path: Path | None = None
    """The binary that is (or would be) run. Set for a missing override too (the bad path)."""
    origin: ToolOrigin | None = None
    """``None`` when nothing was found."""
    reason: DisplayText | None = None
    """Why the status is not ``found``; for ``found`` an optional note (for example "version
    could not be read")."""
    version: str | None = None
    """The version string as the tool prints it."""
    release: str | None = None
    """The upstream release; ``None`` for git master builds."""
    release_series: str | None = None
    """The release series of a release. For a git master build, the series of its library
    versions, which the minimum-version check uses."""
    build_flags: list[str] = Field(default_factory=list)
    """FFmpeg: the arguments of the ``configuration:`` line (``--enable-libx265`` …), for
    diagnostics."""
    library_versions: dict[str, str] = Field(default_factory=dict)
    """FFmpeg: the version of each library, by name."""
    env: dict[str, str] = Field(default_factory=dict)
    """Extra environment variables to set when running this tool (for example
    ``LIBVA_DRIVERS_PATH`` for the bundled FFmpeg on Linux, and ``LD_LIBRARY_PATH`` for a build
    that does not find its own libraries)."""
    env_var: str | None = None
    """The environment variable that overrides this tool (``REFRAME_FFMPEG``)."""
    next_to_ffmpeg: bool = False
    """ffprobe only: it was found next to an overridden ffmpeg (its ``origin`` is the ffmpeg's)."""
    bundled: bool = False
    """A bundled build of the tool's family (FFmpeg: ffmpeg and ffprobe) exists, so without a
    Settings path discovery uses it. Also set while an override is in use."""
    build_id: str | None = None
    """The installed build that the tool belongs to (:attr:`InstalledToolBuild.id`); ``None``
    for any other FFmpeg."""
    fixes: list[Fix] = Field(default_factory=list)

    @property
    def usable(self) -> bool:
        """The tool can be run: its status is ``found`` and it has a path."""
        return self.status is ToolStatus.FOUND and self.path is not None


class ToolSet(ReframeModel):
    """The discovery result for every tool."""

    ffmpeg: ToolInfo
    ffprobe: ToolInfo

    def get(self, name: ToolName) -> ToolInfo:
        info: ToolInfo = getattr(self, name)
        return info


class ToolBuildSwitch(ReframeModel):
    """Another installed build is in use."""

    build: str
    """The id of the build in use from now on."""
    previous: str | None
    """The id of the build in use before; ``None`` when it was no installed build."""
    lost_encoders: list[str]
    """The encoders that were available with the FFmpeg used before and are not with this one."""
    not_saved: DisplayText | None = None
    """Why the settings could not be saved: the switch lasts only until Reframe ends."""


class ToolFetchResult(ReframeModel):
    """An FFmpeg build that was checked and installed into a folder of its own."""

    id: str
    """The build's id (:attr:`InstalledToolBuild.id`)."""
    build: str
    """The manifest's build name (``default``); empty for a build that is no pin."""
    platform: str
    """``linux-x64``, ``linux-arm64`` or ``windows-x64``."""
    version: str
    """The version that the build prints."""
    install_dir: Path
    ffmpeg: Path
    ffprobe: Path
    downloaded: bool = True
    """``False``: the build was already installed and every file still had its hash."""
    switch: ToolBuildSwitch | None = None
    """The change of the build in use; ``None`` when the same FFmpeg is still used."""
    not_used: DisplayText | None = None
    """Why the build is installed and chosen but not used: an environment variable or a Settings
    path decides."""


class ToolBuildOffer(ReframeModel):
    """An FFmpeg build of the manifest that the user may choose to install."""

    name: str
    """The manifest's build name (``default``, ``compat``)."""
    label: DisplayText
    """A short name for the picker ("Recommended")."""
    summary: DisplayText
    """One sentence on who the build is for ("For NVIDIA drivers 570 to 609")."""
    version: str
    """What ``ffmpeg -version`` prints after ``ffmpeg version``."""
    release_version: str
    """The upstream release the build is based on (``9.0.2``)."""
    license: str
    """SPDX expression of the build (``GPL-3.0-or-later``)."""
    source_links: list[str] = Field(default_factory=list)
    """Where the corresponding source is: the FFmpeg commit and the build scripts."""
    size: int | None = None
    """Bytes of this platform's archive; ``None`` when the build has none for this platform."""
    archive_url: str | None = None
    """Where this platform's archive is downloaded from, to install it from a file on a
    computer without a connection; ``None`` when the build has none for this platform."""
    sha256: str | None = None
    """The SHA-256 of this platform's archive (64 lowercase hex digits), which an install
    checks; ``None`` when the build has none for this platform."""
    date: dt.date | None = None
    """The day of the build; ``None`` when its version does not tell it."""
    notes: list[ToolBuildNote] = Field(default_factory=list)
    """What to know about the build on this platform."""


class InstalledToolBuild(ReframeModel):
    """An FFmpeg build in Reframe's data folder. Several can be installed; one is in use."""

    id: str
    """What ``AppSettings.tools.build`` names: the FFmpeg version with its date
    (``n9.1-7-gb19b76de55-20261130``), or ``file-`` and 12 digits of the archive's SHA-256."""
    name: str | None
    """The manifest's build name (``default``); ``None`` for a build that is no pin."""
    label: DisplayText | None
    """The pin's label ("Recommended"); ``None`` without one."""
    version: str
    """Its FFmpeg version string."""
    release_series: str | None
    """The FFmpeg release series (``8.1``); ``None`` when the version does not tell it."""
    trust: ToolBuildTrust
    outdated: bool = False
    """``True`` when this release's manifest pins another version for that build name."""
    size: int
    """Bytes on disk."""
    path: Path
    """The build's folder."""
    in_use: bool
    """Reframe uses this build now."""
    selected: bool
    """The settings choose this build. An environment variable or a Settings path still wins."""
    used_by_jobs: list[str]
    """The ids of the running and paused jobs that use this build until they end."""
    problem: DisplayText | None
    """Why the build is damaged and cannot be used."""


class ToolBuilds(ReframeModel):
    """The builds the user may install, and the one that is chosen."""

    builds: list[ToolBuildOffer] = Field(default_factory=list)
    installed: InstalledToolBuild | None = None
    """The build that the settings choose, or the one in ``<data dir>/tools/ffmpeg``."""
    nvenc_tested: list[NvencTestedBuild] = Field(default_factory=list)
    """For a computer whose NVIDIA driver is too old for the build in use: the builds whose NVENC
    was tried, the newest FFmpeg first. Known without the release list."""
