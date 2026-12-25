"""What this FFmpeg build supports of an encoder's definition. Options, presets and named values
that the build does not list (``EncoderStatus``) are hidden. An empty list hides nothing.
"""

from __future__ import annotations

from reframe.definitions.models import Choice, OptionMapping, VideoEncoderDef
from reframe.models.capabilities import EncoderStatus

__all__ = ["choice_supported", "mapping_supported", "private_choices", "supported_presets"]


def mapping_supported(
    encoder: VideoEncoderDef, mapping: OptionMapping, status: EncoderStatus | None
) -> bool:
    """Whether the build can take a value through ``mapping``. A ``None`` status, or one whose
    private options were not read (an empty list), hides nothing."""
    if status is None or not status.private_options:
        return True
    known = set(status.private_options)
    if mapping.kind == "private_opt":
        return mapping.name in known
    if mapping.kind == "x26x_param":
        return encoder.params_arg is not None and encoder.params_arg.lstrip("-") in known
    return True


def private_choices(encoder: VideoEncoderDef) -> set[str]:
    """The private options of ``encoder`` whose values are choices of the definitions, without
    the speed preset."""
    settings = (encoder.tunes, encoder.profiles, encoder.levels)
    mappings = [s.mapping for s in settings if s is not None]
    mappings += [o.mapping for o in encoder.options if o.choices]
    return {m.name for m in mappings if m.kind == "private_opt"}


def choice_supported(mapping: OptionMapping, choice: Choice, status: EncoderStatus | None) -> bool:
    """Whether the build has ``choice`` for ``mapping``: only a private option with a list of
    named values can lack one."""
    if status is None or mapping.kind != "private_opt":
        return True
    listed = status.option_values.get(mapping.name)
    return not listed or choice.value in listed or choice.written in listed


def supported_presets(encoder: VideoEncoderDef, status: EncoderStatus | None) -> list[Choice]:
    """The speed presets of ``encoder`` that this build lists. With no list from the build
    (``status.presets`` empty, or not read yet), every defined preset is returned: x264 and x265
    take free text, so there is no list to read."""
    if encoder.presets is None:
        return []
    choices = encoder.presets.choices
    if status is None or not status.presets:
        return list(choices)
    listed = set(status.presets)
    return [c for c in choices if c.value in listed or c.written in listed]
