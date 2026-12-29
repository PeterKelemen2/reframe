"""Password login: the scrypt hash in ``<config dir>/auth.json``, the sessions and the login
rate limit. ``<data dir>/sessions.json`` keeps the sessions across a restart, each as the hash
of its token and bound to the password it was made with."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import ipaddress
import logging
import math
import secrets
import time
import unicodedata
from collections import OrderedDict, deque
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, StrictInt, ValidationError
from starlette.requests import HTTPConnection

from reframe import paths
from reframe.models.base import DocumentModel
from reframe.settings import DocumentRead, JsonDocumentFile
from reframe_server.errors import ProblemError

__all__ = [
    "AUTH_FILE",
    "MAX_PASSWORD",
    "SESSIONS_FILE",
    "SESSION_TTL",
    "LoginService",
    "PasswordHash",
    "auth_path",
    "get_login",
    "load_password",
    "password_id",
    "password_problem",
    "save_password",
    "sessions_path",
]

log = logging.getLogger(__name__)

AUTH_FILE = "auth.json"
SESSIONS_FILE = "sessions.json"
_SESSIONS_SCHEMA = 1
SCRYPT_N = 2**17
"""scrypt cost of a new hash: OWASP's minimum (128 MiB, about 0.3 s). Tests lower it."""
SCRYPT_R = 8
SCRYPT_P = 1
_MAX_MEMORY = 2**28
"""``maxmem`` of ``hashlib.scrypt``: OpenSSL's default (32 MiB) refuses the cost above."""
MIN_PASSWORD = 8
MAX_PASSWORD = 1024
SESSION_TTL = 30 * 24 * 3600
"""Seconds a session lasts after its login."""
MAX_SESSIONS = 1000
LOGIN_ATTEMPTS = 5
"""Wrong passwords a client may send per :data:`LOGIN_WINDOW`."""
LOGIN_WINDOW = 60.0
MAX_CLIENTS = 4096

_clock = time.monotonic
"""The rate limit's clock."""
_wall_clock = time.time
"""The sessions' clock: an end has to mean the same to the next process."""


def auth_path(config_dir: Path | None) -> Path:
    return (config_dir if config_dir is not None else paths.config_dir()) / AUTH_FILE


def sessions_path(data_dir: Path | None) -> Path:
    return (data_dir if data_dir is not None else paths.data_dir()) / SESSIONS_FILE


def _encode(password: str) -> bytes:
    # One password typed on two systems may arrive composed or decomposed; a lone surrogate
    # from a JSON string must not make encoding fail.
    return unicodedata.normalize("NFC", password).encode("utf-8", "surrogatepass")


class PasswordHash(BaseModel):
    """The ``password`` object of ``auth.json``."""

    algorithm: Literal["scrypt"]
    n: int
    r: int
    p: int
    salt: str
    hash: str

    def matches(self, password: str) -> bool:
        """Raises ``ValueError`` for a cost or a base64 text that is not valid."""
        expected = base64.b64decode(self.hash, validate=True)
        derived = hashlib.scrypt(
            _encode(password),
            salt=base64.b64decode(self.salt, validate=True),
            n=self.n,
            r=self.r,
            p=self.p,
            maxmem=_MAX_MEMORY,
            dklen=len(expected),
        )
        return hmac.compare_digest(derived, expected)


def password_id(record: PasswordHash) -> str:
    """Names one saved password: each save has a new salt, so also the same text set again
    gets a new id."""
    text = f"{record.salt}:{record.hash}"
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()


def load_password(path: Path) -> PasswordHash | str | None:
    """The hash in ``path``; ``None`` when no password is set; or why the file is unusable.
    Blocking."""
    read = JsonDocumentFile(path).read()
    entry = read.data.get("password") if read.data is not None else None
    if read.status == "missing" or (read.status == "ok" and entry is None):
        return None
    try:
        return PasswordHash.model_validate(entry)
    except ValidationError:
        return f"{path} cannot be used: {read.detail or 'the password entry is damaged'}"


def password_problem(password: str) -> str | None:
    """Why ``password`` cannot be the new password, or ``None``."""
    if len(password) < MIN_PASSWORD:
        return f"The password must have at least {MIN_PASSWORD} characters."
    return None


def save_password(path: Path, password: str) -> str | None:
    """Write the hash of ``password`` to ``path`` atomically (mode 0600 on POSIX: ``mkstemp``),
    keeping the file's other fields. Returns ``None``, or why it was not written. Blocking."""
    return _write_password(path, password)[1]


def _write_password(path: Path, password: str) -> tuple[PasswordHash, str | None]:
    file = JsonDocumentFile(path)
    read = file.read()
    data = read.data if read.status == "ok" and read.data is not None else {}
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        _encode(password), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, maxmem=_MAX_MEMORY
    )
    data.setdefault("schema_version", 1)
    record = PasswordHash(
        algorithm="scrypt",
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        salt=base64.b64encode(salt).decode("ascii"),
        hash=base64.b64encode(digest).decode("ascii"),
    )
    data["password"] = record.model_dump()
    return record, file.write(data)


