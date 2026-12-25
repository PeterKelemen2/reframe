"""What Reframe asks about an FFmpeg archive that it does not know."""

from __future__ import annotations

from reframe.models.base import NonNegativeInt, ReframeModel
from reframe.models.text import DisplayText

__all__ = ["UnknownArchive"]


class UnknownArchive(ReframeModel):
    """An FFmpeg archive that no pinned or listed build has: the user decides whether to install
    it. The ``error_data`` of a task that failed with ``tools.archive_unknown``."""

    file_name: DisplayText
    size: NonNegativeInt
    """Bytes."""
    sha256: str
    """Goes back with the user's consent, so that only this file is installed."""
