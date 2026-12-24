"""Command-line entry point (needs the ``[cli]`` extra: typer, with rich). Each command runs
the core and prints its result for people, or as JSON with ``--json`` (JSON only on stdout).
A command's error is one ``error:`` line on stderr, never a traceback;
``REFRAME_TRACEBACK=1`` shows the traceback of an unexpected error.
"""

from __future__ import annotations

import asyncio
import contextlib
import dataclasses
import difflib
import io
import json
import logging
import os
import re
import signal
import sys
import tempfile
import time
from collections.abc import (
    AsyncIterator,
    Awaitable,
    Callable,
    Collection,
    Coroutine,
    Iterable,
    Mapping,
    Sequence,
)
from contextlib import asynccontextmanager
from pathlib import Path
from typing import TYPE_CHECKING, Annotated, Any, Literal, Protocol

import psutil
from pydantic import BaseModel

from reframe import __version__, languages, paths
from reframe.batch.grouping import episode_labels
from reframe.batch.report import ROW_ASCII, ROW_MARKS, matrix_lines
from reframe.batch.service import BatchService
from reframe.dimensions import TIMES
from reframe.events import EventBus, Subscription
from reframe.jobs import OutputClaims, find_media_files, has_errors
from reframe.models.batch import BatchGroup, BatchResolution, MatchLevel
from reframe.models.capabilities import CapabilitySnapshot, EncoderState, EncoderStatus
from reframe.models.draft import JobDraft
from reframe.models.events import (
    AppWarningEvent,
    CapabilitiesChangedEvent,
    JobProgressEvent,
    JobStateEvent,
    PowerCountdownEvent,
    QueueChangedEvent,
    QueueProcessingEvent,
    ResyncEvent,
    TaskDoneEvent,
    TaskProgressEvent,
)
from reframe.models.issues import Severity, ValidationIssue
from reframe.models.job import JobSettings
from reframe.models.media import (
    AudioStream,
    BitrateInfo,
    BitrateSource,
    ColorInfo,
    Disposition,
    FieldOrder,
    HdrFormat,
    HdrInfo,
    MediaSource,
    RoleEvidence,
    SubtitleStream,
    TrackRoleInfo,
    VideoStream,
)
from reframe.models.naming import NameResult, NamingOptions
from reframe.models.plan import EncodePlan
from reframe.models.preset import Preset
from reframe.models.queue import JobProgress, JobState, QueueJob
from reframe.models.releases import NvencTestedBuild, ToolRelease
from reframe.models.tasks import TaskInfo, TaskState
from reframe.models.text import json_text
from reframe.models.tools import (
    InstalledToolBuild,
    ToolBuildOffer,
    ToolBuilds,
    ToolBuildSwitch,
    ToolFetchResult,
    ToolInfo,
    ToolName,
    ToolOrigin,
    ToolSet,
)
from reframe.platform.longpath import missing_text
from reframe.presets import ConflictPolicy, ImportResult
from reframe.queue import (
    ACTIVE,
    ENDED,
    JobStateError,
    QueueError,
    QueueLike,
    UnknownJobError,
    read_saved_queue,
)
from reframe.queue.errors import encoder_unavailable
from reframe.queue.lock import LOCK_FILE
from reframe.queue.logs import log_file
from reframe.service import HeldBuilds, ProbeError, ProbeErrorKind, Reframe
from reframe.textfile import NotARegularFileError, open_regular
from reframe.tools import fetch as fetch_module
from reframe.tools import install as install_module
from reframe.tools import releases as releases_module
from reframe.tools.__main__ import status_lines
from reframe.tools.builds import (
    BUILD_NOT_INSTALLED,
    PATH_OVERRIDES_BUILD,
    PLATFORMS,
    host_platform,
)
from reframe.tools.fetch import (
    ARCHIVE_UNKNOWN,
    FETCH_OFFLINE,
    FetchError,
    choose_build,
    load_manifest,
)
from reframe.tools.releases import RELEASE_UNKNOWN
from reframe.tools.versions import parse_ffmpeg_version

if TYPE_CHECKING:
    from reframe.capabilities import CapabilityService
    from reframe.remote import RemoteQueue, RemoteTools

#: Set to ``1`` to run the jobs of ``encode`` and ``batch`` in the command's own process, as
#: ``--in-process`` does.
IN_PROCESS_ENV = "REFRAME_IN_PROCESS"

try:  # the [cli] extra; main() says so when it is missing
    import typer
    from rich import box
    from rich.console import Console
    from rich.live import Live
    from rich.progress import BarColumn, Progress, TaskID, TextColumn
    from rich.table import Table
    from rich.text import Text
except ImportError:  # pragma: no cover - depends on the installed extras
    _CLI_EXTRA = False
else:
    _CLI_EXTRA = True
    #: ``--preset NAME`` of ``plan``, ``encode`` and ``name``.
    _PresetOption = Annotated[
        str | None,
        typer.Option(
            "--preset",
            "-p",
            metavar="NAME",
            help="Preset name or id (without case). Default: the default preset.",
        ),
    ]
    #: ``-o OUT`` of ``plan`` and ``encode``.
    _OutputOption = Annotated[
        Path | None,
        typer.Option(
            "--output",
            "-o",
            metavar="OUT",
            help="Output file (manual name; without an extension the container's is added), "
            "or an existing folder for the template name. Only with a single file.",
        ),
    ]
    _RecursiveOption = Annotated[
        bool,
        typer.Option("--recursive", "-r", help="Also search the subfolders of folders."),
    ]
    _DetachOption = Annotated[
        bool,
        typer.Option(
            "--detach",
            help="Queue the jobs in the Reframe server, start them, print their ids and "
            "end: they run on without this command (reframe queue list follows them).",
        ),
    ]
    _InProcessOption = Annotated[
        bool,
        typer.Option(
            "--in-process",
            envvar=IN_PROCESS_ENV,
            help="Run the jobs in this process instead of the Reframe server that every "
            "Reframe program of this data folder shares. They are saved only when no other "
            "process owns the queue, and the queue's parallel limit counts them apart.",
        ),
    ]
    #: The job arguments of ``reframe queue``.
    _JobRefs = Annotated[
        list[str] | None,
        typer.Argument(help="Job ids, or the start of each.", metavar="[ID…]", show_default=False),
    ]
    _JobRef = Annotated[str, typer.Argument(help="A job id, or its start.", metavar="ID")]
    _All = Annotated[bool, typer.Option("--all", help="Every job (instead of IDs).")]
    _BuildId = Annotated[str, typer.Argument(help='An id of "reframe tools list".', metavar="ID")]

__all__ = [
    "EXIT_FAILED",
    "EXIT_INTERRUPTED",
    "EXIT_NOT_FOUND",
    "EXIT_NO_TOOL",
    "EXIT_OK",
    "EXIT_USAGE",
    "QueueLike",
    "build_app",
    "get_queue",
    "main",
]

EXIT_OK = 0
#: What a command returns when something failed (its epilog lists the codes).
EXIT_FAILED = 1
EXIT_USAGE = 2
EXIT_NOT_FOUND = 3
#: No usable ffprobe (a probe), or no usable ffmpeg (``reframe encoders``).
EXIT_NO_TOOL = 4
#: 128 + SIGINT, what shells report for a Ctrl+C.
EXIT_INTERRUPTED = 130
#: Set to ``1`` to get the traceback of an unexpected error instead of one ``error:`` line.
TRACEBACK_ENV = "REFRAME_TRACEBACK"

_EXIT_HELP = (
    "Exit codes: 0 probed; 1 ffprobe could not read the file; 2 usage error; "
    "3 file missing or unreadable; 4 no usable ffprobe."
)

_EXIT_HELP_ENCODERS = "Exit codes: 0 done; 4 no usable ffmpeg; 130 interrupted (Ctrl+C)."
_EXIT_HELP_PLAN = (
    "Exit codes: 0 the command is printed; 1 the job has errors, or ffprobe could not read the "
    "file; 2 usage error or unknown preset; 3 file missing or unreadable; 4 no usable ffprobe."
)
_EXIT_HELP_ENCODE = (
    "Exit codes: 0 every job done; 1 a job failed, was cancelled or was not queued; 2 usage "
    "error, unknown preset, or -o with several files; 3 a path does not exist, or no media "
    "files; 130 interrupted (Ctrl+C: the jobs are cancelled first)."
)
_EXIT_HELP_NAME = (
    "Exit codes: 0 named; 1 a name has errors; 2 usage error or a bad template; 3 no media files."
)
_EXIT_HELP_BATCH = (
    "Exit codes: 0 every file resolved without errors (--dry-run) or every job done; 1 a file "
    "has errors, cannot be read, or a job failed, was cancelled or was not queued; 2 usage "
    "error or unknown preset; 3 a path does not exist, or no media files; 130 interrupted "
    "(Ctrl+C: the jobs are cancelled first)."
)

_EXIT_BY_KIND = {
    ProbeErrorKind.NOT_FOUND: EXIT_NOT_FOUND,
    ProbeErrorKind.NOT_A_FILE: EXIT_NOT_FOUND,
    ProbeErrorKind.UNREADABLE: EXIT_NOT_FOUND,
    ProbeErrorKind.TOOL_FAILED: EXIT_NO_TOOL,
}


#: The dash for "no value".
NONE = "—"

_BITRATE_SOURCE = {
    BitrateSource.STREAM: "stream",
    BitrateSource.STATS_TAG: "stats tag",
    BitrateSource.ESTIMATED: "estimated",
    BitrateSource.MEASURED: "measured",
    BitrateSource.UNKNOWN: "unknown",
}

_PRIMARIES = {
    "bt709": "BT.709",
    "bt2020": "BT.2020",
    "smpte170m": "BT.601 NTSC",
    "bt470bg": "BT.601 PAL",
    "bt470m": "BT.470 M",
    "smpte240m": "SMPTE 240M",
    "smpte431": "DCI-P3",
    "smpte432": "Display P3",
    "film": "Film",
}

_SCAN = {
    FieldOrder.PROGRESSIVE: "progressive",
    FieldOrder.TOP_FIRST: "interlaced TFF",
    FieldOrder.BOTTOM_FIRST: "interlaced BFF",
}

_TRANSFERS = {
    "smpte2084": "PQ",
    "arib-std-b67": "HLG",
    "bt709": "BT.709",
    "smpte170m": "BT.601",
    "bt470bg": "BT.601",
    "bt2020-10": "BT.2020",
    "bt2020-12": "BT.2020",
    "iec61966-2-1": "sRGB",
    "linear": "linear",
}

#: Disposition flags in display order, with their labels (``attached_pic`` is never shown:
#: cover art is listed separately).
_FLAGS: tuple[tuple[str, str], ...] = (
    ("default", "default"),
    ("forced", "forced"),
    ("hearing_impaired", "hearing impaired"),
    ("visual_impaired", "visual impaired"),
    ("original", "original"),
    ("comment", "commentary"),
    ("dub", "dub"),
    ("descriptions", "descriptions"),
    ("captions", "captions"),
    ("clean_effects", "clean effects"),
    ("lyrics", "lyrics"),
    ("karaoke", "karaoke"),
    ("non_diegetic", "non-diegetic"),
    ("metadata", "metadata"),
    ("dependent", "dependent"),
    ("still_image", "still image"),
    ("timed_thumbnails", "timed thumbnails"),
    ("multilayer", "multilayer"),
)

_ROLE_NAMES = {
    "main": "Main",
    "commentary": "Commentary",
    "description": "Audio description",
    "music": "Music only",
    "sdh": "SDH",
    "forced": "Forced",
    "signs": "Signs & Songs",
}

ROLE_LEGEND = "[Role] = set by a flag in the file; (Role?) = guessed from the title or layout."


def fmt_int(value: int) -> str:
    """``3912345`` → ``3 912 345`` (space as the thousands separator)."""
    return f"{value:,}".replace(",", " ")


def fmt_bps(bps: int) -> str:
    """Bits per second as ``kb/s``: ``2104000`` → ``2 104 kb/s``, ``1500`` → ``1.5 kb/s``."""
    kbps = bps / 1000
    if kbps < 10:
        return f"{kbps:.1f} kb/s".replace(".0 ", " ")
    return f"{fmt_int(round(kbps))} kb/s"


def fmt_bitrate(info: BitrateInfo) -> str:
    """``2 104 kb/s (stats tag)``, ``— (unknown)``."""
    if info.value is None:
        return f"{NONE} (unknown)"
    return f"{fmt_bps(info.value)} ({_BITRATE_SOURCE[info.source]})"


def fmt_duration(seconds: float | None) -> str:
    """``5025.5`` → ``1:23:45.500``; ``None`` → ``—``."""
    if seconds is None:
        return NONE
    millis = round(seconds * 1000)
    hours, rest = divmod(millis, 3_600_000)
    minutes, rest = divmod(rest, 60_000)
    secs, millis = divmod(rest, 1000)
    return f"{hours}:{minutes:02d}:{secs:02d}.{millis:03d}"


def fmt_size(size: int | None) -> str:
    """``378781`` → ``369.9 KiB (378 781 bytes)``."""
    if size is None:
        return NONE
    if size < 1024:
        return f"{size} bytes"
    value = float(size)
    for unit in ("KiB", "MiB", "GiB", "TiB"):
        value /= 1024
        if value < 1024 or unit == "TiB":
            break
    return f"{value:.1f} {unit} ({fmt_int(size)} bytes)"


def fmt_number(value: float, places: int = 3) -> str:
    """``23.976023`` → ``23.976``, ``25.0`` → ``25``."""
    return f"{value:.{places}f}".rstrip("0").rstrip(".")


def fmt_sample(rate: int | None, depth: int | None) -> str:
    """``48 kHz / 24-bit``, ``44.1 kHz``, ``—``."""
    parts = []
    if rate is not None:
        parts.append(f"{fmt_number(rate / 1000, 1)} kHz")
    if depth is not None:
        parts.append(f"{depth}-bit")
    return " / ".join(parts) or NONE


def fmt_channels(stream: AudioStream) -> str:
    """``5.1(side), 6 ch``; ``2 ch`` when there is no layout."""
    count = f"{stream.channels} ch"
    return f"{stream.channel_layout}, {count}" if stream.channel_layout else count


def fmt_language(tag: str | None) -> str:
    """``jpn Japanese``; ``—`` when the track has no language tag."""
    if not tag:
        return NONE
    if languages.normalize(tag) is None:
        return f"{tag} (unknown code)"
    return f"{tag} {languages.english_name(tag)}"


def fmt_flags(disposition: Disposition) -> list[str]:
    """The set disposition flags, as labels: ``["default", "hearing impaired"]``."""
    return [label for name, label in _FLAGS if getattr(disposition, name)]


def fmt_hdr(hdr: HdrInfo | None) -> str:
    """``HDR10``, ``HDR10+``, ``Dolby Vision 8.1 + HDR10``, ``SDR``."""
    if hdr is None or not hdr.formats:
        return "SDR"
    names = []
    for fmt in hdr.formats:
        name = fmt.label
        dovi = hdr.dolby_vision
        if fmt is HdrFormat.DOLBY_VISION and dovi is not None:
            name += f" {dovi.profile}"
            if dovi.bl_signal_compatibility_id:
                name += f".{dovi.bl_signal_compatibility_id}"
        names.append(name)
    return " + ".join(names)


def fmt_color(color: ColorInfo) -> str | None:
    """``BT.2020 PQ``, ``BT.2020 HLG``, ``BT.709``; ``None`` when nothing is tagged."""
    parts = []
    primaries = _PRIMARIES.get(color.primaries or "", color.primaries)
    if primaries:
        parts.append(primaries)
    transfer = _TRANSFERS.get(color.transfer or "", color.transfer)
    if transfer and transfer not in parts:
        parts.append(transfer)
    return " ".join(parts) or None


def video_line(stream: VideoStream) -> str:
    """The stream as one line: ``HEVC Main 10 · 3840×2160 · 23.976 fps · HDR10 · BT.2020 PQ``."""  # noqa: RUF002
    parts = [stream.display_codec or stream.codec or "unknown codec"]
    parts.append(f"{stream.width}{TIMES}{stream.height}")
    avg, base = stream.avg_frame_rate, stream.frame_rate
    if not stream.vfr:
        rate = avg or base
        if rate is not None and rate.num > 0:
            parts.append(f"{fmt_number(float(rate))} fps")
    elif avg is not None and avg.num > 0:
        parts.append(f"{fmt_number(float(avg))} fps average (VFR)")
    elif base is not None and base.num > 0:
        parts.append(f"VFR (base {fmt_number(float(base))} fps)")
    else:
        parts.append("VFR")
    parts.append(fmt_hdr(stream.hdr))
    color = fmt_color(stream.color)
    if color:
        parts.append(color)
    return " · ".join(parts)


def video_details(stream: VideoStream) -> str:
    """The second video line: depth, pixel format, scan, aspect, light levels, bit rate."""
    parts = []
    if stream.bit_depth:
        parts.append(f"{stream.bit_depth}-bit {stream.pix_fmt or ''}".strip())
    elif stream.pix_fmt:
        parts.append(stream.pix_fmt)
    scan = _SCAN.get(stream.field_order)
    if scan:
        parts.append(scan)
    if stream.sar is not None:
        parts.append(f"SAR {stream.sar.num}:{stream.sar.den}")
    if stream.dar is not None:
        parts.append(f"DAR {stream.dar.num}:{stream.dar.den}")
    if stream.vfr and stream.frame_rate is not None and stream.avg_frame_rate is not None:
        # The base rate when the line shows the average (else the line shows the base).
        parts.append(f"base rate {fmt_number(float(stream.frame_rate))} fps")
    if stream.rotation:
        parts.append(f"rotated {stream.rotation}°")
    hdr = stream.hdr
    if hdr is not None and hdr.mastering_display is not None:
        md = hdr.mastering_display
        parts.append(
            f"mastering {fmt_number(md.min_luminance, 4)}-{fmt_number(md.max_luminance)} cd/m²"
        )
    if hdr is not None and hdr.content_light is not None:
        cll = hdr.content_light
        parts.append(f"MaxCLL {cll.max_cll} / MaxFALL {cll.max_fall}")
    if stream.closed_captions:
        parts.append("closed captions")
    parts.append(f"bitrate {fmt_bitrate(stream.bitrate)}")
    if stream.language:
        parts.append(f"lang {fmt_language(stream.language)}")
    if stream.title:
        parts.append(f'"{stream.title}"')
    flags = fmt_flags(stream.disposition)
    if flags:
        parts.append(f"flags: {', '.join(flags)}")
    return " · ".join(parts)


def role_badge(role: TrackRoleInfo) -> str:
    """``[Commentary]`` when a disposition flag sets the role, ``(Commentary?)`` when a title
    keyword or the track layout suggests it."""
    name = _ROLE_NAMES.get(role.role.value, role.role.value)
    return f"[{name}]" if role.evidence is RoleEvidence.FLAG else f"({name}?)"


def fmt_events(stream: SubtitleStream) -> str:
    """``212 (stats tag)``, ``8 (3 forced)``, ``— (unknown)``."""
    if stream.event_count is None:
        return f"{NONE} (unknown)"
    text = fmt_int(stream.event_count)
    notes = []
    if stream.event_count_source is not None:
        notes.append(stream.event_count_source.replace("_", " "))
    if stream.forced_event_count is not None:
        notes.append(f"{stream.forced_event_count} forced")
    return f"{text} ({', '.join(notes)})" if notes else text


def origin_text(info: ToolInfo) -> str:
    """Where a tool path came from, for messages: ``REFRAME_FFPROBE``, ``PATH``, …"""
    if info.origin is ToolOrigin.ENV:
        where = f"set by {info.env_var}"
    elif info.origin is ToolOrigin.SETTINGS:
        where = "set in Settings > Tools"
    elif info.origin is ToolOrigin.BUNDLED:
        where = "bundled build"
    elif info.origin is ToolOrigin.PATH:
        where = "found on PATH"
    else:
        where = "not found anywhere"
    if info.next_to_ffmpeg:
        where += ", next to ffmpeg"
    return f"{where}: {info.path}" if info.path is not None else where


#: C0 and C1 control characters and DEL, each shown as U+FFFD by :func:`printable`.
_CONTROLS = dict.fromkeys([*range(0x20), *range(0x7F, 0xA0)], "\ufffd")


def printable(text: str) -> str:
    """``text`` for the terminal: the bytes of a file name that is not valid UTF-8
    (``os.fsdecode`` keeps them as lone surrogates, U+DCFF) and every control character (C0
    with the line break and the tab, DEL, C1) shown as U+FFFD. A UTF-8 stream cannot take a
    lone surrogate, and a control character from a file or a name (``ESC [31m``, ``ESC ]0;``,
    a line break in a preset name) would change the terminal or the layout."""
    try:
        text = text.encode("utf-8", "surrogateescape").decode("utf-8", "replace")
    except UnicodeEncodeError:  # other lone surrogates (a broken UTF-16 name on Windows)
        text = text.encode("utf-8", "replace").decode("utf-8")
    return text.translate(_CONTROLS)


def display_path(path: Path | str) -> str:
    """A path for the human output (:func:`printable`)."""
    return printable(str(path))


def _one_line(text: str) -> str:
    """``text`` as one line: runs of white space (line breaks, tabs) become one space, then
    :func:`printable`."""
    return printable(" ".join(text.split()))


def _not_usable(info: ToolInfo) -> str:
    return (
        f"{info.name} is not usable ({info.status.value}, {origin_text(info)}): "
        f"{info.reason or 'no reason given'}"
    )


