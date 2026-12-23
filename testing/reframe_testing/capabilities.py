"""Helpers for encoder-detection and media-task tests: stand-ins for the tool, capability and
source services, and replayed capture rules."""

from __future__ import annotations

import asyncio
import os
from collections.abc import Callable
from pathlib import Path

from reframe.models import CapabilitySnapshot, MediaSource, ToolInfo, ToolSet, ToolStatus
from reframe.probe import ProbeError
from reframe.tools import CancelToken
from reframe_testing import fake_tools as ft

__all__ = [
    "PINNED_VERSION",
    "FixedCaps",
    "StubSources",
    "StubTools",
    "detect_rule",
    "ffmpeg_info",
    "tool_set",
]

#: The version the fake ffmpeg prints: that of the pinned build the captures were made with.
PINNED_VERSION = (ft.DATA_DIR / "ffmpeg_version.stdout.txt").read_text(encoding="utf-8").split()[2]


def ffmpeg_info(
    path: Path | None,
    *,
    version: str | None = PINNED_VERSION,
    status: ToolStatus = ToolStatus.FOUND,
    reason: str | None = None,
    env: dict[str, str] | None = None,
) -> ToolInfo:
    return ToolInfo(
        name="ffmpeg", status=status, path=path, version=version, reason=reason, env=env or {}
    )


def tool_set(ffmpeg: ToolInfo) -> ToolSet:
    """``ffmpeg`` plus a missing ffprobe."""
    ffprobe = ToolInfo(name="ffprobe", status=ToolStatus.MISSING, reason="ffprobe was not found.")
    return ToolSet(ffmpeg=ffmpeg, ffprobe=ffprobe)


class StubTools:
    """The part of ``ToolsService`` that the capability service and the queue use.

    ``gate`` (when set) holds :meth:`status` until it is set, like a slow tool discovery.
    """

    def __init__(self, tools: ToolSet) -> None:
        self.tools = tools
        self.gate: asyncio.Event | None = None
        self.calls = 0
        self.held: set[str] = set()
        """The jobs that hold their build."""

    @property
    def current(self) -> ToolSet | None:
        return self.tools

    async def status(self) -> ToolSet:
        self.calls += 1
        if self.gate is not None:
            await self.gate.wait()
        return self.tools

    async def acquire(self, job_id: str) -> ToolSet:
        tools = await self.status()
        self.held.add(job_id)
        return tools

    def release(self, job_id: str) -> None:
        self.held.discard(job_id)


class FixedCaps:
    """An empty capability snapshot that never changes."""

    @property
    def snapshot(self) -> CapabilitySnapshot:
        return CapabilitySnapshot()

    async def wait(self) -> CapabilitySnapshot:
        return CapabilitySnapshot()


class StubSources:
    """Probes give a copy of ``outcome``; each update appends its result to ``stored``, applied
    to the last stored source (else to the given one)."""

    def __init__(self, outcome: MediaSource | ProbeError) -> None:
        self.outcome = outcome
        self.stored: list[MediaSource] = []

    async def probe(
        self,
        path: str | os.PathLike[str],
        *,
        use_cache: bool = True,
        cancel: CancelToken | None = None,
        ffprobe: ToolInfo | None = None,
    ) -> MediaSource | ProbeError:
        if isinstance(self.outcome, MediaSource):
            return self.outcome.model_copy(deep=True)
        return self.outcome

    async def update(
        self, source: MediaSource, change: Callable[[MediaSource], MediaSource]
    ) -> None:
        self.stored.append(change(self.stored[-1] if self.stored else source))


def detect_rule(name: str, *, encoder: str | None = None, ten_bit: bool = False) -> ft.Rule:
    """Replay the capture ``name`` (stderr and exit code) for the test encode of ``encoder``
    (default: the capture's ``-c:v``). ``ten_bit``: only for the 10-bit test (``p010le``)."""
    capture = ft.captures()[name]
    command = list(capture.command)
    encoder = encoder or command[command.index("-c:v") + 1]
    actions = [ft.stderr_data(capture.stderr)] if capture.stderr else []
    return ft.Rule(
        actions=actions,
        exit_code=capture.exit_code,
        argv_has=["-c:v", encoder],
        argv_contains=["p010le"] if ten_bit else [],
    )
