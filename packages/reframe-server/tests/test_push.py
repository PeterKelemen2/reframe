"""Push messages: the phones in ``push.json``, the routes, and what the sender does with a push
service that refuses, redirects, answers slowly or not at all. Every message goes to a server of
the test on 127.0.0.1."""

from __future__ import annotations

import asyncio
import io
import json
import logging
import socket
import ssl
import stat
import sys
import threading
import time
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime, timedelta
from email.utils import format_datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import ValidationError

from reframe.models import JobState, NotificationEvent
from reframe.settings import JsonDocumentFile
from reframe_server import login, push, webpush
from reframe_server.__main__ import main
from reframe_server.config import ServerConfig, url_origin
from reframe_testing.push_service import (
    Phone,
    PushServer,
    Script,
    answer,
    b64,
    byte_by_byte,
    endless_body,
    endless_header,
    hang_up,
    read_vapid,
    silent,
    unb64,
)
from reframe_testing.server import Api, ApiFactory
from reframe_testing.waiting import wait_until

pytestmark = pytest.mark.anyio

PASSWORD = "correct horse battery"
NEW_PASSWORD = "staple tray lamp"
PATH = "/fcm/send/dEvIcE-t0ken:APA91b_s3cret"
UNKNOWN = "0123456789abcdef"


@pytest.fixture
async def service() -> AsyncIterator[PushServer]:
    async with PushServer().serve() as server:
        yield server


@pytest.fixture
def phone(service: PushServer) -> Phone:
    return Phone(service.url + PATH)


@pytest.fixture
async def push_api(make_api: ApiFactory, service: PushServer) -> AsyncIterator[Api]:
    """Token mode; messages may go to ``service``."""
    async with make_api(push_hosts=[service.url]) as api:
        yield api