def error_message(error: ProbeError, ffprobe: ToolInfo | None) -> str:
    """The one-line error for a failed probe."""
    if error.kind is ProbeErrorKind.TOOL_FAILED and ffprobe is not None:
        if not ffprobe.usable:
            return _one_line(f"error: {_not_usable(ffprobe)}")
        return _one_line(
            f"error: ffprobe ({origin_text(ffprobe)}) could not be started: "
            f"{error.detail or error.message}"
        )
    message = f"error: {error.path}: {error.message}"
    if error.detail:
        message += f" ({error.detail})"
    return _one_line(message)


#: Indent of the lines under a section title.
_INDENT = 2


def _text(value: str | None, style: str = "") -> Text:
    """A table cell (:func:`printable`: track titles come from the file)."""
    return Text(printable(value) if value else NONE, style=style)


def _badges(roles: Sequence[TrackRoleInfo]) -> Text:
    badges = Text()
    for i, role in enumerate(roles):
        if i:
            badges.append(" ")
        solid = role.evidence is RoleEvidence.FLAG
        badges.append(role_badge(role), style="bold cyan" if solid else "cyan")
    return badges


def _roles_cell(
    roles: Sequence[TrackRoleInfo], disposition: Disposition, extra: Iterable[str] = ()
) -> Text:
    """The "Role & flags" cell: the badges, then the set flags (and the audio delay)."""
    lines = [_badges(roles)] if roles else []
    items = [*fmt_flags(disposition), *extra]
    if items:
        lines.append(Text(", ".join(items), style="yellow"))
    return Text("\n").join(lines)


def _rows(console: Console, rows: Iterable[tuple[str, str | None]], width: int) -> None:
    """``key value`` rows under a section title, ``key`` padded to ``width``; rows without a
    value are left out."""
    for key, value in rows:
        if value is not None:
            first = f"{'':{_INDENT}}{key:<{width}} "
            _indented(console, Text(printable(value)), _INDENT + width + 1, first=first)


def _table(columns: Sequence[str]) -> Table:
    table = Table(box=box.SQUARE, show_lines=True, header_style="bold")
    for name in columns:
        table.add_column(name, justify="right" if name == "#" else "left", overflow="fold")
    return table


def _audio_table(streams: Sequence[AudioStream]) -> Table:
    table = _table(
        ("#", "Lang", "Name", "Codec", "Channels", "Rate / depth", "Bitrate", "Role & flags")
    )
    for s in streams:
        codec = _text(s.display_codec or s.codec, "bold")
        if s.lossless:
            codec.append(" lossless", style="dim")
        delay = (
            [f"delay {round(s.delay * 1000):+d} ms"] if s.delay and round(s.delay * 1000) else []
        )
        table.add_row(
            _text(str(s.index)),
            _text(fmt_language(s.language)),
            _text(s.title),
            codec,
            _text(fmt_channels(s)),
            _text(fmt_sample(s.sample_rate, s.bit_depth)),
            _text(fmt_bitrate(s.bitrate)),
            _roles_cell(s.roles, s.disposition, delay),
        )
    return table


def _subtitle_table(streams: Sequence[SubtitleStream]) -> Table:
    table = _table(("#", "Lang", "Name", "Format", "Type", "Events", "Role & flags"))
    for s in streams:
        kind: str = s.subtitle_kind
        if s.width and s.height:
            kind += f" {s.width}{TIMES}{s.height}"
        table.add_row(
            _text(str(s.index)),
            _text(fmt_language(s.language)),
            _text(s.title),
            _text(s.display_codec or s.codec, "bold"),
            _text(kind),
            _text(fmt_events(s)),
            _roles_cell(s.roles, s.disposition),
        )
    return table


def _evidence_lines(streams: Sequence[AudioStream | SubtitleStream]) -> list[Text]:
    """``#3  [Commentary]  disposition comment``: the tooltip of each badge."""
    lines = []
    for s in streams:
        for role in s.roles:
            line = Text(f"#{s.index}  ")
            line.append_text(_badges([role]))
            line.append(printable(f"  {role.detail or role.evidence.value}"), style="dim")
            lines.append(line)
    return lines


def _plural(count: int, word: str) -> str:
    return f"{count} {word}" if count == 1 else f"{count} {word}s"


def _indented(console: Console, line: Text, indent: int = _INDENT, first: str = "") -> None:
    """Print ``line`` indented by ``indent`` spaces after the prefix ``first`` (which replaces
    the indent on the first line). Wrapped parts keep the indent; no trailing spaces."""
    lead = max(indent, len(first))
    width = max(console.width - lead, 20)
    for i, part in enumerate(line.wrap(console, width, overflow="fold")):
        part.rstrip()
        prefix = Text(first.ljust(lead) if i == 0 and first else " " * lead, style="dim")
        console.print(prefix + part, overflow="fold", soft_wrap=True)


def _section(console: Console, title: str) -> None:
    console.print()
    console.print(Text(title, style="bold"))


def render_source(source: MediaSource, console: Console) -> None:
    """Print the human form of ``reframe probe``."""
    c = source.container
    console.print(Text(display_path(source.ref.path.name), style="bold"))
    container = c.display_name or c.format_name or NONE
    if c.format_long_name:
        container += f" ({c.format_long_name})"
    counts = [
        _plural(len(source.video), "video track"),
        _plural(len(source.audio), "audio track"),
        _plural(len(source.subtitles), "subtitle track"),
        _plural(len(source.attachments), "attachment"),
    ]
    rows = [
        ("Path", str(source.ref.path)),
        ("Container", container),
        ("Title", c.title),
        ("Duration", fmt_duration(c.duration)),
        ("Size", fmt_size(c.size)),
        ("Bitrate", fmt_bps(c.bitrate) if c.bitrate is not None else NONE),
        ("Tracks", " · ".join(counts)),
        ("Chapters", str(len(source.chapters))),
        ("Probed by", f"ffprobe {source.probe_tool}" if source.probe_tool else None),
    ]
    _rows(console, rows, 10)

    _section(console, f"Video ({len(source.video)})")
    if not source.video:
        _indented(console, Text(NONE))
    for v in source.video:
        _indented(console, Text.assemble(f"#{v.index}  ", (printable(video_line(v)), "bold")))
        _indented(console, Text(printable(video_details(v)), style="dim"), _INDENT + 4)

    _section(console, f"Audio ({len(source.audio)})")
    if source.audio:
        console.print(_audio_table(source.audio))
    _section(console, f"Subtitles ({len(source.subtitles)})")
    if source.subtitles:
        console.print(_subtitle_table(source.subtitles))

    evidence = _evidence_lines([*source.audio, *source.subtitles])
    if evidence:
        _section(console, "Role evidence")
        for line in evidence:
            _indented(console, line)
        _indented(console, Text(ROLE_LEGEND, style="dim"))

    _print_list(
        console,
        f"Attachments ({len(source.attachments)})",
        [
            f"#{a.index}  {a.filename or NONE} · {a.mimetype or a.codec or NONE} · "
            f"{fmt_bytes(a.size)}"
            for a in source.attachments
        ],
    )
    _print_list(
        console,
        f"Cover art ({len(source.cover_art)})",
        [
            f"#{p.index}  {(p.codec or NONE).upper()}"
            + (f" {p.width}{TIMES}{p.height}" if p.width and p.height else "")
            + (f" · {p.filename}" if p.filename else "")
            for p in source.cover_art
        ],
    )
    _print_list(
        console,
        f"Data streams ({len(source.data)})",
        [
            f"#{d.index}  {d.codec or d.codec_tag or NONE}" + (f" · {d.title}" if d.title else "")
            for d in source.data
        ],
    )
    _print_list(
        console,
        f"Chapters ({len(source.chapters)})",
        [
            f"{ch.index + 1:>2}  {fmt_duration(ch.start)}  {ch.title or NONE}"
            for ch in source.chapters
        ],
        limit=CHAPTER_LIMIT,
    )
    _print_list(console, f"Warnings ({len(source.warnings)})", source.warnings, style="yellow")


#: Chapters listed by ``reframe probe`` (the rest is counted).
CHAPTER_LIMIT = 50


def _print_list(
    console: Console, title: str, items: Sequence[str], *, limit: int = 0, style: str = ""
) -> None:
    if not items:
        return
    _section(console, title)
    shown = items[:limit] if limit else items
    for item in shown:
        _indented(console, Text(printable(item), style=style))
    if len(items) > len(shown):
        _indented(console, Text(f"… and {len(items) - len(shown)} more", style="dim"))


def _jsonable(value: object) -> object:
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json")
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_jsonable(v) for v in value]
    return value


def _write_json(value: object) -> None:
    """``value`` (models, and lists and dicts of them) as JSON on stdout: ``\\uXXXX`` escapes
    for a byte of a file name that is not UTF-8, and for every character that is not ASCII
    when stdout is not UTF-8."""
    encoding = (getattr(sys.stdout, "encoding", None) or "utf-8").lower().replace("_", "-")
    text = json_text(_jsonable(value), ensure_ascii=encoding not in ("utf-8", "utf8"), indent=2)
    sys.stdout.write(text + "\n")
    sys.stdout.flush()


async def run_probe(file: Path, *, as_json: bool) -> int:
    """``reframe probe``: probe ``file``, print it, return the exit code."""
    async with open_reframe() as app:
        outcome = await app.sources.probe(file)
        if isinstance(outcome, ProbeError):
            return await _probe_failed(app, outcome)
    if as_json:
        _write_json(outcome)
    else:
        render_source(outcome, make_console())
    return EXIT_OK


_MISSING = "the file or folder does not exist."

#: Width for the human output when neither stdout, stdin nor stderr is a terminal and
#: ``COLUMNS`` is not set (CI logs, ``subprocess``): wider than rich's 80, so that the tables
#: do not wrap.
DEFAULT_PIPE_WIDTH = 120


def make_console() -> Console:
    """The console for the human output. rich decides colour (none when stdout is not a
    terminal or ``NO_COLOR`` is set) and the box style (ASCII when stdout is not UTF-8).

    rich's legacy Windows console mode (no VT support) is used only when stdout is a
    terminal: for a pipe it would only make the lines one column shorter.
    """
    width = None
    if not os.environ.get("COLUMNS", "").strip() and not any(_isatty(fd) for fd in (0, 1, 2)):
        width = DEFAULT_PIPE_WIDTH
    stdout_isatty = getattr(sys.stdout, "isatty", None)
    legacy = None if callable(stdout_isatty) and stdout_isatty() else False
    return Console(highlight=False, emoji=False, width=width, legacy_windows=legacy)


def _isatty(fd: int) -> bool:
    try:
        return os.isatty(fd)
    except OSError:  # pragma: no cover - a closed standard stream
        return False


def _error(message: str) -> None:
    """One ``error:`` line on stderr."""
    print(_one_line(f"error: {message}"), file=sys.stderr)


def _warn(message: str) -> None:
    """One ``warning:`` line on stderr."""
    print(_one_line(f"warning: {message}"), file=sys.stderr)


def _uncancel() -> None:
    """Take back the cancel request of the running task: it handles the Ctrl+C itself."""
    task = asyncio.current_task()
    if task is not None:
        task.uncancel()


def _say(console: Console, text: str, style: str = "") -> None:
    """One line, not wrapped; control characters of ``text`` are shown as U+FFFD."""
    console.print(Text(printable(text), style=style), soft_wrap=True)


class WarningPrinter:
    """Prints the core's ``app.warning`` events as ``warning: <message> (<detail>)`` lines on
    stderr: the start-up problems that the settings and presets services keep (published
    before anyone could subscribe), then every event until Reframe is closed. Each warning
    is printed once."""

    def __init__(self, app: Reframe) -> None:
        self._seen: set[tuple[str, str, str | None]] = set()
        self._subscription = app.events.subscribe(types={"app.warning"})
        for problem in [*app.settings.problems, *app.presets.problems]:
            self.show(problem)
        self._task = asyncio.get_running_loop().create_task(self._consume())

    def show(self, warning: AppWarningEvent) -> None:
        key = (warning.code, warning.message, warning.detail)
        if key in self._seen:
            return
        self._seen.add(key)
        detail = f" ({warning.detail})" if warning.detail else ""
        _warn(f"{warning.message}{detail}")

    async def _consume(self) -> None:
        async for event in self._subscription:
            if isinstance(event, AppWarningEvent):
                self.show(event)

    async def finish(self) -> None:
        """After ``Reframe.close()``: print the warnings published while it closed, then stop."""
        try:
            async with asyncio.timeout(5):
                await asyncio.shield(self._task)
        except TimeoutError:  # pragma: no cover - the bus was not closed
            self._subscription.close()
            self._task.cancel()


@asynccontextmanager
async def open_reframe(*, detect: bool = True) -> AsyncIterator[Reframe]:
    """``Reframe.create()`` for a command, with its warnings printed (:class:`WarningPrinter`)
    also those published while it closes. ``detect=False``: encoder detection does not start
    (the command starts it, or uses the queue owner's)."""
    if detect:
        app = await Reframe.create()
    else:
        app = Reframe(
            config_dir=paths.config_dir(), data_dir=paths.data_dir(), cache_dir=paths.cache_dir()
        )
        app.tools.start()
    printer = WarningPrinter(app)
    try:
        yield app
    finally:
        try:
            await app.close()
        finally:
            await printer.finish()


def find_preset(app: Reframe, name: str | None) -> Preset | str:
    """The preset named ``name`` (id or name, without case), the default preset for ``None``,
    else the error message (with the closest names)."""
    if name is None:
        return app.presets.default()
    found = app.presets.find(name)
    if found is not None:
        return found
    names = [preset.name for preset in app.presets.list()]
    by_folded = {n.casefold(): n for n in names}
    close = difflib.get_close_matches(name.casefold(), list(by_folded), n=3, cutoff=0.5)
    message = f'there is no preset named "{name}".'
    if close:
        return message + " Did you mean " + " or ".join(f'"{by_folded[c]}"' for c in close) + "?"
    return message + " Presets: " + ", ".join(f'"{n}"' for n in names) + "."


def _preset(app: Reframe, name: str | None) -> Preset | None:
    """:func:`find_preset`, else ``None`` after the error line."""
    chosen = find_preset(app, name)
    if isinstance(chosen, str):
        _error(chosen)
        return None
    return chosen


async def _media_files(app: Reframe, paths: Sequence[Path], recursive: bool) -> list[Path] | int:
    """The media files of ``paths``, else the exit code (after the error lines)."""
    found = await app.jobs.media_files(paths, recursive=recursive)
    for missing in found.missing:
        _error(f"{display_path(missing)}: {missing_text(missing, _MISSING)}")
    if found.missing:
        return EXIT_NOT_FOUND
    for folder in found.empty:
        _warn(f"{folder}: no media files in this folder.")
    if not found.files:
        _error("no media files to encode.")
        return EXIT_NOT_FOUND
    return found.files


def _labels(count: int) -> list[str]:
    """``[ 1/12]``, ``[ 2/12]``, …"""
    width = len(str(count))
    return [f"[{number:>{width}}/{count}]" for number in range(1, count + 1)]


def fmt_clock(seconds: float | None) -> str:
    """``83.4`` → ``0:01:23``; ``None`` → ``—``."""
    if seconds is None:
        return NONE
    whole = round(seconds)
    hours, rest = divmod(whole, 3600)
    minutes, secs = divmod(rest, 60)
    return f"{hours}:{minutes:02d}:{secs:02d}"


def fmt_bytes(size: int | None) -> str:
    """``12_900_000`` → ``12.3 MiB`` (no byte count)."""
    return fmt_size(size).split(" (")[0]


_SEVERITY_STYLE = {Severity.ERROR: "bold red", Severity.WARNING: "yellow", Severity.INFO: "cyan"}
_SEVERITY_ORDER = {Severity.ERROR: 0, Severity.WARNING: 1, Severity.INFO: 2}


def issue_counts(issues: Sequence[ValidationIssue]) -> str:
    """``1 error, 0 warnings, 2 info``."""
    count = {s: sum(1 for i in issues if i.severity is s) for s in Severity}
    return (
        f"{_plural(count[Severity.ERROR], 'error')}, "
        f"{_plural(count[Severity.WARNING], 'warning')}, {count[Severity.INFO]} info"
    )


def render_issues(
    console: Console,
    issues: Sequence[ValidationIssue],
    *,
    severities: Iterable[Severity] = tuple(Severity),
    indent: int = _INDENT,
) -> None:
    """Each issue: ``error    <message>``, then ``[code · path]`` and one ``fix:`` line per
    fix, errors first."""
    wanted = set(severities)
    shown = sorted(
        (issue for issue in issues if issue.severity in wanted),
        key=lambda issue: _SEVERITY_ORDER[issue.severity],
    )
    lead = indent + 9
    for issue in shown:
        label = f"{'':{indent}}{issue.severity.value:<8} "
        line = Text(printable(issue.message))
        _labelled(console, label, _SEVERITY_STYLE[issue.severity], line, lead)
        where = issue.code + (f" · {issue.path}" if issue.path else "")
        _indented(console, Text(f"[{where}]", style="dim"), lead)
        for fix in issue.fixes:
            _indented(console, Text(printable(f"fix: {fix.label}"), style="green"), lead)


def _labelled(console: Console, label: str, style: str, line: Text, lead: int) -> None:
    """``line`` after the styled ``label`` (padded to ``lead``); wrapped parts keep the
    indent."""
    width = max(console.width - lead, 20)
    for i, part in enumerate(line.wrap(console, width, overflow="fold")):
        part.rstrip()
        prefix = Text(label.ljust(lead), style=style) if i == 0 else Text(" " * lead)
        console.print(prefix + part, overflow="fold", soft_wrap=True)


def encoder_text(status: EncoderStatus) -> str:
    """``hevc_nvenc — unavailable: NVIDIA driver not found``."""
    state = status.state
    if state is EncoderState.AVAILABLE:
        text = "available"
        extras = []
        if status.device:
            extras.append(status.device)
        if status.hardware and status.supports_10bit is False:
            extras.append("8-bit only")
        if extras:
            text += f" ({', '.join(extras)})"
    elif state is EncoderState.CHECKING:
        text = "checking…"
    elif state is EncoderState.UNKNOWN:
        text = "not tested" + (f": {status.reason}" if status.reason else "")
    elif state is EncoderState.ERROR:
        text = "error: " + (status.reason or "no reason given")
    else:
        text = "unavailable: " + (status.reason or "no reason given")
    return f"{status.id} — {text}"


def _encoder_key(status: EncoderStatus) -> tuple[str, str]:
    return (status.state.value, encoder_text(status))


def _ffmpeg_text(snapshot: CapabilitySnapshot) -> str:
    if snapshot.ffmpeg is None:
        return "ffmpeg"
    version = f" {snapshot.ffmpeg_version}" if snapshot.ffmpeg_version else ""
    return f"ffmpeg{version} ({snapshot.ffmpeg})"


async def run_encoders(*, as_json: bool) -> int:
    """``reframe encoders``: the cached statuses at once, then the changes while detection
    runs, then a summary. Returns the exit code."""
    console = make_console()
    async with open_reframe() as app:
        # Subscribed before the first await: the detection task has not run yet, so no event
        # is missed.
        subscription = app.events.subscribe(types={"capabilities.changed"})
        capabilities = app.capabilities
        started = time.monotonic()
        if as_json:
            subscription.close()
            snapshot = await capabilities.wait()
        else:
            snapshot = await _follow_encoders(console, capabilities, subscription, started)
        tools = await app.tools.status()
        if not as_json:
            for hint in await _hints(app, snapshot.encoders.values(), tools):
                _say(console, hint)
    if as_json:
        _write_json(snapshot)
    if not tools.ffmpeg.usable:
        _error(_not_usable(tools.ffmpeg))
        return EXIT_NO_TOOL
    return EXIT_OK


async def _follow_encoders(
    console: Console,
    capabilities: CapabilityService,
    subscription: Subscription,
    started: float,
) -> CapabilitySnapshot:
    shown: dict[str, tuple[str, str]] = {}
    cached: dict[str, tuple[str, str]] = {}
    first = True

    def show(status: EncoderStatus) -> None:
        if status.state is EncoderState.CHECKING:
            return
        key = _encoder_key(status)
        if shown.get(status.id) != key:
            shown[status.id] = key
            _say(console, encoder_text(status))

    async with subscription:
        async for event in subscription:
            if not isinstance(event, CapabilitiesChangedEvent):
                continue  # a resync marker: the snapshot below is read again anyway
            snapshot = capabilities.snapshot
            if first:
                first = False
                checking = all(s.state is EncoderState.CHECKING for s in event.encoders)
                if not snapshot.detecting:
                    _say(console, f"Encoders of {_ffmpeg_text(snapshot)}:")
                elif checking:
                    _say(
                        console,
                        f"No cached result: checking the encoders of {_ffmpeg_text(snapshot)}…",
                    )
                else:
                    when = snapshot.checked_at
                    at = f" of {when.astimezone():%Y-%m-%d %H:%M}" if when is not None else ""
                    _say(console, f"Encoders of {_ffmpeg_text(snapshot)} (cached result{at}):")
                for status in event.encoders:
                    show(status)
                cached = dict(shown)
                if snapshot.detecting and not checking:
                    _say(console, "Checking again…", "dim")
            else:
                for status in event.encoders:
                    show(status)
            if not capabilities.snapshot.detecting:
                break
    # The detection task stores its result in the cache after the last event: let it finish,
    # or closing Reframe would cancel that write.
    final = await capabilities.wait()
    for status in final.encoders.values():
        show(status)
    states = [s.state for s in final.encoders.values()]
    available = states.count(EncoderState.AVAILABLE)
    changed = sum(1 for key, value in shown.items() if cached.get(key) != value) if cached else 0
    summary = (
        f"Done in {time.monotonic() - started:.1f} s: {available} available, "
        f"{len(states) - available} not available"
    )
    if cached:
        summary += f" ({changed} changed since the cached result)" if changed else " (no changes)"
    _say(console, summary + ".", "bold")
    return final


