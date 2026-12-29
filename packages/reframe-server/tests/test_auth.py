"""Password mode: login, the session cookie, logout, the rate limit, ``PUT /api/auth/password``,
``reframe-server --set-password``, ``auth.json``, which the settings never touch, and the sessions
that ``sessions.json`` keeps across a restart."""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import logging
import os
import stat
import sys
import threading
from collections.abc import AsyncIterator, Callable, Iterable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import Depends, FastAPI, WebSocket

from reframe.settings import JsonDocumentFile
from reframe_server import login, security
from reframe_server.__main__ import main
from reframe_server.api import api_router
from reframe_server.config import ServerConfig
from reframe_testing.server import Api, ApiFactory, receive_json

pytestmark = pytest.mark.anyio

PASSWORD = "correct horse battery"
NEW_PASSWORD = "staple tray lamp"
LOGIN = "/api/auth/login"


def _mount_probe_routes(app: FastAPI) -> None:
    router = api_router("probe")

    @router.get("/private", dependencies=[Depends(security.require_auth)])
    async def private() -> dict[str, bool]:
        return {"ok": True}

    @router.websocket("/ws")
    async def ws(websocket: WebSocket) -> None:
        await websocket.accept()
        message = await websocket.receive_json()
        config: ServerConfig = websocket.app.state.config
        allowed = security.ws_authenticated(config, websocket, message.get("token"))
        await websocket.send_json({"authenticated": allowed})
        await websocket.close()

    app.include_router(router, prefix="/api/t")


