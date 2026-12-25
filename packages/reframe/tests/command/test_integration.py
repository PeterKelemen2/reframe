"""Plans run with the real FFmpeg on fixture media; the outputs are probed again."""

from __future__ import annotations

import json
import subprocess
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from reframe.command import build_plan, job_type
from reframe.command.audio import ENCODER_LAYOUTS, LAYOUT_CHANNELS
from reframe.definitions import load_definitions
from reframe.models import (
    AudioOutputTrack,
    AverageBitrate,
    ChapterRange,
    ChapterSettings,
    Container,
    CropRect,
    CropSettings,
    DimensionSettings,
    EncodePlan,
    ExternalSubtitle,
    FilterConfig,
    FilterSettings,
    FitWithin,
    HdrFormat,
    JobSettings,
    MediaSource,
    SameAsSource,
    SubtitleOutputTrack,
    TagSettings,
    TimeRange,
    TrackMetadata,
)
from reframe.probe import Prober
from reframe.tools.versions import parse_ffmpeg_version
from reframe_testing import media
from reframe_testing.mkvtoolnix import mkvtoolnix_tool

from .conftest import caps, draft, ffprobe_json, run_plan, tools

pytestmark = [pytest.mark.needs_ffmpeg, pytest.mark.anyio]

Media = Callable[[str], Path]
FAST_X264 = {"encoder": "libx264", "preset": "ultrafast"}
FAST_X265 = {"encoder": "libx265", "preset": "ultrafast"}


@pytest.fixture(scope="module")
def tool_paths() -> dict[str, str]:
    ffmpeg, ffprobe = media.find_ffmpeg(), media.find_ffprobe()
    assert ffmpeg is not None
    assert ffprobe is not None
    return {"ffmpeg": ffmpeg, "ffprobe": ffprobe}


@pytest.fixture
def prober(tool_paths: dict[str, str]) -> Prober:
    return Prober(tool_paths["ffprobe"])


async def probe(prober: Prober, path: Path) -> MediaSource:
    result = await prober.probe(path, use_cache=False)
    assert isinstance(result, MediaSource), result
    return result


async def source_of(prober: Prober, fixture: Path) -> MediaSource:
    return await probe(prober, fixture)


def folder_names(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.iterdir())


def subtitle_text(ffmpeg: str, path: Path) -> str:
    """The first subtitle track as SRT text."""
    proc = subprocess.run(
        [ffmpeg, "-v", "error", "-i", str(path), "-map", "0:s:0", "-f", "srt", "-"],
        capture_output=True,
        check=True,
    )
    return proc.stdout.decode("utf-8")


def mkvmerge_languages(mkvmerge: str, path: Path) -> list[tuple[str | None, str | None]]:
    """``(language, language_ietf)`` of every track, as mkvmerge reads them."""
    proc = subprocess.run([mkvmerge, "-J", str(path)], capture_output=True, text=True, check=True)
    tracks = json.loads(proc.stdout)["tracks"]
    return [(t["properties"].get("language"), t["properties"].get("language_ietf")) for t in tracks]


def make_truehd_source(ffmpeg: str, path: Path) -> Path:
    """A 1 s H.264 + TrueHD stereo file (FFmpeg's TrueHD encoder is experimental)."""
    subprocess.run(
        [ffmpeg, "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:d=1",
         "-f", "lavfi", "-i", "sine=d=1:r=48000", "-c:v", "libx264", "-preset", "ultrafast",
         "-c:a", "truehd", "-strict", "-2", "-ac", "2", str(path)],
        check=True, capture_output=True,
    )  # fmt: skip
    return path


def make_71_source(ffmpeg: str, path: Path) -> Path:
    """A 1 s H.264 + FLAC 7.1 file at 44.1 kHz (one tone per channel)."""
    tones: list[str] = []
    for i in range(8):
        tones += ["-f", "lavfi", "-i", f"sine=frequency={220 + 110 * i}:sample_rate=44100:d=1"]
    join = "".join(f"[{1 + i}:a]" for i in range(8)) + "join=inputs=8:channel_layout=7.1[a]"
    subprocess.run(
        [ffmpeg, "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:d=1", *tones,
         "-filter_complex", join, "-map", "0:v", "-map", "[a]", "-c:v", "libx264",
         "-preset", "ultrafast", "-c:a", "flac", str(path)],
        check=True, capture_output=True,
    )  # fmt: skip
    return path