def _draft_header(console: Console, draft: JobDraft, source_name: str) -> None:
    job = draft.job
    _say(console, display_path(source_name), "bold")
    name = draft.naming
    if name.template_kind == "manual":
        how = f"the manual name {name.template}"
    else:
        how = f"template {name.template} on the {name.source} name ({name.reason})"
    rows: list[tuple[str, str]] = [
        ("Preset", job.preset_name or NONE),
        ("Output", display_path(job.output.path) if job.output.path is not None else NONE),
        ("Name", how),
    ]
    rows += [("Note", note) for note in [*draft.notes, *name.notes]]
    for key, decisions in (("Audio", draft.decisions), ("Subtitle", draft.subtitle_decisions)):
        for i, d in enumerate(decisions):
            number = f"#{d.source_stream}"
            rows.append((key if i == 0 else "", f"{number}  {d.reason}"))
            if d.selected and d.selection:
                # Why the track was taken: the selection stage or the track rule.
                rows.append(("", f"{'':{len(number)}}  selected: {d.selection}"))
    _rows(console, rows, 8)


def render_plan(console: Console, draft: JobDraft, plan: EncodePlan | None, source: str) -> None:
    """The human output of ``reframe plan``: the draft, the issues, then the command."""
    _draft_header(console, draft, source)
    _section(console, f"Issues ({issue_counts(draft.issues)})")
    render_issues(console, draft.issues)
    if plan is None:
        console.print()
        _say(console, "No command: the job has errors.", "bold red")
        return
    _section(console, f"Command ({plan.job_type}, {_plural(len(plan.steps), 'step')})")
    # One line, not wrapped, so that it can be copied into a terminal.
    _say(console, plan.display)


#: The note of ``reframe plan`` when the dry run ran and found no error (its warnings are
#: issues).
DRY_RUN_NOTE = "The custom encoder parameters were checked by encoding one frame (dry run)."
#: The dry run's warning when the test encode did not run (no FFmpeg, a timeout): no note.
DRY_RUN_SKIPPED = "encoder.dry_run_skipped"


def needs_dry_run(job: JobSettings, preset: Preset | None = None) -> bool:
    """``reframe plan`` runs the one-frame dry run when the job has custom encoder parameters
    that are used (not with video passthrough): validation cannot check them.

    Not for the unchanged parameters of a built-in preset: Reframe's own tests check those
    against the pinned FFmpeg build."""
    video = job.video
    if video.passthrough or not video.custom_params.strip():
        return False
    if preset is not None and preset.built_in:
        unchanged = (preset.video.encoder, preset.video.custom_params)
        return unchanged != (video.encoder, video.custom_params)
    return True


async def run_plan(file: Path, *, preset: str | None, output: Path | None, as_json: bool) -> int:
    """``reframe plan``: draft, validate and plan one file. Returns the exit code."""
    async with open_reframe() as app:
        if (chosen := _preset(app, preset)) is None:
            return EXIT_USAGE
        source = await app.sources.probe(file)
        if isinstance(source, ProbeError):
            return await _probe_failed(app, source)
        draft = await app.jobs.draft(source, chosen, output=output)
        if isinstance(draft, ProbeError):  # pragma: no cover - the source is already probed
            return await _probe_failed(app, draft)
        plan: EncodePlan | None = None
        if not has_errors(draft.issues):
            # The dry run is run here, not by plan(dry_run=True): plan() returns only the plan
            # when the dry run has no error, and its warnings (a setting the encoder changed, a
            # test encode that did not run) belong with the other issues.
            dry_run = needs_dry_run(draft.job, chosen)
            checked = await app.jobs.dry_run(draft.job, source) if dry_run else []
            if checked:
                draft = draft.model_copy(update={"issues": [*draft.issues, *checked]})
            planned = None if has_errors(checked) else await app.jobs.plan(draft.job, source)
            if isinstance(planned, EncodePlan):
                plan = planned
                # The note only when the test encode ran (not "did not run": no FFmpeg, a
                # timeout).
                if dry_run and not any(issue.code == DRY_RUN_SKIPPED for issue in checked):
                    draft = draft.model_copy(update={"notes": [*draft.notes, DRY_RUN_NOTE]})
            elif planned is not None:  # validation agreed before: a bug's (or a race's) issues
                new = [issue for issue in planned if issue not in draft.issues]
                draft = draft.model_copy(update={"issues": [*draft.issues, *new]})
    if as_json:
        _write_json({"draft": draft, "plan": plan})
    else:
        render_plan(make_console(), draft, plan, source.ref.path.name)
    return EXIT_OK if plan is not None else EXIT_FAILED


async def _probe_failed(app: Reframe, error: ProbeError) -> int:
    ffprobe = None
    if error.kind is ProbeErrorKind.TOOL_FAILED:
        ffprobe = (await app.tools.status()).ffprobe
    print(error_message(error, ffprobe), file=sys.stderr)
    return _EXIT_BY_KIND.get(error.kind, EXIT_FAILED)


def get_queue(app: Reframe) -> QueueLike:
    """The in-process queue of ``app`` (``Reframe.queue``): the one place where the CLI gets
    it. Tests of the CLI's own logic replace it with a fake that follows the same contract."""
    return app.queue


#: How often a command looks for the queue's owner when the one it found was stopping.
OWNER_ATTEMPTS = 3


class _Drafts(Protocol):
    async def draft(
        self,
        source: str | os.PathLike[str] | MediaSource,
        preset: Preset | str | None = None,
        *,
        output: Path | None = None,
    ) -> JobDraft | ProbeError: ...


class PowerLike(Protocol):
    """The when-done countdown that ``reframe encode`` follows: the in-process
    ``PowerService`` or the queue owner's."""

    @property
    def pending(self) -> PowerCountdownEvent | None: ...

    async def cancel(self, countdown_id: str | None = None) -> bool: ...


class _LocalPower:
    def __init__(self, app: Reframe) -> None:
        self._app = app

    @property
    def pending(self) -> PowerCountdownEvent | None:
        return self._app.power.pending

    async def cancel(self, countdown_id: str | None = None) -> bool:
        return self._app.power.cancel(countdown_id)


class OwnerJobs:
    """Jobs drafted and named in this process, as ``Reframe.jobs`` drafts them, and validated
    by the queue's owner: its tools and encoder statuses decide, and no encoder detection runs
    here next to the owner's encodes."""

    def __init__(
        self, app: Reframe, validate: Callable[[JobSettings], Awaitable[list[ValidationIssue]]]
    ) -> None:
        self._app = app
        self._validate = validate

    async def draft(
        self,
        source: str | os.PathLike[str] | MediaSource,
        preset: Preset | str | None = None,
        *,
        output: Path | None = None,
    ) -> JobDraft | ProbeError:
        app = self._app
        media = source if isinstance(source, MediaSource) else await app.sources.probe(source)
        if isinstance(media, ProbeError):
            return media
        chosen = preset if isinstance(preset, Preset) else find_preset(app, preset)
        if isinstance(chosen, str):
            raise ValueError(chosen)
        return await app.jobs.draft(media, chosen, output=output, validate=self._validate)

    async def name_job(
        self,
        job: JobSettings,
        source: MediaSource,
        *,
        naming: NamingOptions | None = None,
        output: Path | None = None,
    ) -> tuple[JobSettings, NameResult, list[str]]:
        return await self._app.jobs.name_job(job, source, naming=naming, output=output)

    async def validate(
        self,
        job: JobSettings,
        source: MediaSource | None = None,
        *,
        naming: NamingOptions | None = None,
    ) -> list[ValidationIssue]:
        return await self._validate(job)


@dataclasses.dataclass
class QueueSession:
    """Where a command's jobs go: the in-process queue, or the owner's (``remote``), with the
    events, the countdown and the drafting that belong to it."""

    queue: QueueLike
    events: EventBus
    power: PowerLike
    jobs: _Drafts
    batch: BatchService
    settings: Callable[[], Awaitable[str]]
    """The when-done setting that applies to the jobs."""
    remote: RemoteQueue | None = None
    reconnect: Callable[[], Awaitable[RemoteQueue | str]] | None = None
    """A new connection to the owner (none is started), or why there is none."""
    data_dir: Path | None = None
    detached: bool = False
    """The command handed its jobs over (``--detach`` reached its end): its connection ends
    with the ``detach`` message."""
    unreachable: str | None = None
    """Why the owner could not be reached again after the command was stopped."""

    @property
    def lost(self) -> str | None:
        """Why the connection to the owner ended while the command ran."""
        if self.unreachable is not None:
            return self.unreachable
        return None if self.remote is None else self.remote.lost

    def use(self, remote: RemoteQueue) -> None:
        """Go on through a new connection to the owner."""
        self.remote = self.queue = remote
        self.events = remote.events
        self.power = remote.power
        self.settings = remote.when_done


class _CommandEnds(Exception):
    def __init__(self, code: int) -> None:
        super().__init__(code)
        self.code = code


async def connect_owner(data_dir: Path, *, start: bool = True) -> RemoteQueue | str:
    """The queue of the owner of ``data_dir`` (started for this command when none runs and
    ``start``), or why none can be used."""
    from reframe.remote import NoOwner, OwnerStopping, RemoteError, RemoteQueue, find_owner

    reason = "no Reframe server answered"
    for _ in range(OWNER_ATTEMPTS):
        found = await find_owner(data_dir, start=start)
        if isinstance(found, NoOwner):
            return found.reason
        try:
            return await RemoteQueue.connect(found, data_dir=data_dir)
        except OwnerStopping as exc:
            reason = str(exc)
        except RemoteError as exc:
            reason = str(exc)
            if exc.code != "connection.failed":  # a server that stopped after its health check
                break
    return reason


@asynccontextmanager
async def open_queue(
    app: Reframe, console: Console, *, in_process: bool, detach: bool = False
) -> AsyncIterator[QueueSession]:
    """The queue of ``encode`` and ``batch``: the owner's, else the in-process queue with a
    warning that says why (with ``detach`` there is no else: the command ends with 1)."""
    remote: RemoteQueue | None = None
    if not in_process:
        found = await connect_owner(app.data_dir)
        if isinstance(found, str):
            if detach:
                _error(f"--detach needs the Reframe server that owns the queue: {found}.")
                raise _CommandEnds(EXIT_FAILED)
            _warn(f"no Reframe server can take the jobs ({found}): they run in this process.")
        else:
            remote = found
    if remote is None:
        app.capabilities.start()
        queue = get_queue(app)

        async def when_done() -> str:
            return app.settings_snapshot().queue.when_done

        yield QueueSession(
            queue=queue,
            events=app.events,
            power=_LocalPower(app),
            jobs=app.jobs,
            batch=app.batch,
            settings=when_done,
        )
        return
    endpoint = remote.owner.endpoint
    _say(
        console,
        f"Queue: Reframe {remote.owner.version} (pid {endpoint.pid}), shared with the "
        "other Reframe programs of this data folder.",
        "dim",
    )
    jobs = OwnerJobs(app, remote.validate)
    batch = BatchService(
        sources=app.sources, presets=app.presets, jobs=jobs, settings=app.settings_snapshot
    )

    def reconnect() -> Awaitable[RemoteQueue | str]:
        return connect_owner(app.data_dir, start=False)

    session = QueueSession(
        queue=remote,
        events=remote.events,
        power=remote.power,
        jobs=jobs,
        batch=batch,
        settings=remote.when_done,
        remote=remote,
        reconnect=reconnect,
        data_dir=app.data_dir,
    )
    try:
        yield session
    finally:
        # Without "detach" the owner cancels the jobs that are still attached: so does any end
        # before --detach handed them over (Ctrl+C while they are added, an error).
        assert session.remote is not None
        await session.remote.close(detach=session.detached)


#: Seconds ``reframe encode`` waits for its jobs to end after Ctrl+C cancelled them.
CANCEL_WAIT = 30.0
#: Lines mode: a progress line every this many percent of a job …
PROGRESS_STEP = 10.0
#: … or after this many seconds without one.
PROGRESS_INTERVAL = 30.0


def progress_text(progress: JobProgress) -> str:
    """``42.0% · 87.3 fps · 3.64x · ETA 0:01:23 · 12.3 MiB``."""
    parts = [f"{progress.percent:.1f}%"]
    if progress.fps is not None:
        parts.append(f"{progress.fps:.1f} fps")
    if progress.speed is not None:
        parts.append(f"{progress.speed:.2f}x")
    parts.append(f"ETA {fmt_clock(progress.eta)}")
    if progress.output_size is not None:
        parts.append(fmt_bytes(progress.output_size))
    if progress.step_count > 1 and progress.step_kind is not None:
        parts.append(f"step {progress.step + 1}/{progress.step_count} {progress.step_kind}")
    return " · ".join(parts)


class EncodeView:
    """What ``reframe encode`` prints while the jobs run.

    On a terminal: one rich progress bar per running job (percent, fps, speed, ETA, size)
    and a line for each state change. Otherwise (a pipe, a log file): plain lines, a
    progress line every :data:`PROGRESS_STEP` percent or :data:`PROGRESS_INTERVAL` seconds.
    """

    def __init__(
        self, console: Console, labels: dict[str, str], *, live: bool | None = None
    ) -> None:
        self.console = console
        self.labels = labels
        self.live = console.is_terminal if live is None else live
        self._started: dict[str, float] = {}
        self._last: dict[str, tuple[float, float]] = {}
        self._progress: Progress | None = None
        self._tasks: dict[str, TaskID] = {}
        if self.live:
            self._progress = Progress(
                TextColumn("{task.description}"),
                BarColumn(),
                TextColumn("{task.fields[detail]}"),
                console=console,
                transient=True,
            )
            self._progress.start()

    def line(self, text: str, style: str = "") -> None:
        target = self._progress.console if self._progress is not None else self.console
        _say(target, text, style)

    def state(
        self,
        job_id: str,
        state: JobState,
        *,
        error: str | None = None,
        output: Path | None = None,
        log: Path | None = None,
        previous: JobState | None = None,
    ) -> None:
        label = self.labels.get(job_id)
        if label is None:
            return
        if state is JobState.RUNNING:
            if previous is JobState.PAUSED:
                self.line(f"{label} resumed")
            else:
                self._started[job_id] = time.monotonic()
                self.line(f"{label} running")
            self._add_bar(job_id, label)
            return
        self._remove_bar(job_id)
        took = ""
        if job_id in self._started:
            took = f" in {fmt_clock(time.monotonic() - self._started[job_id])}"
        if state is JobState.DONE:
            where = f": {output}" if output is not None else ""
            self.line(f"{label} done{took}{where}", "green")
        elif state is JobState.FAILED:
            reason = f": {_one_line(error)}" if error else ""
            self.line(f"{label} failed{reason}", "bold red")
            if log is not None:
                self.line(f"{' ' * len(label)} log: {log}", "dim")
        elif state is JobState.CANCELLED:
            self.line(f"{label} cancelled", "yellow")
        elif state is JobState.INTERRUPTED:
            self.line(f"{label} interrupted", "yellow")
        elif state is JobState.PAUSED:
            self.line(f"{label} paused", "yellow")

    def removed(self, job_id: str) -> None:
        """Another front end took the job out of the queue."""
        self._remove_bar(job_id)
        self.line(f"{self.labels[job_id]} removed", "yellow")

    def progress(self, job_id: str, progress: JobProgress) -> None:
        label = self.labels.get(job_id)
        if label is None:
            return
        if self._progress is not None:
            task = self._tasks.get(job_id)
            if task is None:
                task = self._add_bar(job_id, label)
            self._progress.update(task, completed=progress.percent, detail=progress_text(progress))
            return
        now = time.monotonic()
        last = self._last.get(job_id)
        if last is not None:
            percent, when = last
            stepped = progress.percent // PROGRESS_STEP > percent // PROGRESS_STEP
            if not stepped and now - when < PROGRESS_INTERVAL:
                return
        self._last[job_id] = (progress.percent, now)
        self.line(f"{label} {progress_text(progress)}", "dim")

    def _add_bar(self, job_id: str, label: str) -> TaskID:
        if self._progress is None:
            return TaskID(-1)
        task = self._tasks.get(job_id)
        if task is None:
            task = self._progress.add_task(label, total=100.0, detail="")
            self._tasks[job_id] = task
        return task

    def _remove_bar(self, job_id: str) -> None:
        task = self._tasks.pop(job_id, None)
        if task is not None and self._progress is not None:
            self._progress.remove_task(task)

    def suspend(self) -> None:
        """Take the bars off the terminal while the process is stopped."""
        if self._progress is not None:
            self._progress.stop()

    def resume(self) -> None:
        if self._progress is not None:
            self._progress.start()

    def close(self) -> None:
        if self._progress is not None:
            self._progress.stop()
            self._progress = None


async def run_encode(
    paths: Sequence[Path],
    *,
    preset: str | None,
    output: Path | None,
    recursive: bool = False,
    detach: bool = False,
    in_process: bool = False,
) -> int:
    """``reframe encode``: one job per media file, queued, run, followed. Returns the exit
    code; Ctrl+C (the task is cancelled) cancels the jobs and returns 130. ``detach``: the
    jobs are queued and started in the owner, and the command ends."""
    if detach and in_process:
        _error("--detach needs the Reframe server: it cannot be used with --in-process.")
        return EXIT_USAGE
    console = make_console()
    async with open_reframe(detect=False) as app:
        files = await _media_files(app, paths, recursive)
        if isinstance(files, int):
            return files
        if output is not None and len(files) > 1:
            _error(
                f"-o/--output needs a single file, but there are {len(files)} media "
                "files: without -o, each output is named by the naming template."
            )
            return EXIT_USAGE
        if (chosen := _preset(app, preset)) is None:
            return EXIT_USAGE
        try:
            async with open_queue(app, console, in_process=in_process, detach=detach) as session:
                return await _encode(session, files, chosen, output, console, detach)
        except _CommandEnds as end:
            return end.code


@dataclasses.dataclass
class Prepared:
    """What a command lines up for the queue (``reframe encode`` drafts, ``reframe batch``
    resolutions): the jobs with their labels, in queue order, and the files not queued. Filled
    while it is made, so a Ctrl+C in between still counts what was refused."""

    jobs: list[tuple[str, JobSettings]] = dataclasses.field(default_factory=list)
    not_queued: int = 0


async def _encode(
    session: QueueSession,
    files: Sequence[Path],
    preset: Preset,
    output: Path | None,
    console: Console,
    detach: bool,
) -> int:
    async def prepare(prepared: Prepared) -> None:
        await _draft_files(session.jobs, files, preset, output, console, prepared)

    return await _run_jobs(session, prepare, console, detach=detach)


async def _run_jobs(
    session: QueueSession,
    prepare: Callable[[Prepared], Awaitable[None]],
    console: Console,
    *,
    detach: bool = False,
) -> int:
    """Queue what ``prepare`` lines up, run it, follow it (progress, Ctrl+C, the summary) and
    wait for a when-done countdown that its jobs started; return the exit code. ``detach``:
    queue and start the jobs, print their ids and return."""
    code, ran = await _queue_jobs(session, prepare, console, detach=detach)
    # A countdown is the command's only when one of its jobs ran: the queue cancels the
    # countdown that is pending when a job starts, so another one is newer than that job.
    if code == EXIT_INTERRUPTED or not ran or detach or session.lost is not None:
        return code
    # Subscribed before ``pending`` is read: a countdown that starts in between is not missed.
    async with session.events.subscribe(types={"power.countdown"}) as countdown:
        try:
            when_done = await session.settings()
        except QueueError:
            return code
        stopped = await follow_countdown(when_done, session.power, countdown, console)
    return code if stopped is None else stopped


async def _draft_files(
    jobs: _Drafts,
    files: Sequence[Path],
    preset: Preset,
    output: Path | None,
    console: Console,
    prepared: Prepared,
) -> None:
    """``reframe encode``: draft every file; the files with errors are listed, not queued.
    No job writes another file of the command or the output of an earlier job
    (:class:`~reframe.jobs.OutputClaims`): such a file is not queued either."""
    _say(console, f"Preset: {preset.name}")
    labels = _labels(len(files))
    # OutputClaims stats the files (links, hard links): in a worker thread.
    claims = await asyncio.to_thread(
        OutputClaims,
        {file: f"{label} {file.name}" for file, label in zip(files, labels, strict=True)},
    )
    for label, file in zip(labels, files, strict=True):
        draft = await jobs.draft(file, preset, output=output)
        if isinstance(draft, ProbeError):
            prepared.not_queued += 1
            _say(console, f"{label} {file.name}: not queued", "bold red")
            _indented(
                console,
                Text(printable(draft.message + (f" ({draft.detail})" if draft.detail else ""))),
                9,
            )
            continue
        target = draft.job.output.path
        _say(console, f"{label} {file.name} → {target if target is not None else NONE}")
        for note in draft.notes:
            _indented(console, Text(printable(f"note: {note}"), style="dim"), 9)
        if not has_errors(draft.issues):
            conflicts = await asyncio.to_thread(claims.check, draft.job, f"{label} {file.name}")
            if conflicts:
                draft = draft.model_copy(update={"issues": _with_claims(draft.issues, conflicts)})
        if has_errors(draft.issues):
            prepared.not_queued += 1
            _say(
                console, f"{' ' * len(label)} not queued: {issue_counts(draft.issues)}", "bold red"
            )
            render_issues(
                console,
                draft.issues,
                severities=(Severity.ERROR, Severity.WARNING),
                indent=len(label) + 1,
            )
            continue
        render_issues(console, draft.issues, severities=(Severity.WARNING,), indent=len(label) + 1)
        prepared.jobs.append((label, draft.job))


