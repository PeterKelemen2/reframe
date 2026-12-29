"""Push messages to phones: the registered phones in ``<data dir>/push.json``, and one encrypted
message to each of them for every notification of the queue. A push address is a URL that a
client chose, so messages go only to the hosts of the configuration. Addresses and keys never
leave this module: not in an answer, a log line or an exception. Used on the event loop only."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import importlib
import logging
import secrets
import time
from bisect import bisect_right
from collections import deque
from dataclasses import dataclass, field
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any, Final, Literal
from urllib.parse import urlsplit

from pydantic import AwareDatetime, Field

from reframe.events import EventBus, Subscription
from reframe.models import NotificationEvent, json_text
from reframe.models.base import DocumentModel, ReframeModel
from reframe.models.text import DisplayText, shown
from reframe.settings import DocumentRead, JsonDocumentFile
from reframe_server import login
from reframe_server.config import ServerConfig, url_origin
from reframe_server.errors import ProblemError

if TYPE_CHECKING:
    from reframe_server import webpush

__all__ = ["PUSH_FILE", "PushDevice", "PushResult", "PushService"]

log = logging.getLogger(__name__)

PUSH_FILE = "push.json"
_SCHEMA: Final = 1
MAX_DEVICES = 50
MAX_ADDRESS = 2048
MAX_NAME = 100
"""Characters of a phone's name; the rest is cut off."""
MAX_WAITING = 100
"""Messages that wait for one phone. One more drops the oldest."""
MAX_AGE = 24 * 3600
"""Seconds after which a message that could not be sent is dropped."""
TRY_LIMIT = 10.0
"""Seconds for one try, from the name lookup to the answer."""
RETRY_DELAYS = (5.0, 30.0, 120.0)
"""Seconds before each further try when the push service names no time."""
CLOSE_LIMIT = 2.0
"""Seconds that the end of the server waits for messages under way."""

_wall_clock = time.time


class PushResult(DocumentModel):
    """What came of the last message to a phone."""

    at: AwareDatetime
    ok: bool
    """The push service took the message. Whether the phone showed it is not known."""
    problem: DisplayText | None = None
    """Why the push service did not take it."""


class PushDevice(ReframeModel):
    """A phone that gets the notifications of this server."""

    id: str
    name: DisplayText
    created_at: AwareDatetime
    """When it was registered first."""
    last_result: PushResult | None = None
    """``null``: nothing was sent since it was registered."""


class _SavedDevice(DocumentModel):
    id: str = Field(pattern=r"^[0-9a-f]{16}$")
    name: DisplayText
    created_at: AwareDatetime
    endpoint: str = Field(repr=False)
    p256dh: str = Field(repr=False)
    auth: str = Field(repr=False)
    last_result: PushResult | None = None

    def public(self) -> PushDevice:
        return PushDevice(
            id=self.id,
            name=self.name,
            created_at=self.created_at,
            last_result=self.last_result,
        )

    def same_address(self, other: _SavedDevice) -> bool:
        return (self.endpoint, self.p256dh, self.auth) == (other.endpoint, other.p256dh, other.auth)


class _PushFile(DocumentModel):
    schema_version: Literal[1]
    vapid_private_key: str = Field(repr=False)
    login: str
    """What the phones were registered with: see :func:`_login_id`."""
    devices: list[_SavedDevice]


@dataclass(frozen=True)
class _Message:
    at: int
    """Seconds since the epoch."""
    text: bytes


@dataclass
class _Line:
    """The messages that wait for one phone. ``task`` runs only while there are some."""

    messages: deque[_Message] = field(default_factory=deque)
    task: asyncio.Task[None] | None = None
    wake: asyncio.Event = field(default_factory=asyncio.Event)
    """Ends the wait before the next try."""


@dataclass(frozen=True)
class _Outcome:
    """One try. ``problem`` ``None``: the push service took the message."""

    problem: str | None = None
    retry: bool = False
    retry_after: float | None = None
    gone: bool = False


