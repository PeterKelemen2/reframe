"""The installed FFmpeg builds of a data folder that a running server owns, over its REST routes."""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import quote

from pydantic import TypeAdapter, ValidationError

from reframe.models.tasks import TaskInfo, TaskState
from reframe.models.tools import InstalledToolBuild, ToolBuildSwitch
from reframe.queue.lock import LOCK_FILE, StoreLock
from reframe.remote.owner import HELD_WAIT, NoOwner, find_owner
from reframe.remote.queue import OwnerStopping, RemoteError, RemoteQueue, _unhide

__all__ = ["RemoteTools", "connect_tools"]

POLL = 0.25
_ROUTE = "/api/system/tools/installed"
_BUILDS: TypeAdapter[list[InstalledToolBuild]] = TypeAdapter(list[InstalledToolBuild])
_TASK: TypeAdapter[TaskInfo] = TypeAdapter(TaskInfo)
_SWITCH: TypeAdapter[ToolBuildSwitch] = TypeAdapter(ToolBuildSwitch)
_ENDED = frozenset({TaskState.DONE, TaskState.FAILED, TaskState.CANCELLED})


class RemoteTools:
    """The builds of the server that ``queue`` is connected to. That connection keeps an idle
    server running until :meth:`close`."""

    def __init__(self, queue: RemoteQueue) -> None:
        self._queue = queue

    @property
    def server(self) -> str:
        """The server, for messages."""
        owner = self._queue.owner
        return f"Reframe {owner.version} (pid {owner.endpoint.pid})"

    async def installed(self) -> list[InstalledToolBuild]:
        return self._read(_BUILDS, await self._request("GET", _ROUTE))

    async def use(
        self, build_id: str, on_progress: Callable[[TaskInfo], object] | None = None
    ) -> ToolBuildSwitch:
        """Switch, and wait until the server knows the build's encoders. A cancel stops only
        that wait when the switch has taken effect. :raises RemoteError: the server refuses."""
        path = f"{_ROUTE}/{quote(build_id, safe='')}/use"
        # Not cut off by a cancel: the server may have begun the switch.
        started = asyncio.ensure_future(self._request("POST", path))
        try:
            task_id = _task_id(await asyncio.shield(started))
            info = await self._follow(task_id, on_progress)
        except asyncio.CancelledError:
            with contextlib.suppress(RemoteError):
                task_id = _task_id(await started)
                await self._request("POST", f"/api/tasks/{task_id}/cancel")
                await self._follow(task_id, on_progress)
            raise
        if info.state is not TaskState.DONE:
            raise RemoteError(info.error or "the switch was cancelled", code=info.error_code or "")
        return self._read(_SWITCH, info.result)

    async def remove(self, build_id: str) -> None:
        """:raises RemoteError: the server refuses."""
        await self._request("DELETE", f"{_ROUTE}/{quote(build_id, safe='')}")

    async def close(self) -> None:
        await self._queue.close(detach=True)

    async def _follow(
        self, task_id: str, on_progress: Callable[[TaskInfo], object] | None
    ) -> TaskInfo:
        while True:
            info = self._read(_TASK, await self._request("GET", f"/api/tasks/{task_id}"))
            if on_progress is not None:
                on_progress(info)
            if info.state in _ENDED:
                return info
            await asyncio.sleep(POLL)

    def _read[T](self, model: TypeAdapter[T], answer: Any) -> T:
        try:
            return model.validate_python(answer)
        except ValidationError as exc:
            raise RemoteError(
                f"this reframe cannot read an answer of {self.server}: {exc}", code="protocol"
            ) from None

    async def _request(self, method: str, path: str) -> Any:
        try:
            return _unhide(await self._queue._request(method, path), self._queue._folders)
        except RemoteError as exc:
            if exc.code in ("http.404", "http.405"):
                raise RemoteError(
                    f"{self.server} does not know this command: close it and try again.",
                    code="protocol",
                    status=exc.status,
                ) from None
            raise


def _task_id(accepted: Any) -> str:
    task_id = accepted.get("task_id") if isinstance(accepted, dict) else None
    if not isinstance(task_id, str):
        raise RemoteError("the Reframe server did not name the task it started", code="protocol")
    return task_id


async def connect_tools(data_dir: Path, *, wait: float | None = None) -> RemoteTools | None:
    """The builds of the server that owns ``data_dir``; ``None`` when no process owns it. No
    server is started. ``wait``: seconds for a server that starts or ends (default: as long as
    :func:`~reframe.remote.owner.find_owner`). :raises RemoteError: a process owns it that is no
    server for this client, or the server or the folder cannot be used."""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + (HELD_WAIT if wait is None else wait)
    while True:
        found = await find_owner(data_dir, start=False)
        if not isinstance(found, NoOwner):
            try:
                return RemoteTools(await RemoteQueue.connect(found, data_dir=data_dir))
            except OwnerStopping as exc:
                found = NoOwner(str(exc))
        try:
            holder = await asyncio.to_thread(_lock_holder, data_dir)
        except OSError as exc:
            raise RemoteError(f"the data folder cannot be used: {exc}") from None
        if holder is None:
            return None
        # A server that starts or ends holds the lock without an answer for a moment.
        if loop.time() >= deadline:
            who = f" (pid {holder})" if holder else ""
            raise RemoteError(
                f"another Reframe process{who} uses this data folder, and this command cannot "
                f"reach it ({found.reason})"
            )
        await asyncio.sleep(POLL)


def _lock_holder(data_dir: Path) -> int | None:
    """``None`` when no process holds ``queue.lock``, else its pid (0: unknown). Blocking."""
    path = data_dir / LOCK_FILE
    if not path.exists():
        return None
    lock = StoreLock(path)
    result = lock.acquire()
    if result.owned:
        lock.release()
        return None
    return result.owner or 0