def _with_claims(
    issues: Sequence[ValidationIssue], conflicts: Sequence[ValidationIssue]
) -> list[ValidationIssue]:
    """A draft's issues with :class:`~reframe.jobs.OutputClaims`' errors. An output that is a
    source of the command is never overwritten: the ``output.overwrite`` warning ("will be
    replaced") would say the opposite and is left out, as ``reframe batch`` does."""
    if any(conflict.code == "batch.output_is_source" for conflict in conflicts):
        issues = [issue for issue in issues if issue.code != "output.overwrite"]
    return [*issues, *conflicts]


#: The events that ``encode`` and ``batch`` follow while their jobs run.
_FOLLOWED = frozenset({"job.state", "job.progress", "queue.changed", "queue.processing", "resync"})
STOPPED_BY_OTHERS = (
    "The queue was stopped by another front end: the waiting jobs of this command start when it "
    "is started again (Ctrl+C cancels them)."
)
#: Seconds the command waits after Ctrl+C for the answer of the add that was under way.
ADD_WAIT = 10.0
#: How often a start that the queue refused is sent again, and the seconds between two looks
#: at the queue for the removal that made it refuse.
START_TRIES = 50
START_RETRY = 0.1


class CommandJobs:
    """The jobs of one ``encode`` or ``batch`` command as the command saw them. A job that
    ended keeps its first end: when another front end retries it, the new run belongs to that
    front end. A job that left the queue was removed by another front end."""

    def __init__(self) -> None:
        self.ids: list[str] = []
        self.labels: dict[str, str] = {}
        self.ended: dict[str, JobState] = {}
        self.removed: set[str] = set()
        self.ran = False
        """One of the jobs started."""

    def add(self, job: QueueJob, label: str) -> None:
        self.ids.append(job.id)
        self.labels[job.id] = label
        if job.state in ENDED:
            self.ended[job.id] = job.state

    def is_open(self, job_id: str) -> bool:
        return job_id in self.labels and job_id not in self.ended and job_id not in self.removed

    def open(self) -> list[str]:
        """The jobs that have neither ended nor left the queue."""
        return [job_id for job_id in self.ids if self.is_open(job_id)]

    def see(self, event: JobStateEvent) -> bool:
        """Take a state change; whether it belongs to an open job of the command."""
        if not self.is_open(event.job_id):
            return False
        if event.state is JobState.RUNNING:
            self.ran = True
        if event.state in ENDED:
            self.ended[event.job_id] = event.state
        return True

    def look(self, current: Callable[[str], QueueJob | None]) -> list[tuple[str, QueueJob | None]]:
        """Read the open jobs (``current``: as the queue shows a job, ``None`` when it is not
        in it); the jobs that ended or left the queue since, with how."""
        changed: list[tuple[str, QueueJob | None]] = []
        for job_id in self.open():
            job = current(job_id)
            if job is None:
                self.removed.add(job_id)
                changed.append((job_id, None))
                continue
            if job.started_at is not None:
                self.ran = True
            if job.state in ENDED:
                self.ended[job_id] = job.state
                changed.append((job_id, job))
        return changed

    def waitable(self, queue: QueueLike) -> list[str]:
        """The jobs to wait for: in the queue, and not run again by another front end."""
        return [
            job_id
            for job_id in self.ids
            if (job := queue.get(job_id)) is not None
            and (job_id not in self.ended or job.state in ENDED)
        ]

    def states(self, current: Callable[[str], QueueJob | None]) -> list[JobState | None]:
        """For the summary: each job's first end, else its state now; ``None``: removed."""
        found: list[JobState | None] = []
        for job_id in self.ids:
            job = None if job_id in self.removed else current(job_id)
            found.append(self.ended.get(job_id, job.state if job is not None else None))
        return found


@dataclasses.dataclass
class _Following:
    """What the command follows its jobs with. The subscription is replaced when the command
    connects to the owner again after it was stopped."""

    session: QueueSession
    subscription: Subscription
    view: EncodeView | None = None
    signals: list[int] = dataclasses.field(default_factory=list)
    """Signals that cancel the command, as Ctrl+C does, until it ends."""

    def show(self, job_id: str, job: QueueJob | None) -> None:
        """Show a job that ended (``None``: it left the queue)."""
        if self.view is None:
            return
        if job is None:
            self.view.removed(job_id)
            return
        failed = job.state is JobState.FAILED
        self.view.state(
            job_id,
            job.state,
            error=job.error,
            output=job.output_path,
            log=self.session.queue.log_path(job_id) if failed else None,
        )

    def drain(self, jobs: CommandJobs) -> None:
        """Take the state changes that came and were not shown yet."""
        while (event := self.subscription.get_nowait()) is not None:
            if isinstance(event, JobStateEvent):
                jobs.see(event)

    def close_view(self) -> None:
        if self.view is not None:
            self.view.close()
            self.view = None

    def close(self) -> None:
        self.subscription.close()
        self.close_view()
        if self.signals:
            loop = asyncio.get_running_loop()
            for number in self.signals:
                loop.remove_signal_handler(number)
            self.signals.clear()


async def _queue_jobs(
    session: QueueSession,
    prepare: Callable[[Prepared], Awaitable[None]],
    console: Console,
    *,
    detach: bool = False,
) -> tuple[int, bool]:
    """Queue what ``prepare`` lines up and follow it; the exit code, and whether one of the
    command's jobs ran."""
    jobs = CommandJobs()
    following = _Following(session, session.events.subscribe(types=_FOLLOWED))
    prepared = Prepared()
    adding: tuple[str, asyncio.Future[QueueJob]] | None = None
    try:
        await prepare(prepared)
        for label, settings in prepared.jobs:
            # At the end: with several clients, "at the front" would let each command pass
            # the ones before it.
            added = asyncio.ensure_future(session.queue.add(settings))
            adding = (label, added)
            # Not cancelled with the command: a job whose add is under way at Ctrl+C is in the
            # queue all the same, and the command must learn of it.
            await asyncio.wait({added})
            adding = None
            job = added.result()
            jobs.add(job, label)
            if job.state is JobState.FAILED:
                _say(console, f"{label} failed when it was queued:", "bold red")
                render_issues(
                    console, job.issues, severities=(Severity.ERROR,), indent=len(label) + 1
                )
        if not jobs.ids:
            _say(console, "Nothing to encode.", "bold red")
            return EXIT_FAILED, False
        if waiting := len(jobs.open()):
            _say(console, f"Queued {_plural(waiting, 'job')}.")
        await _start(session.queue, jobs.open())
        if detach:
            return _detached(session, jobs, console, prepared.not_queued), False
        following.view = EncodeView(console, jobs.labels)
        await _follow(following, jobs)
        if session.lost is not None:
            await _report_lost(following, jobs, session.lost, prepared.not_queued, console)
            return EXIT_FAILED, jobs.ran
    except asyncio.CancelledError:
        _uncancel()
        following.close_view()
        if adding is not None:
            answer = await _answer(adding[1])
            if answer is not None:
                jobs.add(answer, adding[0])
        print(
            "Interrupted: cancelling the jobs (their partial files are removed)…", file=sys.stderr
        )
        if session.lost is None:
            following.drain(jobs)
        await _cancel_jobs(session.queue, jobs)
        not_queued = prepared.not_queued + len(prepared.jobs) - len(jobs.ids)
        _summary(console, jobs.states(session.queue.get), not_queued)
        return EXIT_INTERRUPTED, jobs.ran
    except QueueError as exc:
        not_queued = prepared.not_queued + len(prepared.jobs) - len(jobs.ids)
        lost = getattr(exc, "code", "") == "connection.lost"
        reason = session.lost or (str(exc) if lost else None)
        if reason is None:  # the owner refused a call
            following.close_view()
            _error(f"the jobs cannot be queued: {exc}")
            _summary(console, jobs.states(session.queue.get), not_queued)
        else:
            await _report_lost(following, jobs, reason, not_queued, console)
        return EXIT_FAILED, jobs.ran
    finally:
        following.close()
    states = jobs.states(session.queue.get)
    _summary(console, states, prepared.not_queued)
    all_done = all(state is JobState.DONE for state in states)
    return (EXIT_OK if all_done and not prepared.not_queued else EXIT_FAILED), jobs.ran


async def _answer(added: asyncio.Future[QueueJob]) -> QueueJob | None:
    """The job of an add that was under way at Ctrl+C, once its answer comes (at most
    :data:`ADD_WAIT` seconds); ``None`` without one. The owner cancels a job it attached and
    the command never learned of when the connection ends without ``detach``."""
    try:
        async with asyncio.timeout(ADD_WAIT):
            await asyncio.wait({added})
        return added.result()
    except QueueError:
        return None
    except TimeoutError:
        added.cancel()
        return None


def _detached(session: QueueSession, jobs: CommandJobs, console: Console, not_queued: int) -> int:
    """``--detach``: the ids of the jobs, which now run on without the command."""
    removed = False
    for job_id in jobs.ids:
        label = jobs.labels[job_id]
        if session.queue.get(job_id) is None:
            removed = True
            _say(console, f"{label} removed", "yellow")
        else:
            _say(console, f"{label} job {job_id}")
    session.detached = True
    _say(console, "Detached: the jobs run on in the Reframe server (reframe queue list).", "bold")
    return EXIT_FAILED if not_queued or removed or jobs.ended else EXIT_OK


async def _start(queue: QueueLike, ids: Sequence[str]) -> None:
    """Start the jobs of ``ids`` that are still in the queue. A start that names a job that
    another front end removed meanwhile is refused (at once, or by the next awaited call of a
    queue in a server): it is sent again for the jobs still there."""
    tried: list[str] | None = None
    refused: UnknownJobError | None = None
    for _ in range(START_TRIES):
        present = [job_id for job_id in ids if queue.get(job_id) is not None]
        if not present:
            return
        if present == tried:  # the queue's copy does not show the removal yet
            await asyncio.sleep(START_RETRY)
            continue
        try:
            queue.start(job_ids=present)
            await queue.wait([])
            return
        except UnknownJobError as exc:
            tried, refused = present, exc
    assert refused is not None
    raise refused


async def _follow(following: _Following, jobs: CommandJobs) -> None:
    """Show the command's jobs until each has ended or left the queue, then wait until the
    queue is done with them. A client that is stopped (Ctrl+Z) goes on after it."""
    session = following.session
    while True:
        stop = _StopRequest(following)
        with stop:
            await _follow_jobs(following, jobs)
        if not stop.requested or session.lost is not None or not await _stop_here(following, jobs):
            break
    if session.lost is None:
        # In-process, the queue decides on its when-done action before wait() returns.
        await _wait_present(session.queue, jobs.waitable(session.queue))


async def _follow_jobs(following: _Following, jobs: CommandJobs) -> None:
    """Show the events of the command's jobs until each has ended or left the queue, the
    subscription ends (it fell too far behind, or a stop ended it), or the connection to the
    owner is lost."""
    session, view = following.session, following.view
    assert view is not None

    def look() -> None:
        for job_id, job in jobs.look(session.queue.get):
            following.show(job_id, job)

    look()
    if not jobs.open():
        return
    async for event in following.subscription:
        if session.lost is not None:
            return  # what follows the loss is the copy's guess, not the owner's word
        if isinstance(event, JobStateEvent):
            if jobs.see(event):
                job = session.queue.get(event.job_id)
                view.state(
                    event.job_id,
                    event.state,
                    error=event.error,
                    output=job.output_path if job is not None else None,
                    log=(
                        session.queue.log_path(event.job_id)
                        if event.state is JobState.FAILED
                        else None
                    ),
                    previous=event.previous,
                )
        elif isinstance(event, JobProgressEvent):
            if jobs.is_open(event.job_id):
                view.progress(event.job_id, event.progress)
        elif isinstance(event, QueueChangedEvent | ResyncEvent):
            look()
        elif isinstance(event, QueueProcessingEvent):
            # The command never stops the queue: another front end did.
            remote = session.remote
            if remote is not None and event.reason == "stop" and await _held(remote, jobs):
                view.line(STOPPED_BY_OTHERS, "yellow")
        if not jobs.open():
            return


async def _held(remote: RemoteQueue, jobs: CommandJobs) -> bool:
    """A waiting job of the command that the owner's queue does not take now. Read from the
    owner: a stop that came just before the command's own start holds nothing."""

    def held() -> bool:
        taken = remote.only if remote.processing else []  # None: every waiting job
        return any(
            (job := remote.get(job_id)) is not None
            and job.state is JobState.WAITING
            and taken is not None
            and job_id not in taken
            for job_id in jobs.open()
        )

    if not held():
        return False
    try:
        await remote.refresh()
    except QueueError:  # the owner cannot be read: a lost connection ends the follow
        return False
    return held()


async def _wait_present(queue: QueueLike, ids: Sequence[str]) -> None:
    """``queue.wait`` for the jobs of ``ids`` that are in the queue: one that another front
    end removes meanwhile counts as ended."""
    tried: list[str] | None = None
    while present := [job_id for job_id in ids if queue.get(job_id) is not None]:
        try:
            await queue.wait(present)
            return
        except UnknownJobError:
            if present == tried:
                raise
            tried = present


async def _cancel_jobs(queue: QueueLike, jobs: CommandJobs) -> None:
    """Ctrl+C: cancel the command's waiting jobs, then its running ones (each cancel kills the
    process tree and removes the partial file), and wait for them to end. Only
    ``cancel(job_id)`` for its open jobs: ``cancel()`` without an id, or ``stop()``, would
    also reach other front ends' jobs in the shared queue, and a job that ended is left to the
    front end that retried it. Waiting jobs first: a cancelled running job frees a slot that
    one of them would take."""
    try:
        async with asyncio.timeout(CANCEL_WAIT):
            with contextlib.suppress(UnknownJobError):
                await queue.wait([])  # a start that a queue in a server refused is raised here
            found = [job for job in (queue.get(j) for j in jobs.open()) if job is not None]
            waiting = [job.id for job in found if job.state is JobState.WAITING]
            active = [job.id for job in found if job.state in ACTIVE]
            for job_id in [*waiting, *active]:
                with contextlib.suppress(UnknownJobError):  # removed meanwhile
                    await queue.cancel(job_id)
            await _wait_present(queue, [*waiting, *active])
    except TimeoutError:
        _error(f"the jobs did not end within {CANCEL_WAIT:g} s after they were cancelled.")
    except QueueError as exc:
        _error(f"the jobs cannot be cancelled: {exc}")


async def _now(session: QueueSession, ids: Sequence[str]) -> Callable[[str], QueueJob | None]:
    """How ``ids`` are now, after the connection to the owner ended: as the owner shows them
    when it answers; else as the saved queue holds them, where a job that was running or
    paused did not end on its own (it is interrupted); else as the command last saw them."""
    assert session.reconnect is not None
    assert session.data_dir is not None
    found = await session.reconnect()
    if not isinstance(found, str):
        try:
            answered = {job_id: found.get(job_id) for job_id in ids}
        finally:
            await found.close(detach=True)
        return answered.get
    copy = session.queue.get
    saved = await asyncio.to_thread(read_saved_queue, session.data_dir)
    kept = {job.id: job for job in saved.jobs}

    def now(job_id: str) -> QueueJob | None:
        job = kept.get(job_id)
        if job is None:
            return copy(job_id)
        if job.state in ACTIVE:
            return job.model_copy(update={"state": JobState.INTERRUPTED})
        return job

    return now


async def _report_lost(
    following: _Following, jobs: CommandJobs, reason: str, not_queued: int, console: Console
) -> None:
    """The connection to the owner ended before the command's jobs did: each job as it is now
    (:func:`_now`), the summary, and the error with the waiting jobs, which stay in the queue."""
    current = await _now(following.session, jobs.open())
    for job_id, job in jobs.look(current):
        following.show(job_id, job)
    following.close_view()
    states = jobs.states(current)
    _summary(console, states, not_queued)
    waiting = [
        job_id[:SHORT_ID]
        for job_id, state in zip(jobs.ids, states, strict=True)
        if state is JobState.WAITING
    ]
    left = (
        f" The waiting jobs stay in the queue, not started: reframe queue retry ID starts one, "
        f"reframe queue cancel ID cancels it ({', '.join(waiting)})."
        if waiting
        else ""
    )
    _error(f"{reason}.{left}")


def _summary(console: Console, states: Sequence[JobState | None], not_queued: int) -> None:
    """``states``: the command's jobs (``None``: removed by another front end)."""
    present = [state for state in states if state is not None]
    counts = {state: sum(1 for found in present if found is state) for state in JobState}
    parts = [f"{counts[JobState.DONE]} done", f"{counts[JobState.FAILED]} failed"]
    parts.append(f"{counts[JobState.CANCELLED]} cancelled")
    if counts[JobState.INTERRUPTED]:
        parts.append(f"{counts[JobState.INTERRUPTED]} interrupted")
    if removed := len(states) - len(present):
        parts.append(f"{removed} removed")
    if others := len(present) - sum(counts[s] for s in ENDED):
        parts.append(f"{others} not finished")
    parts.append(f"{not_queued} not queued")
    _say(console, "Summary: " + ", ".join(parts) + ".", "bold")


class _StopRequest:
    """Ctrl+Z (SIGTSTP) while a client follows its jobs, on POSIX: it ends the follow, so that
    the command can hand its jobs over before it stops (:func:`_stop_here`). In-process the
    terminal stops the command with its encodes, as for any program."""

    def __init__(self, following: _Following) -> None:
        self._following = following
        self._loop: asyncio.AbstractEventLoop | None = None
        self.requested = False

    def __enter__(self) -> _StopRequest:
        if sys.platform != "win32" and self._following.session.remote is not None:
            loop = asyncio.get_running_loop()
            try:
                loop.add_signal_handler(signal.SIGTSTP, self._request)
            except NotImplementedError, RuntimeError, ValueError:  # not the main thread
                return self
            self._loop = loop
        return self

    def _request(self) -> None:
        self.requested = True
        self._following.subscription.close()

    def __exit__(self, *_exc: object) -> None:
        if sys.platform != "win32" and self._loop is not None:
            self._loop.remove_signal_handler(signal.SIGTSTP)


def _stop_process() -> None:
    """Stop this process as the terminal's Ctrl+Z does; returns once it is continued."""
    if sys.platform != "win32":
        os.kill(os.getpid(), signal.SIGTSTP)


async def _stop_here(following: _Following, jobs: CommandJobs) -> bool:
    """Ctrl+Z in client mode. A stopped process cannot answer the owner's keepalive, and the
    owner cancels the jobs of a connection that ends without ``detach``. So the command pauses
    its running jobs, ends its connection with ``detach`` and stops; once continued (``fg``,
    ``bg``) it connects again and resumes them. They stay detached: from then on SIGTERM and
    SIGHUP cancel them as Ctrl+C does. False: the owner cannot be reached after the stop."""
    if sys.platform == "win32":  # pragma: no cover - no SIGTSTP
        return False
    else:
        session, view = following.session, following.view
        assert session.remote is not None
        assert session.reconnect is not None
        assert view is not None
        loop = asyncio.get_running_loop()
        task = asyncio.current_task()
        assert task is not None
        paused: list[str] = []
        loop.add_signal_handler(signal.SIGTSTP, lambda: None)  # one stop at a time
        try:
            # The copy can be behind the owner: a job that has just started still shows as waiting.
            await session.remote.refresh()
            for job_id in jobs.open():
                job = session.queue.get(job_id)
                if job is not None and job.state is JobState.RUNNING:
                    with contextlib.suppress(UnknownJobError, JobStateError):
                        await session.queue.pause(job_id)
                    paused.append(job_id)
            await session.remote.close(detach=True)
        finally:
            loop.remove_signal_handler(signal.SIGTSTP)
        for number in (signal.SIGTERM, signal.SIGHUP):
            if number not in following.signals:
                loop.add_signal_handler(number, task.cancel)
                following.signals.append(number)
        view.suspend()
        print(
            "Stopped: the running jobs of this command are paused in the Reframe server; "
            "fg goes on.",
            file=sys.stderr,
        )
        _stop_process()
        view.resume()
        # Not cut short by a Ctrl+C meanwhile: its cancel needs the new connection.
        reconnect = asyncio.ensure_future(session.reconnect())
        interrupted = False
        while not reconnect.done():
            try:
                await asyncio.wait({reconnect})
            except asyncio.CancelledError:
                interrupted = True
                task.uncancel()
        found = reconnect.result()
        if isinstance(found, str):
            session.unreachable = f"the Reframe server cannot be reached after the stop ({found})"
        else:
            session.use(found)
            following.subscription.close()
            following.subscription = found.events.subscribe(types=_FOLLOWED)
        if interrupted:
            raise asyncio.CancelledError
        if isinstance(found, str):
            return False
        for job_id in paused:
            with contextlib.suppress(UnknownJobError, JobStateError):
                await found.resume(job_id)
        return True


def _counts(issues: Sequence[ValidationIssue]) -> str:
    """``1 error, 2 warnings`` (only the severities that occur)."""
    parts = []
    for severity, word in ((Severity.ERROR, "error"), (Severity.WARNING, "warning")):
        count = sum(1 for issue in issues if issue.severity is severity)
        if count:
            parts.append(_plural(count, word))
    return ", ".join(parts)


