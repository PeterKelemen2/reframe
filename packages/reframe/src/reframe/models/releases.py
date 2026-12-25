"""FFmpeg builds that the provider of the pinned builds released, beside the pins."""

from __future__ import annotations

import datetime as dt

from pydantic import AwareDatetime, Field

from reframe.models.base import ReframeModel
from reframe.models.issues import ValidationIssue
from reframe.models.text import DisplayText

__all__ = ["NvencTestedBuild", "ToolBuildNote", "ToolRelease", "ToolReleaseList"]


class ToolBuildNote(ReframeModel):
    """Something to know about an FFmpeg build before it is installed."""

    text: DisplayText
    """One or two short sentences."""
    nvenc_tested_driver: str | None = None
    """NVIDIA NVENC of the build was tried with this driver version (``580.159``) and works;
    ``None``: it was not tried."""


class NvencTestedBuild(ReframeModel):
    """A released FFmpeg build whose NVIDIA NVENC was tried on this kind of computer."""

    id: str
    """What an install takes (:attr:`ToolRelease.id`)."""
    branch: str
    """The FFmpeg release branch (``7.1``)."""
    driver: str
    """The driver version that it worked with (``566.36``). An older one can be enough."""


class ToolRelease(ReframeModel):
    """A released FFmpeg build for this computer that is no pinned build."""

    id: str
    """The version that the build prints (``n8.1.4-43-gfc652537fd-20261223``), which is its id
    once it is installed (:attr:`InstalledToolBuild.id`)."""
    branch: str
    """The FFmpeg release branch (``8.1``)."""
    release_version: str
    """The upstream release the build is based on (``8.1.4``)."""
    date: dt.date
    """The day of the build."""
    size: int
    """Bytes of the archive."""
    license: str
    """SPDX expression of the build (``GPL-3.0-or-later``)."""
    archive_url: str
    sha256: str | None
    """The SHA-256 that GitHub gives for the archive (64 lowercase hex digits); ``None`` for a
    build from before GitHub gave one. An install also checks the release's own checksums."""
    notes: list[ToolBuildNote] = Field(default_factory=list)


class ToolReleaseList(ReframeModel):
    """The released FFmpeg builds for this computer, without the pinned ones."""

    newest: list[ToolRelease] = Field(default_factory=list)
    """The newest build of each release branch, the newest branch first. A branch whose newest
    build is a pinned one is left out."""
    older: list[ToolRelease] = Field(default_factory=list)
    """The last build of each month that is not in ``newest``, the newest first."""
    fetched_at: AwareDatetime | None = None
    """When GitHub gave the list; ``None`` when there is no list."""
    problem: ValidationIssue | None = None
    """Why the list is old or empty."""
