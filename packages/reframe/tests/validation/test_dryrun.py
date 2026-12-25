"""The dry run without FFmpeg: the reduced job and command, and the reading of FFmpeg's log."""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

import pytest

from reframe.definitions import load_definitions
from reframe.jsonpatch import apply_patch
from reframe.models import (
    AverageBitrate,
    CapabilitySnapshot,
    ChapterSettings,
    JobSettings,
    Severity,
    SourceRef,
    ToolInfo,
    ToolSet,
    ToolStatus,
    VideoSettings,
)
from reframe.validation.dryrun import (
    DRY_RUN_CODES,
    dry_run,
    dry_run_argv,
    dry_run_job,
    failure_detail,
    parse_dry_run,
)
from reframe.validation.video import video_option_rule_issues

from . import scenario as sc

pytestmark = pytest.mark.anyio


def _job(**video: object) -> JobSettings:
    return JobSettings(
        source=SourceRef(path=Path("/media/in.mkv")),
        video=VideoSettings.model_validate({"encoder": "libx265", **video}),
    )


def _codes(issues: list) -> list[tuple[str, str, Severity]]:  # type: ignore[type-arg]
    return [(i.code, i.path, i.severity) for i in issues]


def test_the_dry_run_job_is_video_only() -> None:
    job = _job(rate_control=AverageBitrate(kbps=3000, two_pass=True))
    job.chapters = ChapterSettings(names=["A"], generate_every=5)
    job.output.web_optimized = True
    probe = dry_run_job(job)
    assert probe.audio == []
    assert probe.subtitles == []
    assert not probe.chapters.enabled
    assert probe.chapters.names is None
    assert not probe.output.web_optimized
    assert isinstance(probe.video.rate_control, AverageBitrate)
    assert not probe.video.rate_control.two_pass
    assert probe.output.path == Path("dry-run.mkv")
    # The job itself is unchanged.
    assert isinstance(job.video.rate_control, AverageBitrate)
    assert job.video.rate_control.two_pass
    assert job.output.path is None


@pytest.mark.parametrize(
    ("stderr", "name"),
    [
        ("[libx264 @ 0x55aa] Error parsing option 'bogus = 1'.", "bogus"),
        ("[libx265 @ 0x55aa] Unknown option: bogus.", "bogus"),
        ("[libx265 @ 0x55aa] Invalid value for bogus: foo.", "bogus"),
        ("[libsvtav1 @ 0x55aa] Error parsing option bogus: 1.", "bogus"),
        ("Unrecognized option 'bogus:v:0'.\nError splitting the argument list", "bogus"),
        ("[libvpx-vp9 @ 0x55aa] Error setting option bogus to value abc.", "bogus"),
    ],
)
def test_a_refused_custom_parameter(stderr: str, name: str) -> None:
    job = _job(custom_params="ref=3:bogus=1:me=1")
    issues = parse_dry_run(job, stderr, 0)
    assert _codes(issues) == [
        ("encoder.custom_param_rejected", "video.custom_params", Severity.ERROR)
    ]
    assert f"'{name}" in issues[0].message
    patched = apply_patch(job.model_dump(mode="json"), issues[0].fixes[0].patch)
    assert patched["video"]["custom_params"] == "ref=3:me=1"


def test_a_refused_advanced_option_by_its_cli_name() -> None:
    job = _job(encoder="hevc_nvenc", advanced={"b_ref_mode": "each"})
    stderr = "[hevc_nvenc @ 0x1] Error setting option b_ref_mode to value each."
    issues = parse_dry_run(job, stderr, 234)
    assert _codes(issues) == [
        ("encoder.option_rejected", "video.advanced.b_ref_mode", Severity.ERROR)
    ]
    patched = apply_patch(job.model_dump(mode="json"), issues[0].fixes[0].patch)
    assert patched["video"]["advanced"] == {}


def test_an_unknown_name_points_at_the_custom_parameters() -> None:
    issues = parse_dry_run(_job(custom_params="a=1"), "Unknown option: zzz.", 0)
    assert _codes(issues) == [("encoder.dry_run_failed", "video.custom_params", Severity.ERROR)]