def render_group(console: Console, group: BatchGroup, number: int, total: int) -> None:
    """``Group 1 of 1: Anime Show S01 · 12 files · standard match``, then each file with its
    episode and, for a near member, how it differs."""
    files = _plural(len(group.members), "file")
    head = f"Group {number} of {total}: {group.name} · {files} · {group.level} match"
    _say(console, head, "bold")
    warn = ROW_MARKS["warning"] if not console.options.ascii_only else ROW_ASCII["warning"]
    # A member labelled by its file name (no episode, two releases of one episode) shows the
    # name once, without a label column.
    labels = [
        None if label == member.path.name else printable(label)
        for label, member in zip(
            episode_labels([member.path for member in group.members]), group.members, strict=True
        )
    ]
    width = max((len(label) for label in labels if label is not None), default=0)
    for label, member in zip(labels, group.members, strict=True):
        line = Text(printable(member.path.name))
        if member.path == group.representative:
            line.append(" (representative)", style="dim")
        if member.match == "near":
            # The differences name track titles from the file.
            line.append(printable(f"  {warn} {'; '.join(member.differences)}"), style="yellow")
        if label is None:
            _indented(console, line)
            continue
        first = f"{'':{_INDENT}}{label:<{width}}  "
        _indented(console, line, len(first), first=first)


def render_matrix(console: Console, resolution: BatchResolution) -> None:
    """The column legend, the matrix (:func:`matrix_lines`), then each file's errors and
    warnings and the batch's issues."""
    unicode = not console.options.ascii_only
    _section(console, "Columns")
    for column in resolution.columns:
        if column.kind not in ("audio", "subtitle"):
            continue
        short, _, rest = column.label.partition(" ")
        _indented(console, Text(printable(rest)), _INDENT + 4, first=f"{'':{_INDENT}}{short:<3} ")
    console.print()
    # Row labels and output names come from file names; printable keeps the columns: each
    # control character becomes one U+FFFD.
    for line in matrix_lines(resolution, unicode=unicode):
        console.print(Text(printable(line)), soft_wrap=True, crop=False)
    # The matrix's row labels (with the season when the rows span seasons).
    labels = episode_labels([row.path for row in resolution.rows])
    problems = [
        (label, row)
        for label, row in zip(labels, resolution.rows, strict=True)
        if any(i.severity is not Severity.INFO for i in row.issues)
    ]
    if problems or resolution.issues:
        _section(console, "Problems")
    for label, row in problems:
        shown = [i for i in row.issues if i.severity is not Severity.INFO]
        head = f"{'':{_INDENT}}{label}: {_counts(shown)}"
        _say(console, head, "bold")
        render_issues(console, shown, severities=(Severity.ERROR, Severity.WARNING), indent=4)
    render_issues(console, resolution.issues)


def _batch_summary(resolutions: Sequence[BatchResolution], unreadable: int) -> tuple[int, int]:
    """(files that can be queued, files that cannot)."""
    rows = [row for resolution in resolutions for row in resolution.rows]
    good = sum(1 for row in rows if row.status != "error" and row.job is not None)
    return good, len(rows) - good + unreadable


def _dry_run_line(good: int, bad: int, left_out: int) -> str:
    """``Dry run: 10 of 12 files can be queued; 2 cannot (errors); 2 left out (already
    encoded).``"""
    line = f"Dry run: {good} of {_plural(good + bad, 'file')} can be queued"
    if bad:
        line += f"; {bad} cannot (errors)"
    if left_out:
        line += f"; {left_out} left out (already encoded)"
    return line + "."


async def run_batch(
    paths: Sequence[Path],
    *,
    preset: str | None,
    level: MatchLevel = "standard",
    dry_run: bool = False,
    recursive: bool = False,
    as_json: bool = False,
    detach: bool = False,
    in_process: bool = False,
) -> int:
    """``reframe batch``: group the media files, resolve the preset in every file of every
    group and print the groups and the resolution matrix; without ``--dry-run``, queue the
    files without errors in episode order and encode them as ``reframe encode`` does.
    The batch is resolved as a whole (``Reframe.batch.resolve_batch``): the name checks
    cover every group, and the outputs of an earlier run are left out. Before the files are
    queued, the crop of each file whose crop is automatic or conservative is detected; a dry
    run skips that and validates in this process, as ``reframe plan`` does. Returns the exit
    code."""
    if as_json and not dry_run:
        _error("--json needs --dry-run: the encode prints progress, not JSON.")
        return EXIT_USAGE
    if detach and (in_process or dry_run):
        option = "--in-process" if in_process else "--dry-run"
        _error(f"--detach needs the Reframe server: it cannot be used with {option}.")
        return EXIT_USAGE
    console = make_console()
    async with open_reframe(detect=False) as app:
        files = await _media_files(app, paths, recursive)
        if isinstance(files, int):
            return files
        if (chosen := _preset(app, preset)) is None:
            return EXIT_USAGE
        if dry_run:
            app.capabilities.start()
            resolutions, unreadable, left_out = await _show_batch(
                app.batch, chosen, files, level, console, as_json=as_json
            )
            good, bad = _batch_summary(resolutions, unreadable)
            if not as_json:
                _say(console, _dry_run_line(good, bad, left_out), "bold")
            return EXIT_OK if not bad else EXIT_FAILED
        try:
            async with open_queue(app, console, in_process=in_process, detach=detach) as session:
                resolutions, unreadable, _ = await _show_batch(
                    session.batch, chosen, files, level, console, detect_crop=True
                )
                return await _queue_batch(session, resolutions, unreadable, console, detach)
        except _CommandEnds as end:
            return end.code


async def _show_batch(
    service: BatchService,
    chosen: Preset,
    files: Sequence[Path],
    level: MatchLevel,
    console: Console,
    *,
    as_json: bool = False,
    detect_crop: bool = False,
) -> tuple[list[BatchResolution], int, int]:
    """Resolve the batch and print it; return the resolutions and the numbers of unreadable
    and left-out files. ``detect_crop``: measure the crop of the files that need one, with a
    line for each."""

    def measuring(path: Path, number: int, total: int) -> None:
        _say(console, f"Detecting the crop of {path.name} ({number} of {total})…", "dim")

    if not as_json:
        _say(console, f"Preset: {chosen.name}")
    grouping, resolutions = await service.resolve_batch(
        chosen, files, level=level, detect_crop=detect_crop, progress=measuring
    )
    unreadable = [i for i in grouping.issues if i.severity is Severity.ERROR]
    left_out = [i for i in grouping.issues if i.severity is not Severity.ERROR]
    if as_json:
        _write_json({"grouping": grouping, "resolutions": resolutions})
        return resolutions, len(unreadable), len(left_out)
    if unreadable:
        _section(console, "Files that cannot be read")
        render_issues(console, unreadable)
    if left_out:
        _section(console, "Already encoded (left out of the batch)")
        render_issues(console, left_out)
    for number, (group, resolution) in enumerate(
        zip(grouping.groups, resolutions, strict=True), start=1
    ):
        console.print()
        render_group(console, group, number, len(grouping.groups))
        render_matrix(console, resolution)
    console.print()
    return resolutions, len(unreadable), len(left_out)


async def _queue_batch(
    session: QueueSession,
    resolutions: Sequence[BatchResolution],
    unreadable: int,
    console: Console,
    detach: bool,
) -> int:
    async def prepare(prepared: Prepared) -> None:
        prepared.not_queued += unreadable
        rows = [row for resolution in resolutions for row in resolution.rows]
        for label, row in zip(_labels(len(rows)), rows, strict=True):
            target = row.job.output.path if row.job is not None else None
            _say(console, f"{label} {row.path.name} → {target or NONE}")
            if row.job is None or row.status == "error":
                prepared.not_queued += 1
                _say(
                    console,
                    f"{' ' * len(label)} not queued: {issue_counts(row.issues)} (see Problems)",
                    "bold red",
                )
                continue
            prepared.jobs.append((label, row.job))

    return await _run_jobs(session, prepare, console, detach=detach)


#: Seconds ``reframe encode`` waits for the when-done countdown to start after its last job
#: (the queue starts it as the job ends; this only covers a power service that needs a few
#: loop turns). Only when Settings → Queue → When done is ``sleep`` or ``shutdown``.
COUNTDOWN_START_WAIT = 2.0
#: Seconds to wait, after ``executing``, for the power service to finish the action.
COUNTDOWN_EXECUTE_WAIT = 30.0
#: Lines mode: a countdown line every this many seconds.
COUNTDOWN_LINE_STEP = 10
#: The when-done actions that ``reframe encode`` waits for. ``quit`` is not one: the command
#: ends by itself when its jobs end, and closing Reframe cancels it.
WAITED_ACTIONS = frozenset({"sleep", "shutdown"})

_COUNTDOWN_VERB = {"shutdown": "Shutting down", "sleep": "Going to sleep"}
_COUNTDOWN_KEPT = {"shutdown": "will not shut down", "sleep": "will not go to sleep"}
_FINAL_PHASES = frozenset({"executing", "cancelled"})


def countdown_text(event: PowerCountdownEvent) -> str:
    """``Shutting down in 60 s — press Ctrl+C to cancel``, ``Shutting down now.``, …"""
    verb = _COUNTDOWN_VERB.get(event.action, event.action)
    if event.phase == "executing":
        return f"{verb} now."
    if event.phase == "cancelled":
        return f"Cancelled: the computer {_COUNTDOWN_KEPT.get(event.action, 'stays on')}."
    return f"{verb} in {event.seconds_left} s — press Ctrl+C to cancel"


class CountdownView:
    """The countdown on a terminal: one line that counts down in place. Otherwise: the first
    line, then a line at every multiple of :data:`COUNTDOWN_LINE_STEP` seconds, and the end."""

    def __init__(self, console: Console, *, live: bool | None = None) -> None:
        self.console = console
        self._live: Live | None = None
        self._last: int | None = None
        if console.is_terminal if live is None else live:
            self._live = Live(Text(""), console=console, auto_refresh=False, transient=True)
            self._live.start()

    def show(self, event: PowerCountdownEvent) -> None:
        text = Text(printable(countdown_text(event)), style="bold yellow")
        if event.phase in _FINAL_PHASES:
            self.close()
            self.console.print(text, soft_wrap=True)
            return
        if self._live is not None:
            self._live.update(text, refresh=True)
            return
        left = event.seconds_left
        if self._last is None or (0 < left < self._last and left % COUNTDOWN_LINE_STEP == 0):
            self._last = left
            self.console.print(text, soft_wrap=True)

    def close(self) -> None:
        if self._live is not None:
            self._live.stop()
            self._live = None


async def follow_countdown(
    when_done: str,
    power: PowerLike,
    subscription: Subscription,
    console: Console,
    *,
    start_wait: float | None = None,
) -> int | None:
    """After ``reframe encode``'s jobs: when the queue started a sleep or shutdown countdown
    (``when_done``, Settings → Queue → When done), show it until it ends. Ctrl+C cancels it
    (``power.cancel``) and gives :data:`EXIT_INTERRUPTED`; else ``None`` (the jobs' exit code
    stands). Nothing is waited for when the setting is another action."""
    if when_done not in WAITED_ACTIONS:
        return None
    view: CountdownView | None = None
    current: PowerCountdownEvent | None = None
    try:
        wait = COUNTDOWN_START_WAIT if start_wait is None else start_wait
        event = power.pending or await _countdown_start(subscription, wait)
        if event is None or event.action not in WAITED_ACTIONS:
            return None
        current = event
        view = CountdownView(console)
        view.show(event)
        while event.phase not in _FINAL_PHASES:
            received = await _next_event(subscription)
            if received is None:  # the bus closed
                return None
            if isinstance(received, ResyncEvent):  # events were lost: read the state
                latest = power.pending
                if latest is None or latest.countdown_id != current.countdown_id:
                    return None
                received = latest
            if (
                not isinstance(received, PowerCountdownEvent)
                or received.countdown_id != current.countdown_id
            ):
                continue
            event = received
            view.show(event)
        if event.phase == "executing":
            await _executed(power, current.countdown_id)
        return None
    except asyncio.CancelledError:
        _uncancel()
        if view is not None:
            view.close()
        target = current if current is not None else power.pending
        try:
            cancelled = target is not None and await power.cancel(target.countdown_id)
        except QueueError as exc:
            _error(f"the countdown cannot be cancelled: {exc}")
            cancelled = False
        if target is not None and cancelled:
            kept = _COUNTDOWN_KEPT.get(target.action, "stays on")
            print(f"Interrupted: the countdown is cancelled, the computer {kept}.", file=sys.stderr)
        else:
            print("Interrupted.", file=sys.stderr)
        return EXIT_INTERRUPTED
    finally:
        if view is not None:
            view.close()


async def _next_event(subscription: Subscription) -> object | None:
    try:
        return await subscription.__anext__()
    except StopAsyncIteration:
        return None


async def _countdown_start(subscription: Subscription, wait: float) -> PowerCountdownEvent | None:
    """The first ``started`` / ``tick`` event within ``wait`` seconds, else ``None``."""
    try:
        async with asyncio.timeout(wait):
            async for event in subscription:
                if isinstance(event, PowerCountdownEvent) and event.phase in ("started", "tick"):
                    return event
    except TimeoutError:
        pass
    return None


async def _executed(power: PowerLike, countdown_id: str) -> None:
    """Give the power service a bounded time to run the action before Reframe closes (its
    ``close`` cancels a countdown that still runs)."""
    deadline = time.monotonic() + COUNTDOWN_EXECUTE_WAIT
    while time.monotonic() < deadline:
        pending = power.pending
        if pending is None or pending.countdown_id != countdown_id:
            return
        await asyncio.sleep(0.1)


#: The parsed-name fields that ``reframe name`` prints, in this order, with their labels.
_NAME_FIELDS: tuple[tuple[str, str], ...] = (
    ("kind", "kind"),
    ("name", "name"),
    ("year", "year"),
    ("episode_code", "episode"),
    ("season", "season"),
    ("episodes", "episode numbers"),
    ("sub_title", "episode title"),
    ("edition", "edition"),
    ("resolution", "resolution"),
    ("source_type", "source"),
    ("release_group", "group"),
)


def parsed_fields(result: NameResult) -> str:
    """``kind movie · name Hacksaw.Ridge · year 2016 · resolution 2160p · …``."""
    parts = []
    for field, label in _NAME_FIELDS:
        value = getattr(result.fields, field)
        if value is None or value == [] or (field == "episodes" and len(value) < 2):
            continue
        if isinstance(value, list):
            value = ", ".join(str(v) for v in value)
        parts.append(f"{label} {value}")
    return " · ".join(parts)


def output_name(result: NameResult) -> str:
    """The rendered name without the extension: ``Hacksaw.Ridge``."""
    suffix = f".{result.extension}"
    rel = result.relative_path
    return rel[: -len(suffix)] if rel.endswith(suffix) else rel


def render_name(console: Console, file: Path, result: NameResult, *, exists: bool) -> None:
    _say(console, display_path(file.name), "bold")
    rows: list[tuple[str, str]] = [
        ("Source", f"{result.source} ({result.reason})"),
        ("Parsed", parsed_fields(result) or NONE),
        ("Template", f"{result.template} ({result.template_kind})"),
        ("Name", output_name(result)),
        ("File", str(result.path) if result.path is not None else result.relative_path),
    ]
    if result.skipped_folders:
        rows.append(("Skipped", ", ".join(result.skipped_folders)))
    rows += [("Note", note) for note in result.notes]
    if not exists:
        rows.append(("Note", "The file does not exist: the name comes from the path alone."))
    _rows(console, rows, 8)
    render_issues(console, result.issues)


def name_targets(paths: Sequence[Path]) -> list[tuple[Path, Path | None, bool]]:
    """``(file, root, exists)`` for each path of ``reframe name``: a folder gives its media
    files (with the folder as the root that generic-folder skipping stays in), anything else
    is named as a file, also when it does not exist."""
    targets: list[tuple[Path, Path | None, bool]] = []
    for raw in paths:
        path = Path(os.path.abspath(raw))
        if path.is_dir():
            found = find_media_files([path])
            if not found.files:
                _warn(f"{path}: no media files in this folder.")
            targets += [(file, path, True) for file in found.files]
        else:
            targets.append((path, None, path.exists()))
    return targets


async def run_name(
    paths: Sequence[Path], *, template: str | None, preset: str | None, as_json: bool
) -> int:
    """``reframe name``: the output name of each path (a folder: of its media files)."""
    console = make_console()
    async with open_reframe() as app:
        if (chosen := _preset(app, preset)) is None:
            return EXIT_USAGE
        named: list[tuple[Path, NameResult, bool]] = []
        for file, root, exists in await asyncio.to_thread(name_targets, paths):
            result = await app.jobs.name(file, preset=chosen, template=template, root=root)
            named.append((file, result, exists))
    if not named:
        _error("no media files to name.")
        return EXIT_NOT_FOUND
    if template is not None:
        bad = [
            issue
            for issue in named[0][1].issues
            if issue.severity is Severity.ERROR and issue.code.startswith("naming.")
        ]
        if bad:
            for issue in bad:
                _error(f"--template: {issue.message}")
            return EXIT_USAGE
    if as_json:
        _write_json([result for _, result, _ in named])
    else:
        for i, (file, result, exists) in enumerate(named):
            if i:
                console.print()
            render_name(console, file, result, exists=exists)
    has_error = any(has_errors(result.issues) for _, result, _ in named)
    return EXIT_FAILED if has_error else EXIT_OK


_EXIT_HELP_QUEUE_READ = (
    "Exit codes: 0 done; 1 there is no such job, or the saved queue cannot be read; 2 usage error."
)
_EXIT_HELP_QUEUE_ACTION = (
    "Exit codes: 0 done; 1 there is no such job, its state does not allow the action, or no "
    "Reframe server can be reached; 2 usage error."
)
#: Characters of a job id that ``reframe queue list`` shows. Every command takes any start of
#: an id that names one job.
SHORT_ID = 8
#: Seconds between two reads of a followed log.
LOG_POLL = 0.5


def find_job(jobs: Sequence[QueueJob], ref: str) -> QueueJob | str:
    """The job whose id is ``ref`` or starts with it, else the error message."""
    if not ref:
        return "name a job by its id or the start of it."
    for job in jobs:
        if job.id == ref:
            return job
    matches = [job for job in jobs if ref and job.id.startswith(ref)]
    if len(matches) == 1:
        return matches[0]
    if not matches:
        return f"there is no job {ref} in the queue."
    return f"{ref} is the start of {len(matches)} job ids: give more of it."


def _job_name(job: QueueJob) -> str:
    return f"{job.id[:SHORT_ID]} {Path(job.settings.source.path).name}"


def _encoder_unavailable_lines(job: QueueJob, issue: ValidationIssue, lead: str) -> list[str]:
    """The reason and the fixes of a job that failed because its encoder is not available."""
    lines = [printable(f"{lead}failed — encoder unavailable: {_one_line(issue.message)}")]
    lines += [
        printable(f"{lead}  fix: {_one_line(fix.label)}")
        for fix in issue.fixes
        if fix.target == "job"
    ]
    lines.append(
        f"{lead}  or choose another encoder (edit the job in the app), or check again: "
        f"reframe encoders, then reframe queue retry {job.id[:SHORT_ID]}"
    )
    return lines


def queue_rows(jobs: Sequence[QueueJob]) -> list[str]:
    """The lines of ``reframe queue list``: position, id, state, progress, the source and the
    output, the error of a job that failed, then the counts."""
    header = ("#", "Id", "State", "Done", "Source → Output")
    rows = []
    for number, job in enumerate(jobs, start=1):
        progress = job.progress
        done = f"{progress.percent:.1f}%" if progress is not None and job.state in ACTIVE else ""
        output = job.output_path or job.settings.output.path
        target = output if output is not None else NONE
        rows.append(
            (
                str(number),
                job.id[:SHORT_ID],
                job.state.value,
                done,
                printable(f"{Path(job.settings.source.path).name} → {target}"),
            )
        )
    widths = [max(len(row[i]) for row in [header, *rows]) for i in range(len(header) - 1)]

    def line(row: tuple[str, ...]) -> str:
        cells = [
            cell.rjust(width) if index in (0, 3) else cell.ljust(width)
            for index, (cell, width) in enumerate(zip(row, widths, strict=False))
        ]
        return "  ".join([*cells, row[-1]]).rstrip()

    lines = [line(header)]
    lead = " " * (sum(widths[:2]) + 4)
    for row, job in zip(rows, jobs, strict=True):
        lines.append(line(row))
        unavailable = encoder_unavailable(job)
        if unavailable is not None:
            lines += _encoder_unavailable_lines(job, unavailable, lead)
        elif job.error and job.state is not JobState.DONE:
            lines.append(printable(f"{lead}{job.state.value}: {_one_line(job.error)}"))
    counts = [
        f"{sum(1 for job in jobs if job.state is state)} {state.value}"
        for state in JobState
        if any(job.state is state for job in jobs)
    ]
    lines.append("")
    lines.append(f"{_plural(len(jobs), 'job')}: {', '.join(counts)}.")
    return lines


@dataclasses.dataclass
class _Queue:
    """What ``reframe queue list`` and ``log`` read."""

    remote: RemoteQueue | None
    """The owner's queue; ``None``: the saved queue."""
    jobs: list[QueueJob]
    unreadable: bool = False
    """The saved queue could not be read at all (a warning says why)."""
    unused: str | None = None
    """Why the server that ``server.json`` names is not used."""


@asynccontextmanager
async def _owner_or_saved() -> AsyncIterator[_Queue]:
    """The owner's queue when a server runs for this data folder (none is started), else the
    saved queue as the file holds it: no lock is taken and nothing is restored."""
    from reframe.remote.owner import endpoint_path, read_endpoint

    data_dir = paths.data_dir()
    found = await connect_owner(data_dir, start=False)
    if not isinstance(found, str):
        try:
            yield _Queue(found, found.list())
        finally:
            await found.close(detach=True)
        return
    named = await asyncio.to_thread(read_endpoint, endpoint_path(data_dir))
    saved = await asyncio.to_thread(read_saved_queue, data_dir)
    if saved.problem is not None:
        _warn(f"the saved queue: {saved.problem}")
    unreadable = saved.problem is not None and not saved.jobs
    yield _Queue(None, saved.jobs, unreadable, found if named is not None else None)