class _SavedSession(DocumentModel):
    """One entry of ``sessions.json``."""

    token_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    ends_at: StrictInt
    """Seconds since the epoch."""
    password: str
    """The :func:`password_id` of the password it was made with."""


class Sessions:
    """Session tokens, oldest first. Only their SHA-256 is kept. With a ``path``,
    :meth:`restore` and :meth:`save` keep them there for the next run."""

    def __init__(self, path: Path | None = None) -> None:
        self._file = JsonDocumentFile(path) if path is not None else None
        self._entries: OrderedDict[str, _SavedSession] = OrderedDict()
        self._extra: dict[str, Any] = {}
        self._writing = asyncio.Lock()

    @staticmethod
    def _key(token: str) -> str:
        return hashlib.sha256(token.encode("utf-8", "surrogatepass")).hexdigest()

    def restore(self, password: str) -> None:
        """Load the file's sessions of the password id ``password`` that have not ended.
        Never raises for a missing or bad file. Blocking."""
        if self._file is None:
            return
        path = self._file.path
        try:
            read = self._file.read()
        except ValueError:  # json refuses an integer of thousands of digits
            read = DocumentRead("corrupt", detail="a number is too long")
        if read.status == "missing":
            log.info("there is no %s yet: everyone has to log in", path)
            return
        if read.data is None:
            log.warning("%s cannot be used, so everyone has to log in: %s", path, read.detail)
            return
        version = read.data.get("schema_version")
        entries = read.data.get("sessions")
        # ``type``: ``True`` and ``1.0`` are equal to 1.
        if type(version) is not int or version != _SESSIONS_SCHEMA or not isinstance(entries, list):
            newer = type(version) is int and version > _SESSIONS_SCHEMA
            reason = "a newer version of Reframe wrote it" if newer else "it is damaged"
            log.warning("%s cannot be used, so everyone has to log in: %s", path, reason)
            return
        now = _wall_clock()
        kept: dict[str, _SavedSession] = {}
        damaged = 0
        for entry in entries:
            try:
                session = _SavedSession.model_validate(entry)
            except ValidationError:  # not logged: the error quotes the entry
                damaged += 1
                continue
            # An end past the lifetime is an edited file, or a clock that was set back.
            if session.password != password or not now < session.ends_at <= now + SESSION_TTL:
                continue
            twin = kept.get(session.token_sha256)
            if twin is None or session.ends_at < twin.ends_at:
                kept[session.token_sha256] = session
        newest = sorted(kept.values(), key=lambda session: session.ends_at)[-MAX_SESSIONS:]
        self._entries = OrderedDict((session.token_sha256, session) for session in newest)
        self._extra = {
            key: value
            for key, value in read.data.items()
            if key not in ("schema_version", "sessions")
        }
        if damaged:
            log.warning("%s: ignored %d damaged entries", path, damaged)
        log.info("%s: logins still valid: %d", path, len(newest))

    async def save(self, lost: str) -> None:
        """Write the sessions, off the event loop and after any earlier write. A failure is
        logged with ``lost``: what a restart then gets wrong."""
        if self._file is not None:
            # A cancelled caller must not free the lock while the thread still writes: a
            # later write could then be overtaken by this older one.
            await asyncio.shield(self._write(self._file, lost))

    async def _write(self, file: JsonDocumentFile, lost: str) -> None:
        async with self._writing:
            # Taken under the lock: each write holds every change made before it.
            now = _wall_clock()
            data = {
                **self._extra,
                "schema_version": _SESSIONS_SCHEMA,
                "sessions": [s.model_dump() for s in self._entries.values() if s.ends_at > now],
            }
            error = await asyncio.to_thread(file.write, data)
        if error is not None:
            log.error("%s was not written: %s. %s", file.path, error, lost)

    def create(self, password: str) -> str:
        """A new token for the password id ``password``; the oldest session ends when there
        are too many (they also expire oldest first)."""
        while len(self._entries) >= MAX_SESSIONS:
            self._entries.popitem(last=False)
        token = secrets.token_urlsafe(32)
        key = self._key(token)
        ends_at = int(_wall_clock()) + SESSION_TTL
        self._entries[key] = _SavedSession(token_sha256=key, ends_at=ends_at, password=password)
        return token

    def valid(self, token: str | None) -> bool:
        if not token:
            return False
        session = self._entries.get(self._key(token))
        return session is not None and session.ends_at > _wall_clock()

    def password(self, token: str | None) -> str | None:
        """The password id that the session ``token`` was made with; ``None``: no such session."""
        session = self._entries.get(self._key(token)) if token else None
        return None if session is None else session.password

    def end(self, token: str | None) -> bool:
        """``True`` when there was such a session."""
        if not token:
            return False
        return self._entries.pop(self._key(token), None) is not None

    def end_all(self) -> None:
        self._entries.clear()