def test_an_encoder_warning_that_names_a_parameter() -> None:
    stderr = (
        "x265 [warning]: limit-tu disabled, requires tu-inter-depth > 1\n"
        "x265 [warning]: Source height < 720p; disabling lookahead-slices\n"
    )
    issues = parse_dry_run(_job(custom_params="limit-tu=4"), stderr, 0)
    assert _codes(issues) == [("encoder.dry_run_warning", "video.custom_params", Severity.WARNING)]
    assert "limit-tu disabled" in issues[0].message
    # A warning about something the job did not set is not an issue.
    assert parse_dry_run(_job(custom_params="ref=3"), stderr, 0) == []


X264_VBV = (
    "[info] Stream mapping:\n"
    "[info]   Stream #0:0 -> #0:0 (h264 (native) -> h264 (libx264))\n"
    "[libx264 @ 0x55ac74c24880] [warning] VBV maxrate specified, but no bufsize, ignored\n"
    "[libx264 @ 0x55ac74c24880] [info] using SAR=1/1\n"
    "[libx264 @ 0x55ac74c24880] [info] using cpu capabilities: MMX2 SSE2Fast SSSE3 SSE4.2 AVX\n"
    "[libx264 @ 0x55ac74c24880] [info] profile High 10, level 1.2, 4:2:0, 10-bit\n"
)


def test_an_x264_warning_is_told_by_its_level_tag() -> None:
    job = _job(encoder="libx264", custom_params="ref=3:vbv-maxrate=1000")
    issues = parse_dry_run(job, X264_VBV, 0)
    assert _codes(issues) == [("encoder.dry_run_warning", "video.custom_params", Severity.WARNING)]
    assert issues[0].message.endswith("VBV maxrate specified, but no bufsize, ignored")
    assert [f.label for f in issues[0].fixes] == [
        "Remove vbv-maxrate=1000 from the custom parameters"
    ]
    # An info line that names a parameter ("level 1.2") is not a warning.
    assert parse_dry_run(_job(encoder="libx264", custom_params="level=1.2"), X264_VBV, 0) == []


def test_only_the_encoders_own_warnings_count() -> None:
    stderr = (
        "[swscaler @ 0x5] [warning] deprecated pixel format used, make sure you did set range "
        "correctly\n"
        "[vost#0:0/libx265 @ 0x6] [enc:libx265 @ 0x7] [warning] range is odd\n"
    )
    assert parse_dry_run(_job(custom_params="range=full"), stderr, 0) == []


def test_a_hardware_encoders_warning_that_names_a_parameter() -> None:
    stderr = "[av1_vaapi @ 0x55899a836640] [warning] Invalid tile groups number 3, correct to 1.\n"
    issues = parse_dry_run(_job(encoder="av1_vaapi", custom_params="tile_groups=3"), stderr, 0)
    assert _codes(issues) == [("encoder.dry_run_warning", "video.custom_params", Severity.WARNING)]
    assert issues[0].message.endswith("Invalid tile groups number 3, correct to 1.")


#: A filter that fails before the encoder opens, as FFmpeg logs it with ``-loglevel +level``.
SCALE_FAILED = (
    "[info] Input #0, matroska,webm, from '/media/in.mkv':\n"
    "[info]   Duration: 00:00:04.02, start: 0.000000, bitrate: 753 kb/s\n"
    "[info]   Stream #0:0: Video: h264 (Constrained Baseline), yuv420p(tv, progressive), 320x180\n"
    "[Parsed_scale_0 @ 0x558ba7a97940] [Eval @ 0x7fff4aea37c0] [error] Undefined constant or "
    "missing '(' in 'abc'\n"
    "[Parsed_scale_0 @ 0x558ba7a97940] [error] Cannot parse expression for width: 'abc'\n"
    "[AVFilterGraph @ 0x558ba7a91140] [error] Error initializing filters\n"
    "[error] Error opening output file -.\n"
    "[fatal] Error opening output files: Invalid argument\n"
)


def test_level_tags_do_not_change_what_a_failure_says() -> None:
    issues = parse_dry_run(_job(), SCALE_FAILED, 234)
    assert _codes(issues) == [("encoder.dry_run_failed", "video.encoder", Severity.ERROR)]
    assert issues[0].message == (
        "The test encode of one frame failed: Undefined constant or missing '(' in 'abc'"
    )
    untagged = SCALE_FAILED.replace("[info] ", "").replace("[error] ", "").replace("[fatal] ", "")
    assert parse_dry_run(_job(), untagged, 234) == issues


