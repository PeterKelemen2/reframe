"""Generate the test media fixtures from FFmpeg ``lavfi`` sources: the repository holds no media.

A fixture is a :class:`Recipe` (files to write and FFmpeg commands). Its hash (recipe, generator
and FFmpeg version) is kept in ``manifest.json``, and a fixture is rebuilt only when that hash
changes. Each recipe runs in a temporary folder with relative file names only: no path appears in
a filter graph (no quoting problems on Windows) or in the hash, and its outputs move into place
only when all its steps succeeded.
"""

from __future__ import annotations

import argparse
import functools
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from filelock import FileLock

from reframe_testing import boxfont, dts, pgs, vobsub

#: Bump when the generator changes in a way that the recipe text does not show.
GENERATOR_VERSION = 2
REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_MEDIA_DIR = REPO_ROOT / "testdata" / "media"
MANIFEST_NAME = "manifest.json"
FFMPEG_ENV = "REFRAME_FFMPEG"
FFPROBE_ENV = "REFRAME_FFPROBE"
STEP_TIMEOUT = 120.0

_COMMON = ("-hide_banner", "-nostdin", "-loglevel", "error", "-y")
_X264 = ("-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-pix_fmt", "yuv420p")
_X265_HDR10 = (
    "log-level=error:hdr10=1:repeat-headers=1:"
    "colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:"
    "master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1):"
    "max-cll=1000,400"
)


class MediaError(RuntimeError):
    """A fixture could not be generated (FFmpeg missing or a step failed)."""


def _discovered(tool: Literal["ffmpeg", "ffprobe"]) -> str | None:
    """The binary that ``reframe.tools`` discovery picks (no Settings file in tests), if it exists.

    File checks only; the plugin runs ``-version`` itself."""
    from reframe.tools.discovery import locate_tools

    location = locate_tools()[tool]
    if location.problem is not None or location.path is None:
        return None
    return str(location.path)


def find_ffmpeg() -> str | None:
    """The ffmpeg that Reframe's tool discovery picks, or ``None``."""
    return _discovered("ffmpeg")


def find_ffprobe() -> str | None:
    """The ffprobe that Reframe's tool discovery picks, or ``None``."""
    return _discovered("ffprobe")


def run_ffmpeg(cwd: Path, *args: str) -> None:
    """Run the discovered ffmpeg quietly in ``cwd``; raises when it fails."""
    ffmpeg = find_ffmpeg()
    assert ffmpeg
    subprocess.run(
        [ffmpeg, "-v", "error", "-y", *args], cwd=cwd, check=True, capture_output=True, timeout=60
    )


def copy_fixture(fixture_media: Callable[[str], Path], name: str, folder: Path) -> Path:
    """A copy of media fixture ``name`` in ``folder``, for a test that writes next to it."""
    source = fixture_media(name)
    target = folder / source.name
    shutil.copy(source, target)
    return target