def _client_key(host: str | None) -> str:
    """The rate-limit bucket of a client address: one per IPv4 address, one per IPv6 /64
    (a client can pick any address of its /64)."""
    try:
        address = ipaddress.ip_address(host or "")
    except ValueError:
        return host or ""
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped is not None:
            return str(address.ipv4_mapped)
        return str(ipaddress.ip_network(f"{address}/64", strict=False))
    return str(address)


class _Limiter:
    """Wrong passwords per client within :data:`LOGIN_WINDOW`."""

    def __init__(self) -> None:
        self._failures: OrderedDict[str, deque[float]] = OrderedDict()

    def retry_after(self, client: str) -> int | None:
        failures = self._failures.get(client)
        if failures is None or len(failures) < LOGIN_ATTEMPTS:
            return None
        wait = failures[0] + LOGIN_WINDOW - _clock()
        return math.ceil(wait) if wait > 0 else None

    def failed(self, client: str) -> None:
        failures = self._failures.setdefault(client, deque(maxlen=LOGIN_ATTEMPTS))
        failures.append(_clock())
        self._failures.move_to_end(client)
        while len(self._failures) > MAX_CLIENTS:
            self._failures.popitem(last=False)

    def succeeded(self, client: str) -> None:
        self._failures.pop(client, None)


def _no_password(detail: str) -> ProblemError:
    return ProblemError(503, "auth.no_password", "No password is set", detail)


class LoginService:
    """The password, the sessions and the rate limit of one app. Password checks run in a
    worker thread, one at a time, so parallel guesses cannot pass the limit together.
    ``sessions_file`` ``None``: a restart ends every session."""

    def __init__(self, path: Path, sessions_file: Path | None = None) -> None:
        self.path = path
        self.sessions = Sessions(sessions_file)
        self.password_changed: Callable[[], Awaitable[None]] | None = None
        """Awaited once :meth:`change_password` has saved another password."""
        self._limiter = _Limiter()
        self._lock = asyncio.Lock()

    async def _matches(self, password: str, client: str | None) -> str | None:
        """The id of the saved password when ``password`` is it. Call with the lock held.
        Raises a 429 or 503 :class:`ProblemError`."""
        key = _client_key(client)
        wait = self._limiter.retry_after(key)
        if wait is not None:
            raise ProblemError(
                429,
                "auth.rate_limited",
                "Too many wrong passwords",
                f"Try again in {wait} seconds.",
                headers={"Retry-After": str(wait)},
            )
        record = await asyncio.to_thread(load_password, self.path)
        if not isinstance(record, PasswordHash):
            raise _no_password(record or "Set one with: reframe-server --set-password")
        try:
            matches = await asyncio.to_thread(record.matches, password)
        except ValueError as exc:
            log.error("%s cannot be used: %s", self.path, exc)
            raise _no_password(f"{self.path} cannot be used: the hash is damaged") from None
        if matches:
            self._limiter.succeeded(key)
        else:
            self._limiter.failed(key)
        return password_id(record) if matches else None

    async def login(self, password: str, client: str | None) -> str:
        """A new session token for the right password. Raises a 401, 429 or 503
        :class:`ProblemError`."""
        async with self._lock:
            current = await self._matches(password, client)
            if current is None:
                raise ProblemError(401, "auth.invalid", "The password is wrong")
            token = self.sessions.create(current)
        await self.sessions.save("The new login ends at a restart.")
        return token

    async def logout(self, token: str | None) -> None:
        # Only a known session is written: this route takes callers without credentials.
        if self.sessions.end(token):
            await self.sessions.save("The ended login works again after a restart.")

    async def change_password(
        self, current: str, new: str, client: str | None, *, new_session: bool
    ) -> str | None:
        """Replace the password and end every session. Returns a new session token when
        ``new_session``. Raises a 403 (``current`` is wrong), 422, 429, 500 or 503
        :class:`ProblemError`."""
        weak = password_problem(new)
        if weak is not None:
            raise ProblemError(422, "auth.weak_password", weak)
        async with self._lock:
            if not await self._matches(current, client):
                raise ProblemError(403, "auth.wrong_password", "The current password is wrong")
            record, error = await asyncio.to_thread(_write_password, self.path, new)
            if error is not None:
                log.error("the password was not saved to %s: %s", self.path, error)
                raise ProblemError(500, "auth.not_saved", "The password was not saved")
            self.sessions.end_all()
            token = self.sessions.create(password_id(record)) if new_session else None
        await self.sessions.save("The new login ends at a restart; older ones stay ended.")
        if self.password_changed is not None:
            await self.password_changed()
        return token


def get_login(conn: HTTPConnection) -> LoginService:
    service: LoginService = conn.app.state.login
    return service
