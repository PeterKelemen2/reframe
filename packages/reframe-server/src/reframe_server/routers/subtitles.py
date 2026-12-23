"""External subtitle files, sent by a browser or on the server, read before they are added to a
job."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Annotated

from fastapi import Query, Request
from pydantic import BaseModel, ConfigDict

from reframe.models import ExternalSubtitle, SubtitleFileInfo
from reframe.probe import ProbeError, ProbeErrorKind
from reframe.service import Reframe
from reframe_server import security, uploads
from reframe_server.api import api_router
from reframe_server.deps import ConfigDep, ReframeDep
from reframe_server.errors import ProblemError, probe_problem

router = api_router("subtitles")


class SubtitleInspectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", use_attribute_docstrings=True)

    path: str


@router.post("/subtitles/inspect", name="inspect")
async def inspect(
    body: SubtitleInspectRequest, reframe: ReframeDep, config: ConfigDep
) -> SubtitleFileInfo:
    """The format, event count and character encoding of a subtitle file. A file that a job
    cannot take (another type, or no subtitles FFmpeg can read) is a 422
    ``subtitles.unsupported`` problem; a missing file a 404 ``probe.not_found``."""
    return await _inspected(reframe, security.jail_subtitle(config, body.path))


@router.post(
    "/subtitles/upload",
    name="upload",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
        }
    },
)
async def upload(
    name: Annotated[str, Query(description="The file's own name, with its extension.")],
    request: Request,
    reframe: ReframeDep,
    config: ConfigDep,
) -> SubtitleFileInfo:
    """Keeps a subtitle file from the client's own device (the body is the file) and answers as
    ``subtitles/inspect``; its ``path`` can be a track's source. A file that a job cannot take is
    not kept. Over 64 MB is a 413 ``subtitles.too_large`` problem."""
    data = await uploads.read_limited(request.stream())
    folder = uploads.subtitle_folder(config)
    used = [
        track.source.path
        for job in reframe.queue.list()
        for track in job.settings.subtitles
        if isinstance(track.source, ExternalSubtitle)
    ]
    await asyncio.to_thread(uploads.prune, folder, used)
    path = await asyncio.to_thread(uploads.save, folder, name, data)
    try:
        return await _inspected(reframe, path)
    except ProblemError:
        await asyncio.to_thread(path.unlink, missing_ok=True)
        raise


async def _inspected(reframe: Reframe, path: Path) -> SubtitleFileInfo:
    result = await reframe.sources.inspect_subtitle(path)
    if not isinstance(result, ProbeError):
        return result
    if result.kind in (ProbeErrorKind.FAILED, ProbeErrorKind.INVALID_OUTPUT):
        raise ProblemError(
            422,
            "subtitles.unsupported",
            "The file is not a subtitle file that can be added",
            " ".join(part for part in (result.message, result.detail) if part),
        )
    raise probe_problem(result)