VP9_NO_BITRATE = (
    "[libvpx-vp9 @ 0x557fedcf0980] [info] v1.17.0\n"
    "[libvpx-vp9 @ 0x557fedcf0980] [error] Rate control parameters set without a bitrate\n"
    "[vost#0:0/libvpx-vp9 @ 0x557fedcd3040] [enc:libvpx-vp9 @ 0x557fedcd3500] [error] Error while "
    "opening encoder - maybe incorrect parameters such as bit_rate, rate, width or height.\n"
    "[out#0/null @ 0x557fedc69200] [error] Nothing was written into output file, because at "
    "least one of its streams received no packets.\n"
    "[info] Conversion failed!\n"
)


def test_the_failure_detail_is_the_encoders_error_line() -> None:
    """libvpx's message has none of the failure words; its first line is its version."""
    assert failure_detail(VP9_NO_BITRATE, "libvpx-vp9") == (
        "Rate control parameters set without a bitrate"
    )


def test_a_warning_that_validation_already_gives_is_left_out() -> None:
    defs = load_definitions()
    stderr = (
        "x265 [warning]: --rd-refine disabled, requires RD level > 4 and adaptive quant\n"
        "x265 [warning]: VBV maxrate specified, but no bufsize, ignored\n"
    )
    job = _job(advanced={"vbv-maxrate": 1000}, custom_params="rd-refine=1")
    known = video_option_rule_issues(job.video, CapabilitySnapshot(), defs)
    assert [(i.code, i.path) for i in known] == [
        ("encoder.option_inactive", "video.advanced.vbv-maxrate")
    ]
    assert [i.path for i in parse_dry_run(job, stderr, 0)] == [
        "video.custom_params",
        "video.advanced.vbv-maxrate",
    ]
    assert [i.path for i in parse_dry_run(job, stderr, 0, known=known)] == ["video.custom_params"]
    # The warning names pmode; validation's issue is on limit-refs, and one of its fixes turns
    # pmode off.
    stderr = (
        "x265 [warning]: Limit reference options 2 and 3 are not supported with pmode. Disabling "
        "limit reference\n"
    )
    job = _job(advanced={"limit-refs": "2", "pmode": True})
    known = video_option_rule_issues(job.video, CapabilitySnapshot(), defs)
    assert [(i.code, i.path) for i in known] == [
        ("encoder.option_ignored", "video.advanced.limit-refs")
    ]
    assert [i.path for i in parse_dry_run(job, stderr, 0)] == ["video.advanced.pmode"]
    assert parse_dry_run(job, stderr, 0, known=known) == []


def test_a_failed_start_with_the_encoders_own_message() -> None:
    stderr = (
        "x265 [error]: min CU size must be less than or equal to max CU size\n"
        "[libx265 @ 0x5] Cannot open libx265 encoder.\n"
        "[vost#0:0/libx265 @ 0x6] Error while opening encoder - maybe incorrect parameters\n"
        "Conversion failed!\n"
    )
    job = _job(custom_params="ctu=16:min-cu-size=32")
    issues = parse_dry_run(job, stderr, 183)
    # "min CU size" names the custom parameter min-cu-size: its fix removes it.
    assert _codes(issues) == [
        ("encoder.custom_param_rejected", "video.custom_params", Severity.ERROR)
    ]
    assert issues[0].message.endswith("min CU size must be less than or equal to max CU size")
    patched = apply_patch(job.model_dump(mode="json"), issues[0].fixes[0].patch)
    assert patched["video"]["custom_params"] == "ctu=16"
    # Nothing to name: the error points at the custom parameters, without a fix.
    other = parse_dry_run(_job(custom_params="ref=3"), stderr, 183)
    assert _codes(other) == [("encoder.dry_run_failed", "video.custom_params", Severity.ERROR)]
    assert other[0].fixes == []


