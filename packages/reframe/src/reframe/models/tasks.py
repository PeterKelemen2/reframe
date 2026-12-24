"""Background tasks: long operations such as a folder probe or a bitrate scan.

Every long operation is a task with an id; the API returns the id at once and reports
progress with ``task.progress`` / ``task.done`` events.
"""

from __future__ import annotations

from enum import StrEnum
from typing import Annotated

from pydantic import AwareDatetime, Field, JsonValue

from reframe.models.base import ReframeModel
from reframe.models.text import DisplayText

__all__ = ["TaskInfo", "TaskState"]


class TaskState(StrEnum):
    QUEUED = "queued"
    """Waiting for a slot (each task kind has a concurrency limit)."""
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"


class TaskInfo(ReframeModel):
    """A background task: its state, its progress and, when done, its result."""

    id: str
    kind: str
    """``probe_sources``, ``cropdetect``, ``bitrate_scan``, ``frames``, …"""
    state: TaskState = TaskState.QUEUED
    progress: Annotated[float, Field(ge=0.0, le=100.0)] | None = None
    """Percent; ``None`` = indeterminate."""
    message: DisplayText | None = None
    created_at: AwareDatetime | None = None
    finished_at: AwareDatetime | None = None
    result: JsonValue = None
    """The task's result when ``done`` (its shape depends on ``kind``)."""
    error: DisplayText | None = None
    error_code: str | None = None
    """A stable code for an expected failure that a client handles on its own
    (``tools.fetch_offline``); ``None`` for the others."""
    error_data: JsonValue = None
    """What a client needs to go on after the failure (its shape depends on ``error_code``;
    ``tools.archive_unknown``: ``UnknownArchive``)."""