@pytest.fixture
def waits(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """The seconds that the sender wants to wait between tries. It does not wait."""
    seconds: list[float] = []

    async def pause(wake: asyncio.Event, wanted: float) -> None:
        seconds.append(wanted)

    monkeypatch.setattr(push, "_pause", pause)
    return seconds


@pytest.fixture
def wall(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """The sender's wall clock; move it by changing ``[0]``."""
    now = [1_800_000_000.0]
    monkeypatch.setattr(push, "_wall_clock", lambda: now[0])
    return now


@pytest.fixture
def push_file(tmp_path: Path) -> Path:
    return tmp_path / "data" / push.PUSH_FILE


@pytest.fixture
def auth_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """``auth.json`` with a password."""
    monkeypatch.setattr(login, "SCRYPT_N", 2**10)
    path = tmp_path / "config" / login.AUTH_FILE
    assert login.save_password(path, PASSWORD) is None
    return path


async def register(api: Api, phone: Phone, **changes: object) -> dict[str, Any]:
    response = await api.client.post("/api/push/devices", json=phone.registration | changes)
    assert response.status_code == 201, response.text
    device: dict[str, Any] = response.json()
    return device


async def devices(api: Api) -> list[dict[str, Any]]:
    response = await api.client.get("/api/push")
    assert response.status_code == 200, response.text
    found: list[dict[str, Any]] = response.json()["devices"]
    return found


def notify(api: Api, title: str = "Job done", message: str = "Movie.mkv") -> None:
    event = NotificationEvent(title=title, message=message, level="success", job_id="job-1")
    api.reframe.events.publish(event)


async def sent(api: Api) -> None:
    """Until no message waits or is under way."""
    service: push.PushService = api.app.state.push
    await asyncio.sleep(0)  # the listener takes what was published
    await asyncio.sleep(0)
    await wait_until(lambda: not service._tasks, 10)


def content(path: Path) -> bytes:
    return path.read_bytes()


def exists(path: Path) -> bool:
    return path.exists()


def mode(path: Path) -> int:
    return stat.S_IMODE(path.stat().st_mode)


def put(path: Path, data: bytes) -> None:
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(data)


def saved(push_file: Path) -> dict[str, Any]:
    document: dict[str, Any] = json.loads(content(push_file))
    return document


def secrets_of(phone: Phone) -> list[str]:
    registration = phone.registration
    return [phone.endpoint, "APA91b_s3cret", registration["p256dh"], registration["auth"]]


async def test_a_phone_registers_and_is_listed_without_its_address(
    push_api: Api, phone: Phone, push_file: Path
) -> None:
    before = datetime.now(UTC)
    device = await register(push_api, phone)
    assert device.keys() == {"id", "name", "created_at", "last_result"}
    assert (device["name"], device["last_result"]) == ("Redmi 12", None)
    assert device["created_at"].endswith("Z")
    assert before <= datetime.fromisoformat(device["created_at"]) <= datetime.now(UTC)
    response = await push_api.client.get("/api/push")
    assert response.json().keys() == {"public_key", "devices"}
    assert response.json()["devices"] == [device]
    entry = saved(push_file)["devices"][0]
    assert entry == device | phone.registration
    for secret in [*secrets_of(phone), saved(push_file)["vapid_private_key"]]:
        assert secret not in response.text
        assert secret not in json.dumps(device)


async def test_the_first_call_makes_the_key_and_later_ones_keep_it(
    push_api: Api, push_file: Path
) -> None:
    assert not exists(push_file)
    keys = {(await push_api.client.get("/api/push")).json()["public_key"] for _ in range(3)}
    [public] = keys
    assert len(unb64(public)) == 65
    assert "=" not in public
    document = saved(push_file)
    assert document.keys() == {"schema_version", "vapid_private_key", "login", "devices"}
    secret = int.from_bytes(unb64(document["vapid_private_key"]))
    key = ec.derive_private_key(secret, ec.SECP256R1()).public_key()
    point = key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    assert b64(point) == public


@pytest.mark.skipif(sys.platform == "win32", reason="Windows has no POSIX file modes")
async def test_only_the_owner_can_read_the_file(
    push_api: Api, phone: Phone, push_file: Path
) -> None:
    await register(push_api, phone)
    assert mode(push_file) == 0o600


async def test_a_phone_that_registers_again_keeps_its_id_and_date(
    push_api: Api, service: PushServer, phone: Phone, push_file: Path
) -> None:
    first = await register(push_api, phone)
    await push_api.client.post(f"/api/push/devices/{first['id']}/test")
    moved = Phone(service.url + "/another")
    by_id = await register(push_api, moved, id=first["id"], name="New name")
    assert by_id == first | {"name": "New name"}
    new_keys = Phone(moved.endpoint)
    assert await register(push_api, new_keys, name="Again") == first | {"name": "Again"}
    assert await devices(push_api) == [first | {"name": "Again"}]
    assert saved(push_file)["devices"][0]["auth"] == b64(new_keys.auth)


async def test_an_unknown_id_makes_a_new_phone(push_api: Api, phone: Phone) -> None:
    device = await register(push_api, phone, id=UNKNOWN)
    assert device["id"] != UNKNOWN
    assert [entry["id"] for entry in await devices(push_api)] == [device["id"]]


async def test_an_address_belongs_to_one_phone(
    push_api: Api, service: PushServer, phone: Phone
) -> None:
    """Else one phone would show every message twice."""
    first = await register(push_api, phone)
    await register(push_api, Phone(service.url + "/another"))
    again = await register(push_api, Phone(service.url + "/another"), id=first["id"])
    assert [entry["id"] for entry in await devices(push_api)] == [first["id"]] == [again["id"]]


async def test_an_address_that_is_no_plain_url_is_refused(push_api: Api, phone: Phone) -> None:
    for endpoint in (
        "",
        "fcm.googleapis.com/fcm/send/x",
        "ftp://fcm.googleapis.com/x",
        "https:///x",
        "https://user@fcm.googleapis.com/x",
        "https://user:secret@fcm.googleapis.com/x",
        "https://fcm.googleapis.com\\@evil.example/x",
        "https://fcm.googleapis.com/x#part",
        "https://fcm.googleapis.com/x#",
        "https://fcm.googleapis.com:99999/x",
        "https://fcm.googleapis.com/x\r\nX-Header: y",
        "https://fcm.googleapis.com/a b",
        "https://fcm.googleapis.com/é",
        "https://fcm.googleapis.com/" + "x" * 2022,
    ):
        body = phone.registration | {"endpoint": endpoint}
        response = await push_api.client.post("/api/push/devices", json=body)
        refusal = (response.status_code, response.json().get("code"))
        assert refusal == (422, "push.address_invalid"), endpoint
        assert not endpoint or endpoint not in response.text
    assert await devices(push_api) == []


async def test_an_address_of_2048_characters_is_accepted(push_api: Api, phone: Phone) -> None:
    endpoint = "https://fcm.googleapis.com/"
    await register(push_api, phone, endpoint=endpoint + "x" * (2048 - len(endpoint)))


async def test_a_host_that_is_not_in_the_list_is_refused(push_api: Api, phone: Phone) -> None:
    for endpoint, named in (
        ("https://evil.example/s3cret", "https://evil.example "),
        ("https://fcm.googleapis.com.evil.example/s3cret", "fcm.googleapis.com.evil.example "),
        ("http://fcm.googleapis.com/s3cret", "http://fcm.googleapis.com "),
        ("https://fcm.googleapis.com:8443/s3cret", "https://fcm.googleapis.com:8443 "),
        ("http://127.0.0.1:1/s3cret", "http://127.0.0.1:1 "),
        ("http://127.0.0.1/s3cret", "http://127.0.0.1 "),
        ("http://localhost/s3cret", "http://localhost "),
        ("http://[::1]/s3cret", "http://[::1] "),
        ("https://2130706433/s3cret", "https://2130706433 "),
    ):
        body = phone.registration | {"endpoint": endpoint}
        response = await push_api.client.post("/api/push/devices", json=body)
        problem = response.json()
        assert (response.status_code, problem.get("code")) == (422, "push.host_refused"), endpoint
        assert named in problem["detail"]
        assert "REFRAME_PUSH_HOSTS" in problem["detail"]
        assert "s3cret" not in response.text
    assert await devices(push_api) == []


@pytest.mark.parametrize("name", ["p256dh", "auth"])
async def test_keys_that_are_none_are_refused(push_api: Api, phone: Phone, name: str) -> None:
    body = phone.registration | {name: "AAAA_not-a-key"}
    response = await push_api.client.post("/api/push/devices", json=body)
    assert (response.status_code, response.json()["code"]) == (422, "push.keys_invalid")
    assert "AAAA" not in response.text


async def test_a_request_with_a_missing_field_does_not_quote_the_others(
    push_api: Api, phone: Phone
) -> None:
    body = phone.registration | {"p256dh": 7}
    del body["name"]
    response = await push_api.client.post("/api/push/devices", json=body)
    assert (response.status_code, response.json()["code"]) == (422, "request.invalid")
    assert [error["loc"][-1] for error in response.json()["errors"]] == ["name", "p256dh"]
    for secret in secrets_of(phone):
        assert secret not in response.text


async def test_a_long_name_is_cut_and_a_blank_one_refused(push_api: Api, phone: Phone) -> None:
    assert (await register(push_api, phone, name="  " + "x" * 101))["name"] == "x" * 100
    body = phone.registration | {"name": "  "}
    response = await push_api.client.post("/api/push/devices", json=body)
    assert (response.status_code, response.json()["code"]) == (422, "request.invalid")


async def test_no_more_than_50_phones_register(push_api: Api, service: PushServer) -> None:
    phones = [Phone(f"{service.url}/{number}") for number in range(50)]
    ids = [(await register(push_api, phone))["id"] for phone in phones]
    body = Phone(service.url + "/one-more").registration
    response = await push_api.client.post("/api/push/devices", json=body)
    assert (response.status_code, response.json()["code"]) == (409, "push.too_many_devices")
    # A registered one can still change its address.
    await register(push_api, Phone(service.url + "/moved"), id=ids[0])
    assert [device["id"] for device in await devices(push_api)] == ids


async def test_a_removed_phone_gets_nothing(
    push_api: Api, service: PushServer, phone: Phone, push_file: Path
) -> None:
    device = await register(push_api, phone)
    response = await push_api.client.delete(f"/api/push/devices/{device['id']}")
    assert (response.status_code, response.content) == (204, b"")
    notify(push_api)
    await sent(push_api)
    assert service.requests == []
    assert saved(push_file)["devices"] == []


async def test_a_phone_that_is_not_registered_is_unknown(push_api: Api) -> None:
    removed = await push_api.client.delete(f"/api/push/devices/{UNKNOWN}")
    tested = await push_api.client.post(f"/api/push/devices/{UNKNOWN}/test")
    for response in (removed, tested):
        assert (response.status_code, response.json()["code"]) == (404, "push.unknown_device")


async def test_every_route_needs_a_login(push_api: Api, phone: Phone) -> None:
    device = await register(push_api, phone)
    answers = [
        await push_api.anonymous.get("/api/push"),
        await push_api.anonymous.post("/api/push/devices", json=phone.registration),
        await push_api.anonymous.delete(f"/api/push/devices/{device['id']}"),
        await push_api.anonymous.post(f"/api/push/devices/{device['id']}/test"),
    ]
    assert [response.status_code for response in answers] == [401] * 4


async def refusals(api: Api, phone: Phone) -> set[tuple[int, str]]:
    """The status and code of every push route."""
    answers = [
        await api.client.get("/api/push"),
        await api.client.post("/api/push/devices", json=phone.registration),
        await api.client.delete(f"/api/push/devices/{UNKNOWN}"),
        await api.client.post(f"/api/push/devices/{UNKNOWN}/test"),
    ]
    return {(response.status_code, response.json()["code"]) for response in answers}


async def test_the_desktop_server_has_no_push_and_loads_no_library(
    make_api: ApiFactory, phone: Phone, push_file: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setitem(sys.modules, "cryptography", None)
    monkeypatch.delitem(sys.modules, "reframe_server.webpush")
    async with make_api(mode="desktop") as api:
        notify(api)
        assert await refusals(api, phone) == {(409, "push.not_available")}
    assert "reframe_server.webpush" not in sys.modules
    assert not exists(push_file)


async def test_without_the_library_push_is_not_available_and_the_phones_stay(
    make_api: ApiFactory,
    service: PushServer,
    phone: Phone,
    push_file: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with make_api(push_hosts=[service.url], token="same") as api:
        await register(api, phone)
    before = content(push_file)
    with monkeypatch.context() as without:
        for name in [name for name in sys.modules if name.partition(".")[0] == "cryptography"]:
            without.delitem(sys.modules, name)
        without.setitem(sys.modules, "cryptography", None)
        without.delitem(sys.modules, "reframe_server.webpush")
        async with make_api(push_hosts=[service.url], token="same") as api:
            notify(api)
            assert await refusals(api, phone) == {(409, "push.not_available")}
    assert content(push_file) == before


async def test_only_the_owner_of_the_queue_uses_the_file(
    make_api: ApiFactory, service: PushServer, phone: Phone, push_file: Path
) -> None:
    async with make_api(push_hosts=[service.url]) as owner:
        await register(owner, phone)
        before = content(push_file)
        async with make_api(push_hosts=[service.url]) as other:
            assert not other.reframe.queue.owns_store
            assert await refusals(other, phone) == {(409, "push.not_available")}
            notify(other)
            await sent(other)
        assert service.requests == []
        assert content(push_file) == before


async def test_the_phones_and_the_key_survive_a_restart(
    make_api: ApiFactory, service: PushServer, phone: Phone, push_file: Path
) -> None:
    async with make_api(push_hosts=[service.url], token="same") as api:
        device = await register(api, phone)
        tested = await api.client.post(f"/api/push/devices/{device['id']}/test")
        listed = (await api.client.get("/api/push")).json()
        assert listed["devices"] == [tested.json()]
    document = saved(push_file)
    document["devices"][0]["theme"] = {"dark": True}
    put(push_file, json.dumps(document | {"future": [1]}).encode())
    async with make_api(push_hosts=[service.url], token="same") as api:
        assert (await api.client.get("/api/push")).json() == listed
        notify(api)
        await sent(api)
    assert [phone.read(request)["title"] for request in service.requests] == [
        "Test from Reframe",
        "Job done",
    ]
    kept = saved(push_file)
    assert kept["future"] == [1], "a field of a newer version is written back"
    assert kept["devices"][0]["theme"] == {"dark": True}


def damage(**changes: object) -> Callable[[dict[str, Any]], bytes]:
    return lambda document: json.dumps(document | changes).encode()


def damage_phone(**changes: object) -> Callable[[dict[str, Any]], bytes]:
    return lambda document: json.dumps(
        document | {"devices": [document["devices"][0] | changes]}
    ).encode()


@pytest.mark.parametrize(
    ("make", "reason"),
    [
        (lambda document: b"", "not valid JSON"),
        (lambda document: json.dumps(document).encode()[:-20], "not valid JSON"),
        (lambda document: b"[]", "not a JSON object"),
        (lambda document: b'{"schema_version": ' + b"9" * 5000 + b"}", "too long"),
        (damage(schema_version=2), "a newer version of Reframe wrote it"),
        (damage(schema_version="1"), "it is damaged"),
        (damage(vapid_private_key="AAAA"), "it is damaged"),
        (damage(vapid_private_key=None), "it is damaged"),
        (damage(login=None), "it is damaged"),
        (damage(devices={}), "it is damaged"),
        (damage_phone(endpoint="nowhere"), "it is damaged"),
        (damage_phone(p256dh="AAAA"), "it is damaged"),
        (damage_phone(id="../../etc"), "it is damaged"),
    ],
    ids=[
        "empty",
        "cut-off",
        "a-list",
        "endless-number",
        "newer",
        "version-as-text",
        "short-key",
        "no-key",
        "no-login",
        "devices-as-object",
        "no-address",
        "no-phone-key",
        "odd-id",
    ],
)
async def test_a_damaged_file_is_kept_aside_and_the_server_starts(
    make_api: ApiFactory,
    service: PushServer,
    phone: Phone,
    push_file: Path,
    caplog: pytest.LogCaptureFixture,
    make: Callable[[dict[str, Any]], bytes],
    reason: str,
) -> None:
    async with make_api(push_hosts=[service.url], token="same") as api:
        await register(api, phone)
        old_key = (await api.client.get("/api/push")).json()["public_key"]
    document = saved(push_file)
    damaged = make(document)
    put(push_file, damaged)
    caplog.clear()
    caplog.set_level(logging.DEBUG)
    async with make_api(push_hosts=[service.url], token="same") as api:
        [backup] = push_file.parent.glob("push.corrupt-*.json")
        assert backup.read_bytes() == damaged
        info = (await api.client.get("/api/push")).json()
        assert info["devices"] == []
        assert info["public_key"] != old_key
        await register(api, phone)
    assert reason in caplog.text
    assert str(backup) in caplog.text
    for secret in [*secrets_of(phone), document["vapid_private_key"], document["login"]]:
        assert secret not in caplog.text
    assert len(saved(push_file)["devices"]) == 1


async def test_a_damaged_file_that_cannot_be_moved_is_never_overwritten(
    make_api: ApiFactory,
    service: PushServer,
    phone: Phone,
    push_file: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    put(push_file, b"{")

    def refuse(file: JsonDocumentFile) -> Path:
        raise PermissionError(13, "Permission denied")

    monkeypatch.setattr(JsonDocumentFile, "backup", refuse)
    async with make_api(push_hosts=[service.url]) as api:
        await register(api, phone)
        notify(api)
        await sent(api)
    assert len(service.requests) == 1, "the phone works until the server stops"
    assert content(push_file) == b"{"
    assert "Permission denied" in caplog.text


async def test_a_file_that_cannot_be_written_is_one_log_line(
    push_api: Api,
    service: PushServer,
    phone: Phone,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    write = JsonDocumentFile.write
    monkeypatch.setattr(JsonDocumentFile, "write", lambda file, data: "No space left on device")
    await register(push_api, phone)
    assert "No space left on device" in caplog.text
    monkeypatch.setattr(JsonDocumentFile, "write", write)
    notify(push_api)
    await sent(push_api)
    assert len(service.requests) == 1


async def test_another_token_removes_every_phone_at_the_start(
    make_api: ApiFactory, service: PushServer, phone: Phone, push_file: Path
) -> None:
    async with make_api(push_hosts=[service.url], token="first") as api:
        await register(api, phone)
        key = (await api.client.get("/api/push")).json()["public_key"]
        assert b"first" not in content(push_file)
    async with make_api(push_hosts=[service.url], token="second") as api:
        assert saved(push_file)["devices"] == [], "removed before the first message"
        notify(api)
        await sent(api)
        assert (await api.client.get("/api/push")).json() == {"public_key": key, "devices": []}
    assert service.requests == []


async def test_without_a_login_the_phones_stay_until_a_login_is_set(
    make_api: ApiFactory, service: PushServer, phone: Phone
) -> None:
    for _ in range(2):  # each run has another random token
        async with make_api(auth="none", push_hosts=[service.url]) as api:
            await register(api, phone)
            assert len(await devices(api)) == 1
    async with make_api(auth="token", push_hosts=[service.url]) as api:
        assert await devices(api) == []


async def test_set_password_beside_a_running_server_stops_the_messages(
    make_api: ApiFactory,
    service: PushServer,
    phone: Phone,
    push_file: Path,
    auth_file: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        await register(api, phone)
        notify(api)
        await sent(api)
        assert len(service.requests) == 1
        monkeypatch.setattr(sys, "stdin", io.StringIO(f"{NEW_PASSWORD}\n"))
        assert main(["--set-password"]) == 0
        notify(api)
        await sent(api)
        assert len(service.requests) == 1
        assert saved(push_file)["devices"] == []
        # A phone that signs in with the new password gets its messages.
        await register(api, phone)
        notify(api)
        await sent(api)
        assert len(service.requests) == 2
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        assert len(await devices(api)) == 1


async def test_a_login_with_the_old_password_registers_no_phone(
    make_api: ApiFactory, service: PushServer, phone: Phone, push_file: Path, auth_file: Path
) -> None:
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        lost = api.anonymous

        async def sign_in(password: str) -> int:
            response = await lost.post("/api/auth/login", json={"password": password})
            return response.status_code

        async def turn_on() -> tuple[int, str | None]:
            response = await lost.post("/api/push/devices", json=phone.registration)
            return response.status_code, response.json().get("code")

        assert await sign_in(PASSWORD) == 200
        assert await turn_on() == (201, None)
        # As --set-password does beside a running server, whose sessions go on.
        assert login.save_password(auth_file, NEW_PASSWORD) is None
        assert (await lost.get("/api/push")).json()["devices"] == []
        assert await turn_on() == (401, "auth.invalid")
        assert saved(push_file)["devices"] == []
        assert await sign_in(NEW_PASSWORD) == 200
        assert await turn_on() == (201, None)


async def test_a_route_after_set_password_no_longer_lists_the_phones(
    make_api: ApiFactory, service: PushServer, phone: Phone, auth_file: Path
) -> None:
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        device = await register(api, phone)
        assert login.save_password(auth_file, PASSWORD) is None  # the same text is another password
        response = await api.client.post(f"/api/push/devices/{device['id']}/test")
        assert (response.status_code, response.json()["code"]) == (404, "push.unknown_device")
        assert await devices(api) == []
    assert service.requests == []


async def test_a_password_changed_over_the_api_removes_every_phone_at_once(
    make_api: ApiFactory, service: PushServer, phone: Phone, push_file: Path, auth_file: Path
) -> None:
    service.answers = [silent]
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        await register(api, phone)
        notify(api)
        await wait_until(lambda: service.requests)
        change = {"current": PASSWORD, "new": NEW_PASSWORD}
        assert (await api.client.put("/api/auth/password", json=change)).status_code == 200
        assert saved(push_file)["devices"] == []
        await sent(api)  # the message under way was stopped, long before its limit


async def test_the_end_of_a_login_removes_no_phone(
    make_api: ApiFactory,
    service: PushServer,
    phone: Phone,
    auth_file: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = [1_800_000_000.0]
    monkeypatch.setattr(login, "_wall_clock", lambda: now[0])
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        browser = api.anonymous
        assert (
            await browser.post("/api/auth/login", json={"password": PASSWORD})
        ).status_code == 200
        response = await browser.post("/api/push/devices", json=phone.registration)
        assert response.status_code == 201
        now[0] += login.SESSION_TTL
        assert (await browser.get("/api/push")).status_code == 401
        await browser.post("/api/auth/logout")
        notify(api)
        await sent(api)
        assert len(service.requests) == 1
        assert len(await devices(api)) == 1


async def test_without_a_usable_password_nothing_is_sent_and_nothing_removed(
    make_api: ApiFactory, service: PushServer, phone: Phone, auth_file: Path
) -> None:
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        await register(api, phone)
        password = content(auth_file)
        for damaged in (b"", b"{}", b'{"password": ' + b"9" * 5000 + b"}"):
            put(auth_file, damaged)
            notify(api)
            await sent(api)
            assert await refusals(api, phone) == {(503, "auth.no_password")}
        assert service.requests == []
        put(auth_file, password)
        assert len(await devices(api)) == 1


async def test_a_slow_read_of_the_old_password_does_not_remove_a_new_phone(
    make_api: ApiFactory,
    service: PushServer,
    phone: Phone,
    auth_file: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        await register(api, phone)
        load, held, reading = login.load_password, threading.Event(), threading.Event()

        def slow(path: Path) -> login.PasswordHash | str | None:
            record = load(path)
            if not reading.is_set():
                reading.set()
                held.wait(10)
            return record

        monkeypatch.setattr(login, "load_password", slow)
        listing = asyncio.create_task(devices(api))
        await wait_until(reading.is_set)
        assert login.save_password(auth_file, NEW_PASSWORD) is None
        registering = asyncio.create_task(register(api, phone))
        await asyncio.sleep(0.05)
        held.set()
        device = await registering
        await listing
        assert [entry["id"] for entry in await devices(api)] == [device["id"]]


async def test_a_finished_job_reaches_the_phone(
    push_api: Api, service: PushServer, phone: Phone
) -> None:
    device = await register(push_api, phone)
    public_key = (await push_api.client.get("/api/push")).json()["public_key"]
    before = int(time.time())
    [job_id] = await push_api.add_jobs("Ünnep 🎬.mkv")
    await push_api.client.post("/api/queue/start", json={})
    [job] = await asyncio.wait_for(push_api.reframe.queue.wait([job_id]), 30)
    assert job.state is JobState.DONE
    await wait_until(lambda: service.requests)
    await sent(push_api)
    [request] = service.requests
    message = phone.read(request)
    assert before <= message.pop("at") <= time.time()
    assert message == {
        "v": 1,
        "title": "Job done",
        "message": "Ünnep 🎬.mkv",
        "level": "success",
        "job_id": job_id,
    }
    assert request.path == PATH
    claims, key = read_vapid(request.headers.pop("authorization"))
    assert key == public_key
    assert claims["aud"] == service.url
    assert request.headers == {
        "host": service.url.removeprefix("http://"),
        "content-length": str(len(request.body)),
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        "ttl": "86400",
        "urgency": "high",
        "user-agent": "Reframe",
    }
    [listed] = await devices(push_api)
    result = listed.pop("last_result")
    assert (result["ok"], result["problem"]) == (True, None)
    assert result["at"].endswith("Z")
    assert listed == {key: value for key, value in device.items() if key != "last_result"}


async def test_the_notifications_setting_turns_the_messages_off(
    push_api: Api, service: PushServer, phone: Phone
) -> None:
    await register(push_api, phone)
    patch = [{"op": "replace", "path": "/queue/notifications", "value": False}]
    assert (await push_api.client.put("/api/settings", json=patch)).status_code == 200
    [job_id] = await push_api.add_jobs("Movie.mkv")
    await push_api.client.post("/api/queue/start", json={})
    await asyncio.wait_for(push_api.reframe.queue.wait([job_id]), 30)
    await sent(push_api)
    assert service.requests == []


@pytest.mark.parametrize("letter", ["x", "é", "🎬", '"', "\n"])
async def test_a_long_message_is_cut_at_a_character(
    push_api: Api, service: PushServer, phone: Phone, letter: str
) -> None:
    await register(push_api, phone)
    notify(push_api, message=letter * 10_000)
    await sent(push_api)
    [request] = service.requests
    assert 4096 - 6 <= len(request.body) <= 4096
    message = phone.read(request)["message"]
    assert message.endswith(letter + "…")
    assert set(message[:-1]) == {letter}


async def test_a_message_that_just_fits_is_not_cut(
    push_api: Api, service: PushServer, phone: Phone
) -> None:
    await register(push_api, phone)
    notify(push_api, message="")
    await sent(push_api)
    room = 4096 - len(service.requests[0].body)
    for length in (room, room + 1):
        notify(push_api, message="x" * length)
        await sent(push_api)
    fits, cut = (phone.read(request)["message"] for request in service.requests[1:])
    assert [len(request.body) for request in service.requests[1:]] == [4096, 4096]
    assert fits == "x" * room
    assert cut == "x" * (room - 3) + "…", "the sign has three bytes"


async def test_every_phone_gets_its_own_message(push_api: Api, service: PushServer) -> None:
    phones = {f"/{number}": Phone(f"{service.url}/{number}") for number in range(5)}
    for phone in phones.values():
        await register(push_api, phone)
    notify(push_api, message="First")
    notify(push_api, message="Second")
    await sent(push_api)
    texts: dict[str, list[str]] = {path: [] for path in phones}
    for request in service.requests:
        texts[request.path].append(phones[request.path].read(request)["message"])
    assert texts == {path: ["First", "Second"] for path in phones}


async def test_a_redirect_is_not_followed(
    push_api: Api, service: PushServer, phone: Phone, caplog: pytest.LogCaptureFixture
) -> None:
    device = await register(push_api, phone)
    async with PushServer().serve() as target:
        for status in (301, 302, 303, 307, 308):
            service.answers = [answer(status, f"Location: {target.url}/internal")]
            tested = await push_api.client.post(f"/api/push/devices/{device['id']}/test")
            assert f"status {status}. Redirects" in tested.json()["last_result"]["problem"]
        notify(push_api)
        await sent(push_api)
        assert target.requests == []
    assert len(service.requests) == 6, "and it is not tried again"
    assert f"'Redmi 12': {service.url} answered with status 308" in caplog.text


@pytest.mark.parametrize("status", [404, 410])
async def test_a_phone_that_is_gone_is_removed(
    push_api: Api, service: PushServer, phone: Phone, push_file: Path, status: int
) -> None:
    other = Phone(service.url + "/other")
    await register(push_api, phone)
    kept = await register(push_api, other)
    service.answers = [answer(status), answer(201)]
    for _ in range(3):
        notify(push_api)
    await sent(push_api)
    # Both are sent to at once: either may get the first answer.
    [left] = await devices(push_api)
    assert len(saved(push_file)["devices"]) == 1
    gone = PATH if left["id"] == kept["id"] else "/other"
    assert [request.path for request in service.requests].count(gone) == 1


@pytest.mark.parametrize("status", [404, 410])
async def test_a_test_of_a_phone_that_is_gone_says_so(
    push_api: Api, service: PushServer, phone: Phone, status: int
) -> None:
    device = await register(push_api, phone)
    service.answers = [answer(status)]
    response = await push_api.client.post(f"/api/push/devices/{device['id']}/test")
    assert (response.status_code, response.json()["code"]) == (409, "push.device_gone")
    assert "s3cret" not in response.text
    assert await devices(push_api) == []


@pytest.mark.parametrize("status", [400, 401, 403, 413])
async def test_another_refusal_is_not_tried_again(
    push_api: Api,
    service: PushServer,
    phone: Phone,
    waits: list[float],
    caplog: pytest.LogCaptureFixture,
    status: int,
) -> None:
    await register(push_api, phone)
    service.answers = [answer(status, "Retry-After: 1")]
    notify(push_api)
    await sent(push_api)
    assert (len(service.requests), waits) == (1, [])
    [device] = await devices(push_api)
    problem = f"{service.url} answered with status {status}."
    assert device["last_result"]["ok"] is False
    assert device["last_result"]["problem"] == problem
    assert f"no notification to the phone 'Redmi 12': {problem}" in caplog.text


@pytest.mark.parametrize("script", [answer(408), answer(429), answer(500), answer(503), hang_up])
async def test_a_push_service_in_trouble_is_tried_four_times(
    push_api: Api,
    service: PushServer,
    phone: Phone,
    waits: list[float],
    script: Script,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await register(push_api, phone)
    service.answers = [script]
    notify(push_api)
    await sent(push_api)
    assert len(service.requests) == 4
    assert waits == [5, 30, 120]
    assert caplog.text.count("no notification to the phone 'Redmi 12'") == 1
    [device] = await devices(push_api)
    assert device["last_result"]["ok"] is False


async def test_a_message_that_gets_through_later_is_a_success(
    push_api: Api, service: PushServer, phone: Phone, waits: list[float]
) -> None:
    await register(push_api, phone)
    service.answers = [answer(503), hang_up, answer(201)]
    notify(push_api)
    await sent(push_api)
    assert (len(service.requests), waits) == (3, [5, 30])
    assert len({request.body for request in service.requests}) == 3, "each try has its own key"
    [device] = await devices(push_api)
    assert device["last_result"]["ok"] is True
    assert device["last_result"]["problem"] is None


async def test_the_push_service_names_the_wait(
    push_api: Api, service: PushServer, phone: Phone, waits: list[float], wall: list[float]
) -> None:
    await register(push_api, phone)
    date = format_datetime(
        datetime.fromtimestamp(wall[0], UTC) + timedelta(seconds=90), usegmt=True
    )
    service.answers = [
        answer(429, "Retry-After: 7"),
        answer(429, f"Retry-After: {date}"),
        answer(503, "Retry-After: 0"),
        answer(429, "Retry-After: 7"),
    ]
    notify(push_api)
    await sent(push_api)
    assert waits == [7, 90, 0]


@pytest.mark.parametrize(
    ("header", "seconds"),
    [
        ("", None),
        ("-5", None),
        ("soon", None),
        ("1.5", None),
        ("٣", None),
        ("Fri, 99 Jan 2027 08:00:00 GMT", None),
        ("Fri, 15 Jan 2027 07:59:00 GMT", 0),
        ("Fri, 15 Jan 2027 08:01:00 -0000", 60),
        ("9" * 5000, float("inf")),
    ],
)
def test_an_odd_retry_after_does_no_harm(
    wall: list[float], header: str, seconds: float | None
) -> None:
    assert push._wait_seconds(header) == seconds


@pytest.mark.parametrize("seconds", ["86400", "9" * 5000])
async def test_a_wait_past_the_life_of_the_message_drops_it(
    push_api: Api, service: PushServer, phone: Phone, waits: list[float], seconds: str
) -> None:
    await register(push_api, phone)
    service.answers = [answer(429, f"Retry-After: {seconds}")]
    notify(push_api)
    await sent(push_api)
    assert (len(service.requests), waits) == (1, [])


async def test_a_message_older_than_a_day_is_dropped(
    push_api: Api,
    service: PushServer,
    phone: Phone,
    wall: list[float],
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await register(push_api, phone)

    async def a_day(wake: asyncio.Event, seconds: float) -> None:
        wall[0] += 24 * 3600

    monkeypatch.setattr(push, "_pause", a_day)
    service.answers = [answer(503), answer(201)]
    notify(push_api, message="Old")
    notify(push_api, message="Waited behind it")
    await sent(push_api)
    assert [phone.read(request)["message"] for request in service.requests] == ["Old"]
    assert caplog.text.count("it waited for a day") == 2
    notify(push_api, message="New")
    await sent(push_api)
    assert phone.read(service.requests[-1])["message"] == "New"


@pytest.mark.parametrize("script", [silent, byte_by_byte])
async def test_an_answer_that_takes_too_long_ends_the_try(
    push_api: Api,
    service: PushServer,
    phone: Phone,
    waits: list[float],
    monkeypatch: pytest.MonkeyPatch,
    script: Script,
) -> None:
    monkeypatch.setattr(push, "TRY_LIMIT", 0.2)
    device = await register(push_api, phone)
    service.answers = [script]
    started = time.monotonic()
    tested = await push_api.client.post(f"/api/push/devices/{device['id']}/test")
    assert 0.1 < time.monotonic() - started < 5
    result = tested.json()["last_result"]
    assert result["problem"] == f"{service.url} gave no answer within 0.2 seconds."
    notify(push_api)
    await sent(push_api)
    # Not the requests: on a busy computer a try can end before the server has read one.
    assert waits == [5, 30, 120]


@pytest.mark.parametrize(("script", "ok"), [(endless_header, False), (endless_body, True)])
async def test_an_endless_answer_is_not_read(
    push_api: Api, service: PushServer, phone: Phone, script: Script, ok: bool
) -> None:
    device = await register(push_api, phone)
    service.answers = [script]
    started = time.monotonic()
    tested = await push_api.client.post(f"/api/push/devices/{device['id']}/test")
    assert time.monotonic() - started < push.TRY_LIMIT / 2, "it does not go on to the time limit"
    assert tested.json()["last_result"]["ok"] is ok


async def test_a_closed_port_is_a_failed_try(
    make_api: ApiFactory, phone: Phone, service: PushServer
) -> None:
    with socket.create_server(("127.0.0.1", 0)) as closed:
        url = f"http://127.0.0.1:{closed.getsockname()[1]}"
    async with make_api(push_hosts=[url]) as api:
        device = await register(api, Phone(url + PATH))
        tested = await api.client.post(f"/api/push/devices/{device['id']}/test")
    problem = tested.json()["last_result"]["problem"]
    assert problem == f"{url} cannot be reached (ConnectionRefusedError)."


async def test_a_certificate_that_is_not_trusted_gets_no_message(
    make_api: ApiFactory, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "localhost")])
    now = datetime.now(UTC)
    certificate = (
        x509.CertificateBuilder(name, name, key.public_key(), 1, now, now + timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost")]), critical=False)
        .sign(key, hashes.SHA256())
    )
    pem = tmp_path / "server.pem"
    pem.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        + certificate.public_bytes(serialization.Encoding.PEM)
    )
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(pem)
    async with PushServer().serve(context) as service:
        url = service.url.replace("127.0.0.1", "localhost")
        async with make_api(push_hosts=[url]) as api:
            device = await register(api, Phone(url + PATH))
            path = f"/api/push/devices/{device['id']}/test"
            refused = (await api.client.post(path)).json()["last_result"]
            assert "SSLCertVerificationError" in refused["problem"]
            assert service.requests == []
            trusting = ssl.create_default_context(cafile=pem)
            monkeypatch.setattr(webpush, "_TLS", trusting)
            assert (await api.client.post(path)).json()["last_result"]["ok"] is True


async def test_a_host_that_the_administrator_removed_gets_nothing(
    make_api: ApiFactory, service: PushServer, phone: Phone
) -> None:
    async with make_api(push_hosts=[service.url], token="same") as api:
        device = await register(api, phone)
    async with make_api(push_hosts=[], token="same") as api:
        notify(api)
        await sent(api)
        [listed] = await devices(api)
        assert "REFRAME_PUSH_HOSTS" in listed["last_result"]["problem"]
        tested = await api.client.post(f"/api/push/devices/{device['id']}/test")
        assert tested.status_code == 200
        assert "REFRAME_PUSH_HOSTS" in tested.json()["last_result"]["problem"]
    assert service.requests == []


async def test_a_slow_phone_does_not_hold_up_another(
    push_api: Api, service: PushServer, phone: Phone
) -> None:
    async with PushServer(answers=[silent]).serve() as slow:
        push_api.config.push_hosts.append(slow.url)
        for number in range(40):  # more than asyncio has threads
            await register(push_api, Phone(f"{slow.url}/{number}"))
        await register(push_api, phone)
        for _ in range(3):
            notify(push_api)
        await wait_until(lambda: len(service.requests) == 3, 5)
        assert len(slow.requests) <= 40


async def test_a_full_queue_drops_the_oldest_message(
    push_api: Api,
    service: PushServer,
    phone: Phone,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(push, "MAX_WAITING", 3)
    await register(push_api, phone)
    released = asyncio.Event()

    async def held(writer: asyncio.StreamWriter) -> None:
        await released.wait()
        await answer(201)(writer)

    service.answers = [held, answer(201)]
    notify(push_api, message="0")
    await wait_until(lambda: service.requests)
    for number in range(1, 6):
        notify(push_api, message=str(number))
    released.set()
    await sent(push_api)
    texts = [phone.read(request)["message"] for request in service.requests]
    assert texts == ["0", "3", "4", "5"]
    assert caplog.text.count("too many notifications wait for the phone 'Redmi 12'") == 2


async def test_the_messages_go_on_after_a_burst_that_ended_the_subscription(
    push_api: Api, service: PushServer, phone: Phone, monkeypatch: pytest.MonkeyPatch
) -> None:
    await register(push_api, phone)
    subscription = push_api.app.state.push._subscription
    monkeypatch.setattr(subscription, "_max", 1)
    monkeypatch.setattr(subscription, "_hard_limit", 1)
    for _ in range(3):
        notify(push_api)
    await wait_until(lambda: subscription.overflowed)
    await sent(push_api)
    before = len(service.requests)
    assert before >= 1
    notify(push_api, message="After it")
    await sent(push_api)
    assert phone.read(service.requests[-1])["message"] == "After it"


async def test_an_old_address_says_nothing_about_a_new_one(
    push_api: Api, service: PushServer, phone: Phone
) -> None:
    """The phone registers with another address while a message is on the way to the old one."""
    device = await register(push_api, phone)
    released = asyncio.Event()

    async def held(writer: asyncio.StreamWriter) -> None:
        await released.wait()
        await answer(410)(writer)

    service.answers = [held, answer(201)]
    notify(push_api)
    await wait_until(lambda: service.requests)
    moved = Phone(service.url + "/new-address")
    await register(push_api, moved, id=device["id"])
    released.set()
    await sent(push_api)
    assert [request.path for request in service.requests] == [PATH, "/new-address"]
    assert moved.read(service.requests[1])["message"] == "Movie.mkv"
    [listed] = await devices(push_api)
    assert (listed["id"], listed["last_result"]["ok"]) == (device["id"], True)


async def test_a_new_address_ends_the_wait_for_the_next_try(
    push_api: Api, service: PushServer, phone: Phone
) -> None:
    device = await register(push_api, phone)
    service.answers = [answer(429, "Retry-After: 3600"), answer(201)]
    notify(push_api)
    await wait_until(lambda: push_api.app.state.push._devices[device["id"]].last_result)
    await register(push_api, Phone(service.url + "/new-address"), id=device["id"])
    await sent(push_api)
    assert service.requests[-1].path == "/new-address"


async def test_a_test_does_not_wait_behind_other_messages(
    push_api: Api, service: PushServer, phone: Phone
) -> None:
    device = await register(push_api, phone)
    service.answers = [answer(429, "Retry-After: 3600"), answer(201)]
    notify(push_api)
    await wait_until(lambda: service.requests)
    before = int(time.time())
    tested = await push_api.client.post(f"/api/push/devices/{device['id']}/test")
    assert tested.status_code == 200
    assert tested.json()["last_result"]["ok"] is True
    message = phone.read(service.requests[-1])
    assert before <= message.pop("at") <= time.time()
    assert message == {
        "v": 1,
        "title": "Test from Reframe",
        "message": "",
        "level": "info",
        "job_id": None,
    }


ANSWERS: dict[str, Script] = {
    "redirect": answer(307, "Location: http://127.0.0.1:1/"),
    "gone": answer(410),
    "busy": answer(429),
    "silent": silent,
    "byte-by-byte": byte_by_byte,
    "hang-up": hang_up,
}


@pytest.mark.parametrize("trouble", ["refused-host", "changed-password", *ANSWERS])
async def test_the_queue_goes_on(
    make_api: ApiFactory,
    service: PushServer,
    phone: Phone,
    auth_file: Path,
    monkeypatch: pytest.MonkeyPatch,
    trouble: str,
) -> None:
    """With the real limits of the sender: the jobs end long before it gives up."""
    monkeypatch.setattr(push, "CLOSE_LIMIT", 0.1)
    async with make_api(auth="password", push_hosts=[service.url]) as api:
        await register(api, phone)
        if trouble in ANSWERS:
            service.answers = [ANSWERS[trouble]]
        elif trouble == "refused-host":
            api.config.push_hosts.clear()
        else:
            assert login.save_password(auth_file, NEW_PASSWORD) is None
        job_ids = await api.add_jobs("First.mkv", "Second.mkv")
        started = time.monotonic()
        await api.client.post("/api/queue/start", json={})
        jobs = await asyncio.wait_for(api.reframe.queue.wait(job_ids), 30)
        assert [job.state for job in jobs] == [JobState.DONE] * 2
        assert time.monotonic() - started < push.TRY_LIMIT
        if trouble in ANSWERS:
            await wait_until(lambda: service.requests)
        else:
            await sent(api)
            assert service.requests == []


async def test_a_name_server_that_hangs_does_not_take_the_threads_of_the_queue(
    make_api: ApiFactory, phone: Phone, monkeypatch: pytest.MonkeyPatch
) -> None:
    released, asked = threading.Event(), []

    def hang(host: str, *args: object, **options: object) -> list[Any]:
        asked.append((host, threading.current_thread().daemon))
        released.wait(30)
        return []

    monkeypatch.setattr(push, "TRY_LIMIT", 0.2)
    monkeypatch.setattr(push, "RETRY_DELAYS", ())
    monkeypatch.setattr(socket, "getaddrinfo", hang)
    try:
        async with make_api(push_hosts=["https://push.example"]) as api:
            for number in range(40):
                await register(api, Phone(f"https://push.example/{number}"))
            notify(api)
            await sent(api)
            await asyncio.wait_for(asyncio.to_thread(lambda: None), 5)
            for device in await devices(api):
                assert "gave no answer" in device["last_result"]["problem"]
    finally:
        released.set()
    # A thread that is no daemon would hold up the end of the process.
    assert asked == [("push.example", True)]


async def test_a_name_that_does_not_resolve_is_asked_again_at_the_next_try(
    make_api: ApiFactory, service: PushServer, monkeypatch: pytest.MonkeyPatch
) -> None:
    def unknown(*args: object, **options: object) -> list[Any]:
        raise socket.gaierror(socket.EAI_NONAME, "Name or service not known")

    url = service.url.replace("127.0.0.1", "localhost")
    async with make_api(push_hosts=[url]) as api:
        device = await register(api, Phone(url + PATH))
        path = f"/api/push/devices/{device['id']}/test"
        with monkeypatch.context() as offline:
            offline.setattr(socket, "getaddrinfo", unknown)
            result = (await api.client.post(path)).json()["last_result"]
            assert result["problem"] == f"{url} cannot be reached (gaierror)."
        assert (await api.client.post(path)).json()["last_result"]["ok"] is True


async def test_the_end_of_the_server_waits_two_seconds_at_most(
    make_api: ApiFactory, service: PushServer, phone: Phone, caplog: pytest.LogCaptureFixture
) -> None:
    assert push.CLOSE_LIMIT == 2
    async with make_api(push_hosts=[service.url]) as api:
        await register(api, phone)
        service.answers = [silent]
        notify(api)
        await wait_until(lambda: service.requests)
        started = time.monotonic()
        await api.app.state.push.close()
        assert 1.9 <= time.monotonic() - started < 4
        assert "notifications to 1 phones unsent" in caplog.text


async def test_the_end_of_the_server_sends_what_is_under_way(
    make_api: ApiFactory, service: PushServer, phone: Phone, push_file: Path
) -> None:
    async def soon(writer: asyncio.StreamWriter) -> None:
        await asyncio.sleep(0.1)
        await answer(201)(writer)

    service.answers = [soon]
    async with make_api(push_hosts=[service.url]) as api:
        await register(api, phone)
        notify(api, message="First")
        notify(api, message="Second")
    texts = [phone.read(request)["message"] for request in service.requests]
    assert texts == ["First", "Second"]
    assert saved(push_file)["devices"][0]["last_result"]["ok"] is True


async def test_the_end_of_the_server_does_not_wait_for_the_next_try(
    make_api: ApiFactory, service: PushServer, phone: Phone, monkeypatch: pytest.MonkeyPatch
) -> None:
    pause, waiting = push._pause, asyncio.Event()

    async def noted(wake: asyncio.Event, seconds: float) -> None:
        waiting.set()
        await pause(wake, seconds)

    monkeypatch.setattr(push, "_pause", noted)
    service.answers = [answer(429, "Retry-After: 3600")]
    async with make_api(push_hosts=[service.url]) as api:
        await register(api, phone)
        notify(api)
        await asyncio.wait_for(waiting.wait(), 10)
        started = time.monotonic()
        await api.app.state.push.close()
        assert time.monotonic() - started < 1
    assert len(service.requests) <= 2


async def test_no_answer_log_line_or_event_has_a_secret(
    make_api: ApiFactory,
    service: PushServer,
    phone: Phone,
    push_file: Path,
    monkeypatch: pytest.MonkeyPatch,
    waits: list[float],
    caplog: pytest.LogCaptureFixture,
    capfd: pytest.CaptureFixture[str],
) -> None:
    """At the lowest log level, with a push service that sends the address back, as Google does
    with its ``Location``, and with libraries whose errors quote what they were given."""
    caplog.set_level(logging.INFO)
    for name in ("reframe", "reframe_server", "asyncio", "uvicorn"):
        caplog.set_level(logging.DEBUG, logger=name)
    answers: list[str] = []
    handle = httpx.AsyncHTTPTransport.handle_async_request
    echo = [f"Location: {phone.endpoint}", f"X-Key: {phone.registration['p256dh']}"]
    patch = [{"op": "replace", "path": "/diagnostics/log_level", "value": "debug"}]
    async with make_api(push_hosts=[service.url]) as api:
        assert (await api.client.put("/api/settings", json=patch)).status_code == 200
        events = api.reframe.events.subscribe()
        async with (
            api.live() as live,
            httpx.AsyncClient(base_url=live.http_url, headers=api.client.headers) as client,
        ):

            async def call(method: str, path: str, **options: Any) -> httpx.Response:
                response = await client.request(method, path, **options)
                answers.append(response.text + repr(response.headers))
                return response

            await call("POST", "/api/push/devices", json=phone.registration | {"name": []})
            await call("POST", "/api/push/devices", json=phone.registration | {"auth": "AAAA"})
            created = await call("POST", "/api/push/devices", json=phone.registration)
            test = f"/api/push/devices/{created.json()['id']}/test"
            for status in (201, 302, 403, 429, 500):
                service.answers = [answer(status, *echo)]
                assert (await call("POST", test)).status_code == 200
                notify(api)
                await sent(api)
            service.answers = [hang_up]
            await call("POST", test)
            for error in (
                ValueError(f"{phone.endpoint} {phone.registration}"),
                httpx.InvalidURL(phone.endpoint),
                httpx.ConnectError(phone.endpoint),
                OSError(phone.endpoint),
                RuntimeError(saved(push_file)["vapid_private_key"]),
            ):

                async def fail(
                    transport: httpx.AsyncHTTPTransport,
                    request: httpx.Request,
                    error: Exception = error,
                ) -> httpx.Response:
                    if request.url.port == live.port:  # the client of this test
                        return await handle(transport, request)
                    raise error

                with monkeypatch.context() as broken:
                    broken.setattr(httpx.AsyncHTTPTransport, "handle_async_request", fail)
                    result = (await call("POST", test)).json()["last_result"]
                    assert type(error).__name__ in result["problem"]
                    notify(api)
                    await sent(api)
            await call("GET", "/api/push")
            service.answers = [answer(410, *echo)]
            assert (await call("POST", test)).status_code == 409
            await call("POST", test)
        log_file = (api.reframe.data_dir / "logs" / "reframe.log").read_text(encoding="utf-8")
        published = []
        while (event := events.get_nowait()) is not None:
            published.append(event.model_dump_json())
        document = saved(push_file)
    printed = capfd.readouterr()
    texts = [*answers, *published, caplog.text, log_file, printed.out, printed.err]
    assert "Redmi 12" in log_file
    assert "answered with status 403" in caplog.text
    for secret in [*secrets_of(phone), document["vapid_private_key"], document["login"]]:
        assert [text for text in texts if secret in text] == []


def test_the_objects_of_the_sender_do_not_show_the_address_or_the_keys() -> None:
    phone = Phone("https://push.example" + PATH)
    device = push._SavedDevice(id=UNKNOWN, created_at=datetime.now(UTC), **phone.registration)
    for secret in secrets_of(phone):
        assert secret not in repr(device)


@pytest.mark.parametrize(
    ("entry", "accepted", "refused"),
    [
        ("ntfy.home", "https://ntfy.home/up?up=1", "http://ntfy.home/up"),
        ("NTFY.Home.", "https://ntfy.home/up", "https://ntfy.home:8443/up"),
        ("ntfy.home:8443", "https://ntfy.home:8443/up", "https://ntfy.home/up"),
        ("https://ntfy.home", "https://NTFY.home.:443/up", "https://a.ntfy.home/up"),
        ("http://ntfy.home", "http://ntfy.home/up", "https://ntfy.home/up"),
        ("http://ntfy.home:80", "http://ntfy.home/up", "http://ntfy.home:8080/up"),
        ("http://10.0.0.2:8080", "http://10.0.0.2:8080/up", "http://10.0.0.2/up"),
        ("http://[fd00:0::1]:8080", "http://[fd00::1]:8080/up", "http://[fd00::2]:8080/up"),
    ],
)
def test_the_administrator_adds_push_services(entry: str, accepted: str, refused: str) -> None:
    origins = ServerConfig(auth="none", push_hosts=[entry]).push_origins
    assert url_origin(accepted) in origins
    assert url_origin(refused) not in origins
    assert {"https://fcm.googleapis.com", "https://ntfy.sh"} < origins


@pytest.mark.parametrize(
    "entry",
    [
        "",
        " ",
        "*",
        "*.ntfy.home",
        "ntfy.home/up",
        "https://ntfy.home/",
        "https://ntfy.home?x",
        "https://ntfy.home#x",
        "https://user@ntfy.home",
        "ftp://ntfy.home",
        "ntfy.home:port",
        "ntfy.home:99999",
        "::1",
        "ntfy home",
    ],
)
def test_an_entry_that_names_no_host_is_a_configuration_error(
    entry: str, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(ValidationError, match="REFRAME_PUSH_HOSTS"):
        ServerConfig(auth="none", push_hosts=["ntfy.sh", entry])
    monkeypatch.setenv("REFRAME_PUSH_HOSTS", json.dumps([entry]))
    assert main(["--auth", "none"]) == 2
    assert "REFRAME_PUSH_HOSTS" in capsys.readouterr().err


def test_the_error_does_not_show_a_password_of_an_entry(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("REFRAME_PUSH_HOSTS", '["https://user:hunter2@ntfy.home"]')
    assert main(["--auth", "none"]) == 2
    error = capsys.readouterr().err
    assert "ntfy.home" in error
    assert "hunter2" not in error


def test_the_variable_is_a_json_list(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("REFRAME_PUSH_HOSTS", '["ntfy.home", "http://10.0.0.2:8080"]')
    origins = ServerConfig(auth="none").push_origins
    assert {"https://ntfy.home", "http://10.0.0.2:8080"} < origins