def test_a_failed_start_that_names_an_option() -> None:
    stderr = "Svt[error]: Hierarchical Levels supported: [0-5]\n"
    job = _job(encoder="libsvtav1", advanced={"hierarchical-levels": "5"})
    issues = parse_dry_run(job, stderr, 234)
    assert _codes(issues) == [
        ("encoder.option_rejected", "video.advanced.hierarchical-levels", Severity.ERROR)
    ]


def test_exit_code_zero_without_output_is_a_failure() -> None:
    """av1_amf with a bad ``-align`` (RX 7600) writes nothing and still exits with 0."""
    stderr = (
        "[av1_amf @ 0x1] Resolution incorrect for alignment mode\n"
        "[vost#0:0/av1_amf @ 0x2] [enc:av1_amf @ 0x3] Could not open encoder before EOF\n"
        "[out#0/null @ 0x4] Nothing was written into output file\n"
    )
    issues = parse_dry_run(_job(encoder="av1_amf"), stderr, 0)
    assert _codes(issues) == [("encoder.dry_run_failed", "video.encoder", Severity.ERROR)]
    assert "Resolution incorrect for alignment mode" in issues[0].message


#: hevc_amf on the RX 7600 with ``-preanalysis 1`` at 320x180 (exit 190).
AMF_PREANALYSIS_TOO_SMALL = (
    "[hevc_amf @ 0x55] [warning] VBAQ is not supported by cqp Rate Control Method, "
    "automatically disabled\n"
    "0126-10-20 16:27:28 577F26C0 [AMFEncoderCorePAImpl] Warning: PA has already been created!\n"
    "0126-10-20 16:27:38 FC93B6C0 [AMFPreAnalysisImpl]   Error: ../../../../../runtime/src/"
    "components/EncodeSDK/AMFPreAnalysisImpl.cpp(1376):Assertion failed:Init() - height (180) "
    "not in [200, 4352]\n"
    "0126-10-20 16:27:38 FC93B6C0 [AMFEncoderCorePAImpl]   Error: ../../../../../runtime/src/"
    "components/EncoderCore/EncoderCorePAImpl.cpp(669):AMF_ERROR 4 : AMF_INVALID_ARG: "
    "m_spPreAnalysis->Init failed\n"
    "[hevc_amf @ 0x55] [error] encoder->Init() failed with error 4\n"
    "[vost#0:0/hevc_amf @ 0x56] [enc:hevc_amf @ 0x57] [error] Error while opening encoder - "
    "maybe incorrect parameters such as bit_rate, rate, width or height.\n"
    "[info] Conversion failed!\n"
)


def test_an_amf_start_failure_names_the_runtimes_error_not_a_warning() -> None:
    assert failure_detail(AMF_PREANALYSIS_TOO_SMALL, "hevc_amf") == (
        "AMFPreAnalysisImpl: Assertion failed:Init() - height (180) not in [200, 4352]"
    )
    job = _job(encoder="hevc_amf", custom_params="preanalysis=1")
    issues = parse_dry_run(job, AMF_PREANALYSIS_TOO_SMALL, 190)
    assert _codes(issues) == [("encoder.dry_run_failed", "video.custom_params", Severity.ERROR)]
    assert "height (180) not in [200, 4352]" in issues[0].message
    assert "VBAQ" not in issues[0].message
    # Without the runtime's line, the encoder's error line, not its warning.
    ffmpeg_only = "\n".join(
        line for line in AMF_PREANALYSIS_TOO_SMALL.splitlines() if "[AMF" not in line
    )
    assert failure_detail(ffmpeg_only, "hevc_amf") == "encoder->Init() failed with error 4"


def test_libvpx_failure_detail_has_the_additional_information() -> None:
    stderr = (
        "[libvpx-vp9 @ 0x1] v1.17.0\n"
        "[libvpx-vp9 @ 0x1] Failed to initialize encoder: Invalid parameter\n"
        "[libvpx-vp9 @ 0x1]   Additional information: g_lag_in_frames out of range\n"
    )
    assert failure_detail(stderr, "libvpx-vp9") == (
        "Failed to initialize encoder: Invalid parameter (g_lag_in_frames out of range)"
    )
    assert failure_detail("", "libx264") is None
    assert failure_detail("something odd\n", "libx264") == "something odd"