def _login_id(config: ServerConfig, password_file: Path) -> str | None:
    """Names what a phone had to know to sign in: another id means that the password or the
    token changed. ``None``: password mode without a usable password. Blocking."""
    if config.auth_mode == "none":
        return "none"
    if config.auth_mode == "token":
        text = f"reframe push\n{config.secret_token}"
        return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()
    try:
        record = login.load_password(password_file)
    except ValueError:  # json refuses an integer of thousands of digits
        return None
    return login.password_id(record) if isinstance(record, login.PasswordHash) else None


def _message(title: str, message: str, level: str, job_id: str | None, limit: int) -> _Message:
    """The JSON that the app reads, in at most ``limit`` bytes: a long ``message`` ends in
    ``…``."""
    fields = {"v": 1, "title": title, "message": message, "level": level, "job_id": job_id}
    at = int(_wall_clock())

    def text(message: str) -> bytes:
        data = {**fields, "message": message, "at": at}
        return json_text(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    whole = text(message)
    if len(whole) > limit:
        kept = bisect_right(range(len(message)), limit, key=lambda n: len(text(message[:n] + "…")))
        whole = text(message[: max(kept - 1, 0)] + "…")
    return _Message(at, whole)


def _wait_seconds(retry_after: str | None) -> float | None:
    """The seconds of a ``Retry-After`` header (a number or a date); ``None`` without a usable
    one."""
    if retry_after is None:
        return None
    value = retry_after.strip()
    if value.isascii() and value.isdigit():
        return float(value)
    try:
        when = parsedate_to_datetime(value)
        if when.tzinfo is None:
            when = when.replace(tzinfo=UTC)
        return max(0.0, when.timestamp() - _wall_clock())
    except ValueError, TypeError, IndexError, OverflowError:
        return None


async def _pause(wake: asyncio.Event, seconds: float) -> None:
    with contextlib.suppress(TimeoutError):
        async with asyncio.timeout(seconds):
            await wake.wait()


def _not_available(reason: str) -> ProblemError:
    title = "This server cannot send notifications to phones"
    return ProblemError(409, "push.not_available", title, reason)


async def _library_loads() -> bool:
    """Import :mod:`reframe_server.webpush` in a thread: the first time takes half a second."""
    try:
        await asyncio.to_thread(importlib.import_module, "reframe_server.webpush")
    except ImportError:
        return False
    return True


class PushService:
    """The phones of one server and the messages to them."""

    def __init__(
        self, config: ServerConfig, events: EventBus, data_dir: Path, password_file: Path
    ) -> None:
        self._config = config
        self._events = events
        self._password_file = password_file
        self._file: JsonDocumentFile | None = JsonDocumentFile(data_dir / PUSH_FILE)
        self._off: str | None = "The server has not started yet."
        """Why this process sends nothing."""
        self._key: webpush.VapidKey | None = None
        self._login: str | None = None
        self._devices: dict[str, _SavedDevice] = {}
        self._extra: dict[str, Any] = {}
        self._lines: dict[str, _Line] = {}
        self._tasks: set[asyncio.Task[None]] = set()
        self._listener: asyncio.Task[None] | None = None
        self._subscription: Subscription | None = None
        self._comparing = asyncio.Lock()
        self._writing = asyncio.Lock()
        self._changed = False
        self._closing = False

    async def start(self, *, owns_queue: bool) -> None:
        """Load the phones and follow the notifications. Never raises for a missing or bad file.
        Only the process that owns the queue may use the file."""
        if self._config.mode != "web":
            self._off = "The desktop app shows its own notifications."
            return
        if not owns_queue:
            self._off = "This server does not own the queue of its data folder."
            return
        self._off = None
        self._subscription = self._subscribe()
        self._listener = asyncio.create_task(self._listen())
        await self._restore()

    async def close(self) -> None:
        """Send what is under way for at most :data:`CLOSE_LIMIT` seconds, then stop. Safe to
        call without :meth:`start`."""
        self._closing = True
        self._off = "The server is shutting down."
        if self._subscription is not None:
            self._subscription.close()
        if self._listener is not None:
            await self._listener
        for line in self._lines.values():
            line.wake.set()
        if self._tasks:
            _, late = await asyncio.wait(self._tasks, timeout=CLOSE_LIMIT)
            if late:
                log.warning("the server stops with notifications to %d phones unsent", len(late))
                for task in late:
                    task.cancel()
                await asyncio.wait(late)
        await self._write()

    async def info(self) -> tuple[str, list[PushDevice]]:
        """The public key for a registration, made at the first call, and the phones."""
        await self._check_usable()
        self._make_key()
        assert self._key is not None
        await self._save()
        return self._key.public, [device.public() for device in self._devices.values()]

    async def register(
        self,
        name: str,
        endpoint: str,
        p256dh: str,
        auth: str,
        device_id: str | None,
        password: str | None = None,
    ) -> PushDevice:
        """Add a phone, or give the one with ``device_id`` or the same address the new values.
        ``password``: the id of the password that the caller's session was made with. Raises a
        401, 409, 422 or 503 :class:`ProblemError`."""
        await self._check_usable()
        # ``--set-password`` ends the sessions of a running server only at its restart, and a
        # phone that registers until then would get the messages after it too.
        if password is not None and password != self._login:
            raise ProblemError(
                401, "auth.invalid", "The password has changed", "Sign in with the new password."
            )
        from reframe_server import webpush

        origin = url_origin(endpoint) if len(endpoint) <= MAX_ADDRESS else None
        if origin is None:
            raise ProblemError(
                422,
                "push.address_invalid",
                "The push address is not valid",
                f"It must be an https or http URL of at most {MAX_ADDRESS} characters, without a "
                "user name and a fragment.",
            )
        if origin not in self._config.push_origins:
            raise ProblemError(
                422, "push.host_refused", "The push service is not allowed", _refused(origin)
            )
        if not webpush.phone_keys_valid(p256dh, auth):
            raise ProblemError(422, "push.keys_invalid", "The keys of the phone are not valid")
        same = [device for device in self._devices.values() if device.endpoint == endpoint]
        known = self._devices.get(device_id or "") or next(iter(same), None)
        if known is None and len(self._devices) >= MAX_DEVICES:
            raise ProblemError(
                409,
                "push.too_many_devices",
                "Too many phones",
                f"{MAX_DEVICES} phones are registered. Remove one first.",
            )
        device = _SavedDevice(
            id=secrets.token_hex(8) if known is None else known.id,
            name=name[:MAX_NAME],
            created_at=datetime.now(UTC) if known is None else known.created_at,
            endpoint=endpoint,
            p256dh=p256dh,
            auth=auth,
            **({} if known is None else known.model_extra or {}),
        )
        for other in same:
            if other.id != device.id:
                self._drop(other.id)
        self._make_key()
        self._devices[device.id] = device
        if device.id in self._lines:
            self._lines[device.id].wake.set()
        log.info("the phone %s gets notifications through %s", shown(device.name), origin)
        self._changed = True
        await self._save()
        return device.public()

    async def remove(self, device_id: str) -> None:
        """Raises a 404, 409 or 503 :class:`ProblemError`."""
        await self._check_usable()
        device = self._device(device_id)
        self._drop(device_id)
        log.info("the phone %s gets no more notifications: it was removed", shown(device.name))
        await self._save()

    async def test(self, device_id: str) -> PushDevice:
        """Send a test message with one try, past the messages that wait. Raises a 404, 409 or
        503 :class:`ProblemError`."""
        await self._check_usable()
        from reframe_server import webpush

        device = self._device(device_id)
        message = _message("Test from Reframe", "", "info", None, webpush.MAX_TEXT)
        outcome = await self._try(device, message)
        if await self._record(device, outcome) and outcome.gone:
            raise ProblemError(
                409,
                "push.device_gone",
                "The phone is not registered any more",
                f"{outcome.problem} The phone was removed.",
            )
        return self._device(device_id).public()

    async def login_changed(self) -> None:
        """The password may have changed: remove the phones when it has."""
        if self._off is None:
            await self._same_login()

    async def _check_usable(self) -> None:
        if self._off is not None:
            raise _not_available(self._off)
        if not await _library_loads():
            raise _not_available("The Python package “cryptography” is not installed.")
        if not await self._same_login():
            raise ProblemError(
                503,
                "auth.no_password",
                "No password is set",
                "Set one with: reframe-server --set-password",
            )

    async def _same_login(self) -> bool:
        """Remove every phone when the login is another one than at its registration. ``False``:
        there is no usable password, so nothing may be sent."""
        # One at a time: a slow read of the old password must not undo a newer one.
        async with self._comparing:
            current = await asyncio.to_thread(_login_id, self._config, self._password_file)
            if current is None:
                return False
            if current == self._login:
                return True
            self._login = current
            if self._devices:
                log.info("the login changed: removed every phone (%d)", len(self._devices))
                for device_id in tuple(self._devices):
                    self._drop(device_id)
        await self._save()
        return True

    def _make_key(self) -> None:
        from reframe_server import webpush

        if self._key is None:
            self._key = webpush.VapidKey.generate()
            self._changed = True

    def _device(self, device_id: str) -> _SavedDevice:
        device = self._devices.get(device_id)
        if device is None:
            raise ProblemError(404, "push.unknown_device", "No such phone is registered")
        return device

    def _drop(self, device_id: str) -> None:
        del self._devices[device_id]
        self._changed = True
        line = self._lines.pop(device_id, None)
        if line is not None:
            line.messages.clear()
            if line.task is not None and line.task is not asyncio.current_task():
                line.task.cancel()

    async def _restore(self) -> None:
        assert self._file is not None
        path = self._file.path
        try:
            read = await asyncio.to_thread(self._file.read)
        except ValueError:  # json refuses an integer of thousands of digits
            read = DocumentRead("corrupt", detail="a number is too long")
        if read.status == "missing":
            return
        if not await _library_loads():
            self._off = "The Python package “cryptography” is not installed."
            log.warning("no notifications to phones: %s", self._off)
            return
        from reframe_server import webpush

        problem = read.detail
        if read.data is not None:
            version = read.data.get("schema_version")
            try:
                saved = _PushFile.model_validate(read.data)
                for device in saved.devices:
                    if url_origin(device.endpoint) is None or not webpush.phone_keys_valid(
                        device.p256dh, device.auth
                    ):
                        raise ValueError
                self._key = webpush.VapidKey.load(saved.vapid_private_key)
            except ValueError:  # not logged: the error quotes the file
                newer = type(version) is int and version > _SCHEMA
                problem = "a newer version of Reframe wrote it" if newer else "it is damaged"
            else:
                self._devices = {device.id: device for device in saved.devices}
                self._login = saved.login
                self._extra = saved.model_extra or {}
                await self._same_login()
                return
        log.warning("%s cannot be used, so no phone gets notifications: %s", path, problem)
        try:
            backup = await asyncio.to_thread(self._file.backup)
        except OSError as exc:
            self._file = None
            log.warning(
                "%s cannot be moved away (%s): phones are registered until the server stops",
                path,
                exc.strerror,
            )
        else:
            log.warning("the old file is kept as %s", backup)

    async def _save(self) -> None:
        """Write the file when something changed, off the event loop. A failure is logged: the
        change then lasts until the server stops."""
        # A cancelled caller must not free the lock while the thread still writes.
        await asyncio.shield(self._write())

    async def _write(self) -> None:
        async with self._writing:
            # Many results arrive at once: one write takes every change made before it.
            if not self._changed or self._key is None or self._login is None:
                return
            self._changed = False
            if self._file is None:
                return
            document = _PushFile(
                schema_version=_SCHEMA,
                vapid_private_key=self._key.secret,
                login=self._login,
                devices=list(self._devices.values()),
                **self._extra,
            )
            error = await asyncio.to_thread(self._file.write, document.model_dump(mode="json"))
        if error is not None:
            log.error("%s was not written: %s. A restart forgets it", self._file.path, error)

    def _subscribe(self) -> Subscription:
        return self._events.subscribe(types={"notification"})

    async def _listen(self) -> None:
        while self._subscription is not None:
            async for event in self._subscription:
                if isinstance(event, NotificationEvent):
                    self._deliver(event)
            if self._closing or not self._subscription.overflowed:
                return
            self._subscription = self._subscribe()

    def _deliver(self, event: NotificationEvent) -> None:
        """Queue ``event`` for every phone. Never waits."""
        if not self._devices:
            return
        from reframe_server import webpush

        message = _message(event.title, event.message, event.level, event.job_id, webpush.MAX_TEXT)
        for device in self._devices.values():
            line = self._lines.setdefault(device.id, _Line())
            if len(line.messages) >= MAX_WAITING:
                line.messages.popleft()
                log.warning(
                    "too many notifications wait for the phone %s: the oldest is dropped",
                    shown(device.name),
                )
            line.messages.append(message)
            if line.task is None or line.task.done():
                line.task = asyncio.create_task(self._work(device.id, line))
                self._tasks.add(line.task)
                line.task.add_done_callback(self._tasks.discard)

    async def _work(self, device_id: str, line: _Line) -> None:
        while line.messages:
            message = line.messages.popleft()
            problem = await self._send(device_id, line, message)
            device = self._devices.get(device_id)
            if problem is not None and device is not None:
                log.warning("no notification to the phone %s: %s", shown(device.name), problem)

    async def _send(self, device_id: str, line: _Line, message: _Message) -> str | None:
        """Try until the push service takes ``message``. Returns why it was given up, or
        ``None`` when it was sent or the phone is gone."""
        for delay in (*RETRY_DELAYS, None):
            if _wall_clock() >= message.at + MAX_AGE:
                return "it waited for a day"
            if not await self._same_login():
                return "no password is set"
            line.wake.clear()
            device = self._devices.get(device_id)
            if device is None:
                return None
            outcome = await self._try(device, message)
            recorded = await self._record(device, outcome)
            if outcome.problem is None or device_id not in self._devices:
                return None
            if not recorded:
                continue  # it was registered again meanwhile, with another address
            if not outcome.retry or delay is None or self._closing:
                return outcome.problem
            wait = delay if outcome.retry_after is None else outcome.retry_after
            if _wall_clock() + wait >= message.at + MAX_AGE:
                return f"{outcome.problem} The next try would come too late."
            log.debug("the phone %s: %s", shown(device.name), outcome.problem)
            await _pause(line.wake, wait)
        return "it was registered again too often"

    async def _try(self, device: _SavedDevice, message: _Message) -> _Outcome:
        """Send ``message`` once. Never raises for a failure."""
        from reframe_server import webpush

        assert self._key is not None
        origin = url_origin(device.endpoint)
        if origin is None or origin not in self._config.push_origins:
            return _Outcome(_refused(origin or "its push address"))
        # Rebuilt, so that the request goes to the host that was checked, however a second
        # parser would read the address.
        parts = urlsplit(device.endpoint)
        url = origin + device.endpoint[len(f"{parts.scheme}://{parts.netloc}") :]
        try:
            async with asyncio.timeout(TRY_LIMIT):
                answer = await webpush.send(
                    url, message.text, device.p256dh, device.auth, self._key
                )
        except TimeoutError:
            return _Outcome(f"{origin} gave no answer within {TRY_LIMIT:g} seconds.", retry=True)
        except webpush.Unreachable as exc:
            return _Outcome(f"{origin} cannot be reached ({exc}).", retry=True)
        except Exception as exc:  # its text may quote the address
            return _Outcome(f"The message could not be made ({type(exc).__name__}).")
        if 200 <= answer.status < 300:
            return _Outcome()
        redirect = " Redirects are not followed." if 300 <= answer.status < 400 else ""
        return _Outcome(
            f"{origin} answered with status {answer.status}.{redirect}",
            retry=answer.status in (408, 429) or answer.status >= 500,
            retry_after=_wait_seconds(answer.retry_after),
            gone=answer.status in (404, 410),
        )

    async def _record(self, device: _SavedDevice, outcome: _Outcome) -> bool:
        """Keep ``outcome`` as the last result, or remove a phone that is gone. ``False``: the
        phone was removed or registered again since the try began, so it says nothing about it."""
        current = self._devices.get(device.id)
        if current is None or not current.same_address(device):
            return False
        if outcome.gone:
            self._drop(device.id)
            log.info("the phone %s is removed: %s", shown(device.name), outcome.problem)
        else:
            result = PushResult(
                at=datetime.now(UTC), ok=outcome.problem is None, problem=outcome.problem
            )
            self._devices[device.id] = current.model_copy(update={"last_result": result})
            self._changed = True
        await self._save()
        return True


def _refused(origin: str) -> str:
    return (
        f"{origin} is not a push service that this server may use. The administrator can add it "
        "to REFRAME_PUSH_HOSTS."
    )
