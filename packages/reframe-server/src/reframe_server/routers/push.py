"""The phones that get push messages: the server's public key, register, remove, test."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Request
from pydantic import Field, StringConstraints

from reframe.models.base import ReframeModel
from reframe_server.api import api_router
from reframe_server.errors import ProblemError
from reframe_server.push import PushDevice, PushService
from reframe_server.security import session_password

router = api_router("push")


def _push(request: Request) -> PushService:
    push: PushService | None = request.app.state.push
    if push is None:
        raise ProblemError(503, "server.closing", "The server is not running")
    return push


PushDep = Annotated[PushService, Depends(_push)]


class PushInfo(ReframeModel):
    """What a phone needs to register, and the phones that did."""

    public_key: str
    """The server's VAPID key: the uncompressed point of P-256 as base64url without padding."""
    devices: list[PushDevice]
    """In the order of their registration."""


class PushRegistration(ReframeModel):
    """The push address of a phone and its keys. No answer shows them again."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
    """Shown in the list of phones; cut after 100 characters."""
    endpoint: str = Field(repr=False)
    """The URL that the push service gave the phone."""
    p256dh: str = Field(repr=False)
    """The phone's public key: 65 bytes as base64url."""
    auth: str = Field(repr=False)
    """The phone's secret: 16 bytes as base64url."""
    id: str | None = None
    """The phone's id from an earlier registration: it keeps it with the new address. An id that
    the server does not know makes a new phone."""


@router.get("/push")
async def info(push: PushDep) -> PushInfo:
    """The public key and the registered phones. The first call makes the key."""
    public_key, devices = await push.info()
    return PushInfo(public_key=public_key, devices=devices)


@router.post("/push/devices", status_code=201)
async def register(body: PushRegistration, push: PushDep, request: Request) -> PushDevice:
    """Send the queue's notifications to this phone. The phone with the same ``id`` or
    ``endpoint`` gets the new values. A login made with an earlier password is refused."""
    return await push.register(
        body.name, body.endpoint, body.p256dh, body.auth, body.id, session_password(request)
    )


@router.delete("/push/devices/{device_id}", status_code=204)
async def remove(device_id: str, push: PushDep) -> None:
    """The phone gets no more messages."""
    await push.remove(device_id)


@router.post("/push/devices/{device_id}/test")
async def test(device_id: str, push: PushDep) -> PushDevice:
    """Send a test message with one try of at most 10 seconds. ``last_result`` of the answer says
    what came of it."""
    return await push.test(device_id)