def make_layouts_source(ffmpeg: str, path: Path, layouts: list[str]) -> Path:
    """A 1 s H.264 file with one FLAC track per channel layout (FLAC keeps every layout)."""
    names = {line.split()[0]: line.split()[1] for line in subprocess.run(
        [ffmpeg, "-hide_banner", "-layouts"], capture_output=True, text=True, check=True,
    ).stdout.splitlines() if len(line.split()) == 2}  # fmt: skip
    args = ["-f", "lavfi", "-i", "testsrc2=size=320x180:d=1"]
    graph: list[str] = []
    k = 1
    for t, layout in enumerate(layouts):
        n = len(names[layout].split("+"))
        for i in range(n):
            args += ["-f", "lavfi", "-i", f"sine=frequency={220 + 110 * i}:sample_rate=48000:d=1"]
        inputs = "".join(f"[{k + i}:a]" for i in range(n))
        graph.append(f"{inputs}join=inputs={n}:channel_layout={layout}[a{t}]")
        k += n
    maps = [arg for t in range(len(layouts)) for arg in ("-map", f"[a{t}]")]
    subprocess.run(
        [ffmpeg, "-v", "error", *args, "-filter_complex", ";".join(graph), "-map", "0:v",
         *maps, "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "flac", str(path)],
        check=True, capture_output=True,
    )  # fmt: skip
    return path


def plan_for(job: JobSettings, source: MediaSource, **kwargs: Any) -> EncodePlan:
    return build_plan(job, source, caps(**kwargs.pop("caps", {})), tools(), **kwargs)


def flags(stream: Any) -> set[str]:
    d = stream.disposition
    names = ("default", "forced", "comment", "hearing_impaired", "visual_impaired", "original")
    return {n for n in names if getattr(d, n)}


async def test_mkv_languages_titles_and_all_six_flags(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "out.mkv", video=FAST_X264)
    job.dimensions = DimensionSettings(size=SameAsSource())
    a0, a1, a2 = job.audio
    a0.metadata = TrackMetadata(language="hu", name="Magyar 5.1", default=True, original=True)
    a1.metadata = TrackMetadata(language="de", name="", visual_impaired=True)
    a1.action, a1.mixdown = "encode", "mono"
    a2.metadata = TrackMetadata(commentary=True, hearing_impaired=True)
    s0, s1, s2 = job.subtitles
    s0.metadata = TrackMetadata(language="fr", forced=True, default=True)
    s1.metadata = TrackMetadata(name="SDH", hearing_impaired=True)
    s2.metadata = TrackMetadata()
    job.video.metadata = TrackMetadata(default=True, name="Main video")
    plan = plan_for(job, src)
    assert plan.job_type == "encode"
    run_plan(plan, tool_paths)
    out = await probe(prober, plan.output_final)
    assert [v.codec for v in out.video] == ["h264"]
    assert [(a.codec, a.channels) for a in out.audio] == [("aac", 6), ("aac", 1), ("aac", 2)]
    assert [s.codec for s in out.subtitles] == ["subrip"] * 3
    assert [(a.language, a.title) for a in out.audio] == [
        ("hun", "Magyar 5.1"),
        ("ger", None),
        ("eng", "Director's Commentary"),
    ]
    assert [(s.language, s.title) for s in out.subtitles] == [
        ("fre", "English"),
        ("eng", "SDH"),
        ("eng", "Signs & Songs"),
    ]
    assert out.video[0].title == "Main video"
    assert flags(out.video[0]) == {"default"}
    assert [flags(a) for a in out.audio] == [
        {"default", "original"},
        {"visual_impaired"},
        {"comment", "hearing_impaired"},
    ]
    assert [flags(s) for s in out.subtitles] == [{"default", "forced"}, {"hearing_impaired"}, set()]
    assert not plan.output_tmp.exists()


async def test_single_stream_gets_its_default_flag(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """FFmpeg's Matroska muxer sets no default flag on a single stream of a type by itself."""
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "single.mkv", video=FAST_X264, subtitles=False)
    job.audio = [job.audio[1]]
    job.audio[0].metadata = TrackMetadata(default=True)
    run_plan(plan_for(job, src), tool_paths)
    out = await probe(prober, tmp_path / "single.mkv")
    assert [flags(a) for a in out.audio] == [{"default"}]


def series_of(ffmpeg: str) -> tuple[int, int]:
    """``(major, minor)`` of the FFmpeg build under test."""
    version = parse_ffmpeg_version(media.ffmpeg_version(ffmpeg))
    assert version is not None
    assert version.series is not None
    return version.series


def before_8_1(ffmpeg: str) -> bool:
    """FFmpeg 8.0 and older take the 21 ms of AAC encoder delay in an MKV for time: AAC starts
    at -0.021, the video up to a frame late. They also cannot read an MP4 track name."""
    return series_of(ffmpeg) < (8, 1)


def sync_marks(old: bool, mark: float) -> Any:
    """Where the white frame and both beeps are."""
    return pytest.approx([mark + 0.02] * 3, abs=0.021) if old else [mark] * 3


def near_zero(times: list[float], old: bool) -> bool:
    return all(abs(t) <= (0.04 if old else 0.0) for t in times)


async def test_mp4_iso639_2t_mov_text_hvc1(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(
        src, output=tmp_path / "out.m4v", container="mp4", video=FAST_X265,
        output_settings={"web_optimized": True},
    )  # fmt: skip
    job.audio[0].metadata = TrackMetadata(language="de", default=True)
    job.audio[0].action = "passthru"  # AC-3 can be copied into MP4
    job.subtitles[0].metadata = TrackMetadata(language="hu", name="Magyar", default=True)
    plan = plan_for(job, src)
    run_plan(plan, tool_paths)
    data = ffprobe_json(
        tool_paths["ffprobe"], tmp_path / "out.m4v", "-show_streams", "-show_format"
    )
    streams = data["streams"]
    assert data["format"]["format_name"].startswith("mov,mp4")
    assert [s["codec_name"] for s in streams] == ["hevc", "ac3", "aac", "aac", *["mov_text"] * 3]
    assert streams[0]["codec_tag_string"] == "hvc1"
    assert [s["tags"].get("language") for s in streams[1:]] == [
        "deu",
        "eng",
        "eng",
        "hun",
        "eng",
        "eng",
    ]
    # MP4 track titles read back as "name" (FFmpeg's mov demuxer), not "title".
    title = None if before_8_1(tool_paths["ffmpeg"]) else "Magyar"
    assert b"nameMagyar" in (tmp_path / "out.m4v").read_bytes()  # every build writes it
    assert streams[4]["tags"].get("name") == title
    out = await probe(prober, tmp_path / "out.m4v")
    assert out.subtitles[0].title == title  # the probe reads "name" as the title
    assert [a.language for a in out.audio] == ["deu", "eng", "eng"]
    assert flags(out.audio[2]) >= {"comment"}
    # +faststart: the moov box comes before mdat.
    head = (tmp_path / "out.m4v").read_bytes()[:4096]
    assert head.find(b"moov") != -1
    assert head.find(b"moov") < max(head.find(b"mdat"), 4096)


@pytest.mark.parametrize(
    ("encoder", "extra"),
    [("libx264", {"preset": "ultrafast"}), ("libx265", {"preset": "ultrafast"}),
     ("libsvtav1", {"preset": "11"})],
)  # fmt: skip
async def test_two_pass_and_its_log_files(
    fixture_media: Media,
    prober: Prober,
    tool_paths: dict[str, str],
    tmp_path: Path,
    encoder: str,
    extra: dict[str, str],
) -> None:
    src = await source_of(prober, fixture_media("multitrack"))
    rc = AverageBitrate(kbps=300, two_pass=True, turbo_first_pass=encoder == "libx264")
    job = draft(src, output=tmp_path / "2pass.mkv", subtitles=False,
                video={"encoder": encoder, "rate_control": rc, **extra})  # fmt: skip
    plan = plan_for(job, src)
    assert [s.kind for s in plan.steps] == ["pass1", "pass2", "finalize"]
    result = run_plan(plan, tool_paths)
    # Every file the passes wrote is in temp_files (and nothing else is left in the folder).
    assert result.leftovers, "the passes wrote statistics files"
    assert folder_names(tmp_path) == ["2pass.mkv"]
    out = await probe(prober, tmp_path / "2pass.mkv")
    assert len(out.video) == 1
    assert len(out.audio) == 3


async def test_two_pass_loudnorm_reaches_the_target(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "loud.mkv", video=FAST_X264, subtitles=False)
    job.audio = job.audio[:2]
    job.audio[0].loudness = "ebu_r128"
    job.audio[0].mixdown = "dpl2"
    job.audio[1].loudness = "streaming"
    job.audio[1].gain = -3
    plan = plan_for(job, src)
    assert [s.kind for s in plan.steps] == ["analyse", "analyse", "encode", "finalize"]
    result = run_plan(plan, tool_paths)
    assert {"a0.input_i", "a0.target_offset", "a1.input_lra"} <= set(result.measured)
    out = await probe(prober, tmp_path / "loud.mkv")
    assert [(a.channel_layout, a.sample_rate) for a in out.audio] == [
        ("stereo", 48000),
        ("stereo", 48000),
    ]
    for index, target in ((0, -23.0), (1, -16.0)):
        measured = measure_loudness(tool_paths["ffmpeg"], tmp_path / "loud.mkv", index)
        assert abs(measured - target) < 1.0, (index, measured)


def measure_loudness(tool: str, path: Path, index: int) -> float:
    proc = subprocess.run(
        [tool, "-hide_banner", "-nostdin", "-i", str(path), "-map", f"0:a:{index}",
         "-af", "loudnorm=print_format=json", "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    )  # fmt: skip
    return float(proc.stderr.split('"input_i" : "')[1].split('"')[0])


async def test_impossible_audio_values_are_snapped(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """The multi-track fixture (AC-3 5.1, two AAC stereo tracks, all 48 kHz). Unsnapped, FFmpeg
    refuses AC-3 at 96 kHz, Opus at 44.1 kHz and Opus stereo at 600 kb/s."""
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "snap.mkv", video=FAST_X264, subtitles=False)
    a0, a1, a2 = job.audio
    a0.encoder, a0.mixdown, a0.bitrate, a0.samplerate = "ac3", "7.1", 700, 96000
    a1.encoder, a1.mixdown = "ac3", "5.1"  # a stereo source: no upmix
    a2.encoder, a2.mixdown, a2.bitrate, a2.samplerate = "libopus", "dpl2", 600, 44100
    plan = plan_for(job, src)
    for written in ("-b:a:0 640k -ar:a:0 48000", "-b:a:1 224k", "-b:a:2 512k -ar:a:2 48000"):
        assert written in plan.display
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "snap.mkv")
    assert [(a.codec, a.channels, a.sample_rate) for a in out.audio] == [
        ("ac3", 6, 48000),  # 7.1 asked of a 5.1 source: stays 5.1
        ("ac3", 2, 48000),  # 5.1 asked of a stereo source: stays stereo
        ("opus", 2, 48000),  # Dolby Pro Logic II of a stereo source: stays stereo
    ]
    assert [a.bitrate.value for a in out.audio[:2]] == [640_000, 224_000]


#: Source layout → the layout libopus gets (``reframe.command.audio``).
OPUS_LAYOUTS = {
    "5.0(side)": ("5.0", 5),  # AC-3 3/2: side → back, a relabel
    "quad(side)": ("quad", 4),
    "5.1(side)": ("5.1", 6),
    "3.0(back)": ("stereo", 2),  # no accepted 3-channel layout of these channels: downmix
    "2.1": ("stereo", 2),
    "4.0": ("3.0", 3),
    "6.0": ("5.0", 5),
    "7.1(wide)": ("5.1", 6),
}


async def test_opus_gets_a_layout_it_accepts(
    prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """libopus refuses every layout but mono, stereo, 3.0, quad, 5.0, 5.1, 6.1 and 7.1, and
    FFmpeg does not convert for it (exit 234: "Invalid channel layout 5.0(side) for specified
    mapping family -1"). AAC takes 6.0 and 7.1(wide) as they are: no lossy remix."""
    layouts = list(OPUS_LAYOUTS)
    source = make_layouts_source(tool_paths["ffmpeg"], tmp_path / "layouts.mkv", layouts)
    src = await probe(prober, source)
    assert [a.channel_layout for a in src.audio] == layouts
    job = draft(src, output=tmp_path / "opus.mkv", video=FAST_X264, audio_encoder="libopus")
    for name in ("6.0", "7.1(wide)"):
        stream = src.audio[layouts.index(name)]
        job.audio.append(AudioOutputTrack(source_stream=stream.index, encoder="aac"))
    plan = plan_for(job, src)
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "opus.mkv")
    opus = [(a.codec, a.channel_layout, a.channels) for a in out.audio[: len(layouts)]]
    assert opus == [("opus", layout, n) for layout, n in OPUS_LAYOUTS.values()]
    assert [(a.codec, a.channels) for a in out.audio[len(layouts) :]] == [("aac", 6), ("aac", 8)]
    assert "-filter:a:8" not in plan.display
    assert "-filter:a:9" not in plan.display


def test_layout_tables_match_ffmpeg(tool_paths: dict[str, str], tmp_path: Path) -> None:
    """``LAYOUT_CHANNELS`` is ``ffmpeg -layouts`` up to eight channels, and libopus takes
    exactly the layouts of ``ENCODER_LAYOUTS`` among them."""
    ffmpeg = tool_paths["ffmpeg"]
    listed = subprocess.run(
        [ffmpeg, "-hide_banner", "-layouts"], capture_output=True, text=True, check=True
    ).stdout.split("Standard channel layouts:")[1]
    named = {
        parts[0]: tuple(parts[1].split("+"))
        for parts in (line.split() for line in listed.splitlines())
        if len(parts) == 2 and parts[0] != "NAME" and len(parts[1].split("+")) <= 8
    }  # fmt: skip
    expected = dict(LAYOUT_CHANNELS)
    if series_of(ffmpeg) < (8, 0):
        # "5.1.2" is the one with back speakers, there is no side one and no binaural.
        expected["5.1.2"] = expected.pop("5.1.2(back)")
        del expected["binaural"]
    assert named == expected
    takes: list[str] = []
    for name, channels in named.items():
        n = len(channels)
        tones = [
            arg
            for i in range(n)
            for arg in ("-f", "lavfi", "-i", f"sine=frequency={300 + 50 * i}:d=0.1")
        ]
        graph = "".join(f"[{i}:a]" for i in range(n)) + f"join=inputs={n}:channel_layout={name}"
        if n == 1:
            graph = "[0:a]aformat=channel_layouts=mono"
        proc = subprocess.run(
            [ffmpeg, "-v", "error", "-y", *tones, "-filter_complex", graph + "[a]", "-map", "[a]",
             "-c:a", "libopus", str(tmp_path / "t.mka")],
            capture_output=True, text=True, check=False,
        )  # fmt: skip
        if proc.returncode == 0:
            takes.append(name)
        else:
            assert "for specified mapping family -1" in proc.stderr, (name, proc.stderr)
    assert takes == list(ENCODER_LAYOUTS["libopus"])


async def test_71_source_gets_the_layout_the_encoder_can_make(
    prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """AC-3 and E-AC-3 make 5.1 of 7.1, MP3 stereo; AAC keeps 7.1. The 44.1 kHz source rate
    is kept where the encoder has it and becomes 48 kHz for Opus. The bit rates are those of
    the 5.1 table: 700 → 640 kb/s, and E-AC-3's 5.1 default (FFmpeg's own is 448 kb/s)."""
    src = await probe(prober, make_71_source(tool_paths["ffmpeg"], tmp_path / "s71.mkv"))
    seven = src.audio[0]
    assert (seven.channels, seven.channel_layout, seven.sample_rate) == (8, "7.1", 44100)
    job = draft(src, output=tmp_path / "out71.mkv", video=FAST_X264, subtitles=False)
    job.audio = [
        AudioOutputTrack(source_stream=seven.index, encoder="ac3", mixdown="7.1", bitrate=700),
        AudioOutputTrack(source_stream=seven.index, encoder="eac3", mixdown="7.1"),
        AudioOutputTrack(source_stream=seven.index, encoder="libmp3lame"),
        AudioOutputTrack(source_stream=seven.index, encoder="aac"),
        AudioOutputTrack(source_stream=seven.index, encoder="libopus"),
    ]
    plan = plan_for(job, src)
    for written in (
        "-filter:a:0 aresample=out_chlayout=5.1 -filter:a:1 aresample=out_chlayout=5.1 "
        "-filter:a:2 aresample=out_chlayout=stereo -c:v:0",
        "-b:a:0 640k -ar:a:0 44100",
        "-b:a:1 1536k -ar:a:1 44100",
        "-ar:a:4 48000",
    ):
        assert written in plan.display
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "out71.mkv")
    assert [(a.codec, a.channels, a.sample_rate) for a in out.audio] == [
        ("ac3", 6, 44100),
        ("eac3", 6, 44100),
        ("mp3", 2, 44100),
        ("aac", 8, 44100),
        ("opus", 8, 48000),
    ]
    # E-AC-3 at 44.1 kHz reads back as 1 535 231 b/s (whole frames of 44.1 kHz audio).
    rates = [a.bitrate.value for a in out.audio[:2]]
    assert rates == [pytest.approx(640_000, rel=0.001), pytest.approx(1_536_000, rel=0.001)]


async def test_time_range_cuts_the_copied_chapters(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("chapters"))
    job = draft(src, output=tmp_path / "range.mkv", video=FAST_X264)
    job.range = TimeRange(start=1.2, end=3.2)
    plan = plan_for(job, src)
    assert plan.expected_duration == pytest.approx(2.0)
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "range.mkv")
    assert out.container.duration == pytest.approx(2.0, abs=0.05)
    cut = 1.32 if before_8_1(tool_paths["ffmpeg"]) else 1.3
    assert [(c.title, round(c.start, 2), round(c.end, 2)) for c in out.chapters] == [
        ("Part One", 0.0, cut),
        ("Part Two", cut, 2.0),
    ]


async def test_chapter_range_with_renamed_chapters(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("chapters"))
    job = draft(src, output=tmp_path / "chapters.mkv", video=FAST_X264)
    job.range = ChapterRange(start=2, end=3)
    job.chapters = ChapterSettings(names=["Intro", "Erste; Teil = 1", "Zweiter #2", "End"])
    plan = plan_for(job, src)
    assert len(plan.files) == 1
    run_plan(plan, tool_paths)
    assert not plan.files[0].path.exists()
    out = await probe(prober, tmp_path / "chapters.mkv")
    assert out.container.duration == pytest.approx(3.0, abs=0.05)
    assert [(c.title, round(c.start, 2), round(c.end, 2)) for c in out.chapters] == [
        ("Erste; Teil = 1", 0.0, 1.5),
        ("Zweiter #2", 1.5, 3.0),
    ]


async def test_chapter_range_end_after_the_last_chapter_is_clamped(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """Chapters 3 to 9 of the 4-chapter fixture: the range ends with the last chapter, so the
    output is chapters 3 and 4."""
    src = await source_of(prober, fixture_media("chapters"))
    assert len(src.chapters) == 4
    job = draft(src, output=tmp_path / "clamped.mkv", video=FAST_X264)
    job.range = ChapterRange(start=3, end=9)
    plan = plan_for(job, src)
    assert plan.expected_duration == pytest.approx(2.5)
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "clamped.mkv")
    assert out.container.duration == pytest.approx(2.5, abs=0.05)
    assert [(c.title, round(c.start, 2), round(c.end, 2)) for c in out.chapters] == [
        ("Part Two", 0.0, 1.5),
        ("Credits", 1.5, 2.5),
    ]


async def test_generated_chapters_and_tags(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "gen.mkv", video=FAST_X264, subtitles=False)
    job.chapters = ChapterSettings(generate_every=1 / 60)  # every second
    job.tags = TagSettings(title="{file_name} ({resolution})", director="Somebody", plot="A plot")
    job.output.passthru_metadata = False
    run_plan(plan_for(job, src), tool_paths)
    out = await probe(prober, tmp_path / "gen.mkv")
    assert [c.title for c in out.chapters] == ["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4"]
    tags = {k.lower(): v for k, v in out.container.tags.items()}
    assert out.container.title == "multitrack (320x180)"
    assert tags["album_artist"] == "Somebody"
    assert tags["synopsis"] == "A plot"


def frame_hashes(tool: str, path: Path) -> list[str]:
    proc = subprocess.run(
        [tool, "-v", "error", "-i", str(path), "-map", "0:v:0", "-f", "framemd5", "-"],
        capture_output=True, text=True, check=True,
    )  # fmt: skip
    return [line.rsplit(",", 1)[-1].strip() for line in proc.stdout.splitlines() if line[:1] != "#"]


def burned_vs_plain(
    src: MediaSource, job: JobSettings, tool_paths: dict[str, str], tmp_path: Path
) -> tuple[list[str], list[str]]:
    burned = job.model_copy(deep=True)
    plain = job.model_copy(deep=True)
    plain.subtitles = [s for s in plain.subtitles if s.action != "burn"]
    plain.output.path = tmp_path / "plain.mkv"
    run_plan(plan_for(burned, src), tool_paths)
    run_plan(plan_for(plain, src), tool_paths)
    assert burned.output.path is not None
    return (
        frame_hashes(tool_paths["ffmpeg"], burned.output.path),
        frame_hashes(tool_paths["ffmpeg"], tmp_path / "plain.mkv"),
    )


async def test_burn_in_text_subtitles_with_a_range(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """ASS from the source (its Reframe Box font is an attachment). With a range from 1.0 s,
    output frame N must equal frame N + 25 of the same burn-in without a range (lossless
    x264): the subtitles keep the source's timing although ``-ss`` starts the frames at 0."""
    src = await source_of(prober, fixture_media("text-subs"))
    video = {**FAST_X264, "rate_control": {"mode": "quality", "value": 0}}
    job = draft(src, output=tmp_path / "full.mkv", video=video, subtitles=False)
    job.dimensions = DimensionSettings(size=SameAsSource())
    ass = next(s for s in src.subtitles if s.codec == "ass")
    job.subtitles = [SubtitleOutputTrack(source=ass.index, action="burn")]
    burned, plain = burned_vs_plain(src, job, tool_paths, tmp_path)
    assert sum(b != p for b, p in zip(burned, plain, strict=True)) > 50, "subtitles are burned in"
    ranged = job.model_copy(deep=True)
    ranged.range = TimeRange(start=1.0, end=3.5)
    ranged.output.path = tmp_path / "ranged.mkv"
    run_plan(plan_for(ranged, src), tool_paths)
    part = frame_hashes(tool_paths["ffmpeg"], tmp_path / "ranged.mkv")
    # 2.5 s at 25 fps: the frame at 2.48 s starts inside the range. Before 8.1 it is cut.
    assert len(part) == (62 if before_8_1(tool_paths["ffmpeg"]) else 63)
    assert part == burned[25 : 25 + len(part)]


async def test_burn_in_bitmap_subtitles(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("vobsub"))
    job = draft(src, output=tmp_path / "vob.mkv", video=FAST_X264, subtitles=False)
    job.dimensions = DimensionSettings(
        size=FitWithin(width=360, height=240),
        crop=CropSettings(mode="manual", rect=CropRect(top=0, bottom=40, left=0, right=0)),
    )
    job.subtitles = [SubtitleOutputTrack(source=src.subtitles[0].index, action="burn")]
    burned, plain = burned_vs_plain(src, job, tool_paths, tmp_path)
    assert any(b != p for b, p in zip(burned, plain, strict=True))
    out = await probe(prober, tmp_path / "vob.mkv")
    assert not out.subtitles


def mux_video_and_subtitle(ffmpeg: str, video: Path, subtitle: Path, path: Path) -> Path:
    """The video of one file and the first subtitle track of another, 2 s."""
    subprocess.run(
        [ffmpeg, "-v", "error", "-i", str(video), "-i", str(subtitle), "-map", "0:v",
         "-map", "1:s:0", "-c", "copy", "-t", "2", str(path)],
        check=True, capture_output=True,
    )  # fmt: skip
    return path


def first_luma(ffmpeg: str, path: Path, width: int, height: int) -> list[int]:
    """The 10-bit luma samples of the first frame."""
    raw = subprocess.run(
        [ffmpeg, "-v", "error", "-i", str(path), "-map", "0:v:0", "-frames:v", "1",
         "-f", "rawvideo", "-pix_fmt", "yuv420p10le", "-"],
        capture_output=True, check=True,
    ).stdout  # fmt: skip
    return list(memoryview(raw[: width * height * 2]).cast("H"))


async def test_bitmap_burn_in_keeps_10_bits(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """``overlay`` works in 8-bit YUV unless told otherwise: a 10-bit encode with burned
    bitmap subtitles had no luma sample with its two low bits set. Lossless x265, so that the
    encoder adds no low bits of its own."""
    combined = mux_video_and_subtitle(
        tool_paths["ffmpeg"], fixture_media("hdr10"), fixture_media("vobsub"),
        tmp_path / "hdr10-vobsub.mkv",
    )  # fmt: skip
    src = await probe(prober, combined)
    lossless = {**FAST_X265, "bit_depth": 10, "custom_params": "lossless=1"}
    job = draft(src, output=tmp_path / "burned.mkv", video=lossless, subtitles=False)
    job.dimensions = DimensionSettings(size=SameAsSource())
    job.subtitles = [SubtitleOutputTrack(source=src.subtitles[0].index, action="burn")]
    plain = job.model_copy(deep=True)
    plain.subtitles = []
    plain.output.path = tmp_path / "plain.mkv"
    for one in (job, plain):
        run_plan(plan_for(one, src), tool_paths)
    assert ":format=yuv420p10" in plan_for(job, src).display
    video = src.video[0]
    plain_y, burned_y = (
        first_luma(tool_paths["ffmpeg"], tmp_path / name, video.width, video.height)
        for name in ("plain.mkv", "burned.mkv")
    )
    samples = video.width * video.height
    assert sum(1 for v in plain_y if v & 3) > samples // 4  # a real 10-bit picture
    # Outside the subtitles the picture is untouched.
    same = sum(1 for a, b in zip(plain_y, burned_y, strict=True) if a == b)
    assert same > samples * 0.95, same
    out = await probe(prober, tmp_path / "burned.mkv")
    assert out.video[0].bit_depth == 10


async def test_hdr10_metadata_passes_through_x265(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("hdr10"))
    job = draft(src, output=tmp_path / "hdr.mkv", video={**FAST_X265, "bit_depth": 10})
    plan = plan_for(job, src)
    assert "master-display=G(13250,34500)" in plan.display
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "hdr.mkv")
    v, s = out.video[0], src.video[0]
    assert v.hdr is not None
    assert s.hdr is not None
    assert v.hdr.formats == [HdrFormat.HDR10]
    assert v.hdr.mastering_display == s.hdr.mastering_display
    assert v.hdr.content_light == s.hdr.content_light
    colour = (v.color.primaries, v.color.transfer, v.color.matrix)
    assert colour == ("bt2020", "smpte2084", "bt2020nc")


def libplacebo_runs(tool: str) -> bool:
    proc = subprocess.run(
        [tool, "-v", "error", "-f", "lavfi", "-i", "color=size=64x64", "-frames:v", "1",
         "-vf", "libplacebo", "-f", "null", "-"],
        capture_output=True, check=False,
    )  # fmt: skip
    return proc.returncode == 0


@pytest.mark.parametrize("libplacebo", [False, True])
async def test_hdr_to_sdr_tone_mapping(
    fixture_media: Media,
    prober: Prober,
    tool_paths: dict[str, str],
    tmp_path: Path,
    libplacebo: bool,
) -> None:
    """``libplacebo`` is chosen only when the capability snapshot says it runs (it needs a
    Vulkan driver: the libplacebo case is skipped where the real run test fails)."""
    if libplacebo and not libplacebo_runs(tool_paths["ffmpeg"]):
        pytest.skip("libplacebo does not run here (no Vulkan driver)")
    src = await source_of(prober, fixture_media("hdr10"))
    job = draft(src, output=tmp_path / "sdr.mkv", video=FAST_X264)
    job.filters = FilterSettings({"tonemap": FilterConfig()})
    plan = plan_for(job, src, caps={"libplacebo": libplacebo})
    assert ("libplacebo=" in plan.display) is libplacebo
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "sdr.mkv")
    v = out.video[0]
    assert v.hdr is None, "no HDR metadata in the SDR output"
    assert (v.color.primaries, v.color.transfer, v.color.matrix) == ("bt709", "bt709", "bt709")
    assert v.pix_fmt == "yuv420p"


async def test_remux_mkv_to_mp4(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "remux.mp4", container="mp4", audio="passthru")
    job.video.passthrough = True
    assert job_type(job, src)[0] == "remux"
    plan = plan_for(job, src)
    assert plan.job_type == "remux"
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "remux.mp4")
    assert [v.codec for v in out.video] == ["h264"]
    assert [a.codec for a in out.audio] == ["ac3", "aac", "aac"]
    assert [s.codec for s in out.subtitles] == ["mov_text"] * 3
    assert [a.language for a in out.audio] == ["jpn", "eng", "eng"]


async def test_external_subtitles_with_offset_and_charset(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    fixture = fixture_media("text-subs")
    src = await source_of(prober, fixture)
    srt = fixture.with_name("text-subs.en.srt")
    latin2 = tmp_path / "hungarian.srt"
    latin2.write_bytes(srt.read_text(encoding="utf-8").encode("iso-8859-2"))
    job = draft(src, output=tmp_path / "ext.mkv", video=FAST_X264, subtitles=False)
    job.subtitles = [
        SubtitleOutputTrack(
            source=ExternalSubtitle(path=latin2, offset_ms=500, charset="ISO-8859-2"),
            metadata=TrackMetadata(language="hu", name="Külső", default=True),
        )
    ]
    run_plan(plan_for(job, src), tool_paths)
    out = await probe(prober, tmp_path / "ext.mkv")
    assert [(s.language, s.title, s.codec) for s in out.subtitles] == [("hun", "Külső", "subrip")]
    text = subtitle_text(tool_paths["ffmpeg"], tmp_path / "ext.mkv")
    ms = "021" if before_8_1(tool_paths["ffmpeg"]) else "000"
    ms_end = "321" if before_8_1(tool_paths["ffmpeg"]) else "300"
    assert f"00:00:01,{ms} --> 00:00:02,{ms_end}" in text  # 0.5 s + 0.5 s offset
    assert "Árvíztűrő tükörfúrógép" in text  # decoded from ISO-8859-2, written as UTF-8


def timeline(ffprobe: str, path: Path) -> tuple[list[tuple[str, float]], list[tuple[float, float]]]:
    """``(codec type, start time)`` of every audio and video stream, and the chapters."""
    data = ffprobe_json(ffprobe, path, "-show_streams", "-show_chapters")
    starts = [
        (s["codec_type"], round(float(s.get("start_time", 0)), 2))
        for s in data["streams"]
        if s["codec_type"] in ("video", "audio")
    ]
    chapters = [(round(float(c["start_time"]), 2), round(float(c["end_time"]), 2))
                for c in data.get("chapters", [])]  # fmt: skip
    return starts, chapters


def srt_cues(text: str) -> list[tuple[str, str]]:
    """``(timing line, text)`` of each non-empty cue of SRT text."""
    cues = []
    for block in text.replace("\r\n", "\n").strip().split("\n\n"):
        lines = block.split("\n")
        if len(lines) >= 3 and lines[2].strip():
            cues.append((lines[1], " ".join(lines[2:])))
    return cues


@pytest.mark.parametrize("container", ["mkv", "mp4"])
async def test_external_subtitle_with_a_range_starts_at_zero(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path,
    container: Container,
) -> None:  # fmt: skip
    """chapters.mkv and an external SRT, range 1.2 to 3.7 s. The SRT's first event (0.5 to 1.8 s)
    is on screen at the range start: it is dropped, and the streams start at 0."""
    src = await source_of(prober, fixture_media("chapters"))
    output = tmp_path / f"range.{container}"
    job = draft(src, output=output, container=container, video=FAST_X264, subtitles=False)
    job.range = TimeRange(start=1.2, end=3.7)
    srt = ExternalSubtitle(path=fixture_media("text-subs-srt"), language="en")
    job.subtitles = [SubtitleOutputTrack(source=srt, metadata=TrackMetadata(language="en"))]
    run_plan(plan_for(job, src), tool_paths)
    old = before_8_1(tool_paths["ffmpeg"])
    starts, chapters = timeline(tool_paths["ffprobe"], output)
    assert [kind for kind, _ in starts] == ["video", "audio"]
    assert near_zero([t for _, t in starts], old)
    cut = 1.32 if old else 1.3
    assert chapters == [(0.0, cut), (cut, 2.5)]
    cues = srt_cues(subtitle_text(tool_paths["ffmpeg"], output))
    expected = "00:00:00,800 --> 00:00:02,400"  # 2.0 to 3.6 s, -1.2 s
    if old and container == "mkv":
        expected = "00:00:00,821 --> 00:00:02,421"
    assert [c[0] for c in cues] == [expected]


@pytest.mark.parametrize("container", ["mkv", "mp4"])
async def test_external_subtitle_with_a_negative_offset_starts_at_zero(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path,
    container: Container,
) -> None:  # fmt: skip
    """An offset of -0.7 s moves the first event (0.5 to 1.8 s) to -0.2 s: it is dropped, and
    the video and audio still start at 0."""
    src = await source_of(prober, fixture_media("chapters"))
    output = tmp_path / f"offset.{container}"
    job = draft(src, output=output, container=container, video=FAST_X264, subtitles=False)
    srt = ExternalSubtitle(path=fixture_media("text-subs-srt"), offset_ms=-700)
    job.subtitles = [SubtitleOutputTrack(source=srt)]
    run_plan(plan_for(job, src), tool_paths)
    old = before_8_1(tool_paths["ffmpeg"])
    starts, chapters = timeline(tool_paths["ffprobe"], output)
    assert [kind for kind, _ in starts] == ["video", "audio"]
    assert near_zero([t for _, t in starts], old)
    assert chapters[0] == pytest.approx((0.0, 1.0), abs=0.021 if old else 0.0)
    cues = srt_cues(subtitle_text(tool_paths["ffmpeg"], output))
    expected = "00:00:01,300 --> 00:00:02,900"
    if old and container == "mkv":
        expected = "00:00:01,321 --> 00:00:02,921"
    assert [c[0] for c in cues] == [expected]


async def test_remux_with_a_negative_subtitle_offset_starts_at_zero(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """With the video copied, an output ``-ss`` would drop video packets; the copied external
    track drops its events before 0 by itself (``-copypriorss``)."""
    src = await source_of(prober, fixture_media("chapters"))
    output = tmp_path / "remux.mkv"
    job = draft(src, output=output, audio="passthru", subtitles=False)
    job.video.passthrough = True
    srt = ExternalSubtitle(path=fixture_media("text-subs-srt"), offset_ms=-700)
    job.subtitles = [SubtitleOutputTrack(source=srt)]
    plan = plan_for(job, src)
    assert plan.job_type == "remux"
    run_plan(plan, tool_paths)
    old = before_8_1(tool_paths["ffmpeg"])
    starts, chapters = timeline(tool_paths["ffprobe"], output)
    assert [kind for kind, _ in starts] == ["video", "audio"]
    assert near_zero([t for _, t in starts], old)
    assert chapters[0] == pytest.approx((0.0, 1.0), abs=0.021 if old else 0.0)
    cues = srt_cues(subtitle_text(tool_paths["ffmpeg"], output))
    assert [c[0] for c in cues] == ["00:00:01,300 --> 00:00:02,900"]


@pytest.mark.needs_mkvtoolnix
async def test_bcp47_language_is_written_by_the_header_writer(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    mkvmerge = mkvtoolnix_tool("mkvmerge")
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "ietf.mkv", video=FAST_X264, subtitles=False)
    job.audio[1].metadata = TrackMetadata(language="pt-BR")
    plan = plan_for(job, src)
    assert [s.kind for s in plan.steps] == ["encode", "header_edit", "finalize"]
    run_plan(plan, tool_paths)
    assert mkvmerge_languages(mkvmerge, tmp_path / "ietf.mkv")[2] == ("por", "pt-BR")
    out = await probe(prober, tmp_path / "ietf.mkv")
    assert out.audio[1].language == "por"


async def test_every_filter_on_an_untagged_interlaced_source(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """All filters in one chain; Colorspace (zscale) needs ``setparams`` on this untagged
    source (``zscale`` fails with "no path between colorspaces" otherwise)."""
    src = await source_of(prober, fixture_media("interlaced"))
    assert src.video[0].color.primaries is None
    job = draft(src, output=tmp_path / "filters.mkv", video=FAST_X264)
    job.filters = FilterSettings(
        {
            "detelecine": FilterConfig(),
            "interlace_detection": FilterConfig(),
            "deinterlace": FilterConfig(),
            "denoise": FilterConfig(tune="animation"),
            "deblock": FilterConfig(),
            "custom": FilterConfig(custom="eq=gamma=1.1"),
            "colorspace": FilterConfig(preset="bt709"),
            "sharpen": FilterConfig(implementation="cas"),
            "chroma_smooth": FilterConfig(tune="wide"),
            "grayscale": FilterConfig(),
        }
    )
    plan = plan_for(job, src)
    assert "setparams=" in plan.display
    run_plan(plan, tool_paths)
    v = (await probe(prober, tmp_path / "filters.mkv")).video[0]
    assert (v.color.primaries, v.color.transfer, v.color.matrix) == ("bt709", "bt709", "bt709")
    assert v.field_order.value == "progressive"


async def test_frame_rate_modes(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """The VFR fixture: 1 s each at 24, 30 and 60 fps (average 38)."""
    src = await source_of(prober, fixture_media("vfr"))
    constant = draft(src, output=tmp_path / "cfr.mkv", video={**FAST_X264,
                     "framerate_mode": "constant"})  # fmt: skip
    thirty = {"num": 30, "den": 1}
    peak = draft(src, output=tmp_path / "peak.mp4", container="mp4",
                 video={**FAST_X264, "framerate_mode": "peak", "framerate": thirty})  # fmt: skip
    for job in (constant, peak):
        run_plan(plan_for(job, src), tool_paths)
    cfr = ffprobe_json(tool_paths["ffprobe"], tmp_path / "cfr.mkv", "-show_streams")
    assert cfr["streams"][0]["r_frame_rate"] == "38/1"
    capped = ffprobe_json(tool_paths["ffprobe"], tmp_path / "peak.mp4", "-show_streams")
    assert capped["streams"][0]["avg_frame_rate"] == "30/1"


def stream_starts(ffprobe: str, path: Path) -> list[float]:
    streams = ffprobe_json(ffprobe, path, "-show_entries", "stream=start_time")["streams"]
    return [round(float(s["start_time"]), 3) for s in streams]


def flash_and_beeps(ffmpeg: str, path: Path, audio_tracks: int) -> list[float]:
    """The time of the first white frame, then of the first beep of each audio track, in the
    file's own timestamps."""
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-nostdin", "-copyts", "-i", str(path), "-map", "0:v",
         "-vf", "signalstats,metadata=print:key=lavfi.signalstats.YAVG", "-f", "null", "-"],
        capture_output=True, text=True, check=True, timeout=60,
    )  # fmt: skip
    times: list[float] = []
    pts = None
    for line in proc.stderr.splitlines():
        if "pts_time:" in line:
            pts = float(line.rsplit("pts_time:", 1)[1].split()[0])
        elif "YAVG=" in line and float(line.rsplit("=", 1)[1]) > 200 and pts is not None:
            times.append(pts)
            break
    for index in range(audio_tracks):
        proc = subprocess.run(
            [ffmpeg, "-hide_banner", "-nostdin", "-copyts", "-i", str(path), "-map",
             f"0:a:{index}", "-af", "silencedetect=n=-40dB:d=0.05", "-f", "null", "-"],
            capture_output=True, text=True, check=True, timeout=60,
        )  # fmt: skip
        ends = [ln for ln in proc.stderr.splitlines() if "silence_end:" in ln]
        times.append(float(ends[0].split("silence_end:")[1].split()[0]))
    return [round(t, 2) for t in times]


@pytest.mark.parametrize(("container", "start"), [("mkv", 0.0), ("mp4", 0.0), ("mkv", 0.3)])
async def test_align_av_start_starts_every_stream_at_zero_in_sync(
    container: Container,
    start: float,
    fixture_media: Media,
    prober: Prober,
    tool_paths: dict[str, str],
    tmp_path: Path,
) -> None:
    """Video from 0.6 s, AAC from 0, AC-3 from 1.0 s; a white frame and both beeps at 2.0 s.
    Aligned, every stream starts at 0 and the marks are where they are without the option,
    where the video and the late track start later. (After ``-ss 0.3`` FFmpeg puts the video
    on its frame grid, 20 ms later, with or without the option.)"""
    ffmpeg, ffprobe = tool_paths["ffmpeg"], tool_paths["ffprobe"]
    version = parse_ffmpeg_version(media.ffmpeg_version(ffmpeg))
    if start and version is not None and version.series in ((8, 1), (9, 0)):
        pytest.skip("FFmpeg 8.1 and 9.0 deadlock now and then on this range (decision 0131)")
    src = await source_of(prober, fixture_media("av-offset"))
    plain = draft(src, output=tmp_path / f"plain.{container}", container=container,
                  video=FAST_X264)  # fmt: skip
    if start:
        plain.range = TimeRange(start=start, end=4.0)
    run_plan(plan_for(plain, src), tool_paths)
    starts = stream_starts(ffprobe, tmp_path / f"plain.{container}")
    old = before_8_1(ffmpeg)
    late = media.AV_OFFSET_LATE_AUDIO_START - start
    video_start = media.AV_OFFSET_VIDEO_START - start
    if old and not start:
        video_start += 0.04
    assert starts[0] == pytest.approx(video_start, abs=0.021)
    # Where an encoded audio track starts after -ss moves within one frame between FFmpeg
    # versions; the marks below check the sync.
    assert starts[2] == pytest.approx(late, abs=0.03)
    marks = flash_and_beeps(ffmpeg, tmp_path / f"plain.{container}", 2)
    mark = round(media.AV_OFFSET_MARK - start, 2)
    if old:
        assert marks == sync_marks(old, mark)
    else:
        assert marks == ([mark, mark, mark] if not start else [mark + 0.02, mark, mark])

    aligned = plain.model_copy(deep=True)
    aligned.output.path = tmp_path / f"aligned.{container}"
    aligned.output.align_av_start = True
    run_plan(plan_for(aligned, src), tool_paths)
    assert near_zero(stream_starts(ffprobe, tmp_path / f"aligned.{container}"), old)
    # Before 8.1 the picture of the plain encode is a frame late, and aligning puts it back.
    assert flash_and_beeps(ffmpeg, tmp_path / f"aligned.{container}", 2) == (
        sync_marks(old, mark) if old else marks
    )


async def test_align_av_start_leaves_a_copied_track_as_it_is(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """A copied track cannot be filtered: the AC-3 track passed through keeps its start."""
    src = await source_of(prober, fixture_media("av-offset"))
    out = tmp_path / "copy.mkv"
    job = draft(src, output=out, video=FAST_X264)
    job.audio[1].action = "passthru"
    job.output.align_av_start = True
    run_plan(plan_for(job, src), tool_paths)
    old = before_8_1(tool_paths["ffmpeg"])
    starts = stream_starts(tool_paths["ffprobe"], out)
    assert starts == pytest.approx([0.0, 0.0, 1.0], abs=0.022 if old else 0.0)
    marks = flash_and_beeps(tool_paths["ffmpeg"], out, 2)
    assert marks == sync_marks(old, media.AV_OFFSET_MARK)


def add_subtitle(ffmpeg: str, source: Path, subtitle: Path, path: Path) -> Path:
    """Every stream of ``source`` and the first subtitle track of ``subtitle``."""
    subprocess.run(
        [ffmpeg, "-v", "error", "-i", str(source), "-i", str(subtitle), "-map", "0",
         "-map", "1:s:0", "-c", "copy", str(path)],
        check=True, capture_output=True,
    )  # fmt: skip
    return path


async def test_align_av_start_with_a_bitmap_burn_in_and_loudnorm(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """The video filter goes into the overlay graph; the audio one runs before ``loudnorm`` in
    both of its passes."""
    ffmpeg = tool_paths["ffmpeg"]
    combined = add_subtitle(
        ffmpeg, fixture_media("av-offset"), fixture_media("pgs"), tmp_path / "combined.mkv"
    )
    src = await source_of(prober, combined)
    out = tmp_path / "burned.mkv"
    job = draft(src, output=out, video=FAST_X264, subtitles=False)
    job.subtitles = [SubtitleOutputTrack(source=src.subtitles[0].index, action="burn")]
    job.audio[0].loudness = "ebu_r128"
    job.output.align_av_start = True
    plan = plan_for(job, src)
    assert [s.kind for s in plan.steps][:2] == ["analyse", "encode"]
    run_plan(plan, tool_paths)
    old = before_8_1(ffmpeg)
    assert near_zero(stream_starts(tool_paths["ffprobe"], out), old)
    assert flash_and_beeps(ffmpeg, out, 2) == sync_marks(old, media.AV_OFFSET_MARK)


def make_telecined_source(ffmpeg: str, path: Path) -> Path:
    """2 s of 24000/1001 film (48 frames) telecined 2:3 to 30000/1001 (60 frames)."""
    subprocess.run(
        [ffmpeg, "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24000/1001:d=2",
         "-vf", "telecine=pattern=23", "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0",
         str(path)],
        check=True, capture_output=True,
    )  # fmt: skip
    return path


@pytest.mark.parametrize("container", ["mkv", "mp4"])
async def test_detelecine_with_a_constant_same_as_source_rate_keeps_the_film_rate(
    prober: Prober, tool_paths: dict[str, str], tmp_path: Path, container: Container
) -> None:
    """``decimate`` drops one frame in five (30000/1001 → 24000/1001); a constant "same as
    source" rate of 30000/1001 made FFmpeg duplicate them back."""
    src = await probe(prober, make_telecined_source(tool_paths["ffmpeg"], tmp_path / "tc.mkv"))
    assert (src.video[0].frame_count or 60, str(src.video[0].avg_frame_rate)) == (60, "30000/1001")
    output = tmp_path / f"film.{container}"
    job = draft(src, output=output, container=container,
                video={**FAST_X264, "framerate_mode": "constant"})  # fmt: skip
    job.filters = FilterSettings({"detelecine": FilterConfig()})
    plan = plan_for(job, src)
    assert "-r:v:0 24000/1001 -fps_mode:v:0 cfr" in plan.display
    run_plan(plan, tool_paths)
    data = ffprobe_json(tool_paths["ffprobe"], output, "-count_frames", "-show_streams")
    video = data["streams"][0]
    assert int(video["nb_read_frames"]) == 48
    num, den = (int(x) for x in video["r_frame_rate"].split("/"))
    assert num / den == pytest.approx(24000 / 1001, rel=0.001)  # MKV: 1 ms time base


async def test_bob_with_a_constant_same_as_source_rate_keeps_every_field(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """The interlaced fixture: 60 frames (120 fields) at 30000/1001. Bob makes 120 frames;
    the constant "same as source" rate must be 60000/1001, not the source's 30000/1001 (which
    dropped every second frame)."""
    src = await source_of(prober, fixture_media("interlaced"))
    job = draft(src, output=tmp_path / "bob.mp4", container="mp4",
                video={**FAST_X264, "framerate_mode": "constant"})  # fmt: skip
    job.filters = FilterSettings({"deinterlace": FilterConfig(preset="bob")})
    plan = plan_for(job, src)
    assert "-r:v:0 60000/1001 -fps_mode:v:0 cfr" in plan.display
    run_plan(plan, tool_paths)
    data = ffprobe_json(tool_paths["ffprobe"], tmp_path / "bob.mp4", "-count_frames",
                        "-show_streams")  # fmt: skip
    video = data["streams"][0]
    assert video["avg_frame_rate"] == "60000/1001"  # MP4: exact time base (MKV has 1 ms)
    assert int(video["nb_read_frames"]) == 2 * 60


async def test_truehd_passthru_into_mp4(
    prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    """TrueHD in MP4 needs ``-strict -2`` (the muxer refuses it otherwise)."""
    source_file = make_truehd_source(tool_paths["ffmpeg"], tmp_path / "truehd.mkv")
    src = await probe(prober, source_file)
    job = draft(src, output=tmp_path / "out.mp4", container="mp4", audio="passthru")
    job.video.passthrough = True
    run_plan(plan_for(job, src), tool_paths)
    out = await probe(prober, tmp_path / "out.mp4")
    assert [a.codec for a in out.audio] == ["truehd"]


async def test_webm_vp9_opus_webvtt(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "out.webm", container="webm", audio_encoder="libopus",
                video={"encoder": "libvpx-vp9", "preset": "veryfast"})  # fmt: skip
    run_plan(plan_for(job, src), tool_paths)
    out = await probe(prober, tmp_path / "out.webm")
    assert [v.codec for v in out.video] == ["vp9"]
    assert [(a.codec, a.channels) for a in out.audio] == [("opus", 6), ("opus", 2), ("opus", 2)]
    assert [s.codec for s in out.subtitles] == ["webvtt"] * 3
    assert [flags(a) for a in out.audio] == [{"default"}, set(), set()]  # WebM: no comment flag


@pytest.mark.parametrize(
    ("encoder", "settings"),
    [
        ("libx264", {"preset": "veryfast", "tune": "animation", "fast_decode": True,
                     "advanced": {"psy-rd": 0.8, "deblock-alpha": -1, "bframes": 5,
                                  "aq-mode": "2", "aq-strength": 1.2},
                     "custom_params": "nr=100"}),
        ("libx265", {"preset": "ultrafast", "tune": "grain",
                     "advanced": {"deblock-tc": -2, "sao": False, "rd": 4, "psy-rdoq": 2.0},
                     "custom_params": "limit-tu=4"}),
        ("libsvtav1", {"preset": "11", "tune": "0", "level": "4.1", "fast_decode": True,
                       "advanced": {"film-grain": 8, "film-grain-denoise": False,
                                    "enable-qm": True, "qm-min": 2}}),
    ],
)  # fmt: skip
async def test_encoder_options_are_accepted(
    fixture_media: Media,
    prober: Prober,
    tool_paths: dict[str, str],
    tmp_path: Path,
    encoder: str,
    settings: dict[str, Any],
) -> None:
    """The libraries do not fail on a bad parameter; they log it (testdata/README.md
    "Encoder definitions"). So the log must be clean."""
    src = await source_of(prober, fixture_media("multitrack"))
    job = draft(src, output=tmp_path / "opts.mkv", subtitles=False,
                video={"encoder": encoder, **settings})  # fmt: skip
    job.audio = []
    result = run_plan(plan_for(job, src), tool_paths)
    log = "\n".join(result.stderr)
    for bad in ("Error parsing option", "Unknown option", "Invalid value", "bad value"):
        assert bad not in log
    assert len((await probe(prober, tmp_path / "opts.mkv")).video) == 1


async def test_hdr10_metadata_passes_through_svtav1(
    fixture_media: Media, prober: Prober, tool_paths: dict[str, str], tmp_path: Path
) -> None:
    src = await source_of(prober, fixture_media("hdr10"))
    job = draft(src, output=tmp_path / "av1.mkv",
                video={"encoder": "libsvtav1", "preset": "11", "bit_depth": 10})  # fmt: skip
    plan = plan_for(job, src)
    assert "mastering-display=G(0.265,0.69)" in plan.display
    result = run_plan(plan, tool_paths)
    assert "Error parsing option" not in "\n".join(result.stderr)
    v = (await probe(prober, tmp_path / "av1.mkv")).video[0]
    assert v.hdr is not None
    assert v.hdr.formats == [HdrFormat.HDR10]
    assert src.video[0].hdr is not None
    assert v.hdr.content_light == src.video[0].hdr.content_light


def hardware_works(tool: str, encoder: str, bit_depth: int) -> bool:
    """The encoder's own test encode runs on this machine."""
    enc = load_definitions().video_encoders[encoder]
    pix_fmt = enc.pix_fmts[str(bit_depth)]  # type: ignore[index]
    setup = enc.hardware_setup
    values = {"{vaapi_device}": "/dev/dri/renderD128", "{sw_pix_fmt}": pix_fmt}

    def fill(text: str) -> str:
        for key, value in values.items():
            text = text.replace(key, value)
        return text

    init = [fill(a) for a in setup.init_args] if setup else []
    if setup is not None and setup.filter_tail:
        frames = ["-vf", ",".join(fill(f) for f in setup.filter_tail)]
    else:
        frames = ["-pix_fmt", pix_fmt]
    proc = subprocess.run(
        [tool, "-v", "error", *init, "-f", "lavfi", "-i", "color=size=320x180", "-frames:v", "3",
         *frames, "-c:v", encoder, "-f", "null", "-"],
        capture_output=True, check=False,
    )  # fmt: skip
    return proc.returncode == 0


@pytest.mark.needs_gpu
@pytest.mark.parametrize(
    ("encoder", "fixture", "bit_depth"),
    [("h264_vaapi", "multitrack", 8), ("hevc_vaapi", "hdr10", 10), ("av1_vaapi", "anamorphic", 8),
     ("hevc_amf", "hdr10", 10), ("h264_amf", "multitrack", 8),
     ("hevc_qsv", "hdr10", 10), ("h264_qsv", "multitrack", 8),
     ("hevc_nvenc", "hdr10", 10), ("h264_nvenc", "multitrack", 8), ("av1_nvenc", "hdr10", 10)],
)  # fmt: skip
async def test_hardware_encode(
    fixture_media: Media,
    prober: Prober,
    tool_paths: dict[str, str],
    tmp_path: Path,
    encoder: str,
    fixture: str,
    bit_depth: int,
) -> None:
    if not hardware_works(tool_paths["ffmpeg"], encoder, bit_depth):
        pytest.skip(f"{encoder} ({bit_depth}-bit) does not work on this machine")
    enc = load_definitions().video_encoders[encoder]
    src = await source_of(prober, fixture_media(fixture))
    job = draft(src, output=tmp_path / "hw.mkv", video={"encoder": encoder, "bit_depth": bit_depth})
    plan = plan_for(job, src)
    if enc.hardware_setup is not None and enc.hardware_setup.init_args:
        assert "-init_hw_device" in plan.steps[0].argv
    run_plan(plan, tool_paths)
    out = await probe(prober, tmp_path / "hw.mkv")
    assert [v.codec for v in out.video] == [enc.codec]
    assert out.video[0].bit_depth == bit_depth
    assert len(out.audio) == len(src.audio)
    if fixture == "hdr10":
        hdr = out.video[0].hdr
        assert hdr is not None
        assert hdr.formats == [HdrFormat.HDR10]
