"""The OpenAPI document also carries models that no route's request or answer names, because
the generated TypeScript types must cover them: the messages of ``WS /api/events``, and the
``result`` and ``error_data`` of the tasks of the FFmpeg builds."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import FastAPI
from pydantic import Field, RootModel

from reframe.models import ToolBuildSwitch, ToolFetchResult, UnknownArchive
from reframe_server.events import AuthMessage, DetachMessage, EventMessage, Heartbeat, Hello

__all__ = ["ClientMessage", "ServerMessage", "install"]


class ClientMessage(RootModel[Annotated[AuthMessage | DetachMessage, Field(discriminator="type")]]):
    """A message of ``WS /api/events`` from the client; ``type`` tells which. The first one is
    an ``AuthMessage``."""


class ServerMessage(
    RootModel[Annotated[Hello | EventMessage | Heartbeat, Field(discriminator="type")]]
):
    """A message of ``WS /api/events`` from the server; ``type`` tells which."""


async def _event_messages(message: ClientMessage) -> ServerMessage:
    raise NotImplementedError


async def _build_task_data() -> ToolFetchResult | ToolBuildSwitch | UnknownArchive:
    raise NotImplementedError


def install(app: FastAPI) -> None:
    """Add those models to the components of ``app``'s OpenAPI document.

    They are generated as webhooks, so FastAPI names them in the same pass as the route
    models (one schema per model); the webhooks themselves are then left out of the document.
    """
    app.webhooks.add_api_route(
        "event-messages",
        _event_messages,
        methods=["POST"],
        response_model=ServerMessage,
        operation_id="events_messages",
    )
    app.webhooks.add_api_route(
        "build-task-data", _build_task_data, methods=["POST"], operation_id="tasks_build_data"
    )
    generate = app.openapi

    def openapi() -> dict[str, Any]:
        document = generate()
        document.pop("webhooks", None)
        return document

    app.openapi = openapi  # type: ignore[method-assign]