@pytest.fixture
def cheap_hash(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(login, "SCRYPT_N", 2**10)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """The rate limit's monotonic clock; move it by changing ``[0]``."""
    now = [1000.0]
    monkeypatch.setattr(login, "_clock", lambda: now[0])
    return now


@pytest.fixture
def wall(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """The sessions' wall clock; move it by changing ``[0]``."""
    now = [1_800_000_000.0]
    monkeypatch.setattr(login, "_wall_clock", lambda: now[0])
    return now


@pytest.fixture
def auth_file(tmp_path: Path) -> Path:
    return tmp_path / "config" / login.AUTH_FILE


@pytest.fixture
async def password_api(
    make_api: ApiFactory, cheap_hash: None, auth_file: Path
) -> AsyncIterator[Api]:
    assert login.save_password(auth_file, PASSWORD) is None
    async with make_api(auth="password") as api:
        _mount_probe_routes(api.app)
        yield api


@asynccontextmanager
async def _browser(
    api: Api, address: str = "127.0.0.1", base_url: str = "http://127.0.0.1"
) -> AsyncIterator[httpx.AsyncClient]:
    """A client of its own address that keeps its cookies, as a browser does."""
    transport = httpx.ASGITransport(app=api.app, client=(address, 50000))
    async with httpx.AsyncClient(transport=transport, base_url=base_url) as client:
        yield client


async def _login(client: httpx.AsyncClient, password: str = PASSWORD) -> httpx.Response:
    return await client.post(LOGIN, json={"password": password})


async def test_login_sets_a_strict_http_only_session_cookie(password_api: Api) -> None:
    async with _browser(password_api) as browser:
        refused = await browser.get("/api/t/private")
        assert (refused.status_code, refused.json()["code"]) == (401, "auth.required")
        response = await _login(browser)
        assert response.json() == {"mode": "password", "authenticated": True}
        cookie = response.headers["set-cookie"].lower()
        assert cookie.startswith(f"{security.SESSION_COOKIE}=")
        for attribute in ("httponly", "samesite=strict", "path=/api"):
            assert attribute in cookie
        assert "secure" not in cookie
        assert (await browser.get("/api/t/private")).json() == {"ok": True}
        assert (await browser.get("/api/auth/status")).json()["authenticated"] is True


async def test_the_session_cookie_is_secure_over_https(password_api: Api) -> None:
    async with _browser(password_api, base_url="https://127.0.0.1") as browser:
        response = await _login(browser)
    assert "secure" in response.headers["set-cookie"].lower()


async def test_a_wrong_password_gets_no_session(password_api: Api) -> None:
    response = await _login(password_api.anonymous, "wrong password")
    assert (response.status_code, response.json()["code"]) == (401, "auth.invalid")
    assert "set-cookie" not in response.headers


async def test_a_made_up_session_cookie_is_refused(password_api: Api) -> None:
    async with _browser(password_api) as browser:
        browser.cookies.set(security.SESSION_COOKIE, "made-up")
        response = await browser.get("/api/t/private")
    assert (response.status_code, response.json()["code"]) == (401, "auth.invalid")


async def test_logout_ends_the_session_on_the_server(password_api: Api) -> None:
    async with _browser(password_api) as browser:
        session = (await _login(browser)).cookies[security.SESSION_COOKIE]
        response = await browser.post("/api/auth/logout")
        assert response.json() == {"mode": "password", "authenticated": False}
        assert 'reframe_session=""' in response.headers["set-cookie"]
    async with _browser(password_api) as replay:
        replay.cookies.set(security.SESSION_COOKIE, session)
        assert (await replay.get("/api/t/private")).status_code == 401


async def test_logout_without_a_session_is_harmless(password_api: Api) -> None:
    response = await password_api.anonymous.post("/api/auth/logout")
    assert response.json() == {"mode": "password", "authenticated": False}


async def test_the_oldest_session_ends_when_there_are_too_many(
    password_api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(login, "MAX_SESSIONS", 2)
    async with (
        _browser(password_api) as first,
        _browser(password_api) as second,
        _browser(password_api) as third,
    ):
        browsers = (first, second, third)
        for browser in browsers:
            await _login(browser)
        statuses = [(await browser.get("/api/t/private")).status_code for browser in browsers]
    assert statuses == [401, 200, 200]


async def test_a_session_ends_after_its_lifetime(password_api: Api, wall: list[float]) -> None:
    async with _browser(password_api) as browser:
        await _login(browser)
        wall[0] += login.SESSION_TTL - 1
        assert (await browser.get("/api/t/private")).status_code == 200
        wall[0] += 1
        assert (await browser.get("/api/t/private")).status_code == 401


async def test_login_needs_password_mode(api: Api) -> None:
    response = await _login(api.anonymous)
    assert (response.status_code, response.json()["code"]) == (409, "auth.not_password_mode")


@pytest.mark.parametrize(
    ("first", "second", "shared"),
    [
        ("10.0.0.1", "10.0.0.2", False),
        ("2001:db8::1", "2001:db8::2", True),
        ("::ffff:10.0.0.1", "::ffff:10.0.0.2", False),
        ("unix-socket", "unix-socket", True),
    ],
)
async def test_wrong_passwords_are_rate_limited_per_client(
    password_api: Api, clock: list[float], first: str, second: str, shared: bool
) -> None:
    """A client may pick any address of its IPv6 /64, but IPv4 clients behind a dual-stack
    socket are still told apart."""
    async with _browser(password_api, first) as guesser, _browser(password_api, second) as other:
        for _ in range(login.LOGIN_ATTEMPTS):
            assert (await _login(guesser, "wrong password")).status_code == 401
        limited = await _login(guesser)
        assert (limited.status_code, limited.json()["code"]) == (429, "auth.rate_limited")
        assert limited.headers["retry-after"] == "60"
        assert (await _login(other)).status_code == (429 if shared else 200)
        clock[0] += login.LOGIN_WINDOW
        assert (await _login(guesser)).status_code == 200


async def test_a_right_password_clears_the_failures(password_api: Api) -> None:
    async with _browser(password_api) as browser:
        for _ in range(2):
            for _ in range(login.LOGIN_ATTEMPTS - 1):
                await _login(browser, "wrong password")
            assert (await _login(browser)).status_code == 200


async def test_the_rate_limit_forgets_the_least_recent_client_first(
    password_api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Guesses from ever new addresses cannot grow the server's memory without bound."""
    monkeypatch.setattr(login, "MAX_CLIENTS", 2)
    async with (
        _browser(password_api, "10.0.0.1") as first,
        _browser(password_api, "10.0.0.2") as second,
        _browser(password_api, "10.0.0.3") as third,
    ):
        for _ in range(login.LOGIN_ATTEMPTS):
            await _login(first, "wrong password")
        assert (await _login(first)).status_code == 429
        await _login(second, "wrong password")
        await _login(third, "wrong password")
        assert (await _login(first)).status_code == 200


async def test_a_wrong_current_password_counts_toward_the_rate_limit(password_api: Api) -> None:
    """Else a stolen session or token could guess the password without a limit."""
    for _ in range(login.LOGIN_ATTEMPTS):
        response = await password_api.client.put(
            "/api/auth/password", json={"current": "wrong password", "new": NEW_PASSWORD}
        )
        assert response.status_code == 403
    assert (await _login(password_api.anonymous)).status_code == 429


async def test_a_login_body_without_credentials_is_limited(password_api: Api) -> None:
    """A caller without credentials cannot make the server read a large body."""
    padding = "x" * security.ANONYMOUS_BODY_LIMIT
    response = await password_api.anonymous.post(
        LOGIN, json={"password": PASSWORD, "padding": padding}
    )
    assert response.status_code == 413
    assert (await _login(password_api.anonymous)).status_code == 200


async def test_parallel_guesses_cannot_pass_the_limit(password_api: Api) -> None:
    async with _browser(password_api) as browser:
        answers = await asyncio.gather(*(_login(browser, "wrong") for _ in range(12)))
    statuses = sorted(answer.status_code for answer in answers)
    assert statuses == [401] * login.LOGIN_ATTEMPTS + [429] * (12 - login.LOGIN_ATTEMPTS)


@pytest.mark.parametrize(
    ("content", "warned", "detail"),
    [
        (None, True, "--set-password"),
        ('{"schema_version": 1}', True, "--set-password"),
        ("not json", True, "not valid JSON"),
        (
            '{"password": {"algorithm": "scrypt", "n": 3, "r": 8, "p": 1, "salt": "AAAA",'
            ' "hash": "AAAA"}}',
            False,
            "the hash is damaged",
        ),
    ],
)
async def test_without_a_usable_password_login_is_unavailable(
    make_api: ApiFactory,
    auth_file: Path,
    caplog: pytest.LogCaptureFixture,
    content: str | None,
    warned: bool,
    detail: str,
) -> None:
    if content is not None:
        await asyncio.to_thread(auth_file.parent.mkdir, parents=True, exist_ok=True)
        await asyncio.to_thread(auth_file.write_text, content, encoding="utf-8")
    with caplog.at_level(logging.WARNING, logger="reframe_server.security"):
        async with make_api(auth="password") as api:
            response = await _login(api.anonymous)
    assert (response.status_code, response.json()["code"]) == (503, "auth.no_password")
    assert detail in response.json()["detail"]
    assert ("password login is not possible" in caplog.text) is warned


async def test_changing_the_password(password_api: Api, auth_file: Path) -> None:
    document = json.loads(await asyncio.to_thread(auth_file.read_bytes))
    document["from_a_newer_version"] = 1
    await asyncio.to_thread(auth_file.write_text, json.dumps(document), encoding="utf-8")
    async with _browser(password_api) as browser, _browser(password_api) as elsewhere:
        await _login(browser)
        await _login(elsewhere)
        response = await browser.put(
            "/api/auth/password", json={"current": PASSWORD, "new": NEW_PASSWORD}
        )
        assert response.json() == {"mode": "password", "authenticated": True}
        assert (await browser.get("/api/t/private")).status_code == 200
        assert (await elsewhere.get("/api/t/private")).status_code == 401
        assert (await _login(elsewhere, PASSWORD)).status_code == 401
        assert (await _login(elsewhere, NEW_PASSWORD)).status_code == 200
    assert json.loads(await asyncio.to_thread(auth_file.read_bytes))["from_a_newer_version"] == 1
    assert await asyncio.to_thread(lambda: sorted(p.name for p in auth_file.parent.iterdir())) == [
        login.AUTH_FILE,
        "settings.json",
    ]
    if sys.platform != "win32":
        assert stat.S_IMODE((await asyncio.to_thread(auth_file.stat)).st_mode) == 0o600


@pytest.mark.parametrize(
    ("client", "body", "status", "code"),
    [
        ("token", {"current": "wrong password", "new": NEW_PASSWORD}, 403, "auth.wrong_password"),
        ("token", {"current": PASSWORD, "new": "short"}, 422, "auth.weak_password"),
        ("anonymous", {"current": PASSWORD, "new": NEW_PASSWORD}, 401, "auth.required"),
    ],
)
async def test_a_refused_password_change_changes_nothing(
    password_api: Api, auth_file: Path, client: str, body: dict[str, str], status: int, code: str
) -> None:
    before = await asyncio.to_thread(auth_file.read_bytes)
    caller = password_api.client if client == "token" else password_api.anonymous
    response = await caller.put("/api/auth/password", json=body)
    assert (response.status_code, response.json()["code"]) == (status, code)
    assert await asyncio.to_thread(auth_file.read_bytes) == before


@pytest.mark.skipif(sys.platform == "win32" or os.geteuid() == 0, reason="POSIX permissions")
async def test_a_password_that_cannot_be_saved(password_api: Api, auth_file: Path) -> None:
    await asyncio.to_thread(auth_file.parent.chmod, 0o500)
    try:
        response = await password_api.client.put(
            "/api/auth/password", json={"current": PASSWORD, "new": NEW_PASSWORD}
        )
    finally:
        await asyncio.to_thread(auth_file.parent.chmod, 0o700)
    assert (response.status_code, response.json()["code"]) == (500, "auth.not_saved")
    assert (await _login(password_api.anonymous)).status_code == 200


async def test_a_password_matches_in_either_unicode_form(password_api: Api) -> None:
    decomposed, composed = "jalapeño pepper", "jalapeño pepper"
    response = await password_api.client.put(
        "/api/auth/password", json={"current": PASSWORD, "new": decomposed}
    )
    assert response.status_code == 200
    assert "set-cookie" not in response.headers, "a token caller gets no session"
    assert (await _login(password_api.anonymous, composed)).status_code == 200


@pytest.mark.parametrize(("cookie", "authenticated"), [(True, True), (False, False)])
async def test_the_websocket_accepts_the_session_cookie(
    password_api: Api, cookie: bool, authenticated: bool
) -> None:
    session = (await _login(password_api.anonymous)).cookies[security.SESSION_COOKIE]
    headers = {"Cookie": f"{security.SESSION_COOKIE}={session}"} if cookie else {}
    async with (
        password_api.live() as server,
        server.connect("/api/t/ws", additional_headers=headers) as connection,
    ):
        await connection.send('{"token": null}')
        assert await receive_json(connection) == {"authenticated": authenticated}


async def test_token_mode_does_not_accept_a_session_cookie(
    make_api: ApiFactory, cheap_hash: None, auth_file: Path
) -> None:
    """``PUT /api/auth/password`` hands out a session when the caller sends a cookie, also in
    token mode; there only the token opens the API."""
    assert login.save_password(auth_file, PASSWORD) is None
    async with make_api(auth="token") as api:
        _mount_probe_routes(api.app)
        async with _browser(api) as browser:
            browser.cookies.set(security.SESSION_COOKIE, "any")
            response = await browser.put(
                "/api/auth/password",
                json={"current": PASSWORD, "new": NEW_PASSWORD},
                headers={"Authorization": f"Bearer {api.token}"},
            )
            assert security.SESSION_COOKIE in response.cookies
            refused = await browser.get("/api/t/private")
    assert (refused.status_code, refused.json()["code"]) == (401, "auth.required")


def _secrets(api: Api, auth_file: Path) -> list[str]:
    entry = json.loads(auth_file.read_text(encoding="utf-8"))["password"]
    return [api.token, PASSWORD, entry["hash"], entry["salt"]]


PATCH: list[dict[str, Any]] = [
    {"op": "add", "path": "/password", "value": NEW_PASSWORD},
    {"op": "add", "path": "/auth", "value": {"password": NEW_PASSWORD, "mode": "none"}},
]
"""A settings patch that tries to set a password."""


async def test_get_settings_holds_no_secret(password_api: Api, auth_file: Path) -> None:
    response = await password_api.client.get("/api/settings")
    assert response.status_code == 200
    for secret in _secrets(password_api, auth_file):
        assert secret not in response.text


async def test_put_settings_cannot_change_the_password(password_api: Api, auth_file: Path) -> None:
    before = await asyncio.to_thread(auth_file.read_bytes)
    await password_api.client.put("/api/settings", json=PATCH)
    assert await asyncio.to_thread(auth_file.read_bytes) == before
    assert (await _login(password_api.anonymous, NEW_PASSWORD)).status_code == 401
    assert (await _login(password_api.anonymous, PASSWORD)).status_code == 200
    response = await password_api.client.get("/api/settings")
    for secret in _secrets(password_api, auth_file):
        assert secret not in response.text


async def test_set_password_from_a_pipe(
    make_api: ApiFactory, auth_file: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The whole path with the real scrypt cost: the option, the file and a login."""
    monkeypatch.setattr(sys, "stdin", io.StringIO(f"{PASSWORD}\n"))
    assert main(["--set-password"]) == 0
    if sys.platform != "win32":
        assert stat.S_IMODE((await asyncio.to_thread(auth_file.stat)).st_mode) == 0o600
    async with make_api(auth="password") as api:
        assert (await _login(api.anonymous)).status_code == 200


class _Terminal(io.StringIO):
    def isatty(self) -> bool:
        return True


@pytest.mark.parametrize(
    ("answers", "code"),
    [
        ([PASSWORD, PASSWORD], 0),
        ([PASSWORD, NEW_PASSWORD], 1),
        (["short", "short"], 1),
        (KeyboardInterrupt, 130),
        (EOFError, 1),
    ],
)
def test_set_password_on_a_terminal(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    cheap_hash: None,
    answers: list[str] | type[BaseException],
    code: int,
) -> None:
    def ask(prompt: str) -> str:
        if isinstance(answers, list):
            return answers.pop(0)
        raise answers

    monkeypatch.setattr(sys, "stdin", _Terminal())
    monkeypatch.setattr("getpass.getpass", ask)
    config = ServerConfig(auth="password", config_dir=tmp_path)
    assert security.set_password_interactive(config) == code
    assert (tmp_path / login.AUTH_FILE).exists() is (code == 0)


def test_set_password_that_cannot_be_saved(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    cheap_hash: None,
    capsys: pytest.CaptureFixture[str],
) -> None:
    not_a_folder = tmp_path / "file"
    not_a_folder.write_text("x", encoding="utf-8")
    monkeypatch.setattr(sys, "stdin", io.StringIO(f"{PASSWORD}\n"))
    config = ServerConfig(auth="password", config_dir=not_a_folder)
    assert security.set_password_interactive(config) == 1
    assert "was not saved" in capsys.readouterr().err


Restart = Callable[[], AbstractAsyncContextManager[Api]]


@pytest.fixture
def start(make_api: ApiFactory, cheap_hash: None, auth_file: Path) -> Restart:
    """``async with start() as api``: a new password server on the same folders."""
    assert login.save_password(auth_file, PASSWORD) is None

    @asynccontextmanager
    async def run() -> AsyncIterator[Api]:
        async with make_api(auth="password") as api:
            _mount_probe_routes(api.app)
            yield api

    return run


@pytest.fixture
def sessions_file(tmp_path: Path) -> Path:
    return tmp_path / "data" / login.SESSIONS_FILE


async def _new_session(api: Api, password: str = PASSWORD) -> str:
    async with _browser(api) as browser:
        return (await _login(browser, password)).cookies[security.SESSION_COOKIE]


async def _statuses(api: Api, *sessions: str) -> list[int]:
    """The answer to each session cookie at a route that needs a login."""
    async with _browser(api) as browser:
        return [
            (
                await browser.get(
                    "/api/t/private", headers={"Cookie": f"{security.SESSION_COOKIE}={session}"}
                )
            ).status_code
            for session in sessions
        ]


async def _logout(api: Api, session: str) -> None:
    async with _browser(api) as browser:
        browser.cookies.set(security.SESSION_COOKIE, session)
        assert (await browser.post("/api/auth/logout")).status_code == 200


def _sha(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _text(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _put(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


def _saved(sessions_file: Path) -> list[str]:
    """The token hashes of the file, in its order."""
    document = json.loads(sessions_file.read_text(encoding="utf-8"))
    return [entry["token_sha256"] for entry in document["sessions"]]


def _set_password(monkeypatch: pytest.MonkeyPatch, password: str) -> None:
    """``reframe-server --set-password``, as beside a running server."""
    monkeypatch.setattr(sys, "stdin", io.StringIO(f"{password}\n"))
    assert main(["--set-password"]) == 0


def _entry(auth_file: Path, token: str, ends_at: object, **changes: object) -> dict[str, object]:
    record = login.load_password(auth_file)
    assert isinstance(record, login.PasswordHash)
    entry = {"token_sha256": _sha(token), "ends_at": ends_at, "password": login.password_id(record)}
    return entry | changes


def _write_sessions(sessions_file: Path, entries: Iterable[object], **top: object) -> None:
    sessions_file.parent.mkdir(parents=True, exist_ok=True)
    document = {"schema_version": 1, "sessions": list(entries)} | top
    sessions_file.write_text(json.dumps(document), encoding="utf-8")


async def test_a_session_survives_a_restart(start: Restart) -> None:
    async with start() as api:
        session = await _new_session(api)
    async with start() as api:
        assert await _statuses(api, session, "made-up") == [200, 401]
        await _logout(api, session)
    async with start() as api:
        assert await _statuses(api, session) == [401]


async def test_an_ended_session_stays_ended_after_a_restart(start: Restart) -> None:
    async with start() as api:
        ended, kept = await _new_session(api), await _new_session(api)
        await _logout(api, ended)
    async with start() as api:
        assert await _statuses(api, ended, kept) == [401, 200]


async def test_an_expired_session_is_invalid_after_a_restart_and_not_kept(
    start: Restart, sessions_file: Path, wall: list[float], caplog: pytest.LogCaptureFixture
) -> None:
    async with start() as api:
        first = await _new_session(api)
        wall[0] += login.SESSION_TTL / 2
        second = await _new_session(api)
    wall[0] += login.SESSION_TTL / 2
    caplog.set_level(logging.INFO, logger="reframe_server.login")
    async with start() as api:
        assert "logins still valid: 1" in caplog.text
        assert await _statuses(api, first, second) == [401, 200]
        third = await _new_session(api)
        assert _saved(sessions_file) == [_sha(second), _sha(third)]
        # A restart does not renew a login.
        wall[0] += login.SESSION_TTL / 2
        assert await _statuses(api, second, third) == [401, 200]
        fourth = await _new_session(api)
        assert _saved(sessions_file) == [_sha(third), _sha(fourth)]


@pytest.mark.parametrize("new_password", [NEW_PASSWORD, PASSWORD], ids=["another", "the-same"])
async def test_set_password_ends_every_session_at_the_next_start(
    start: Restart, monkeypatch: pytest.MonkeyPatch, new_password: str
) -> None:
    async with start() as api:
        session = await _new_session(api)
        _set_password(monkeypatch, new_password)
        assert await _statuses(api, session) == [200], "the running server keeps it"
    async with start() as api:
        assert await _statuses(api, session) == [401]
        assert await _statuses(api, await _new_session(api, new_password)) == [200]


async def test_only_the_older_sessions_end_after_set_password(
    start: Restart, sessions_file: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with start() as api:
        older = await _new_session(api)
        _set_password(monkeypatch, NEW_PASSWORD)
        newer = await _new_session(api, NEW_PASSWORD)
        assert await _statuses(api, older, newer) == [200, 200]
    async with start() as api:
        assert await _statuses(api, older, newer) == [401, 200]
        latest = await _new_session(api, NEW_PASSWORD)
        assert _saved(sessions_file) == [_sha(newer), _sha(latest)]


async def test_a_password_changed_in_the_app_holds_after_a_restart(
    start: Restart, sessions_file: Path
) -> None:
    async with start() as api, _browser(api) as browser:
        older = await _new_session(api)
        await _login(browser)
        await browser.put("/api/auth/password", json={"current": PASSWORD, "new": NEW_PASSWORD})
        newer = browser.cookies[security.SESSION_COOKIE]
        assert _saved(sessions_file) == [_sha(newer)]
    async with start() as api:
        assert await _statuses(api, older, newer) == [401, 200]


async def test_a_password_change_by_token_empties_the_file(
    start: Restart, sessions_file: Path
) -> None:
    async with start() as api:
        await _new_session(api)
        response = await api.client.put(
            "/api/auth/password", json={"current": PASSWORD, "new": NEW_PASSWORD}
        )
        assert response.status_code == 200
        assert _saved(sessions_file) == []


async def test_the_file_holds_hashes_and_ends(
    start: Restart, auth_file: Path, sessions_file: Path, wall: list[float]
) -> None:
    async with start() as api:
        session = await _new_session(api)
    text = _text(sessions_file)
    assert session not in text
    assert json.loads(text) == {
        "schema_version": 1,
        "sessions": [_entry(auth_file, session, int(wall[0]) + login.SESSION_TTL)],
    }
    if sys.platform != "win32":
        assert stat.S_IMODE((await asyncio.to_thread(sessions_file.stat)).st_mode) == 0o600


async def test_only_a_change_of_the_sessions_writes_the_file(
    start: Restart, sessions_file: Path
) -> None:
    async with start() as api:
        session = await _new_session(api)
        await asyncio.to_thread(sessions_file.unlink)
        assert await _statuses(api, session) == [200]
        await _login(api.anonymous, "wrong password")
        await api.anonymous.post("/api/auth/logout")
        await _logout(api, "made-up")
        assert not await asyncio.to_thread(sessions_file.exists)
    async with start():
        assert not await asyncio.to_thread(sessions_file.exists), "a start writes nothing"


@pytest.mark.parametrize("auth", ["token", "none"])
async def test_other_auth_modes_leave_the_sessions_file_alone(
    make_api: ApiFactory,
    cheap_hash: None,
    auth_file: Path,
    sessions_file: Path,
    caplog: pytest.LogCaptureFixture,
    auth: str,
) -> None:
    assert login.save_password(auth_file, PASSWORD) is None
    _put(sessions_file, b"not json")
    caplog.set_level(logging.DEBUG, logger="reframe_server")
    async with make_api(auth=auth) as api:
        # Gets a session, as a caller that sends a cookie does.
        response = await api.client.put(
            "/api/auth/password",
            json={"current": PASSWORD, "new": NEW_PASSWORD},
            headers={"Cookie": f"{security.SESSION_COOKIE}=any"},
        )
        await _logout(api, response.cookies[security.SESSION_COOKIE])
    assert _text(sessions_file) == "not json"
    assert login.SESSIONS_FILE not in caplog.text


@pytest.mark.parametrize(
    ("content", "reason"),
    [
        (None, "there is no"),
        (b"", "not valid JSON"),
        (b"\xff\xfe\x00", "not valid JSON"),
        (b"[]", "not a JSON object"),
        (b"[" * 1_000_000, "nested"),
        (b'{"schema_version": 1, "sessions": [' + b"9" * 5000 + b"]}", "too long"),
        ({"schema_version": 2}, "a newer version"),
        ({"schema_version": True}, "damaged"),
        ({"schema_version": 1.0}, "damaged"),
        ({"schema_version": "1"}, "damaged"),
        ({}, "damaged"),
        ({"schema_version": 1, "sessions": "as-an-object"}, "damaged"),
    ],
)
async def test_a_bad_sessions_file_only_asks_to_log_in_again(
    start: Restart,
    auth_file: Path,
    sessions_file: Path,
    caplog: pytest.LogCaptureFixture,
    content: bytes | dict[str, object] | None,
    reason: str,
) -> None:
    if isinstance(content, dict):
        # With an entry that a good header would let in.
        entry = _entry(auth_file, "chosen", 2**31 - 1)
        document = {"sessions": [entry]} | content
        if document["sessions"] == "as-an-object":
            document["sessions"] = {"0": entry}
        _put(sessions_file, json.dumps(document).encode())
    elif content is not None:
        _put(sessions_file, content)
    caplog.set_level(logging.INFO, logger="reframe_server.login")
    async with start() as api:
        lines = [r.getMessage() for r in caplog.records if r.name == "reframe_server.login"]
        assert len(lines) == 1
        assert reason in lines[0]
        assert await _statuses(api, "chosen") == [401]
        session = await _new_session(api)
    async with start() as api:
        assert await _statuses(api, session) == [200]


async def test_a_folder_in_place_of_the_sessions_file(
    start: Restart, sessions_file: Path, caplog: pytest.LogCaptureFixture
) -> None:
    await asyncio.to_thread(sessions_file.mkdir, parents=True)
    async with start() as api:
        assert await _statuses(api, await _new_session(api)) == [200]
    assert "cannot be used" in caplog.text
    assert "was not written" in caplog.text
    assert "ends at a restart" in caplog.text


async def test_a_damaged_entry_costs_only_its_own_login(
    start: Restart, auth_file: Path, sessions_file: Path, wall: list[float]
) -> None:
    end = int(wall[0]) + 100
    longest = int(wall[0]) + login.SESSION_TTL
    good = {"good": end, "longest": longest}
    bad: dict[str, object] = {
        "a-text": str(end),
        "a-float": float(end),
        "a-bool": True,
        "nan": float("nan"),
        "infinite": float("inf"),
        "negative": -1,
        "over": int(wall[0]),
        "too-far": longest + 1,
        "huge": 10**400,
        "none": None,
    }
    entries: list[object] = [_entry(auth_file, name, value) for name, value in bad.items()]
    entries += [
        _entry(auth_file, "other-password", end, password="0" * 64),
        _entry(auth_file, "no-password", end, password=None),
        _entry(auth_file, "no-hash", end, token_sha256=None),
        {"token_sha256": _sha("half"), "ends_at": end},
        5,
        None,
        [],
        "text",
    ]
    # Last: a bad entry must not end the reading.
    entries += [_entry(auth_file, name, value) for name, value in good.items()]
    _write_sessions(sessions_file, entries)
    names = [*good, *bad, "other-password", "no-password", "half"]
    async with start() as api:
        statuses = dict(zip(names, await _statuses(api, *names), strict=True))
        assert [name for name, status in statuses.items() if status == 200] == list(good)


@pytest.mark.parametrize("earlier_first", [True, False])
async def test_a_duplicated_session_ends_at_its_earlier_end(
    start: Restart, auth_file: Path, sessions_file: Path, wall: list[float], earlier_first: bool
) -> None:
    ends = [int(wall[0]) + 100, int(wall[0]) + 200]
    if not earlier_first:
        ends.reverse()
    _write_sessions(sessions_file, [_entry(auth_file, "twice", end) for end in ends])
    async with start() as api:
        assert await _statuses(api, "twice") == [200]
        wall[0] += 100
        assert await _statuses(api, "twice") == [401]


async def test_only_the_newest_sessions_of_the_limit_are_loaded(
    start: Restart, auth_file: Path, sessions_file: Path, wall: list[float]
) -> None:
    count = login.MAX_SESSIONS + 1
    # Newest first: the file's order must not decide.
    _write_sessions(
        sessions_file,
        [_entry(auth_file, f"t{age}", int(wall[0]) + age) for age in range(count, 0, -1)],
    )
    async with start() as api:
        assert await _statuses(api, "t1", "t2", f"t{count}") == [401, 200, 200]
        await _new_session(api)
        assert await _statuses(api, "t2", "t3") == [401, 200], "the oldest makes room"
        assert len(_saved(sessions_file)) == login.MAX_SESSIONS


async def test_unknown_fields_are_written_back(
    start: Restart, auth_file: Path, sessions_file: Path, wall: list[float]
) -> None:
    entry = _entry(auth_file, "old", int(wall[0]) + 100, device="a phone")
    _write_sessions(sessions_file, [entry], added_later=1)
    async with start() as api:
        await _new_session(api)
    document = json.loads(_text(sessions_file))
    assert document["added_later"] == 1
    assert document["sessions"][0] == entry


class _HeldWrite:
    """Holds the next write of ``sessions.json`` in its thread until :attr:`release` is set."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.entered = threading.Event()
        self.release = threading.Event()
        write = JsonDocumentFile.write

        def held(file: JsonDocumentFile, data: dict[str, Any]) -> str | None:
            if file.path.name == login.SESSIONS_FILE and not self.entered.is_set():
                self.entered.set()
                assert self.release.wait(10)
            return write(file, data)

        monkeypatch.setattr(JsonDocumentFile, "write", held)


@pytest.mark.parametrize("cancelled", [False, True], ids=["slow", "cancelled"])
async def test_an_older_write_cannot_undo_a_logout(
    start: Restart, sessions_file: Path, monkeypatch: pytest.MonkeyPatch, cancelled: bool
) -> None:
    async with start() as api:
        ended = await _new_session(api)
        held = _HeldWrite(monkeypatch)
        service: login.LoginService = api.app.state.login
        adding = asyncio.create_task(service.login(PASSWORD, "127.0.0.1"))
        assert await asyncio.to_thread(held.entered.wait, 10)
        if cancelled:
            adding.cancel()
        ending = asyncio.create_task(service.logout(ended))
        # The event loop goes on while the write is held.
        assert (await api.anonymous.get("/api/health")).status_code == 200
        await asyncio.wait({ending}, timeout=0.5)
        held.release.set()
        await ending
        if cancelled:
            with pytest.raises(asyncio.CancelledError):
                await adding
        else:
            assert _saved(sessions_file) == [_sha(await adding)]
    assert len(_saved(sessions_file)) == 1
    assert _sha(ended) not in _saved(sessions_file)


async def test_logins_at_the_same_time_are_all_saved(start: Restart, sessions_file: Path) -> None:
    async with start() as api:
        ended = await _new_session(api)
        first, second, _ = await asyncio.gather(
            _new_session(api), _new_session(api), _logout(api, ended)
        )
        assert sorted(_saved(sessions_file)) == sorted([_sha(first), _sha(second)])


async def test_a_logout_that_cannot_be_written_says_so(
    start: Restart, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    async with start() as api:
        session = await _new_session(api)
        monkeypatch.setattr(JsonDocumentFile, "write", lambda file, data: "No space left")
        await _logout(api, session)
        assert await _statuses(api, session) == [401]
    assert "No space left" in caplog.text
    assert "works again after a restart" in caplog.text


async def test_no_secret_of_a_session_reaches_the_log(
    start: Restart,
    auth_file: Path,
    sessions_file: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    damaged = _entry(auth_file, "damaged", "soon")
    _write_sessions(sessions_file, [damaged, _entry(auth_file, "kept", 2**31 - 1)])
    async with start() as api:
        session = await _new_session(api)
        await _logout(api, "kept")
        monkeypatch.setattr(JsonDocumentFile, "write", lambda file, data: "No space left")
        await _logout(api, session)
        hidden = _secrets(api, auth_file)
    assert "damaged entries" in caplog.text
    hidden += [session, _sha(session), _sha("damaged"), str(damaged["password"])]
    for secret in hidden:
        assert secret not in caplog.text


async def test_sessions_follow_the_wall_clock_and_the_rate_limit_does_not(
    password_api: Api, wall: list[float], clock: list[float]
) -> None:
    session = await _new_session(password_api)
    for _ in range(login.LOGIN_ATTEMPTS):
        await _login(password_api.anonymous, "wrong password")
    wall[0] += login.LOGIN_WINDOW
    assert (await _login(password_api.anonymous)).status_code == 429
    clock[0] += login.SESSION_TTL
    assert await _statuses(password_api, session) == [200]


def test_set_password_says_that_a_restart_ends_the_older_logins(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    cheap_hash: None,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(sys, "stdin", io.StringIO(f"{PASSWORD}\n"))
    config = ServerConfig(auth="password", config_dir=tmp_path)
    assert security.set_password_interactive(config) == 0
    assert "until you restart it: the restart ends them" in capsys.readouterr().err
