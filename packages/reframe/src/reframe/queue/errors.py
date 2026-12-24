"""Errors of the queue, and the short reason of a failed step (``QueueJob.error``).

The reason is read from the end of the tool's stderr. Generic follow-up lines and FFmpeg's
``[module @ 0x…]`` prefixes are left out of it.
"""

from __future__ import annotations

import re
import signal
from collections.abc import Sequence

from reframe.models.issues import Severity, ValidationIssue
from reframe.models.queue import JobState, QueueJob

__all__ = [
    "ENCODER_UNAVAILABLE",
    "JobInvalidError",
    "JobStateError",
    "QueueError",
    "UnknownJobError",
    "encoder_unavailable",
    "exit_text",
    "printable",
    "stderr_reason",
]

ENCODER_UNAVAILABLE = "encoder.unavailable"


def encoder_unavailable(job: QueueJob) -> ValidationIssue | None:
    """The error of a failed job whose encoder was not available when the job was checked
    (``Failed — encoder unavailable``), with its fixes; ``None`` for any other job."""
    if job.state is not JobState.FAILED:
        return None
    return next(
        (
            issue
            for issue in job.issues
            if issue.code == ENCODER_UNAVAILABLE and issue.severity is Severity.ERROR
        ),
        None,
    )


class QueueError(Exception):
    """A queue call that cannot be done (a programming error or a race between two clients)."""


class UnknownJobError(QueueError, KeyError):
    """No job with this id is in the queue."""

    def __init__(self, job_id: str) -> None:
        super().__init__(job_id)
        self.job_id = job_id

    def __str__(self) -> str:
        return f"no job {self.job_id!r} in the queue"


class JobStateError(QueueError):
    """The job is in a state that does not allow the call (``remove`` of a running job)."""


class JobInvalidError(QueueError):
    """The settings have errors, so nothing was changed (``replace``)."""

    def __init__(self, issues: Sequence[ValidationIssue]) -> None:
        self.issues = list(issues)
        """Every issue of the settings, the errors among them."""
        errors = [issue.message for issue in issues if issue.severity is Severity.ERROR]
        super().__init__(f"The job has errors: {' '.join(errors[:1])}")


#: Causes that say more than any other line; the first one found wins.
_KNOWN_CAUSES = (
    ("No space left on device", "No space left on device: the disk is full."),
    ("Disk quota exceeded", "Disk quota exceeded."),
    ("Permission denied", "Permission denied."),
    ("Read-only file system", "The output folder is on a read-only file system."),
    ("Cannot allocate memory", "Not enough memory."),
    # NVENC's answer at the GeForce session limit; FFmpeg's own lines blame the parameters.
    (
        "OpenEncodeSessionEx failed: incompatible client key (21)",
        "Every NVENC session of the GPU is in use by other programs (GeForce cards run only a "
        "few at once). Run the job again when they finish.",
    ),
)
_ERROR_WORDS = re.compile(
    r"error|failed|invalid|cannot|can't|could not|unable|not supported|unsupported|"
    r"no such|denied|not found|unknown|nan/|out of range|incorrect|corrupt",
    re.IGNORECASE,
)
#: Lines that only say "it failed" after the real error, or are noise.
_GENERIC = re.compile(
    r"^(conversion failed!?|exiting with exit code|exiting normally|"
    r"terminating thread with return code|task finished with error code|"
    r"error while filtering: |nothing was written into output file|"
    r"error closing file: invalid argument|press \[q\])",
    re.IGNORECASE,
)
#: Follow-up lines that read like errors but only guess or repeat: used when nothing else says
#: more. A hardware encoder that refuses a setting skips the GPU, so "No capable devices" follows.
_FOLLOW_UP = re.compile(
    r"^(error while opening encoder - maybe incorrect parameters|"
    r"error sending frames to consumers|no capable devices found)",
    re.IGNORECASE,
)
#: An NVENC encoder's own line names the cause even without an error word (at the default
#: log level NVENC prints nothing else).
_HW_ENCODER = re.compile(r"^\[\w+_nvenc @ 0x[0-9a-fA-F]+\]")
#: Encoder texts that need a word of explanation: (pattern, text).
_EXPLAINED = (
    (
        re.compile(r"Max B-frames \d+ exceed 0\b"),
        "This GPU has no B-frames for this codec: set B-frames to 0.",
    ),
)
_PREFIX = re.compile(r"^(\[[^\]]+ @ 0x[0-9a-fA-F]+\]\s*)+")
#: How many lines from the end are searched.
TAIL = 40
MAX_LENGTH = 300


def _clean(line: str) -> str:
    text = _PREFIX.sub("", line.strip())
    # FFmpeg can nest two prefixes on one line.
    return _PREFIX.sub("", text).strip()


def stderr_reason(lines: Sequence[str], *, last_line: bool = True) -> str | None:
    """A short reason from the last stderr lines, or ``None`` when nothing useful is there.

    ``last_line``: without a line that reads like an error, use the last plain line (not for
    a crash, whose last line is whatever the tool printed before it died)."""
    tail = [line for line in lines[-TAIL:] if line.strip()]
    for needle, text in _KNOWN_CAUSES:
        if any(needle in line for line in tail):
            return text
    for pattern, text in _EXPLAINED:
        if any(pattern.search(line) for line in tail):
            return text
    candidates: list[str] = []
    follow_ups: list[str] = []
    for line in tail:
        text = _clean(line)
        if not text or line.startswith((" ", "\t")) or _GENERIC.match(text):
            continue
        found = follow_ups if _FOLLOW_UP.match(text) else candidates
        cause = _ERROR_WORDS.search(text) or _HW_ENCODER.match(line.strip())
        if cause and text not in found:
            found.append(text)
    if candidates or follow_ups:
        return _shorten("; ".join((candidates or follow_ups)[:2]))
    if not last_line:
        return None
    for line in reversed(tail):
        text = _clean(line)
        if text and not _GENERIC.match(text) and not line.startswith((" ", "\t")):
            return _shorten(text)
    return None


def printable(text: str) -> str:
    """``text`` as valid UTF-8: a lone surrogate (from a file name that is not UTF-8) is
    written as an escape, so a JSON encoder or a UTF-8 log never fails on it."""
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        return text.encode("utf-8", "backslashreplace").decode("utf-8")
    return text


def _shorten(text: str) -> str:
    return text if len(text) <= MAX_LENGTH else text[: MAX_LENGTH - 1].rstrip() + "…"


def exit_text(returncode: int | None) -> str:
    """Text for a return code: a negative code is a POSIX signal, a large one a Windows
    status in hexadecimal."""
    if returncode is None:
        return "no exit code"
    if returncode < 0:
        number = -returncode
        try:
            name = signal.Signals(number).name
        except ValueError:
            return f"signal {number}"
        return f"signal {number} ({name})"
    if returncode > 0xFFFF:
        return f"exit code {returncode:#X}".replace("0X", "0x")
    return f"exit code {returncode}"
