"""scripts/nvenc-report.py: what its findings and its RESULT line say. The checks themselves need
an NVIDIA GPU."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from reframe.definitions import load_definitions
from reframe.models import CapabilitySnapshot, EncoderState, EncoderStatus
from reframe.presets.builtin import builtin_presets
from reframe.tools import RunResult
from reframe_testing.scripts import load_script

script = load_script("nvenc-report.py")

RTX_4060 = "NVIDIA GeForce RTX 4060"


def _snapshot(**changes: dict[str, Any]) -> CapabilitySnapshot:
    """Every NVENC encoder available as on a GeForce 40 series GPU; ``changes`` by encoder id."""
    encoders = {}
    for name in script.ENCODERS:
        fields = {"state": EncoderState.AVAILABLE, "supports_10bit": name != "h264_nvenc"}
        encoders[name] = EncoderStatus(id=name, **{**fields, **changes.get(name, {})})
    return CapabilitySnapshot(encoders=encoders)


def _too_old() -> CapabilitySnapshot:
    refused = {
        "state": EncoderState.UNAVAILABLE,
        "reason": "NVIDIA driver too old: NVENC needs driver 610.00 or newer",
        "build_mismatch": True,
    }
    return _snapshot(**dict.fromkeys(script.ENCODERS, refused))


def _levels(snapshot: CapabilitySnapshot, name: str, driver: str) -> list[str]:
    return [f.level for f in script.judge_detection("default", snapshot, script.Gpu(name, driver))]


def test_the_encoders_and_presets_exist() -> None:
    assert set(script.ENCODERS) == {
        e.id for e in load_definitions().video_encoders.values() if e.family == "nvenc"
    }
    assert {preset for preset, _source, _hdr in script.PRESETS} <= {p.id for p in builtin_presets()}


def test_a_driver_below_the_minimum_of_the_build_is_a_gap() -> None:
    assert _levels(_too_old(), RTX_4060, "595.45.04") == ["GAP"]


def test_a_refused_driver_that_is_new_enough_is_a_failure() -> None:
    assert _levels(_too_old(), RTX_4060, "610.10") == ["FAIL"]


def test_a_working_gpu_passes() -> None:
    assert _levels(_snapshot(), RTX_4060, "610.10") == ["PASS", "PASS", "PASS"]


@pytest.mark.parametrize(
    ("name", "level"), [(RTX_4060, "FAIL"), ("NVIDIA GeForce GTX 1660", "INFO")]
)
def test_missing_av1_fails_only_on_a_gpu_that_has_it(name: str, level: str) -> None:
    missing = {"state": EncoderState.UNAVAILABLE, "reason": "No NVIDIA GPU that can encode AV1"}
    assert _levels(_snapshot(av1_nvenc=missing), name, "610.10") == ["PASS", "PASS", level]


def test_h265_without_10_bit_is_a_failure() -> None:
    snapshot = _snapshot(hevc_nvenc={"supports_10bit": False})
    assert _levels(snapshot, RTX_4060, "610.10") == ["PASS", "FAIL", "PASS"]


def test_failed_and_skipped_tests_of_a_usable_encoder_are_reported() -> None:
    junit = """<testsuites><testsuite>
      <testcase name="test_a[hevc_nvenc]"/>
      <testcase name="test_a[h264_nvenc]"><failure message="Invalid Level">x</failure></testcase>
      <testcase name="test_b[hevc_nvenc]"><skipped message="does not work"/></testcase>
      <testcase name="test_b[av1_nvenc]"><skipped message="does not work"/></testcase>
      <testcase name="test_nvenc_without_the_nvidia_driver"><skipped message="loaded"/></testcase>
    </testsuite></testsuites>"""
    found = script.judge_tests("default", junit, ["h264_nvenc", "hevc_nvenc"])
    assert [f.level for f in found] == ["FAIL", "GAP", "INFO", "INFO", "PASS"]


@pytest.mark.parametrize(
    ("sizes", "level"),
    [
        ({10.0: 141, 20.0: 32, 27.0: 11}, "PASS"),
        ({10.0: 129, 20.0: 129, 27.0: 110}, "FAIL"),
    ],
)
def test_a_quality_value_without_effect_is_a_failure(sizes: dict[float, int], level: str) -> None:
    assert script.judge_quality("quality", sizes).level == level


@pytest.mark.parametrize(
    ("returncode", "stderr", "answer"),
    [
        (0, b"", "yes"),
        (0, b"Codec AVOption unidir_b (...) has not been used for any stream.", "not an option"),
        (187, b"[hevc_nvenc @ 0x1] Temporal AQ not supported", "no ([hevc_nvenc] Temporal AQ"),
    ],
)
def test_an_option_that_ffmpeg_ignores_is_not_a_feature(
    returncode: int, stderr: bytes, answer: str
) -> None:
    result = RunResult(returncode, b"", stderr, 0.1)
    assert script.feature_answer(result, "hevc_nvenc").startswith(answer)


def test_the_av1_limits_are_the_choices_that_reframe_does_not_offer() -> None:
    av1 = load_definitions().video_encoders["av1_nvenc"]
    assert av1.tunes is not None
    assert av1.levels is not None
    offered = {choice.value for choice in av1.levels.choices}
    assert script.AV1_KNOWN_LEVEL in offered
    assert offered.isdisjoint(script.AV1_RESERVED_LEVELS)
    assert set(script.AV1_TUNES) == {choice.value for choice in av1.tunes.choices}
    assert av1.option("weighted_pred") is None


def test_answers_are_grouped() -> None:
    answers = {"2.0": "yes", "2.2": "no (Invalid Level)", "2.3": "no (Invalid Level)"}
    assert script.grouped(answers) == "yes: 2.0; no (Invalid Level): 2.2, 2.3"


@pytest.mark.parametrize(
    ("levels", "finished", "result"),
    [
        (["PASS", "INFO"], True, ("OK", 0)),
        (["PASS", "FAIL", "GAP"], True, ("PROBLEMS", 1)),
        (["PASS", "GAP"], True, ("INCOMPLETE", 2)),
        (["INFO"], True, ("INCOMPLETE", 2)),
        (["PASS"], False, ("INTERRUPTED", 3)),
    ],
)
def test_the_result(levels: list[str], finished: bool, result: tuple[str, int]) -> None:
    assert script.verdict([script.Finding(v, "", "") for v in levels], finished) == result


def test_the_log_does_not_name_the_home_folder(tmp_path: Path) -> None:
    report = script.Report(tmp_path / "nvenc.log")
    report.add("PASS", "here", f"{Path.home()}/film.mkv")
    report.close(finished=True)
    text = (tmp_path / "nvenc.log").read_text(encoding="utf-8")
    assert str(Path.home()) not in text
    assert text.rstrip().endswith("RESULT: OK (0 FAIL, 0 GAP, 1 PASS)")