def _not_used(reason: str) -> str:
    return f"the Reframe server of this data folder cannot be used ({reason}): the saved queue."


async def run_queue_list(*, as_json: bool) -> int:
    """``reframe queue list``: every job of the shared queue."""
    async with _owner_or_saved() as found:
        pass
    jobs = found.jobs
    code = EXIT_FAILED if found.unreadable else EXIT_OK
    if as_json:
        _write_json(jobs)
        return code
    console = make_console()
    if found.unused is not None:
        line = _not_used(found.unused)
        _say(console, line[0].upper() + line[1:], "dim")
    elif found.remote is None:
        _say(console, "No Reframe server runs for this data folder: the saved queue.", "dim")
    if not jobs:
        if not found.unreadable:
            _say(console, "The queue is empty.")
        return code
    for line in queue_rows(jobs):
        console.print(Text(line), soft_wrap=True, crop=False)
    return code


class _LogPrinter:
    """Prints a log file from where it stopped, whole lines only until :meth:`rest`."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.offset = 0
        self.held = b""

    def more(self) -> None:
        try:
            with self.path.open("rb") as file:
                file.seek(self.offset)
                data = file.read()
        except FileNotFoundError:
            return
        self.offset += len(data)
        *lines, self.held = (self.held + data).split(b"\n")
        for line in lines:
            self._write(line)

    def rest(self) -> None:
        self.more()
        if self.held:
            self._write(self.held)
            self.held = b""

    def _write(self, line: bytes) -> None:
        text = line.decode("utf-8", errors="replace").rstrip("\r")
        sys.stdout.write(printable(text) + "\n")
        sys.stdout.flush()


async def run_queue_log(ref: str, *, follow: bool) -> int:
    """``reframe queue log``: the job's log file; ``follow``: and what is written to it until
    the job ends."""
    data_dir = paths.data_dir()
    async with _owner_or_saved() as found:
        if found.unused is not None:
            _warn(_not_used(found.unused))
        job = find_job(found.jobs, ref)
        if isinstance(job, str):
            _error(job)
            return EXIT_FAILED
        printer = _LogPrinter(job.log_path or log_file(data_dir, job.id))
        await asyncio.to_thread(printer.more)
        job_id = job.id
        stopped = False
        while follow:
            if found.remote is not None:
                current = found.remote.get(job_id)
                # A lost connection makes a running job interrupted in the copy: a guess.
                if found.remote.lost is not None:
                    stopped = current is not None and current.state not in _ENDED_ON_ITS_OWN
                    break
                if current is None or current.state in ENDED:
                    break
            else:
                state, alive = await asyncio.to_thread(_saved_state, data_dir, job_id)
                if state is None or state in ENDED:
                    break
                # Nothing writes the log of a job whose owner is gone: it will not end.
                if not alive:
                    stopped = True
                    break
            await asyncio.sleep(LOG_POLL)
            await asyncio.to_thread(printer.more)
        await asyncio.to_thread(printer.rest)
    if stopped:
        _error(f"the Reframe server stopped before job {job_id[:SHORT_ID]} ended.")
        return EXIT_FAILED
    return EXIT_OK


#: The ends that a lost connection cannot cause.
_ENDED_ON_ITS_OWN = frozenset({JobState.DONE, JobState.FAILED, JobState.CANCELLED})


def _saved_state(data_dir: Path, job_id: str) -> tuple[JobState | None, bool]:
    """The job's state in the saved queue (``None``: not in it), and whether its owner still
    runs. Blocking."""
    states = [job.state for job in read_saved_queue(data_dir).jobs if job.id == job_id]
    return (states[0] if states else None), _owner_alive(data_dir)


def _owner_alive(data_dir: Path) -> bool:
    """The process that held ``queue.lock`` last still runs (the file keeps its pid; the lock
    is not taken). Blocking."""
    try:
        text = (data_dir / LOCK_FILE).read_text(encoding="ascii", errors="replace").strip()
    except OSError:
        return False
    return text.isdigit() and psutil.pid_exists(int(text))


@asynccontextmanager
async def _owner(action: str) -> AsyncIterator[RemoteQueue | None]:
    """The owner's queue (one is started when none runs), closed after; ``None`` after the
    error line when none can be used."""
    found = await connect_owner(paths.data_dir())
    if isinstance(found, str):
        _error(f"{action} needs the Reframe server that owns the queue: {found}.")
        yield None
        return
    try:
        yield found
    finally:
        await found.close(detach=True)


_ALL_DONE = {
    "pause": "Paused every running job.",
    "resume": "Resumed every paused job.",
    "cancel": "Cancelled every job that had not ended.",
}
#: The states that each action of ``reframe queue`` acts on, and what it says for another.
_ACTS_ON = {
    "pause": (frozenset({JobState.RUNNING}), "it is {state}, not running"),
    "resume": (frozenset({JobState.PAUSED}), "it is {state}, not paused"),
    "cancel": (frozenset({JobState.WAITING, *ACTIVE}), "it has ended ({state})"),
}


async def run_queue_action(action: str, refs: Sequence[str], *, every: bool) -> int:
    """``reframe queue pause|resume|cancel``: the named jobs, or ``every`` one."""
    if every == bool(refs):
        _error("name the jobs (an id or the start of one), or give --all.")
        return EXIT_USAGE
    async with _owner(f"reframe queue {action}") as remote:
        if remote is None:
            return EXIT_FAILED
        console = make_console()
        call = {"pause": remote.pause, "resume": remote.resume, "cancel": remote.cancel}[action]
        if every:
            await call()
            _say(console, _ALL_DONE[action])
            return EXIT_OK
        code = EXIT_OK
        for ref in refs:
            job = find_job(remote.list(), ref)
            if isinstance(job, str):
                _error(job)
                code = EXIT_FAILED
                continue
            states, refusal = _ACTS_ON[action]
            if job.state not in states:
                _error(f"{_job_name(job)}: {refusal.format(state=job.state.value)}.")
                code = EXIT_FAILED
                continue
            try:
                await call(job.id)
            except QueueError as exc:
                _error(f"{_job_name(job)}: {exc}")
                code = EXIT_FAILED
                continue
            after = remote.get(job.id)
            state = after.state.value if after is not None else "removed"
            _say(console, f"{_job_name(job)}: {state}")
        return code


async def run_queue_retry(ref: str) -> int:
    """``reframe queue retry``: a failed, cancelled or interrupted job waits again, and a
    waiting job is started (it runs in the server, as a detached job)."""
    async with _owner("reframe queue retry") as remote:
        if remote is None:
            return EXIT_FAILED
        console = make_console()
        job = find_job(remote.list(), ref)
        if isinstance(job, str):
            _error(job)
            return EXIT_FAILED
        try:
            retried = await remote.retry(job.id)
        except QueueError as exc:
            _error(f"{_job_name(job)}: {exc}")
            return EXIT_FAILED
        if retried.state is not JobState.WAITING:
            _say(console, f"{_job_name(job)}: {retried.state.value}", "bold red")
            render_issues(console, retried.issues, severities=(Severity.ERROR,))
            return EXIT_FAILED
        remote.start(job_ids=[job.id])
        _say(console, f"{_job_name(job)}: waiting; it starts when a slot is free.")
        return EXIT_OK


async def run_queue_remove(ref: str) -> int:
    """``reframe queue remove``: a job that does not run, with its log."""
    async with _owner("reframe queue remove") as remote:
        if remote is None:
            return EXIT_FAILED
        job = find_job(remote.list(), ref)
        if isinstance(job, str):
            _error(job)
            return EXIT_FAILED
        try:
            await remote.remove(job.id)
        except QueueError as exc:
            _error(f"{_job_name(job)}: {exc}")
            return EXIT_FAILED
        _say(make_console(), f"Removed {_job_name(job)}.")
        return EXIT_OK


_EXIT_HELP_TOOLS_STATUS = "Exit codes: 0 ffmpeg and ffprobe can be used; 4 one of them cannot."
_EXIT_HELP_TOOLS_FETCH = (
    "Exit codes: 0 installed, or already installed with every file intact; 1 the download, "
    "the size or SHA-256 check, the archive or the version check failed, no build is pinned "
    "for this computer, or it is installed but another Reframe process does not use it; 2 "
    "usage error, unknown build, no archive for the platform, or an archive file that is not "
    "an offered build's (name the build with --build); 3 the archive file does not exist; 130 "
    "interrupted (Ctrl+C: the download stops, and the last "
    "line says whether the build was installed before the interrupt)."
)
_EXIT_HELP_TOOLS_LIST = (
    "Exit codes: 0 listed (also an old list, with a warning); 1 --available, and GitHub gives no "
    "list; 2 usage error."
)
_EXIT_HELP_TOOLS_INSTALL = (
    "Exit codes: 0 installed, or already installed with every file intact; 1 no such build, the "
    "download or a check failed, the archive file is refused, or it is installed but another "
    "Reframe process does not use it; 2 usage error; 3 the archive file does not exist; 130 "
    "interrupted (Ctrl+C)."
)
_EXIT_HELP_TOOLS_CHANGE = (
    "Exit codes: 0 done; 1 no installed build has this id, it is damaged, in use or used by a "
    "job, a path set elsewhere decides, or another Reframe process uses the data folder and is "
    "not a server this command can use; 2 usage error; 130 interrupted (Ctrl+C)."
)
#: The tools without which Reframe cannot probe or encode.
REQUIRED_TOOLS: tuple[ToolName, ...] = ("ffmpeg", "ffprobe")
#: The build that the build-mismatch hint names when no other offered build fits better.
FALLBACK_BUILD = "compat"
#: Seconds ``reframe tools status`` waits for the cached encoder statuses.
CACHED_ENCODERS_WAIT = 15.0


def offered_builds_text() -> str:
    """The offered builds of the pinned manifest for ``reframe tools fetch --help``."""
    try:
        builds = load_manifest()
    except FetchError:  # pragma: no cover - the manifest ships with the package
        return ""
    offered = [f"{b.name} ({b.label}): {b.summary}" for b in builds.values() if b.offered]
    return "\n\n".join(["Builds to choose:", *offered]) if offered else ""


def _release(offer: ToolBuildOffer) -> tuple[int, ...]:
    """Three numbers: a tuple of two is less than the same with a zero added."""
    parts = [int(part) for part in re.findall(r"\d+", offer.release_version)]
    return (*parts, 0, 0, 0)[:3]


def other_build(in_use: InstalledToolBuild | None, builds: ToolBuilds | None) -> str | None:
    """The offered build to suggest for a driver too old for the FFmpeg in use (``in_use``:
    ``None`` for one that is no installed build). Only a build of an older FFmpeg release can
    need an older driver; ``None`` when none is offered."""
    offers = builds.builds if builds is not None else []
    names = [offer.name for offer in offers]
    version = None if in_use is None else parse_ffmpeg_version(f"ffmpeg version {in_use.version}")
    current = None if version is None else version.release
    if current is None:
        return FALLBACK_BUILD if FALLBACK_BUILD in names or not names else names[0]
    older = [offer for offer in offers if _release(offer) < current]
    return max(older, key=_release).name if older else None


def older_nvenc_builds(
    in_use: InstalledToolBuild | None, builds: ToolBuilds | None
) -> list[NvencTestedBuild]:
    """The builds whose NVENC was tried, of an older FFmpeg than ``in_use``."""
    tested = [] if builds is None else builds.nvenc_tested
    version = None if in_use is None else parse_ffmpeg_version(f"ffmpeg version {in_use.version}")
    if version is None or version.series is None:
        return tested
    return [b for b in tested if tuple(map(int, b.branch.split("."))) < version.series]


def build_mismatch_hints(
    statuses: Iterable[EncoderStatus],
    other: str | None,
    tested: Sequence[NvencTestedBuild] = (),
) -> list[str]:
    """The ``hint:`` lines for the encoders that this FFmpeg build cannot use on this computer:
    one per cause. Another build cannot fix a system library, so only a driver's line names
    one (``other``; ``None``: no offered build needs an older driver). ``tested``: builds to
    install for an NVIDIA driver."""
    mismatches = [status for status in statuses if status.build_mismatch]
    library = [s.id for s in mismatches if s.build_mismatch_cause == "system_library"]
    driver = [s.id for s in mismatches if s.id not in library]
    hints = []
    if driver:
        head = f"hint: {', '.join(driver)} {_need(driver)} newer system software than this FFmpeg "
        if other is None:
            hints.append(
                f"{head}build expects: update the driver (no offered build works with an older "
                "one), or use your own FFmpeg (REFRAME_FFMPEG / tools.ffmpeg)."
            )
        else:
            hints.append(
                f"{head}build expects: update the driver, or use another build (reframe tools "
                f"fetch --build {other}, or REFRAME_FFMPEG / tools.ffmpeg)."
            )
        # Not for av1_nvenc: no build was tried with it, and FFmpeg 7.1 does not have it.
        if tested and not {"h264_nvenc", "hevc_nvenc"}.isdisjoint(driver):
            tried = ", ".join(f"{build.id} (driver {build.driver})" for build in tested)
            hints.append(
                f"hint: H.264 and H.265 NVENC worked with these builds: {tried}. "
                '"reframe tools install ID" installs one.'
            )
    if library:
        hints.append(
            f"hint: {', '.join(library)} {_need(library)} a system library (libva) that is "
            "missing or older than this FFmpeg build expects: install or update it, or use your "
            "own FFmpeg (REFRAME_FFMPEG / tools.ffmpeg). The desktop app ships a libva that its "
            "downloaded FFmpeg uses."
        )
    return hints


def _need(ids: Sequence[str]) -> str:
    return "needs" if len(ids) == 1 else "need"


async def _builds(app: Reframe) -> ToolBuilds | None:
    try:
        return await app.tools.builds()
    except FetchError:  # pragma: no cover - the manifest ships with the package
        return None


async def _hints(app: Reframe, statuses: Iterable[EncoderStatus], tools: ToolSet) -> list[str]:
    installed = await app.tools.installed()
    in_use = next((build for build in installed if build.id == tools.ffmpeg.build_id), None)
    builds = await _builds(app)
    return build_mismatch_hints(
        statuses, other_build(in_use, builds), older_nvenc_builds(in_use, builds)
    )


def tool_problem(info: ToolInfo) -> str:
    """``ffmpeg is not usable (missing, not found anywhere): …`` and, when an override does
    not decide the path, how to get the pinned build."""
    text = _not_usable(info)
    if info.origin not in (ToolOrigin.ENV, ToolOrigin.SETTINGS):
        text += ' "reframe tools fetch" installs the pinned FFmpeg build.'
    return text


def installed_text(installed: Sequence[InstalledToolBuild], builds: ToolBuilds | None) -> str:
    """The line about the installed builds in ``reframe tools status``, and whether the one that
    Reframe uses without an override is outdated."""
    if not installed:
        return 'Installed builds: none ("reframe tools fetch" downloads one).'
    text = f'Installed builds: {len(installed)} ("reframe tools list" shows them).'
    chosen = None if builds is None else builds.installed
    if builds is not None and chosen is not None and chosen.outdated:
        pinned = next((b.version for b in builds.builds if b.name == chosen.name), None)
        what = f"{pinned} as" if pinned else "another version of"
        text += (
            f' FFmpeg {chosen.version} is outdated: this release pins {what} "{chosen.name}" '
            f'("reframe tools fetch --build {chosen.name}" installs it).'
        )
    return text


def _print_tool_lines(console: Console, tools: ToolSet) -> None:
    for line in status_lines(tools):
        _say(console, line)


async def _cached_encoders(subscription: Subscription, app: Reframe) -> list[EncoderStatus]:
    """The encoder statuses that the detection shows first: the cached result of this ffmpeg
    (all ``checking`` when there is none; empty after :data:`CACHED_ENCODERS_WAIT`)."""
    try:
        async with asyncio.timeout(CACHED_ENCODERS_WAIT):
            async for event in subscription:
                if isinstance(event, CapabilitiesChangedEvent):
                    break
    except TimeoutError:
        return []
    return list(app.capabilities.snapshot.encoders.values())


async def run_tools_status(*, as_json: bool) -> int:
    """``reframe tools status``: the discovery result, the number of installed builds and, when
    the cached detection result says so, the build-mismatch hints. Returns the exit code."""
    hints: list[str] = []
    summary = ""
    async with open_reframe() as app:
        # Subscribed before the first await: the detection publishes the cached statuses once.
        subscription = app.events.subscribe(types={"capabilities.changed"})
        tools = await app.tools.status()
        if as_json:
            subscription.close()
        else:
            async with subscription:
                statuses = await _cached_encoders(subscription, app)
            summary = installed_text(await app.tools.installed(), await _builds(app))
            hints = await _hints(app, statuses, tools)
    if as_json:
        _write_json(tools)
    else:
        console = make_console()
        _print_tool_lines(console, tools)
        _say(console, summary, "dim")
        for hint in hints:
            _say(console, hint)
    problems = [tools.get(name) for name in REQUIRED_TOOLS if not tools.get(name).usable]
    for info in problems:
        _error(tool_problem(info))
    return EXIT_NO_TOOL if problems else EXIT_OK


#: Lines mode: a progress line every this many percent of the fetch.
FETCH_PROGRESS_STEP = 10.0


class FetchView:
    """The progress of ``reframe tools fetch``: a bar with the step on a terminal; otherwise
    one line per step and a line every :data:`FETCH_PROGRESS_STEP` percent."""

    def __init__(self, console: Console, *, live: bool | None = None) -> None:
        self.console = console
        self._message: str | None = None
        self._percent = -FETCH_PROGRESS_STEP
        self._progress: Progress | None = None
        self._task: TaskID | None = None
        if console.is_terminal if live is None else live:
            self._progress = Progress(
                TextColumn("{task.description}"),
                BarColumn(),
                TextColumn("{task.percentage:>5.1f}%"),
                console=console,
                transient=True,
            )
            self._progress.start()
            self._task = self._progress.add_task("Fetching", total=100.0)

    def update(self, task: TaskInfo) -> None:
        message = task.message or "Fetching"
        if self._progress is not None and self._task is not None:
            self._progress.update(
                self._task, description=printable(message), completed=task.progress or 0.0
            )
            return
        percent = task.progress
        if message != self._message:
            self._message = message
            if percent is not None:
                self._percent = percent
            suffix = f" ({percent:.0f}%)" if percent else ""
            _say(self.console, message + suffix)
        elif percent is not None and percent - self._percent >= FETCH_PROGRESS_STEP:
            self._percent = percent - percent % FETCH_PROGRESS_STEP
            _say(self.console, f"  {percent:.0f}%", "dim")

    def close(self) -> None:
        if self._progress is not None:
            self._progress.stop()
            self._progress = None


async def _follow_task(
    app: Reframe,
    subscription: Subscription,
    task_id: str,
    update: Callable[[TaskInfo], object] | None,
) -> TaskInfo:
    """Give the progress of ``task_id`` to ``update`` until it ends; its final info."""
    update = update or (lambda _info: None)
    async for event in subscription:
        if isinstance(event, (TaskProgressEvent, TaskDoneEvent)) and event.task.id == task_id:
            update(event.task)
            if isinstance(event, TaskDoneEvent):
                break
        elif isinstance(event, ResyncEvent):
            info = app.tasks.get(task_id)
            if info is not None:
                update(info)
    return await app.tasks.wait(task_id)


async def run_tools_fetch(
    *, build: str | None, platform: str | None, archive: Path | None = None
) -> int:
    """``reframe tools fetch``: a pinned build, downloaded or from its archive file
    (``archive``), through the ``tools_fetch`` task (progress, then the tool lines). Returns the
    exit code; Ctrl+C stops the download (exit 130)."""
    try:
        builds = load_manifest()
    except FetchError as exc:  # pragma: no cover - the manifest ships with the package
        _error(f"the pinned-build manifest cannot be read: {exc}")
        return EXIT_FAILED
    host = host_platform()
    if archive is not None:
        if platform is not None:
            _error("--file installs a build for this computer: leave out --platform.")
            return EXIT_USAGE
        if not await asyncio.to_thread(archive.is_file):
            _error(f"{archive}: there is no such file.")
            return EXIT_NOT_FOUND
    elif build is None:
        build = "default"
    target = platform or host
    if target is None:
        _error(
            "no FFmpeg build is pinned for this computer: --platform downloads one for "
            f"another computer ({', '.join(PLATFORMS)})."
        )
        return EXIT_FAILED
    if build is not None and build not in builds:
        names = ", ".join(f'"{name}"' for name in sorted(builds))
        _error(f'there is no build "{build}" in the manifest. Builds: {names}.')
        return EXIT_USAGE
    try:
        chosen = choose_build(builds, build, target, archive)
    except FetchError as exc:
        _error(f"{exc} (--build NAME).")
        return EXIT_USAGE
    pinned = chosen.platforms.get(target)
    if pinned is None:
        _error(f'the build "{chosen.name}" has no archive for {target}.')
        return EXIT_USAGE
    console = make_console()
    source = archive if archive is not None else pinned.url
    _say(console, f"FFmpeg {chosen.version} ({chosen.name}, {target}): {source}")

    def start(app: Reframe, use: bool, held: HeldBuilds | None) -> TaskInfo:
        if archive is not None:
            return app.tools.install_file(archive, build=chosen.name, use=use, held=held)
        return app.tools.fetch(build=chosen.name, platform=target, use=use, held=held)

    def hint(failed: TaskInfo) -> str | None:
        if failed.error_code != FETCH_OFFLINE:
            return None
        return (
            f"download {pinned.url} on another computer, then run "
            '"reframe tools fetch --file ARCHIVE" here.'
        )

    return await run_install_task(
        console,
        start,
        what="install" if archive is not None else "fetch",
        native=target == host,
        hint=hint,
    )


async def run_install_task(
    console: Console,
    start: Callable[[Reframe, bool, HeldBuilds | None], TaskInfo],
    *,
    what: str,
    native: bool = True,
    use: bool = True,
    hint: Callable[[TaskInfo], str | None] = lambda _failed: None,
) -> int:
    """Install a build in this process, whatever its archive comes from, and use it (``use``):
    a server that owns the data folder switches by itself. ``start(app, use, held)`` starts the
    task. ``what`` names it in messages. ``native=False``: a build for another computer. Returns
    the exit code; Ctrl+C stops the task (exit 130)."""
    from reframe.remote import RemoteError, connect_tools

    remote: RemoteTools | None = None
    blocked: str | None = None
    if native:
        try:
            remote = await connect_tools(paths.data_dir())
        except RemoteError as exc:
            blocked = str(exc)
    # The command prints the task's progress and result itself; without a handler, Python
    # would print the task's error log record on stderr as well.
    quiet = logging.NullHandler()
    loggers = [
        logging.getLogger(m.__name__) for m in (fetch_module, install_module, releases_module)
    ]
    for logger in loggers:
        logger.addHandler(quiet)
    try:
        async with open_reframe(detect=False) as app:
            subscription = app.events.subscribe(types={"task.progress", "task.done"})
            here = use and native and remote is None and blocked is None
            info = start(app, here, None if remote is None else _held_by(remote))
            view = FetchView(console)
            try:
                final = await _follow_task(app, subscription, info.id, view.update)
            except asyncio.CancelledError:
                _uncancel()
                view.close()
                print(f"Interrupted: stopping the {what}…", file=sys.stderr)
                app.tasks.cancel(info.id)
                ended = await app.tasks.wait(info.id)
                left = _interrupted_text(ended, app.tasks.value(info.id), used=here)
                print(left, file=sys.stderr)
                return EXIT_INTERRUPTED
            finally:
                subscription.close()
                view.close()
            if final.state is not TaskState.DONE:
                failed = final.state is TaskState.FAILED
                reason = (final.error or "no reason given") if failed else "it was cancelled"
                _error(f"the {what} failed: {reason}")
                advice = hint(final)
                if advice is not None:
                    print(printable(f"hint: {advice}"), file=sys.stderr)
                return EXIT_FAILED
            result = app.tasks.value(info.id)
            assert isinstance(result, ToolFetchResult)
            _installed_report(console, result, what)
            if not native:
                _say(
                    console,
                    f"This build is for {result.platform}: tool discovery on this computer "
                    f"does not use it. Copy {result.install_dir} to <data dir>/tools/ffmpeg "
                    "on that computer.",
                )
                return EXIT_OK
            if here:
                assert app.tools.current is not None
                _print_tool_lines(console, app.tools.current)
                if result.not_used is not None:
                    _warn(f"FFmpeg {result.version} is not used: {result.not_used}")
                return EXIT_OK if result.switch is None else _switched(result.switch, saved=False)
        if not use:
            _say(console, f'It is not in use: "reframe tools use {result.id}" switches to it.')
            return EXIT_OK
        if remote is None:
            _error(
                f"FFmpeg {result.id} is installed, but not in use: {blocked}. Close that "
                f'process, then run "reframe tools use {result.id}".'
            )
            return EXIT_FAILED
        return await _switch_installed(console, remote, result.id)
    finally:
        for logger in loggers:
            logger.removeHandler(quiet)
        if remote is not None:
            await remote.close()


async def _switch_installed(console: Console, remote: RemoteTools, build_id: str) -> int:
    """The second half of an install beside a server: it switches to the installed build."""
    from reframe.remote import RemoteError

    try:
        return await _use_build(console, remote, build_id)
    except RemoteError as exc:
        if exc.code == PATH_OVERRIDES_BUILD:
            _warn(f"FFmpeg {build_id} is not used: {exc}")
            return EXIT_OK
        _error(f"FFmpeg {build_id} is installed, but {remote.server} does not use it: {exc}")
        return EXIT_FAILED


def _held_by(remote: RemoteTools) -> HeldBuilds:
    """The jobs of the server that use a build."""
    from reframe.remote import RemoteError

    async def held(build_id: str) -> Sequence[str]:
        try:
            installed = await remote.installed()
        except RemoteError as exc:
            # The server is gone with its jobs, or it is too old to use the builds' folders.
            if exc.code in ("connection.lost", "protocol"):
                return []
            raise FetchError(str(exc)) from None
        return next((build.used_by_jobs for build in installed if build.id == build_id), [])

    return held


def _interrupted_text(ended: TaskInfo, result: object, *, used: bool) -> str:
    """What a stopped install left: a stop that came too late does not undo it. ``used``: an
    install by this process also switches to the build."""
    if isinstance(result, ToolFetchResult):
        text = f"Installed FFmpeg {result.version} into {result.install_dir} before the interrupt"
    elif ended.progress == 100.0 and ended.message:
        text = ended.message
    else:
        return "Nothing was installed."
    return printable(f"{text}." if used else f"{text}. It is not in use.")


def _installed_report(console: Console, result: ToolFetchResult, what: str) -> None:
    if result.downloaded:
        line = f"Installed FFmpeg {result.version} into {result.install_dir}."
    else:
        line = (
            f"FFmpeg {result.version} is already installed in {result.install_dir} and every "
            f"file is intact: nothing was {'installed' if what == 'install' else 'downloaded'}."
        )
    _say(console, line, "bold green")


def _switched(switch: ToolBuildSwitch, *, saved: bool) -> int:
    """The warnings and the exit code after a switch. ``saved``: a server goes on with the
    build even when the setting could not be saved."""
    if switch.lost_encoders:
        back = (
            "" if switch.previous is None else f' "reframe tools use {switch.previous}" goes back.'
        )
        _warn(
            f"{', '.join(switch.lost_encoders)} worked with the FFmpeg used before, and "
            f"{'does' if len(switch.lost_encoders) == 1 else 'do'} not work with this build.{back}"
        )
    if switch.not_saved is None:
        return EXIT_OK
    if saved:
        _warn(f"the choice lasts until Reframe ends, because it was not saved: {switch.not_saved}")
        return EXIT_OK
    _error(f"the choice of FFmpeg {switch.build} could not be saved: {switch.not_saved}")
    return EXIT_FAILED


class _Builds(Protocol):
    """The installed builds: this process's, or those of the server that owns the data folder.
    A refusal is a ``FetchError`` or a ``RemoteError``."""

    async def installed(self) -> list[InstalledToolBuild]: ...

    async def use(
        self, build_id: str, on_progress: Callable[[TaskInfo], object] | None = None
    ) -> ToolBuildSwitch: ...

    async def remove(self, build_id: str) -> None: ...


class _LocalBuilds:
    """The builds of ``app`` when no other process uses the data folder."""

    def __init__(self, app: Reframe) -> None:
        self._app = app

    async def installed(self) -> list[InstalledToolBuild]:
        return await self._app.tools.installed()

    async def use(
        self, build_id: str, on_progress: Callable[[TaskInfo], object] | None = None
    ) -> ToolBuildSwitch:
        app = self._app
        async with app.events.subscribe(types={"task.progress", "task.done"}) as subscription:
            started = await app.tools.use(build_id)
            if isinstance(started, ValidationIssue):
                raise FetchError(started.message, code=started.code)
            try:
                final = await _follow_task(app, subscription, started.id, on_progress)
            except asyncio.CancelledError:
                app.tasks.cancel(started.id)
                await app.tasks.wait(started.id)
                raise
        if final.state is not TaskState.DONE:
            raise FetchError(final.error or "the switch was cancelled", code=final.error_code)
        switch = app.tasks.value(started.id)
        assert isinstance(switch, ToolBuildSwitch)
        return switch

    async def remove(self, build_id: str) -> None:
        removed = await self._app.tools.remove(build_id)
        if isinstance(removed, ValidationIssue):
            raise FetchError(removed.message, code=removed.code)


@asynccontextmanager
async def _open_builds(*, wait: float | None = None) -> AsyncIterator[_Builds]:
    """The server that owns the data folder, else this process. :raises RemoteError: another
    process uses the data folder (after ``wait`` seconds)."""
    from reframe.remote import connect_tools

    remote = await connect_tools(paths.data_dir(), wait=wait)
    if remote is not None:
        try:
            yield remote
        finally:
            await remote.close()
        return
    async with open_reframe(detect=False) as app:
        yield _LocalBuilds(app)


async def _use_build(console: Console, builds: _Builds, build_id: str) -> int:
    """Switch and say what came of it. :raises FetchError: :raises RemoteError: a refusal."""
    shown = ""

    def progress(task: TaskInfo) -> None:
        nonlocal shown
        if task.message and task.message != shown:
            shown = task.message
            _say(console, shown, "dim")

    switch = await builds.use(build_id, progress)
    if switch.previous == switch.build:
        _say(console, f"FFmpeg {switch.build} is already in use.")
    else:
        _say(console, f"FFmpeg {switch.build} is in use.", "bold green")
    return _switched(switch, saved=not isinstance(builds, _LocalBuilds))


def build_rows(installed: Sequence[InstalledToolBuild]) -> list[str]:
    """The lines of ``reframe tools list``: a ``*`` for the build in use, then the columns and a
    legend."""
    header = ("", "Id", "FFmpeg", "Build", "Trust", "Size", "")
    rows = []
    for build in installed:
        notes = []
        if build.problem is not None:
            notes.append(f"damaged: {_one_line(build.problem)}")
        if build.outdated:
            notes.append("outdated")
        if build.selected and not build.in_use:
            notes.append("chosen, but not in use")
        if build.used_by_jobs:
            notes.append(f"used by {_plural(len(build.used_by_jobs), 'job')}")
        rows.append(
            (
                "*" if build.in_use else "",
                build.id,
                build.release_series or NONE,
                printable(build.name or NONE),
                build.trust,
                fmt_bytes(build.size),
                printable("; ".join(notes)),
            )
        )
    return [*_columns(header, rows), "", f"* in use · {_plural(len(rows), 'build')}"]


def _columns(header: tuple[str, ...], rows: Sequence[tuple[str, ...]]) -> list[str]:
    widths = [max(len(row[i]) for row in [header, *rows]) for i in range(len(header))]
    return [
        "  ".join(cell.ljust(width) for cell, width in zip(row, widths, strict=True)).rstrip()
        for row in [header, *rows]
    ]


def release_rows(
    offers: Sequence[ToolBuildOffer], releases: Sequence[ToolRelease], installed: Collection[str]
) -> list[str]:
    """The lines of ``reframe tools list --available``: the pinned builds, then ``releases``,
    and the notes on them. ``installed``: the ids of the installed builds."""
    shown = [
        (offer.version, offer.release_version, offer.name, offer.date, offer.size, offer.notes)
        for offer in offers
        if offer.archive_url is not None
    ] + [(r.id, r.release_version, NONE, r.date, r.size, r.notes) for r in releases]
    rows = []
    notes: dict[str, list[str]] = {}
    for build_id, release, name, date, size, build_notes in shown:
        numbers = []
        for note in build_notes:
            text = _one_line(note.text)
            if note.nvenc_tested_driver is not None:
                text += f" NVENC was tried with driver {note.nvenc_tested_driver}."
            notes.setdefault(text, [])
            numbers.append(str(list(notes).index(text) + 1))
        rows.append(
            (
                build_id,
                release,
                printable(name),
                NONE if date is None else date.isoformat(),
                fmt_bytes(size),
                ", ".join(numbers) or NONE,
                "installed" if build_id in installed else "",
            )
        )
    lines = _columns(("Id", "FFmpeg", "Build", "Date", "Download", "Notes", ""), rows)
    if notes:
        lines += ["", *(f"{number}: {printable(text)}" for number, text in enumerate(notes, 1))]
    return lines


async def _installed_builds() -> list[InstalledToolBuild]:
    from reframe.remote import RemoteError

    try:
        async with _open_builds(wait=0) as builds:
            return await builds.installed()
    except RemoteError as exc:
        _warn(f"the jobs that use a build are not shown: {exc}")
    async with open_reframe(detect=False) as app:
        return await app.tools.installed()


async def run_tools_list(*, as_json: bool) -> int:
    """``reframe tools list``: every installed build."""
    installed = await _installed_builds()
    if as_json:
        _write_json(installed)
        return EXIT_OK
    console = make_console()
    if not installed:
        _say(console, 'No FFmpeg build is installed: "reframe tools fetch" downloads one.')
        return EXIT_OK
    for line in build_rows(installed):
        console.print(Text(line), soft_wrap=True, crop=False)
    return EXIT_OK


async def run_tools_available(*, every: bool, refresh: bool, as_json: bool) -> int:
    """``reframe tools list --available``: the builds that can be downloaded; ``every``: also the
    older ones."""
    async with open_reframe(detect=False) as app:
        found = await app.tools.releases(refresh=refresh)
        offers = (await app.tools.builds()).builds
        installed = {build.id for build in await app.tools.installed()}
    if as_json:
        _write_json(found)
    else:
        console = make_console()
        releases = [*found.newest, *(found.older if every else [])]
        for line in release_rows(offers, releases, installed):
            console.print(Text(line), soft_wrap=True, crop=False)
        if found.older and not every:
            _say(console, f"{_plural(len(found.older), 'older build')}: add --all.", "dim")
    if found.problem is None:
        return EXIT_OK
    if found.fetched_at is None:
        _error(f"the other FFmpeg releases cannot be listed: {found.problem.message}")
        return EXIT_FAILED
    _warn(f"the list is of {found.fetched_at.astimezone():%Y-%m-%d %H:%M}: {found.problem.message}")
    return EXIT_OK


async def run_tools_use(build_id: str) -> int:
    """``reframe tools use``: another installed build. Ctrl+C after the switch leaves it."""
    from reframe.remote import RemoteError

    try:
        async with _open_builds() as builds:
            try:
                return await _use_build(make_console(), builds, build_id)
            except asyncio.CancelledError:
                _uncancel()
                in_use = any(b.in_use and b.id == build_id for b in await builds.installed())
                what = f"FFmpeg {build_id} is in use" if in_use else "the build was not changed"
                print(printable(f"Interrupted: {what}."), file=sys.stderr)
                return EXIT_INTERRUPTED
    except (FetchError, RemoteError) as exc:
        _error(_with_list_hint(exc))
        return EXIT_FAILED


async def run_tools_remove(build_id: str) -> int:
    """``reframe tools remove``: delete an installed build."""
    from reframe.remote import RemoteError

    try:
        async with _open_builds() as builds:
            await builds.remove(build_id)
    except (FetchError, RemoteError) as exc:
        _error(_with_list_hint(exc))
        return EXIT_FAILED
    _say(make_console(), f"Removed FFmpeg {build_id}.")
    return EXIT_OK


def _with_list_hint(exc: FetchError | QueueError) -> str:
    if getattr(exc, "code", None) == BUILD_NOT_INSTALLED:
        return f'{exc} "reframe tools list" shows the installed builds.'
    return str(exc)


async def run_tools_install_release(version: str, *, use: bool) -> int:
    """``reframe tools install VERSION``: a released build, or a pinned one by its version."""

    def start(app: Reframe, use: bool, held: HeldBuilds | None) -> TaskInfo:
        return app.tools.install(version, use=use, held=held)

    def hint(failed: TaskInfo) -> str | None:
        if failed.error_code != RELEASE_UNKNOWN:
            return None
        return '"reframe tools list --available --all --refresh" shows the versions.'

    return await run_install_task(make_console(), start, what="install", use=use, hint=hint)


async def run_tools_install_file(archive: Path, *, allow_unknown: bool, use: bool) -> int:
    """``reframe tools install --file ARCHIVE``: any FFmpeg archive."""
    if not await asyncio.to_thread(archive.is_file):
        _error(f"{archive}: there is no such file.")
        return EXIT_NOT_FOUND

    def start(app: Reframe, here: bool, held: HeldBuilds | None) -> TaskInfo:
        return app.tools.install_file(archive, use=here, allow_unknown=allow_unknown, held=held)

    def hint(failed: TaskInfo) -> str | None:
        if failed.error_code != ARCHIVE_UNKNOWN:
            return None
        return "--allow-unknown installs it."

    return await run_install_task(make_console(), start, what="install", use=use, hint=hint)


_EXIT_HELP_PRESETS_LIST = "Exit codes: 0 listed."
_EXIT_HELP_PRESETS_EXPORT = (
    "Exit codes: 0 exported; 1 FILE cannot be written; 2 usage error, an unknown preset, or "
    "FILE is a folder."
)
_EXIT_HELP_PRESETS_IMPORT = (
    "Exit codes: 0 imported (also when every preset was skipped); 1 the file is not a Reframe "
    "preset file, a preset was not imported, or presets.json cannot be written; 2 usage "
    "error; 3 FILE does not exist or cannot be read."
)


def preset_rows(presets: Sequence[Preset], default_id: str) -> list[str]:
    """The lines of ``reframe presets list``: a ``*`` for the default, then name, category,
    id and kind in columns, and a legend."""
    header = ("", "Name", "Category", "Id", "Kind")
    rows = [
        (
            "*" if p.id == default_id else "",
            printable(p.name),
            printable(p.category),
            printable(p.id),
            "built-in" if p.built_in else "user",
        )
        for p in presets
    ]
    widths = [max(len(row[i]) for row in [header, *rows]) for i in range(len(header))]
    lines = [
        "  ".join(cell.ljust(width) for cell, width in zip(row, widths, strict=True)).rstrip()
        for row in [header, *rows]
    ]
    users = sum(1 for p in presets if not p.built_in)
    lines.append("")
    lines.append(
        f"* default preset · {len(presets) - users} built-in, {_plural(users, 'user preset')}"
    )
    return lines


async def run_presets_list(*, as_json: bool) -> int:
    """``reframe presets list``: built-in, then user presets."""
    async with open_reframe() as app:
        presets = app.presets.list()
        default = app.presets.default()
    if as_json:
        _write_json(
            {
                "default_preset_id": default.id,
                "presets": [
                    {
                        "id": p.id,
                        "name": p.name,
                        "category": p.category,
                        "description": p.description,
                        "built_in": p.built_in,
                        "default": p.id == default.id,
                    }
                    for p in presets
                ],
            }
        )
        return EXIT_OK
    console = make_console()
    for line in preset_rows(presets, default.id):
        _say(console, line)
    return EXIT_OK


def write_text_file(path: Path, text: str) -> None:
    """Write ``text`` (UTF-8) through a temporary file in the same folder and a rename, so a
    failed write never leaves half a file. :raises OSError:"""
    folder = path.parent if str(path.parent) else Path()
    fd, temp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.replace(temp, path)
    except BaseException:
        Path(temp).unlink(missing_ok=True)
        raise


async def run_presets_export(names: Sequence[str], *, output: Path | None) -> int:
    """``reframe presets export``: the named presets (none named: every user preset) as the
    export file, on stdout or in FILE."""
    to_stdout = output is None or str(output) == "-"
    if output is not None and not to_stdout and await asyncio.to_thread(output.is_dir):
        _error(f"{display_path(output)} is a folder: -o needs a file name.")
        return EXIT_USAGE
    async with open_reframe() as app:
        ids: list[str] | None = None
        if names:
            ids = []
            for name in names:
                found = find_preset(app, name)
                if isinstance(found, str):
                    _error(found)
                    return EXIT_USAGE
                ids.append(found.id)
        export = app.presets.export(ids)
    document = export.document()
    for issue in export.issues:
        _warn(issue.message)
    count = len(document.get("presets") or [])
    if not count:
        _warn(
            "there are no user presets to export (name presets to export them, built-in ones too)."
        )
    if to_stdout:
        _write_json(document)
        return EXIT_OK
    assert output is not None
    text = json_text(document, ensure_ascii=False, indent=2) + "\n"
    try:
        await asyncio.to_thread(write_text_file, output, text)
    except OSError as exc:
        _error(f"{display_path(output)} cannot be written: {exc.strerror or exc}.")
        return EXIT_FAILED
    _say(make_console(), f"Exported {_plural(count, 'preset')} to {output}.")
    return EXIT_OK


#: The largest preset file ``reframe presets import`` reads (an export of every preset is a
#: few hundred KiB at most).
MAX_PRESET_FILE = 16 << 20


def read_preset_file(path: Path) -> dict[str, Any] | tuple[int, str]:
    """The JSON object of an export file (``-``: stdin), else ``(exit code, message)``. At most
    :data:`MAX_PRESET_FILE` bytes are read; a device or a FIFO is never read."""
    name = "stdin" if str(path) == "-" else display_path(path)
    try:
        if str(path) == "-":
            raw = sys.stdin.buffer.read(MAX_PRESET_FILE + 1)
        else:
            with open_regular(path) as f:
                raw = f.read(MAX_PRESET_FILE + 1)
    except FileNotFoundError:
        return EXIT_NOT_FOUND, f"{name}: {missing_text(path, 'the file does not exist.')}"
    except IsADirectoryError:
        return EXIT_NOT_FOUND, f"{name} is a folder, not a preset file."
    except NotARegularFileError:
        return (
            EXIT_NOT_FOUND,
            f"{name} is not a regular file (a device, a pipe or a socket): it is not read.",
        )
    except OSError as exc:
        return EXIT_NOT_FOUND, f"{name} cannot be read: {exc.strerror or exc}."
    if len(raw) > MAX_PRESET_FILE:
        return (
            EXIT_FAILED,
            f"{name} is not a Reframe preset file: it is larger than {MAX_PRESET_FILE} bytes.",
        )
    try:
        data = json.loads(raw.decode("utf-8-sig"))
    except UnicodeDecodeError:
        return EXIT_FAILED, f"{name} is not a Reframe preset file: it is not UTF-8 text."
    except RecursionError:
        return EXIT_FAILED, f"{name} is not a Reframe preset file: it is nested too deeply."
    except ValueError as exc:
        return EXIT_FAILED, f"{name} is not a Reframe preset file: it is not JSON ({exc})."
    if not isinstance(data, dict):
        return EXIT_FAILED, f"{name} is not a Reframe preset file: it is not a JSON object."
    return data


def render_import(console: Console, result: ImportResult, source: str, policy: str) -> None:
    """``Imported 2 presets from FILE (on a conflict: rename):``, then each preset, the
    replaced and skipped ones, and the issues."""
    if result.imported:
        _say(
            console,
            f"Imported {_plural(len(result.imported), 'preset')} from {source} "
            f"(on a conflict: {policy}):",
            "bold",
        )
    else:
        _say(console, f"Nothing was imported from {source}.", "bold")
    renamed = {new: old for old, new in result.renamed}
    for preset in result.imported:
        line = f"{preset.name}  ({preset.id})"
        if preset.name in renamed:
            line += f", renamed from “{renamed[preset.name]}”"
        _indented(console, Text(printable(line)))
    if result.replaced:
        _indented(console, Text(printable("Replaced: " + ", ".join(result.replaced))))
    if result.skipped:
        _indented(console, Text(printable("Skipped: " + ", ".join(result.skipped))))
    if result.issues:
        _section(console, f"Issues ({issue_counts(result.issues)})")
        render_issues(console, result.issues)


async def run_presets_import(file: Path, *, on_conflict: ConflictPolicy) -> int:
    """``reframe presets import``: the presets of an export file, with the conflict policy."""
    data = await asyncio.to_thread(read_preset_file, file)
    if isinstance(data, tuple):
        code, message = data
        _error(message)
        return code
    async with open_reframe() as app:
        result = await app.presets.import_(data, on_conflict)
    source = "stdin" if str(file) == "-" else display_path(file)
    render_import(make_console(), result, source, on_conflict)
    # Every warning or error of an import is a preset (or the whole file) left out: a failure
    # for a script. A preset skipped by ``--on-conflict skip`` has no issue.
    left_out = any(issue.severity is not Severity.INFO for issue in result.issues)
    return EXIT_FAILED if left_out else EXIT_OK


def build_app() -> typer.Typer:
    """The typer application (imports typer, so only with the ``[cli]`` extra)."""
    app = typer.Typer(
        add_completion=False,
        no_args_is_help=True,
        help="Reframe video transcoder",
        pretty_exceptions_show_locals=False,
    )

    @app.callback()
    def _root() -> None:
        """Reframe video transcoder."""

    @app.command()
    def version() -> None:
        """Print the Reframe version."""
        typer.echo(__version__)

    @app.command(epilog=_EXIT_HELP)
    def probe(
        # readable=False: the facade reports an unreadable file (exit 3, one line), not
        # click (exit 2 with a usage box).
        file: Annotated[
            Path,
            typer.Argument(help="The media file to probe.", metavar="FILE", readable=False),
        ],
        as_json: Annotated[
            bool, typer.Option("--json", help="Print the MediaSource model as JSON.")
        ] = False,
    ) -> None:
        """Print every track of FILE: codec, channels, bitrate and its source, language,
        title, role badges and flags."""
        _run(run_probe(file, as_json=as_json))

    @app.command(epilog=_EXIT_HELP_ENCODERS)
    def encoders(
        as_json: Annotated[
            bool,
            typer.Option("--json", help="Wait for detection, then print the snapshot as JSON."),
        ] = False,
    ) -> None:
        """Show which encoders this FFmpeg build and this computer can use.

        The cached result is printed at once (or "checking…" when there is none), then every
        status that the running detection changes, one line per encoder, for example
        "hevc_nvenc — unavailable: NVIDIA driver not found". A "hint:" line follows when an
        encoder needs newer system software (a driver) than this FFmpeg build expects."""
        _run(run_encoders(as_json=as_json))

    @app.command(epilog=_EXIT_HELP_PLAN)
    def plan(
        file: Annotated[
            Path, typer.Argument(help="The source file.", metavar="FILE", readable=False)
        ],
        preset: _PresetOption = None,
        output: _OutputOption = None,
        as_json: Annotated[
            bool, typer.Option("--json", help="Print the draft and the plan as JSON.")
        ] = False,
    ) -> None:
        """Print the issues of FILE encoded with a preset, then the FFmpeg command.

        The job is drafted as "reframe encode" drafts it: every audio track through the
        preset's codec rules, every subtitle copied, the output named by the naming template
        (or -o). Issues are listed with their fixes: errors, then warnings, then info."""
        _run(run_plan(file, preset=preset, output=output, as_json=as_json))

    @app.command(epilog=_EXIT_HELP_ENCODE)
    def encode(
        paths: Annotated[
            list[Path],
            typer.Argument(
                help="Media files, and folders whose media files are encoded.",
                metavar="FILE|DIR…",
                readable=False,
            ),
        ],
        preset: _PresetOption = None,
        output: _OutputOption = None,
        recursive: _RecursiveOption = False,
        detach: _DetachOption = False,
        in_process: _InProcessOption = False,
    ) -> None:
        """Encode media files: one job per file, through the queue, with progress and ETA.

        The jobs go to the Reframe server that owns the queue of this data folder (one is
        started when none runs), at the end of the queue, and its parallel limit holds for
        every program. Each job is drafted from the preset and validated; a file whose job has
        errors is reported and not queued, the others are encoded. Outputs are named by the
        naming template (-o only with a single file); a job never writes another file of the
        command, an earlier job's output, or the output of another waiting or running job
        (that file is not queued). Ctrl+C cancels the running and waiting jobs of this command
        and removes their partial files; so does the end of this command in any other way,
        unless --detach."""
        _run(
            run_encode(
                paths,
                preset=preset,
                output=output,
                recursive=recursive,
                detach=detach,
                in_process=in_process,
            )
        )

    @app.command(epilog=_EXIT_HELP_NAME)
    def name(
        paths: Annotated[
            list[Path],
            typer.Argument(
                help="Files (they need not exist) or folders (their media files).",
                metavar="PATH…",
                readable=False,
            ),
        ],
        template: Annotated[
            str | None,
            typer.Option(
                "--template",
                "-t",
                help="Naming template for movies and episodes, for example "
                "'{name}< ({year})>< - S{season:02}E{episode:02}>'.",
            ),
        ] = None,
        preset: _PresetOption = None,
        as_json: Annotated[
            bool, typer.Option("--json", help="Print the naming results as JSON.")
        ] = False,
    ) -> None:
        """Show the output name of each path: the name source and why, the parsed fields,
        the template and the name.

        Works from the path alone (no probe): variables of the output media, such as
        {resolution}, are empty here; "reframe plan" shows the full name."""
        _run(run_name(paths, template=template, preset=preset, as_json=as_json))

    @app.command(epilog=_EXIT_HELP_BATCH)
    def batch(
        paths: Annotated[
            list[Path],
            typer.Argument(
                help="Season folders (their media files) and media files.",
                metavar="DIR…",
                readable=False,
            ),
        ],
        preset: _PresetOption = None,
        level: Annotated[
            MatchLevel,
            typer.Option(
                "--level",
                help="How alike files must be to form a group: strict (titles and order "
                "too), standard (codec, channels, language, role, order) or loose (codec "
                "family, language, role; any order).",
            ),
        ] = "standard",
        dry_run: Annotated[
            bool,
            typer.Option("--dry-run", help="Print the groups and the matrix; encode nothing."),
        ] = False,
        recursive: _RecursiveOption = False,
        as_json: Annotated[
            bool,
            typer.Option(
                "--json", help="With --dry-run: print the groups and the matrices as JSON."
            ),
        ] = False,
        detach: _DetachOption = False,
        in_process: _InProcessOption = False,
    ) -> None:
        """Season mode: group files with the same track layout, resolve the preset's track
        rules in every file, and encode the season.

        Prints each group (a file that differs a little is a near match, with how it
        differs) and its resolution matrix: one row per file in episode order, one column
        per track rule (✓ exact, ≈ matched after relaxing or one of several candidates,
        ✗ no match for a required rule, a dash: skipped), the output name, then each file's
        errors and warnings. A file of the batch is never overwritten, and a file that is
        the planned output of another file (an earlier run's output) is left out. Without
        --dry-run, the black bars of each file are detected when the preset crops
        automatically, then the files without errors are queued in episode order and encoded
        as "reframe encode" does; the others are listed."""
        _run(
            run_batch(
                paths,
                preset=preset,
                level=level,
                dry_run=dry_run,
                recursive=recursive,
                as_json=as_json,
                detach=detach,
                in_process=in_process,
            )
        )

    queue_app = typer.Typer(
        no_args_is_help=True,
        help="The queue that the Reframe programs of this data folder share: list its jobs, "
        "read a log, pause, resume, cancel, retry or remove jobs. A job is named by its id or "
        "any start of it that names one job.",
    )
    app.add_typer(queue_app, name="queue")

    @queue_app.command("list", epilog=_EXIT_HELP_QUEUE_READ)
    def queue_list(
        as_json: Annotated[
            bool, typer.Option("--json", help="Print the jobs (QueueJob models) as JSON.")
        ] = False,
    ) -> None:
        """List the jobs in queue order: id, state, progress, source and output. With no
        Reframe server running, the saved queue is read as it is (nothing is started)."""
        _run(run_queue_list(as_json=as_json))

    @queue_app.command("log", epilog=_EXIT_HELP_QUEUE_READ)
    def queue_log(
        job: _JobRef,
        follow: Annotated[
            bool,
            typer.Option("--follow", "-f", help="Print what is written until the job ends."),
        ] = False,
    ) -> None:
        """Print a job's log: the command lines, the tool output and the timing of each run."""
        _run(run_queue_log(job, follow=follow))

    @queue_app.command("pause", epilog=_EXIT_HELP_QUEUE_ACTION)
    def queue_pause(jobs: _JobRefs = None, every: _All = False) -> None:
        """Pause running jobs (their processes are suspended)."""
        _run(run_queue_action("pause", jobs or [], every=every))

    @queue_app.command("resume", epilog=_EXIT_HELP_QUEUE_ACTION)
    def queue_resume(jobs: _JobRefs = None, every: _All = False) -> None:
        """Resume paused jobs."""
        _run(run_queue_action("resume", jobs or [], every=every))

    @queue_app.command("cancel", epilog=_EXIT_HELP_QUEUE_ACTION)
    def queue_cancel(jobs: _JobRefs = None, every: _All = False) -> None:
        """Cancel jobs: a waiting one is not run, a running one is stopped and its partial
        file removed. --all cancels every job that has not ended, of every program."""
        _run(run_queue_action("cancel", jobs or [], every=every))

    @queue_app.command("retry", epilog=_EXIT_HELP_QUEUE_ACTION)
    def queue_retry(job: _JobRef) -> None:
        """Run a failed, cancelled or interrupted job again, or start a waiting one: it waits
        at its place in the queue and starts when a slot is free, in the server, without this
        command."""
        _run(run_queue_retry(job))

    @queue_app.command("remove", epilog=_EXIT_HELP_QUEUE_ACTION)
    def queue_remove(job: _JobRef) -> None:
        """Remove a job that is not running or paused, with its log."""
        _run(run_queue_remove(job))

    tools_app = typer.Typer(
        no_args_is_help=True,
        help="Which FFmpeg and ffprobe Reframe uses; fetch, use and remove FFmpeg builds.",
    )
    app.add_typer(tools_app, name="tools")

    @tools_app.command("status", epilog=_EXIT_HELP_TOOLS_STATUS)
    def tools_status(
        as_json: Annotated[
            bool, typer.Option("--json", help="Print the ToolSet model as JSON.")
        ] = False,
    ) -> None:
        """Show each tool: status, origin (env, settings, bundled, path), path, version and
        the reason when it cannot be used, then how many builds are installed (and whether this
        release pins another version of the one in use), and a hint when the last encoder check
        found encoders that need newer system software than the build.

        The order of the search: the REFRAME_FFMPEG / REFRAME_FFPROBE variables, Settings >
        Tools, the installed build that "reframe tools use" chose, a bundled build, then PATH
        (only without a bundled build)."""
        _run(run_tools_status(as_json=as_json))

    offered = offered_builds_text()
    fetch_epilog = f"{offered}\n\n{_EXIT_HELP_TOOLS_FETCH}" if offered else _EXIT_HELP_TOOLS_FETCH

    @tools_app.command("fetch", epilog=fetch_epilog)
    def tools_fetch(
        build: Annotated[
            str | None,
            typer.Option(
                "--build",
                metavar="NAME",
                help="The build of the manifest (the builds to choose are listed below). "
                "Default: default; with --file, the build whose archive has the file's name.",
            ),
        ] = None,
        target: Annotated[
            Literal["linux-x64", "windows-x64"] | None,
            typer.Option(
                "--platform",
                help="Another computer's platform: the build goes to <data dir>/tools/"
                "ffmpeg-<platform>, which this computer does not use. Default: this computer.",
            ),
        ] = None,
        archive: Annotated[
            Path | None,
            typer.Option(
                "--file",
                metavar="ARCHIVE",
                help="Install the build from its archive file (downloaded on another "
                "computer) instead of downloading it. It is checked as a download is.",
            ),
        ] = None,
    ) -> None:
        """Download a pinned FFmpeg build (or take its archive file), install it into <data
        dir>/tools/builds beside the other builds, and use it.

        The size and SHA-256 of the archive are checked before anything is extracted;
        ffmpeg -version and ffprobe -version must print the pinned version before the build is
        used. A build that is installed and intact is not downloaded again."""
        _run(run_tools_fetch(build=build, platform=target, archive=archive))

    @tools_app.command("list", epilog=_EXIT_HELP_TOOLS_LIST)
    def tools_list(
        as_json: Annotated[
            bool,
            typer.Option(
                "--json",
                help="Print the InstalledToolBuild models as JSON; with --available, the "
                "ToolReleaseList model, which has no pinned builds.",
            ),
        ] = False,
        available: Annotated[
            bool,
            typer.Option(
                "--available",
                help="List the builds to download instead: the pinned ones, and the newest of "
                "each FFmpeg release branch from GitHub.",
            ),
        ] = False,
        every: Annotated[
            bool, typer.Option("--all", help="With --available: also the older builds.")
        ] = False,
        refresh: Annotated[
            bool,
            typer.Option(
                "--refresh",
                help="With --available: ask GitHub again. Without it, a list is used for an hour.",
            ),
        ] = False,
    ) -> None:
        """List the installed FFmpeg builds, the newest release first: the id that "use" and
        "remove" take, the FFmpeg release, the name of a pinned build, how the build was checked
        (pinned, release, unknown), its size, and whether it is damaged, outdated or used by a
        job."""
        if available:
            _run(run_tools_available(every=every, refresh=refresh, as_json=as_json))
        elif every or refresh:
            _error("--all and --refresh need --available.")
            raise typer.Exit(EXIT_USAGE)
        else:
            _run(run_tools_list(as_json=as_json))

    @tools_app.command("use", epilog=_EXIT_HELP_TOOLS_CHANGE)
    def tools_use(build_id: _BuildId) -> None:
        """Use another installed build, without a download. Running jobs go on with the build
        they started with. Names the encoders that worked before and do not work with this
        build."""
        _run(run_tools_use(build_id))

    @tools_app.command("remove", epilog=_EXIT_HELP_TOOLS_CHANGE)
    def tools_remove(build_id: _BuildId) -> None:
        """Delete an installed build, without asking. The build in use and the build of a
        running or paused job are refused."""
        _run(run_tools_remove(build_id))

    @tools_app.command("install", epilog=_EXIT_HELP_TOOLS_INSTALL)
    def tools_install(
        version: Annotated[
            str | None,
            typer.Argument(
                metavar="VERSION", help='An id that "reframe tools list --available" shows.'
            ),
        ] = None,
        archive: Annotated[
            Path | None,
            typer.Option(
                "--file",
                metavar="ARCHIVE",
                help="Install the build in this archive file: a zip, or a tar with xz, gz, bz2 or "
                "zstd, with ffmpeg and ffprobe in one folder.",
            ),
        ] = None,
        allow_unknown: Annotated[
            bool,
            typer.Option(
                "--allow-unknown",
                help="With --file: also install an archive that Reframe does not know. It runs "
                "the programs in it, so use it only for a file whose source you trust.",
            ),
        ] = False,
        no_use: Annotated[
            bool, typer.Option("--no-use", help="Keep the FFmpeg that is in use now.")
        ] = False,
    ) -> None:
        """Install an FFmpeg build beside the others and use it. A release that is no pinned
        build is not tested with Reframe: its archive is checked against the checksums of the
        release before anything is extracted. An archive file is known by its SHA-256, whatever it
        is called; any other one needs --allow-unknown."""
        if (version is None) == (archive is None):
            _error("give a VERSION, or --file ARCHIVE.")
            raise typer.Exit(EXIT_USAGE)
        if version is not None:
            _run(run_tools_install_release(version, use=not no_use))
        elif archive is not None:
            _run(run_tools_install_file(archive, allow_unknown=allow_unknown, use=not no_use))

    presets_app = typer.Typer(
        no_args_is_help=True, help="List, export and import presets (built-in and user)."
    )
    app.add_typer(presets_app, name="presets")

    @presets_app.command("list", epilog=_EXIT_HELP_PRESETS_LIST)
    def presets_list(
        as_json: Annotated[
            bool,
            typer.Option(
                "--json", help="Print id, name, category, description, built-in and default."
            ),
        ] = False,
    ) -> None:
        """List the presets: the built-in ones in their order, then the user presets, with
        their category and id; * marks the default preset."""
        _run(run_presets_list(as_json=as_json))

    @presets_app.command("export", epilog=_EXIT_HELP_PRESETS_EXPORT)
    def presets_export(
        names: Annotated[
            list[str] | None,
            typer.Argument(
                help="Presets by name (without case) or id. Default: every user preset.",
                metavar="[NAME_OR_ID…]",
                show_default=False,
            ),
        ] = None,
        output: Annotated[
            Path | None,
            typer.Option("--output", "-o", metavar="FILE", help="Write to FILE instead of stdout."),
        ] = None,
    ) -> None:
        """Export presets as a Reframe preset file (JSON, versioned). Presets that a newer
        Reframe wrote are exported unchanged, with a warning."""
        _run(run_presets_export(names or [], output=output))

    @presets_app.command("import", epilog=_EXIT_HELP_PRESETS_IMPORT)
    def presets_import(
        file: Annotated[
            Path,
            typer.Argument(
                help="A Reframe preset file (from export); - reads stdin.",
                metavar="FILE",
                readable=False,
            ),
        ],
        on_conflict: Annotated[
            ConflictPolicy,
            typer.Option(
                "--on-conflict",
                help="When a preset has the name or id of an existing one: rename (a new id "
                "and the next free name, 'Name (2)'), replace (overwrite the user preset; a "
                "built-in is never replaced, the import is renamed) or skip.",
            ),
        ] = "rename",
    ) -> None:
        """Import the presets of a Reframe preset file as user presets."""
        _run(run_presets_import(file, on_conflict=on_conflict))

    return app


def _run(work: Coroutine[object, object, int]) -> None:
    """Run a command's coroutine; a non-zero code exits with it. Ctrl+C exits with 130 (the
    commands that start jobs cancel them first)."""
    try:
        code = asyncio.run(work)
    except KeyboardInterrupt:
        print("Interrupted.", file=sys.stderr)
        code = EXIT_INTERRUPTED
    except QueueError as exc:  # the queue's server refused a call or went away
        _error(str(exc))
        code = EXIT_FAILED
    except Exception as exc:  # a bug: one line, never a traceback (unless asked for)
        if os.environ.get(TRACEBACK_ENV, "").strip().lower() not in ("", "0", "false", "no"):
            raise
        _error(
            f"unexpected error ({type(exc).__name__}: {exc}). Please report this; "
            f"{TRACEBACK_ENV}=1 shows the traceback."
        )
        code = EXIT_FAILED
    if code:
        raise typer.Exit(code)


def _configure_stream(
    stream: object,
    *,
    errors: str = "replace",
    platform: str = sys.platform,
    environ: Mapping[str, str] | None = None,
) -> None:
    """Make a text stream handle characters it cannot encode with ``errors`` instead of
    raising. On Windows a pipe or file gets UTF-8 unless ``PYTHONIOENCODING`` names an
    encoding: Python's default there, the ANSI code page, loses every name outside it."""
    if not isinstance(stream, io.TextIOWrapper):
        return
    env = os.environ if environ is None else environ
    if platform == "win32" and not env.get("PYTHONIOENCODING"):
        stream.reconfigure(encoding="utf-8", errors=errors)
    else:
        stream.reconfigure(errors=errors)


def main() -> None:
    if not _CLI_EXTRA:  # pragma: no cover - depends on the installed extras
        print("The reframe CLI needs the [cli] extra: pip install 'reframe[cli]'", file=sys.stderr)
        raise SystemExit(2) from None
    _configure_stream(sys.stdout)
    _configure_stream(sys.stderr, errors="backslashreplace")
    build_app()()


if __name__ == "__main__":
    main()