def test_a_clean_run_has_no_issues() -> None:
    assert parse_dry_run(_job(custom_params="ref=3"), "frame=1 fps=0.0\n", 0) == []
    issues = parse_dry_run(_job(), "", 1)
    assert _codes(issues) == [("encoder.dry_run_failed", "video.encoder", Severity.ERROR)]
    assert issues[0].message.endswith("exit code 1")
    assert {code for code, _, _ in _codes(issues)} <= set(DRY_RUN_CODES)


def _tools(status: ToolStatus, path: Path | None = None) -> ToolSet:
    def info(name: str) -> ToolInfo:
        return ToolInfo.model_validate({"name": name, "status": status, "path": path})

    return ToolSet(
        ffmpeg=info("ffmpeg"),
        ffprobe=info("ffprobe"),
    )


async def test_without_ffmpeg_the_dry_run_is_skipped() -> None:
    issues = await dry_run(
        _job(), sc.make_source(), CapabilitySnapshot(), _tools(ToolStatus.MISSING)
    )
    assert _codes(issues) == [("encoder.dry_run_skipped", "video.encoder", Severity.WARNING)]


async def test_passthrough_has_nothing_to_test() -> None:
    job = _job(passthrough=True)
    found = sc.make_tools()
    assert await dry_run(job, sc.make_source(), CapabilitySnapshot(), found) == []


async def test_a_job_that_cannot_be_planned() -> None:
    found = sc.make_tools()
    issues = await dry_run(_job(encoder="nope"), sc.make_source(), CapabilitySnapshot(), found)
    assert _codes(issues) == [("encoder.dry_run_failed", "video.encoder", Severity.ERROR)]


def test_the_command_ends_with_one_frame_to_null() -> None:
    found = sc.make_tools()
    job = _job(custom_params="ref=3")
    job.output.path = Path("/out/x.mkv")
    argv = dry_run_argv(job, sc.make_source(), CapabilitySnapshot(), found)
    assert argv[:2] == ["-loglevel", "+level+info"]
    assert argv.count("-loglevel") == 1
    assert argv[-5:] == ["-frames:v", "1", "-f", "null", "-"]
    assert "/out/x.part.mkv" not in argv
    assert argv[argv.index("-x265-params:v:0") + 1] == "ref=3"
    assert "-map_chapters" in argv
    assert argv[argv.index("-map_chapters") + 1] == "-1"


@pytest.mark.skipif(sys.platform == "win32", reason="a shell script")
async def test_the_test_encode_runs_with_the_environment_of_the_build(tmp_path: Path) -> None:
    program = tmp_path / "ffmpeg"
    program.write_text(f'#!/bin/sh\necho "$LD_LIBRARY_PATH" > {tmp_path}/seen\n', encoding="utf-8")
    program.chmod(0o755)
    tools = sc.make_tools()
    env = {"LD_LIBRARY_PATH": "/build/lib"}
    ffmpeg = tools.ffmpeg.model_copy(update={"path": program, "env": env})
    tools = tools.model_copy(update={"ffmpeg": ffmpeg})
    await dry_run(_job(), sc.make_source(), sc.make_caps(), tools)
    assert (tmp_path / "seen").read_text(encoding="utf-8") == "/build/lib\n"


@pytest.mark.skipif(sys.platform == "win32", reason="a shell script")
async def test_the_folder_above_the_test_encode_is_private(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Some builds load libraries from ``../lib``: next to the shared temporary folder's own
    files that would be a place where every user can write."""
    shared = tmp_path / "shared"
    shared.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(shared))
    program = tmp_path / "ffmpeg"
    program.write_text(f"#!/bin/sh\n(pwd; ls -ld ..) > {tmp_path}/seen\n", encoding="utf-8")
    program.chmod(0o755)
    tools = sc.make_tools()
    ffmpeg = tools.ffmpeg.model_copy(update={"path": program})
    tools = tools.model_copy(update={"ffmpeg": ffmpeg})
    await dry_run(_job(), sc.make_source(), sc.make_caps(), tools)
    cwd, parent = (tmp_path / "seen").read_text(encoding="utf-8").splitlines()
    assert Path(cwd).parent.parent == shared
    assert parent.startswith("drwx------")
    assert list(shared.iterdir()) == []