@functools.cache
def _version_line(ffmpeg: str, size: int, mtime_ns: int) -> str:
    out = subprocess.run(
        [ffmpeg, "-hide_banner", "-version"],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    if out.returncode != 0 or not out.stdout:
        raise MediaError(f"{ffmpeg} -version failed: {out.stderr.strip()}")
    return out.stdout.splitlines()[0].strip()


def ffmpeg_version(ffmpeg: str) -> str:
    """The first line of ``ffmpeg -version`` (cached per binary path, size and mtime)."""
    st = Path(ffmpeg).stat()
    return _version_line(ffmpeg, st.st_size, st.st_mtime_ns)


def probe(path: Path, *extra: str, ffprobe: str | None = None) -> dict[str, Any]:
    """ffprobe JSON (format, streams, chapters) of ``path``; ``extra`` adds arguments."""
    exe = ffprobe or find_ffprobe()
    if exe is None:
        raise MediaError("ffprobe not found")
    out = subprocess.run(
        [
            exe,
            "-v",
            "error",
            "-of",
            "json",
            "-show_format",
            "-show_streams",
            "-show_chapters",
            *extra,
            str(path),
        ],
        capture_output=True,
        timeout=60,
        check=False,
    )
    if out.returncode != 0:
        raise MediaError(f"ffprobe failed on {path}: {out.stderr.decode(errors='replace').strip()}")
    data: dict[str, Any] = json.loads(out.stdout)
    return data


@dataclass(frozen=True)
class FontChoice:
    family: str
    """Font family name, used as ``Fontname`` in the ASS styles."""
    file_name: str
    """File name of the attachment in the MKV."""
    data: bytes
    source: str
    """Where it came from: a file path, or ``generated``."""
    licence: str


@functools.cache
def fixture_font() -> FontChoice:
    """The font of the ASS fixture: always the generated "Reframe Box" (``ReframeBox.ttf``).

    No system font is used, so ``text-subs.mkv`` (attachment name and size, ASS ``Fontname``) is
    the same on every machine and runner image. The font is generated by
    :mod:`reframe_testing.boxfont`, is public domain (CC0) and renders in libass.
    """
    return FontChoice(
        boxfont.FAMILY, "ReframeBox.ttf", boxfont.build_font(), "generated", "public domain (CC0)"
    )


@dataclass(frozen=True)
class WriteFile:
    """Write ``data`` to ``path`` (relative to the work folder)."""

    path: str
    data: bytes

    def fingerprint(self) -> list[str]:
        return ["write", self.path, hashlib.sha256(self.data).hexdigest()]


@dataclass(frozen=True)
class Ffmpeg:
    """Run ``ffmpeg <common options> <args>`` in the work folder."""

    args: tuple[str, ...]

    def fingerprint(self) -> list[str]:
        return ["ffmpeg", *_COMMON, *self.args]


Step = WriteFile | Ffmpeg


@dataclass(frozen=True)
class Recipe:
    name: str
    description: str
    outputs: tuple[str, ...]
    """Output paths relative to the media folder (``/`` separated). The first is the main one."""
    steps: tuple[Step, ...]

    def fingerprint(self, ffmpeg_version_line: str) -> str:
        doc = {
            "generator": GENERATOR_VERSION,
            "ffmpeg": ffmpeg_version_line,
            "outputs": list(self.outputs),
            "steps": [s.fingerprint() for s in self.steps],
        }
        return hashlib.sha256(json.dumps(doc, sort_keys=True).encode("utf-8")).hexdigest()


def _text(path: str, text: str) -> WriteFile:
    return WriteFile(path, text.encode("utf-8"))


def _video(size: str, rate: str, duration: float, source: str = "testsrc2") -> tuple[str, ...]:
    return ("-f", "lavfi", "-i", f"{source}=size={size}:rate={rate}:duration={duration:g}")


def _sine(frequency: int, duration: float) -> tuple[str, ...]:
    return (
        "-f",
        "lavfi",
        "-i",
        f"sine=frequency={frequency}:sample_rate=48000:duration={duration:g}",
    )


def srt(cues: Sequence[tuple[float, float, str]]) -> str:
    """SRT text from ``(start s, end s, text)`` cues."""

    def ts(t: float) -> str:
        ms = round(t * 1000)
        h, ms = divmod(ms, 3_600_000)
        m, ms = divmod(ms, 60_000)
        s, ms = divmod(ms, 1000)
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

    blocks = [f"{i}\n{ts(a)} --> {ts(b)}\n{text}\n" for i, (a, b, text) in enumerate(cues, 1)]
    return "\n".join(blocks)


def ass(font_family: str, events: Sequence[tuple[float, float, str, str]]) -> str:
    """ASS script with ``Default`` and ``Sign`` styles; events: ``(start, end, style, text)``."""

    def ts(t: float) -> str:
        cs = round(t * 100)
        h, cs = divmod(cs, 360_000)
        m, cs = divmod(cs, 6000)
        s, cs = divmod(cs, 100)
        return f"{h}:{m:02d}:{s:02d}.{cs:02d}"

    fmt = (
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, "
        "BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, "
        "BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding"
    )
    lines = [
        "[Script Info]",
        "; Generated by reframe_testing.media for the Reframe test fixtures.",
        "Title: Reframe ASS fixture",
        "ScriptType: v4.00+",
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        "PlayResX: 320",
        "PlayResY: 180",
        "",
        "[V4+ Styles]",
        fmt,
        f"Style: Default,{font_family},18,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,"
        "0,0,0,0,100,100,0,0,1,1.5,0.5,2,10,10,8,1",
        f"Style: Sign,{font_family},14,&H0000FFFF,&H000000FF,&H00400000,&H00000000,"
        "-1,0,0,0,100,100,0,0,1,1,0,8,10,10,8,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    lines += [f"Dialogue: 0,{ts(a)},{ts(b)},{style},,0,0,0,,{text}" for a, b, style, text in events]
    return "\n".join(lines) + "\n"


_FULL_CUES = [
    (0.5, 1.5, "Hello, this is the full subtitle track."),
    (2.0, 3.5, "Second line.\nWith two rows."),
]
_SDH_CUES = [
    (0.2, 1.2, "[upbeat music]"),
    (1.5, 3.0, "NARRATOR: Hello, this is SDH."),
    (3.2, 3.9, "[door creaks]"),
]
_SIGNS_CUES = [(1.0, 2.5, "A SIGN ON THE WALL")]

MULTITRACK_DURATION = 4.0


def _multitrack_steps(out: str, *, extra_commentary: bool) -> tuple[Step, ...]:
    """The multi-track layout (also the base of the season set)."""
    d = MULTITRACK_DURATION
    tones = [440, 660, 880] + ([1100] if extra_commentary else [])
    args: list[str] = [*_video("320x180", "25", d)]
    for tone in tones:
        args += _sine(tone, d)
    first_sub = 1 + len(tones)
    args += ["-i", "full.srt", "-i", "sdh.srt", "-i", "signs.srt"]
    args += ["-map", "0:v"]
    for i in range(len(tones)):
        args += ["-map", f"{1 + i}:a"]
    for i in range(3):
        args += ["-map", f"{first_sub + i}:s"]
    args += [*_X264]
    args += ["-c:a:0", "ac3", "-b:a:0", "192k", "-ac:a:0", "6"]
    args += ["-c:a:1", "aac", "-b:a:1", "96k", "-ac:a:1", "2"]
    args += ["-c:a:2", "aac", "-b:a:2", "64k", "-ac:a:2", "2"]
    if extra_commentary:
        args += ["-c:a:3", "ac3", "-b:a:3", "96k", "-ac:a:3", "2"]
    args += ["-c:s", "srt"]
    args += ["-metadata", "title=Reframe multi-track fixture"]
    meta = [
        ("a:0", "jpn", "Japanese 5.1", "default"),
        ("a:1", "eng", "English Stereo", "0"),
        ("a:2", "eng", "Director's Commentary", "comment"),
        ("s:0", "eng", "English", "default"),
        ("s:1", "eng", "English SDH", "hearing_impaired"),
        ("s:2", "eng", "Signs & Songs", "forced"),
    ]
    if extra_commentary:
        meta.append(("a:3", "eng", "Commentary", "comment"))
    args += ["-disposition:v:0", "default"]
    for spec, lang, title, disposition in meta:
        args += [f"-metadata:s:{spec}", f"language={lang}", f"-metadata:s:{spec}", f"title={title}"]
        args += [f"-disposition:{spec}", disposition]
    args.append(out)
    return (
        _text("full.srt", srt(_FULL_CUES)),
        _text("sdh.srt", srt(_SDH_CUES)),
        _text("signs.srt", srt(_SIGNS_CUES)),
        Ffmpeg(tuple(args)),
    )


SEASON_EPISODES = 12
SEASON_EXTRA_COMMENTARY_EPISODE = 5
SEASON_MISSING_AUDIO_EPISODE = 9


def season_file_name(episode: int) -> str:
    return f"Show.S01E{episode:02d}.Title.mkv"


def _season_recipe() -> Recipe:
    steps: list[Step] = list(_multitrack_steps("season-master.mkv", extra_commentary=True))
    outputs: list[str] = []
    for ep in range(1, SEASON_EPISODES + 1):
        out = f"season/{season_file_name(ep)}"
        maps = ["-map", "0"]
        if ep != SEASON_EXTRA_COMMENTARY_EPISODE:
            maps += ["-map", "-0:a:3"]  # the extra commentary track
        if ep == SEASON_MISSING_AUDIO_EPISODE:
            maps += ["-map", "-0:a:1"]  # the second audio track (English Stereo)
        steps.append(
            Ffmpeg(
                (
                    "-i",
                    "season-master.mkv",
                    *maps,
                    "-c",
                    "copy",
                    "-metadata",
                    f"title=Show - S01E{ep:02d}",
                    out,
                )
            )
        )
        outputs.append(out)
    return Recipe(
        "season",
        f"{SEASON_EPISODES} copies of the multi-track MKV; "
        f"E{SEASON_EXTRA_COMMENTARY_EPISODE:02d} has an extra "
        f"commentary track, E{SEASON_MISSING_AUDIO_EPISODE:02d} has no second audio track",
        tuple(outputs),
        tuple(steps),
    )


def _text_subs_recipe(font: FontChoice) -> Recipe:
    d = 4.0
    srt_text = srt(
        [(0.5, 1.8, "Plain SRT subtitle."), (2.0, 3.6, "Árvíztűrő tükörfúrógép <i>(italic)</i>")]
    )
    ass_text = ass(
        font.family,
        [
            (0.5, 1.8, "Default", "Styled {\\i1}ASS{\\i0} subtitle."),
            (1.0, 3.0, "Sign", "{\\pos(160,20)}A SIGN"),
            (2.0, 3.6, "Default", "Árvíztűrő tükörfúrógép"),
        ],
    )
    args = (
        *_video("320x180", "25", d),
        *_sine(523, d),
        "-i",
        "text-subs.en.srt",
        "-i",
        "text-subs.en.ass",
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-map",
        "2:s",
        "-map",
        "3:s",
        *_X264,
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-c:s:0",
        "srt",
        "-c:s:1",
        "ass",
        "-attach",
        font.file_name,
        "-metadata:s:t:0",
        "mimetype=application/x-truetype-font",
        "-metadata:s:a:0",
        "language=eng",
        "-metadata:s:s:0",
        "language=eng",
        "-metadata:s:s:0",
        "title=English (SRT)",
        "-metadata:s:s:1",
        "language=eng",
        "-metadata:s:s:1",
        "title=English (ASS)",
        "-disposition:v:0",
        "default",
        "-disposition:a:0",
        "default",
        "-disposition:s:0",
        "default",
        "text-subs.mkv",
    )
    return Recipe(
        "text-subs",
        "SRT and ASS tracks plus the same files as sidecars; "
        f"ASS with the attached font {font.file_name}",
        ("text-subs.mkv", "text-subs.en.srt", "text-subs.en.ass"),
        (
            _text("text-subs.en.srt", srt_text),
            _text("text-subs.en.ass", ass_text),
            WriteFile(font.file_name, font.data),
            Ffmpeg(args),
        ),
    )


VOBSUB_EVENTS = {
    "eng": [vobsub.Event(500, 1800, 300), vobsub.Event(2200, 3600, 460)],
    "fre": [vobsub.Event(1000, 2500, 200)],
}


def _vobsub_recipe() -> Recipe:
    steps: list[Step] = []
    for lang, idx_lang in (("eng", "en"), ("fre", "fr")):
        idx, sub = vobsub.vobsub(VOBSUB_EVENTS[lang], language=idx_lang)
        steps += [_text(f"{lang}.idx", idx), WriteFile(f"{lang}.sub", sub)]
    args = (
        *_video("720x480", "25", 4),
        "-i",
        "eng.idx",
        "-i",
        "fre.idx",
        "-map",
        "0:v",
        "-map",
        "1:s",
        "-map",
        "2:s",
        *_X264,
        "-c:s",
        "dvdsub",
        "-metadata:s:s:0",
        "language=eng",
        "-metadata:s:s:0",
        "title=English",
        "-metadata:s:s:1",
        "language=fre",
        "-metadata:s:s:1",
        "title=French forced",
        "-disposition:v:0",
        "default",
        "-disposition:s:0",
        "default",
        "-disposition:s:1",
        "forced",
        "vobsub.mkv",
    )
    steps.append(Ffmpeg(args))
    return Recipe(
        "vobsub",
        "two VobSub (dvd_subtitle) tracks, encoded with the dvdsub encoder",
        ("vobsub.mkv",),
        tuple(steps),
    )


#: Length of the DTS-HD MA fixture (375 DTS frames of 512 samples at 48 kHz).
DTS_HD_MA_SECONDS = 4.0


def _dts_hd_ma_recipe() -> Recipe:
    """A lossless track whose file states no bit rate.

    ``reframe_testing.dts`` writes a real DTS-HD MA stream (XLL, 5.1, 24-bit, 48 kHz);
    FFmpeg copies it into Matroska, which writes no statistics tags. Next to it, two AC-3
    tracks with a bit rate in their headers (a 224 kb/s 5.1 track and a stereo track)."""
    d = DTS_HD_MA_SECONDS
    args = (
        *_video("320x180", "25", d),
        "-f",
        "dts",
        "-i",
        "dts-hd-ma.dtshd",
        *_sine(330, d),
        *_sine(550, d),
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-map",
        "2:a",
        "-map",
        "3:a",
        *_X264,
        "-c:a:0",
        "copy",
        "-c:a:1",
        "ac3",
        "-b:a:1",
        "224k",
        "-ac:a:1",
        "6",
        "-c:a:2",
        "ac3",
        "-b:a:2",
        "192k",
        "-ac:a:2",
        "2",
        "-metadata:s:a:0",
        "language=hun",
        "-metadata:s:a:0",
        "title=DTS-HD MA 5.1",
        "-metadata:s:a:1",
        "language=eng",
        "-metadata:s:a:1",
        "title=English AC-3 5.1",
        "-metadata:s:a:2",
        "language=eng",
        "-metadata:s:a:2",
        "title=English Stereo",
        "-disposition:v:0",
        "default",
        "-disposition:a:0",
        "default",
        "dts-hd-ma.mkv",
    )
    return Recipe(
        "dts-hd-ma",
        "H.264 + hun DTS-HD MA 5.1 (lossless XLL, written by reframe_testing.dts; no bit rate "
        "in the file) + eng AC-3 5.1 224k + eng AC-3 stereo 192k",
        ("dts-hd-ma.mkv",),
        (WriteFile("dts-hd-ma.dtshd", dts.dts_hd_ma(d)), Ffmpeg(args)),
    )


#: PGS tracks: a full English track with two forced events among six, and a forced-only one.
PGS_EVENTS = {
    "eng": [
        pgs.Event(200, 800, 300, forced=True),
        pgs.Event(900, 1400, 420),
        pgs.Event(1500, 2000, 360),
        pgs.Event(2100, 2600, 250, forced=True),
        pgs.Event(2700, 3200, 480),
        pgs.Event(3300, 3800, 390),
    ],
    "eng-forced": [
        pgs.Event(200, 800, 300, forced=True),
        pgs.Event(2100, 2600, 250, forced=True),
    ],
}


def _pgs_recipe() -> Recipe:
    """PGS subtitles written by ``reframe_testing.pgs`` (FFmpeg has no PGS encoder).
    ``-copyts`` keeps the event times (the ``sup`` demuxer starts at the first event)."""
    args = (
        "-copyts",
        *_video("720x480", "25", 4),
        "-i",
        "eng.sup",
        "-i",
        "eng-forced.sup",
        "-map",
        "0:v",
        "-map",
        "1:s",
        "-map",
        "2:s",
        *_X264,
        "-c:s",
        "copy",
        "-metadata:s:s:0",
        "language=eng",
        "-metadata:s:s:0",
        "title=English",
        "-metadata:s:s:1",
        "language=eng",
        "-metadata:s:s:1",
        "title=English (forced)",
        "-disposition:v:0",
        "default",
        "-disposition:s:0",
        "default",
        "-disposition:s:1",
        "forced",
        "pgs.mkv",
    )
    return Recipe(
        "pgs",
        "720x480 H.264 + two PGS tracks written by reframe_testing.pgs: eng (6 events, 2 "
        "with the forced flag) and eng forced (2 forced events)",
        ("pgs.mkv",),
        (
            WriteFile("eng.sup", pgs.sup(PGS_EVENTS["eng"])),
            WriteFile("eng-forced.sup", pgs.sup(PGS_EVENTS["eng-forced"])),
            Ffmpeg(args),
        ),
    )


#: Two seasons of one show (the batch-mode fixture).
ANIME_SECONDS = 2.0
ANIME_TITLES: dict[int, tuple[str, ...]] = {
    1: (
        "Pilot",
        "Departure",
        "Storm",
        "Signal",
        "Echoes",
        "Harbor",
        "Embers",
        "Drift",
        "Lantern",
        "Tides",
        "Static",
        "Homecoming",
    ),
    2: ("Return", "Ashes", "Northbound"),
}
#: S01E05 also has an English AC-3 2.0 commentary track (comment flag), after the dub.
ANIME_COMMENTARY_EPISODE = 5
#: S01E11 has no English DTS-HD MA dub, and its signs track has another title.
ANIME_NO_DUB_EPISODE = 11
ANIME_SIGNS_TITLE = "Signs & Songs"
ANIME_OTHER_SIGNS_TITLE = "Signs"
#: Output stream layout of the master (``-map`` order): video, then these tracks.
ANIME_TRACKS = (
    # (spec, language, title, disposition)
    ("a:0", "jpn", "Japanese", "default"),
    ("a:1", "eng", "English Dub", "0"),
    ("a:2", "eng", "Commentary", "comment"),
    ("s:0", "eng", ANIME_SIGNS_TITLE, "forced"),
    ("s:1", "eng", "Full", "default"),
)
_ANIME_SIGNS = [(0.2, 1.0, "Sign", "{\\pos(160,20)}A SIGN"), (1.2, 1.8, "Sign", "A SONG")]
_ANIME_FULL = [
    (0.3, 0.9, "Default", "The full subtitle track."),
    (1.0, 1.9, "Default", "Second line."),
]


def anime_folder(season: int) -> str:
    """``Anime.Show.S01.BluRay.x264-GRP``: the season folder (a season pack)."""
    return f"Anime.Show.S{season:02d}.BluRay.x264-GRP"


def anime_file_name(season: int, episode: int) -> str:
    """``Anime.Show.S01E01.Pilot.BluRay.x264-GRP.mkv``."""
    title = ANIME_TITLES[season][episode - 1]
    return f"Anime.Show.S{season:02d}E{episode:02d}.{title}.BluRay.x264-GRP.mkv"


def _anime_recipe(season: int) -> Recipe:
    """The master file of an anime season, and one stream copy of it per episode.

    The tracks are in :data:`ANIME_TRACKS`; the episodes that differ are named by the constants
    above it."""
    d = ANIME_SECONDS
    master = f"anime-s{season:02d}-master.mkv"
    args: list[str] = [
        *_video("320x180", "25", d),
        *_sine(330, d),
        "-f",
        "dts",
        "-i",
        "dub.dtshd",
        *_sine(550, d),
        "-i",
        "signs.ass",
        "-i",
        "full.ass",
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-map",
        "2:a",
        "-map",
        "3:a",
        "-map",
        "4:s",
        "-map",
        "5:s",
        *_X264,
        "-c:a:0",
        "truehd",
        "-strict",
        "-2",
        "-ac:a:0",
        "6",
        "-c:a:1",
        "copy",
        "-c:a:2",
        "ac3",
        "-b:a:2",
        "96k",
        "-ac:a:2",
        "2",
        "-c:s",
        "ass",
        "-disposition:v:0",
        "default",
    ]
    for spec, lang, title, disposition in ANIME_TRACKS:
        args += [f"-metadata:s:{spec}", f"language={lang}", f"-metadata:s:{spec}", f"title={title}"]
        args += [f"-disposition:{spec}", disposition]
    args.append(master)
    font = boxfont.FAMILY
    steps: list[Step] = [
        WriteFile("dub.dtshd", dts.dts_hd_ma(d)),
        _text("signs.ass", ass(font, _ANIME_SIGNS)),
        _text("full.ass", ass(font, _ANIME_FULL)),
        Ffmpeg(tuple(args)),
    ]
    outputs: list[str] = []
    for episode, title in enumerate(ANIME_TITLES[season], start=1):
        out = f"{anime_folder(season)}/{anime_file_name(season, episode)}"
        maps = ["-map", "0"]
        meta = ["-metadata", f"title=Anime Show - S{season:02d}E{episode:02d} - {title}"]
        if season != 1 or episode != ANIME_COMMENTARY_EPISODE:
            maps += ["-map", "-0:a:2"]  # the commentary track
        if season == 1 and episode == ANIME_NO_DUB_EPISODE:
            maps += ["-map", "-0:a:1"]  # the English dub
            meta += ["-metadata:s:s:0", f"title={ANIME_OTHER_SIGNS_TITLE}"]
        steps.append(Ffmpeg(("-i", master, *maps, "-c", "copy", *meta, out)))
        outputs.append(out)
    count = len(ANIME_TITLES[season])
    special = (
        f"; E{ANIME_COMMENTARY_EPISODE:02d} has an extra eng AC-3 2.0 commentary, "
        f"E{ANIME_NO_DUB_EPISODE:02d} has no dub and a signs track titled "
        f'"{ANIME_OTHER_SIGNS_TITLE}"'
        if season == 1
        else ""
    )
    return Recipe(
        f"anime-s{season:02d}",
        f"Anime season {season} for batch mode: {count} episodes of H.264 + jpn TrueHD 5.1 + "
        f'eng DTS-HD MA 5.1 + eng ASS "{ANIME_SIGNS_TITLE}" (forced) + eng ASS "Full" '
        f"(default){special}",
        tuple(outputs),
        tuple(steps),
    )


LETTERBOX_SEGMENTS = (
    # (content size, pad position) inside 320x180: 2.39:1 letterbox, then 4:3 pillarbox
    ("320x134", "0:23"),
    ("240x180", "40:0"),
)


def _letterbox_recipe() -> Recipe:
    args: list[str] = []
    graph: list[str] = []
    for i, (size, pos) in enumerate(LETTERBOX_SEGMENTS):
        args += _video(size, "25", 2)
        graph.append(f"[{i}:v]pad=320:180:{pos}:black,setsar=1[s{i}]")
    n = len(LETTERBOX_SEGMENTS)
    graph.append("".join(f"[s{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0[v]")
    args += ["-filter_complex", ";".join(graph), "-map", "[v]", *_X264, "letterbox.mkv"]
    return Recipe(
        "letterbox",
        "2 s of 2.39:1 letterbox, then 2 s of 4:3 pillarbox, in a 320x180 frame",
        ("letterbox.mkv",),
        (Ffmpeg(tuple(args)),),
    )


def _simple(name: str, description: str, out: str, args: Sequence[str]) -> Recipe:
    return Recipe(name, description, (out,), (Ffmpeg((*args, out)),))


def _hdr10_recipe() -> Recipe:
    pass1 = (
        *_video("320x180", "25", 2),
        "-vf",
        "format=yuv420p10le,setparams=range=tv:color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc",
        "-c:v",
        "libx265",
        "-preset",
        "ultrafast",
        "-x265-params",
        _X265_HDR10,
        "hdr10-pass1.mkv",
    )
    # A single libx265 encode writes the HDR10 metadata only as SEI in the bitstream. Encoding the
    # decoded result again carries it as frame side data into the encoder, and then the Matroska
    # muxer also writes the stream-level MasteringMetadata / MaxCLL (see testdata/README.md).
    pass2 = (
        "-i",
        "hdr10-pass1.mkv",
        "-c:v",
        "libx265",
        "-preset",
        "ultrafast",
        "-x265-params",
        _X265_HDR10,
        "hdr10.mkv",
    )
    return Recipe(
        "hdr10",
        "10-bit HEVC (libx265), BT.2020/PQ, mastering display and MaxCLL/MaxFALL "
        "(stream and frame side data)",
        ("hdr10.mkv",),
        (Ffmpeg(pass1), Ffmpeg(pass2)),
    )


def _hdr10_4k_recipe() -> Recipe:
    """A 4K HDR10 source for the frame-budget tests: a 4K source frame in under 2 s.

    One libx265 pass: the HDR10 metadata is SEI in the bitstream only. ``keyint=48`` (2 s at
    23.976 fps) is the GOP of a typical streaming encode; a fast seek decodes at most one GOP.
    """
    args = (
        *_video("3840x2160", "24000/1001", 5),
        "-vf",
        "format=yuv420p10le,setparams=range=tv:color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc",
        "-c:v",
        "libx265",
        "-preset",
        "ultrafast",
        "-crf",
        "30",
        "-x265-params",
        f"keyint=48:min-keyint=24:{_X265_HDR10}",
    )
    return _simple(
        "hdr10-4k",
        "3840x2160 10-bit HEVC (libx265), BT.2020/PQ, HDR10 metadata as SEI, 5 s at 23.976 fps, "
        "keyint 48",
        "hdr10-4k.mkv",
        args,
    )


#: Where the streams of av-offset.mkv start (seconds); the white frame and both beeps are at
#: AV_OFFSET_MARK. The offsets are whole frames at 25 fps: FFmpeg rounds ``-itsoffset`` to the
#: stream's time base.
AV_OFFSET_VIDEO_START = 0.6
AV_OFFSET_LATE_AUDIO_START = 1.0
AV_OFFSET_MARK = 2.0


def _beep(frequency: int, start: float, duration: float) -> tuple[str, ...]:
    expr = f"'0.5*sin(2*PI*{frequency}*t)*between(t,{start:g},{start + 0.1:g})'"
    return ("-f", "lavfi", "-i", f"aevalsrc=exprs={expr}:s=48000:d={duration:g}")


def _av_offset_recipe() -> Recipe:
    video, late, mark = AV_OFFSET_VIDEO_START, AV_OFFSET_LATE_AUDIO_START, AV_OFFSET_MARK
    end = 4.6
    flash = round((mark - video) * 25)
    args = (
        "-itsoffset", f"{video:g}",
        "-f", "lavfi", "-i",
        f"testsrc2=size=320x180:rate=25:duration={end - video:g},"
        f"drawbox=c=white:t=fill:enable='eq(n,{flash})'",
        *_beep(1000, mark, end),
        "-itsoffset", f"{late:g}", *_beep(500, mark - late, end - late),
        "-map", "0:v", "-map", "1:a", "-map", "2:a", "-fps_mode", "passthrough", *_X264,
        "-c:a:0", "aac", "-b:a:0", "64k", "-c:a:1", "ac3", "-b:a:1", "96k",
        "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=eng",
    )  # fmt: skip
    return _simple(
        "av-offset",
        f"video from {video:g} s, AAC from 0 s, AC-3 from {late:g} s; a white frame and a beep "
        f"in each audio track at {mark:g} s",
        "av-offset.mkv",
        args,
    )


def _vfr_args(out: str) -> tuple[str, ...]:
    rates = ("24", "30", "60")
    args: list[str] = []
    for r in rates:
        args += _video("320x180", r, 1)
    n = len(rates)
    graph = "".join(f"[{i}:v]" for i in range(n)) + f"concat=n={n}:v=1:a=0[v]"
    return (*args, "-filter_complex", graph, "-map", "[v]", "-fps_mode", "vfr", *_X264, out)


CHAPTERS = (
    (0, 1000, "Opening"),
    (1000, 2500, "Part One"),
    (2500, 4000, "Part Two"),
    (4000, 5000, "Credits"),
)


def _chapters_recipe() -> Recipe:
    meta = [";FFMETADATA1", "title=Reframe chapters fixture", ""]
    for start, end, title in CHAPTERS:
        meta += [
            "[CHAPTER]",
            "TIMEBASE=1/1000",
            f"START={start}",
            f"END={end}",
            f"title={title}",
            "",
        ]
    args = (
        *_video("320x180", "25", 5),
        *_sine(330, 5),
        "-f",
        "ffmetadata",
        "-i",
        "chapters.txt",
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-map_metadata",
        "2",
        "-map_chapters",
        "2",
        *_X264,
        "-c:a",
        "aac",
        "-b:a",
        "64k",
        "-metadata:s:a:0",
        "language=eng",
        "-disposition:v:0",
        "default",
        "-disposition:a:0",
        "default",
        "chapters.mkv",
    )
    return Recipe(
        "chapters",
        f"{len(CHAPTERS)} named chapters from an FFMETADATA file",
        ("chapters.mkv",),
        (_text("chapters.txt", "\n".join(meta)), Ffmpeg(args)),
    )


def build_recipes() -> dict[str, Recipe]:
    """Every fixture recipe, by name."""
    recipes = [
        Recipe(
            "multitrack",
            "H.264 + 3 audio (jpn AC-3 5.1 default, eng AAC stereo, eng AAC commentary) "
            "+ 3 SRT (default, SDH hearing_impaired, forced signs)",
            ("multitrack.mkv",),
            _multitrack_steps("multitrack.mkv", extra_commentary=False),
        ),
        _text_subs_recipe(fixture_font()),
        _vobsub_recipe(),
        _letterbox_recipe(),
        _simple(
            "anamorphic",
            "720x480 with SAR 32:27 (16:9 display)",
            "anamorphic.mkv",
            (*_video("720x480", "30000/1001", 2), "-vf", "setsar=32/27", *_X264),
        ),
        _simple(
            "interlaced",
            "interlaced H.264, top field first (interlace filter + setfield=tff)",
            "interlaced.mkv",
            (
                *_video("320x240", "60000/1001", 2),
                "-vf",
                "interlace=scan=tff,setfield=tff",
                *_X264,
                "-flags",
                "+ildct+ilme",
            ),
        ),
        Recipe(
            "vfr",
            "1 s each at 24, 30 and 60 fps, concatenated (MP4: r_frame_rate != avg_frame_rate)",
            ("vfr.mp4",),
            (Ffmpeg(_vfr_args("vfr.mp4")),),
        ),
        Recipe(
            "vfr-mkv",
            "the VFR clip in Matroska (avg_frame_rate is 0/0 there, see testdata/README.md)",
            ("vfr.mkv",),
            (Ffmpeg(_vfr_args("vfr.mkv")),),
        ),
        _hdr10_recipe(),
        _hdr10_4k_recipe(),
        _av_offset_recipe(),
        _chapters_recipe(),
        _season_recipe(),
        _dts_hd_ma_recipe(),
        _pgs_recipe(),
        _anime_recipe(1),
        _anime_recipe(2),
    ]
    return {r.name: r for r in recipes}


#: Extra names for secondary outputs: name -> (recipe, output).
ALIASES: dict[str, tuple[str, str]] = {
    "text-subs-srt": ("text-subs", "text-subs.en.srt"),
    "text-subs-ass": ("text-subs", "text-subs.en.ass"),
}


def fixture_names() -> list[str]:
    """Every name that :func:`fixture_path` and :func:`ensure_fixture` accept."""
    return [*build_recipes(), *ALIASES]


def _resolve(name: str, recipes: dict[str, Recipe]) -> tuple[Recipe, str]:
    if name in ALIASES:
        recipe_name, output = ALIASES[name]
        return recipes[recipe_name], output
    if name not in recipes:
        raise KeyError(f"unknown fixture {name!r}; known: {', '.join(fixture_names())}")
    recipe = recipes[name]
    # A recipe with many outputs in one folder (the season set) resolves to the folder.
    first = recipe.outputs[0]
    if len(recipe.outputs) > 1 and all(
        o.startswith(first.split("/")[0] + "/") for o in recipe.outputs
    ):
        return recipe, first.split("/")[0]
    return recipe, first


def fixture_path(name: str, out_dir: Path | None = None) -> Path:
    """Where fixture ``name`` is (or will be); no generation."""
    _, output = _resolve(name, build_recipes())
    return (out_dir or DEFAULT_MEDIA_DIR) / output


@dataclass(frozen=True)
class Result:
    name: str
    status: Literal["generated", "up-to-date"]
    seconds: float


#: Every read and write of ``manifest.json`` in this process holds this lock: on Windows,
#: reading a file while another thread ``os.replace``-s it fails with ``PermissionError``.
_manifest_lock = threading.RLock()

#: Back-off (seconds) between attempts when Windows reports ``PermissionError`` because another
#: thread or process has the file open (a manifest reader, ffprobe on an output, a virus
#: scanner). About 5 s in total; then the last error is raised.
_RETRY_DELAYS = (0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1.0, 1.0, 1.0, 1.0)


def _retry_on_permission_error[T](fn: Callable[[], T]) -> T:
    for delay in _RETRY_DELAYS:
        try:
            return fn()
        except PermissionError:
            time.sleep(delay)
    return fn()


def _replace(src: Path, dst: Path) -> None:
    """``os.replace``, retried while Windows reports ``PermissionError``."""
    _retry_on_permission_error(lambda: os.replace(src, dst))


def _read_manifest(out_dir: Path) -> dict[str, Any]:
    path = out_dir / MANIFEST_NAME
    with _manifest_lock:
        try:
            text = _retry_on_permission_error(lambda: path.read_text(encoding="utf-8"))
            data: dict[str, Any] = json.loads(text)
        except OSError, ValueError:
            return {"version": 1, "fixtures": {}}
    if not isinstance(data.get("fixtures"), dict):
        return {"version": 1, "fixtures": {}}
    return data


def _process_lock(out_dir: Path, name: str) -> FileLock:
    """A lock on ``name`` across processes: pytest-xdist workers share ``out_dir``."""
    return FileLock(out_dir / f".{name}.lock")


def _update_manifest(out_dir: Path, name: str, entry: dict[str, Any] | None) -> None:
    with _manifest_lock, _process_lock(out_dir, MANIFEST_NAME):
        data = _read_manifest(out_dir)
        if entry is None:
            data["fixtures"].pop(name, None)
        else:
            data["fixtures"][name] = entry
        tmp = out_dir / f".{MANIFEST_NAME}.{os.getpid()}.{threading.get_ident()}.tmp"
        tmp.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        _replace(tmp, out_dir / MANIFEST_NAME)


def is_up_to_date(recipe: Recipe, out_dir: Path, ffmpeg_version_line: str) -> bool:
    with _manifest_lock:
        entry = _read_manifest(out_dir)["fixtures"].get(recipe.name)
    if not entry or entry.get("hash") != recipe.fingerprint(ffmpeg_version_line):
        return False
    return all((out_dir / o).is_file() for o in recipe.outputs)


def _run_ffmpeg(ffmpeg: str, step: Ffmpeg, cwd: Path, recipe: str) -> None:
    argv = [ffmpeg, *_COMMON, *step.args]
    try:
        proc = subprocess.run(argv, cwd=cwd, capture_output=True, timeout=STEP_TIMEOUT, check=False)
    except subprocess.TimeoutExpired as exc:
        raise MediaError(f"{recipe}: ffmpeg timed out after {STEP_TIMEOUT:g} s: {argv}") from exc
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise MediaError(f"{recipe}: ffmpeg exited with {proc.returncode}: {argv}\n{err}")


def build(recipe: Recipe, out_dir: Path, ffmpeg: str, version_line: str) -> float:
    """Run ``recipe`` in a temporary folder and move its outputs into ``out_dir``."""
    out_dir.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()
    work = Path(tempfile.mkdtemp(prefix=f".tmp-{recipe.name}-", dir=out_dir))
    try:
        for output in recipe.outputs:
            (work / output).parent.mkdir(parents=True, exist_ok=True)
        for step in recipe.steps:
            if isinstance(step, WriteFile):
                (work / step.path).write_bytes(step.data)
            else:
                _run_ffmpeg(ffmpeg, step, work, recipe.name)
        for output in recipe.outputs:
            if not (work / output).is_file():
                raise MediaError(f"{recipe.name}: the recipe did not create {output}")
        _update_manifest(out_dir, recipe.name, None)
        for output in recipe.outputs:
            dest = out_dir / output
            dest.parent.mkdir(parents=True, exist_ok=True)
            _replace(work / output, dest)
        seconds = time.monotonic() - started
        _update_manifest(
            out_dir,
            recipe.name,
            {
                "hash": recipe.fingerprint(version_line),
                "outputs": list(recipe.outputs),
                "ffmpeg": version_line,
                "seconds": round(seconds, 3),
            },
        )
        return seconds
    finally:
        shutil.rmtree(work, ignore_errors=True)


def generate(
    names: Iterable[str] | None = None,
    *,
    out_dir: Path | None = None,
    force: bool = False,
    ffmpeg: str | None = None,
    jobs: int | None = None,
    log: Callable[[str], None] | None = None,
) -> list[Result]:
    """Generate the named fixtures (default: all) that are missing or out of date."""
    out_dir = Path(out_dir or DEFAULT_MEDIA_DIR)
    ffmpeg = ffmpeg or find_ffmpeg()
    if ffmpeg is None:
        raise MediaError(
            f"ffmpeg not found: set {FFMPEG_ENV}, install the bundled build, or put ffmpeg on PATH"
        )
    version_line = ffmpeg_version(ffmpeg)
    recipes = build_recipes()
    selected: list[Recipe] = []
    for name in names or recipes:
        recipe, _ = _resolve(name, recipes)
        if recipe not in selected:
            selected.append(recipe)

    def one(recipe: Recipe) -> Result:
        # Another process that builds this fixture replaces its files: wait, then check again.
        with _process_lock(out_dir, recipe.name):
            if not force and is_up_to_date(recipe, out_dir, version_line):
                result = Result(recipe.name, "up-to-date", 0.0)
            else:
                built = build(recipe, out_dir, ffmpeg, version_line)
                result = Result(recipe.name, "generated", built)
        if log:
            log(f"{result.name:12} {result.status:10} {result.seconds:6.2f} s")
        return result

    out_dir.mkdir(parents=True, exist_ok=True)
    workers = max(1, min(jobs or os.cpu_count() or 1, len(selected)))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(one, selected))


def ensure_fixture(name: str, *, out_dir: Path | None = None, ffmpeg: str | None = None) -> Path:
    """Path of fixture ``name``; generates it first if it is missing or out of date."""
    out_dir = Path(out_dir or DEFAULT_MEDIA_DIR)
    recipes = build_recipes()
    recipe, output = _resolve(name, recipes)
    generate([recipe.name], out_dir=out_dir, ffmpeg=ffmpeg, jobs=1)
    return out_dir / output


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="make-testdata.py",
        description="Generate the Reframe test media fixtures with FFmpeg lavfi sources "
        f"(ffmpeg from reframe tool discovery: ${FFMPEG_ENV}, the bundled build, else PATH).",
    )
    parser.add_argument("--only", nargs="+", metavar="NAME", help="only these fixtures")
    parser.add_argument("--force", action="store_true", help="regenerate even if up to date")
    parser.add_argument(
        "--out", type=Path, default=DEFAULT_MEDIA_DIR, help="output folder (default: %(default)s)"
    )
    parser.add_argument(
        "--jobs", type=int, default=None, help="parallel fixtures (default: CPU count)"
    )
    parser.add_argument("--list", action="store_true", help="list the fixtures and exit")
    args = parser.parse_args(argv)

    if args.list:
        recipes = build_recipes()
        for name, recipe in recipes.items():
            print(f"{name:12} {recipe.description}")
        for alias, (recipe_name, output) in ALIASES.items():
            print(f"{alias:12} {output} (from {recipe_name})")
        return 0
    started = time.monotonic()
    try:
        ffmpeg = find_ffmpeg()
        if ffmpeg is None:
            raise MediaError(
                f"ffmpeg not found: set {FFMPEG_ENV}, install the bundled build, "
                "or put ffmpeg on PATH"
            )
        font = fixture_font()
        print(f"ffmpeg: {ffmpeg} ({ffmpeg_version(ffmpeg)})")
        print(f"font:   {font.family} ({font.source})")
        print(f"output: {args.out}")
        results = generate(args.only, out_dir=args.out, force=args.force, jobs=args.jobs, log=print)
    except (MediaError, KeyError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    made = sum(r.status == "generated" for r in results)
    print(f"{made} generated, {len(results) - made} up to date, {time.monotonic() - started:.2f} s")
    return 0
