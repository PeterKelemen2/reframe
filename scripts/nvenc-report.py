"""Check NVENC on a computer with an NVIDIA GPU, unattended, and write one log file.

Every offered FFmpeg build is fetched and checked in turn: encoder detection, the GPU tests, the
built-in NVENC presets through the queue, constant quality, the options of newer GPUs and the
session limit. A failed check never stops the run. The log ends with a RESULT line; a log
without one is from a run that was killed. Linux only. The settings and the queue of an
installed Reframe are not touched.
"""

from __future__ import annotations

import argparse
import asyncio
import itertools
import json
import os
import platform
import re
import shlex
import signal
import sys
import tempfile
import time
import traceback
import xml.etree.ElementTree as ET
from collections.abc import Awaitable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Literal

from reframe.capabilities import run_hardware_test
from reframe.capabilities.reasons import NVENC_BUSY, informative_line
from reframe.command.video import nvenc_quality_rate_limit
from reframe.definitions import load_definitions
from reframe.models import CapabilitySnapshot, ConstantQuality, EncoderState, VideoSettings
from reframe.platform.sleep import create_sleep_inhibitor
from reframe.tools import CancelToken, RunResult, run
from reframe.tools.fetch import load_manifest

REPO_ROOT = Path(__file__).resolve().parent.parent
ENCODERS = ("h264_nvenc", "hevc_nvenc", "av1_nvenc")
OTHER_FAMILIES = ("amf", "qsv", "vaapi")
#: (preset, source fixture, HDR10 is expected in the output)
PRESETS = (("h265-nvenc-1080p", "multitrack", False), ("h265-nvenc-2160p-4k", "hdr10-4k", True))
GRAIN = "testsrc2=size=1920x1080:rate=25,noise=alls=8:allf=t,format=yuv420p"
GRAIN_FRAMES = 50
MIN_SSIM = 0.85
#: The lowest quality values: an encoder may give two of them the same file.
LOW_CQ = (1.0, 2.0, 3.0, 5.0)
MAX_SESSIONS = 20
UNUSED_OPTION = "has not been used for any stream"
#: The options that a GeForce 10 series GPU refuses (testdata/README.md, "NVENC on Linux").
FEATURES: dict[str, list[str]] = {
    "refs 2": ["-refs", "2"],
    "B-frames": ["-bf", "2"],
    "B-frames as references": ["-bf", "2", "-b_ref_mode", "middle"],
    "temporal AQ": ["-temporal-aq", "1"],
    "temporal filter": ["-bf", "4", "-tf_level", "4"],
    "look-ahead level 3": ["-rc-lookahead", "20", "-lookahead_level", "3"],
    "unidirectional B-frames": ["-bf", "2", "-unidir_b", "1"],
    "tune uhq": ["-tune", "uhq"],
}
#: Choices of NVENC AV1 that Reframe does not offer. AV1 reserves the levels without limits.
AV1_NOT_OFFERED = {
    "weighted prediction": ["-bf", "0", "-weighted_pred", "1"],
    "tune lossless": ["-tune", "lossless"],
}
AV1_RESERVED_LEVELS = ("2.2", "2.3", "3.2", "3.3", "4.2", "4.3", "7.0", "7.1", "7.2", "7.3")
#: A level that works, to show that a refusal of the others is about the level.
AV1_KNOWN_LEVEL = "2.0"
AV1_TUNES = ("hq", "uhq", "ll", "ull")
TEMPORAL_FILTER = ["-tf_level", "4"]

type Level = Literal["PASS", "FAIL", "GAP", "INFO"]


@dataclass(frozen=True)
class Finding:
    level: Level
    where: str
    text: str


class Report:
    """The log file. Each line is on disk at once, so a killed run keeps what it found."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.findings: list[Finding] = []
        self._file = path.open("w", encoding="utf-8")
        self._home = str(Path.home())

    def write(self, text: str) -> None:
        # The log leaves this computer: the home folder holds the user's name.
        self._file.write(text.replace(self._home, "~").rstrip() + "\n")
        self._file.flush()

    def section(self, title: str) -> None:
        self.write(f"\n===== {title} [{datetime.now():%H:%M:%S}]")
        print(f"[{datetime.now():%H:%M:%S}] {title} …", flush=True)

    def add(self, level: Level, where: str, text: str) -> None:
        finding = Finding(level, where, text)
        self.findings.append(finding)
        self.write(f"[{level}] {where}: {text}")
        if level in ("FAIL", "GAP"):
            print(f"  {level}: {where}: {text}", flush=True)

    def extend(self, findings: Sequence[Finding]) -> None:
        for f in findings:
            self.add(f.level, f.where, f.text)

    def close(self, finished: bool) -> int:
        name, code = verdict(self.findings, finished)
        self.write("\n===== Summary")
        for level in ("FAIL", "GAP", "INFO", "PASS"):
            for f in self.findings:
                if f.level == level:
                    self.write(f"[{level}] {f.where}: {f.text}")
        counts = ", ".join(
            f"{sum(f.level == level for f in self.findings)} {level}"
            for level in ("FAIL", "GAP", "PASS")
        )
        self.write(f"\nRESULT: {name} ({counts})")
        self._file.close()
        print(f"\nRESULT: {name} ({counts})\nLog: {self.path}")
        return code


def verdict(findings: Sequence[Finding], finished: bool) -> tuple[str, int]:
    levels = {f.level for f in findings}
    if not finished:
        return "INTERRUPTED", 3
    if "FAIL" in levels:
        return "PROBLEMS", 1
    if "GAP" in levels or "PASS" not in levels:
        return "INCOMPLETE", 2
    return "OK", 0


@dataclass(frozen=True)
class Gpu:
    name: str = ""
    driver: str = ""


@dataclass
class Build:
    name: str
    bin_dir: Path
    work: Path
    usable: list[str] = field(default_factory=list)

    @property
    def ffmpeg(self) -> str:
        return str(self.bin_dir / "ffmpeg")

    @property
    def tools_env(self) -> dict[str, str]:
        return {"REFRAME_FFMPEG": self.ffmpeg, "REFRAME_FFPROBE": str(self.bin_dir / "ffprobe")}

    @property
    def app_env(self) -> dict[str, str]:
        folders = {f"REFRAME_{k.upper()}_DIR": str(self.work / k) for k in ("config", "data")}
        return {**self.tools_env, **folders, "REFRAME_CACHE_DIR": str(self.work / "cache")}


async def command(
    report: Report,
    argv: Sequence[str],
    *,
    seconds: float,
    env: Mapping[str, str] | None = None,
    quiet: bool = False,
) -> RunResult:
    """Run ``argv`` in the repository. ``quiet`` logs the output of a failed command only."""
    result = await run(argv, timeout=seconds, cwd=REPO_ROOT, extra_env=env)
    end = "timed out" if result.timed_out else result.error or f"exit {result.returncode}"
    report.write(f"$ {shlex.join(argv)}\n  → {end}, {result.duration:.1f} s")
    if not (quiet and result.ok):
        for text in (result.stdout_text, result.stderr_text):
            if text.strip():
                report.write(text)
    return result


def version(text: str) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", text))


def judge_detection(build: str, snapshot: CapabilitySnapshot, gpu: Gpu) -> list[Finding]:
    """What the detected encoders mean for this GPU and driver."""
    where = f"{build}/detection"
    statuses = [snapshot.status(e) for e in ENCODERS]
    mismatch = next((s for s in statuses if s.build_mismatch), None)
    if mismatch is not None:
        reason = mismatch.reason or ""
        needs = re.search(r"needs driver ([\d.]+)", reason)
        if needs and gpu.driver and version(gpu.driver) < version(needs[1]):
            text = f"NVENC of this build is not tested: driver {gpu.driver}, needs {needs[1]}"
            return [Finding("GAP", where, text)]
        return [Finding("FAIL", where, f"refused with driver {gpu.driver or '?'}: {reason}")]
    # GeForce 40 and 50 series GPUs have an AV1 encoder; other names are not judged.
    has_av1 = re.search(r"RTX [45]0\d0", gpu.name) is not None
    found: list[Finding] = []
    for status in statuses:
        if status.state is EncoderState.AVAILABLE:
            depth = "8-bit and 10-bit" if status.supports_10bit else "8-bit only"
            ok = status.supports_10bit or status.id == "h264_nvenc"
            why = f" ({status.reason_10bit})" if status.reason_10bit else ""
            found.append(Finding("PASS" if ok else "FAIL", where, f"{status.id}: {depth}{why}"))
        else:
            expected = status.id != "av1_nvenc" or has_av1
            text = f"{status.id}: {status.state}, {status.reason} [{status.detail}]"
            found.append(Finding("FAIL" if expected else "INFO", where, text))
    placebo = snapshot.filter_failures.get("libplacebo")
    if placebo:
        found.append(Finding("FAIL", where, f"libplacebo (HDR tone mapping): {placebo}"))
    return found


def judge_tests(build: str, junit: str, usable: Sequence[str]) -> list[Finding]:
    """The findings of a pytest JUnit report. A skipped test of a usable encoder is a gap."""
    where = f"{build}/tests"
    found: list[Finding] = []
    passed = 0
    for case in ET.fromstring(junit).iter("testcase"):
        name = case.get("name", "")
        failure = next((n for n in case if n.tag in ("failure", "error")), None)
        skipped = case.find("skipped")
        if failure is not None:
            message = (failure.get("message") or "").strip()[:600]
            found.append(Finding("FAIL", where, f"{name}: {message}"))
        elif skipped is not None:
            named = [e for e in ENCODERS if e in name]
            missed = any(e in usable for e in named) if named else "nvenc_level" in name
            level: Level = "GAP" if missed else "INFO"
            found.append(Finding(level, where, f"{name} skipped: {skipped.get('message')}"))
        else:
            passed += 1
    found.append(Finding("PASS" if passed else "FAIL", where, f"{passed} tests passed"))
    return found


def judge_quality(where: str, sizes: Mapping[float, int]) -> Finding:
    """``sizes`` in bytes by CQ value: a higher value must give a clearly smaller file."""
    text = ", ".join(f"CQ {cq:g}: {size / 1e6:.1f} MB" for cq, size in sorted(sizes.items()))
    ordered = [size for _cq, size in sorted(sizes.items())]
    if all(a > b * 1.1 for a, b in itertools.pairwise(ordered)):
        return Finding("PASS", where, text)
    return Finding("FAIL", where, f"the quality value has too little effect: {text}")


def text_of(path: str, lines: int | None = None) -> str:
    try:
        text = Path(path).read_text(encoding="utf-8")
    except OSError as error:
        return f"{path}: {error.strerror}"
    return "\n".join(text.splitlines()[:lines])


async def check_computer(report: Report) -> Gpu:
    report.write(f"system: {platform.platform()}, {os.cpu_count()} threads")
    report.write(text_of("/etc/os-release", lines=3))
    await command(report, ["git", "log", "-1", "--format=%H %cI %s"], seconds=30)
    await command(report, ["git", "status", "--short"], seconds=30)
    packages = await run(["pacman", "-Q"], timeout=30)
    wanted = re.compile(r"nvidia|vulkan|libva|ffmpeg|linux-cachyos")
    report.write("\n".join(p for p in packages.stdout_text.splitlines() if wanted.search(p)))
    report.write(text_of("/proc/driver/nvidia/version"))
    # No serial number and no UUID: the log leaves this computer.
    fields = "name,driver_version,vbios_version,memory.total,encoder.stats.sessionCount"
    query = ["nvidia-smi", f"--query-gpu={fields}", "--format=csv,noheader"]
    smi = await command(report, query, seconds=60)
    if not smi.ok or not smi.stdout_text.strip():
        text = "nvidia-smi does not work: no driver, or a driver update that needs a restart"
        report.add("FAIL", "computer", text)
        return Gpu()
    name, driver, *_rest = [part.strip() for part in smi.stdout_text.splitlines()[0].split(",")]
    report.add("INFO", "computer", f"{name}, driver {driver}")
    return Gpu(name, driver)


async def fetch(report: Report, name: str, work: Path) -> Build | None:
    argv = [sys.executable, "scripts/fetch-tools.py", "--build", name]
    result = await command(report, argv, seconds=1800)
    if not result.ok:
        report.add("FAIL", f"{name}/fetch", "the FFmpeg build could not be fetched")
        return None
    folder = work / name
    folder.mkdir()
    return Build(name, Path(result.stdout_text.strip().splitlines()[-1]), folder)


async def check_detection(report: Report, build: Build, gpu: Gpu) -> None:
    cli = [sys.executable, "-m", "reframe.cli", "encoders", "--json"]
    result = await command(report, cli, seconds=300, env=build.app_env, quiet=True)
    snapshot = CapabilitySnapshot.model_validate_json(result.stdout)
    for encoder in ENCODERS:
        status = snapshot.status(encoder)
        report.write(status.model_dump_json(exclude={"private_options", "pix_fmts"}))
        if status.state is EncoderState.AVAILABLE:
            build.usable.append(encoder)
    report.extend(judge_detection(build.name, snapshot, gpu))
    for encoder in ENCODERS:
        argv = [build.ffmpeg, "-hide_banner", "-nostdin", "-v", "verbose", "-f", "lavfi"]
        argv += ["-i", "color=size=640x360", "-frames:v", "3", "-c:v", encoder, "-f", "null", "-"]
        await command(report, argv, seconds=60)


async def check_tests(report: Report, build: Build) -> None:
    junit = build.work / "junit.xml"
    others = " and ".join(f"not {family}" for family in OTHER_FAMILIES)
    # One process: parallel tests would use up the GPU's encoding sessions. -vv: pytest cuts
    # the list of a failed comparison without it.
    argv = [sys.executable, "-m", "pytest", "-n", "0", "-vv", "-m", "needs_gpu", "-k", others]
    argv += ["-p", "no:cacheprovider", f"--junitxml={junit}"]
    env = {**build.tools_env, "REFRAME_REQUIRE_FFMPEG": "1"}
    await command(report, argv, seconds=3600, env=env)
    if not junit.exists():
        report.add("FAIL", f"{build.name}/tests", "pytest wrote no report")
        return
    report.extend(judge_tests(build.name, junit.read_text(encoding="utf-8"), build.usable))


async def check_presets(report: Report, build: Build) -> None:
    fixtures = [fixture for _preset, fixture, _hdr in PRESETS]
    make = [sys.executable, "scripts/make-testdata.py", "--only", *fixtures]
    made = await command(report, make, seconds=1200, env=build.tools_env, quiet=True)
    if not made.ok:
        report.add("FAIL", f"{build.name}/presets", "the test sources could not be made")
        return
    for preset, fixture, hdr in PRESETS:
        where = f"{build.name}/preset {preset}"
        source = REPO_ROOT / "testdata" / "media" / f"{fixture}.mkv"
        target = build.work / "presets" / preset
        target.mkdir(parents=True)
        argv = [sys.executable, "-m", "reframe.cli", "encode", "--in-process"]
        argv += ["-p", preset, "-o", str(target), str(source)]
        done = await command(report, argv, seconds=900, env=build.app_env)
        outputs = list(target.iterdir())
        if not done.ok or len(outputs) != 1:
            report.add("FAIL", where, f"the encode failed ({len(outputs)} output files)")
            continue
        report.add(*await judge_output(report, build, where, outputs[0], hdr))


async def judge_output(
    report: Report, build: Build, where: str, output: Path, hdr: bool
) -> tuple[Level, str, str]:
    entries = "stream=codec_name,profile,level,pix_fmt,width,height,color_transfer:frame"
    ffprobe = [str(build.bin_dir / "ffprobe"), "-v", "error", "-of", "json"]
    ffprobe += ["-select_streams", "v:0", "-read_intervals", "%+#1", "-show_entries", entries]
    probe = await command(report, [*ffprobe, str(output)], seconds=120)
    info = json.loads(probe.stdout_text or "{}")
    stream = (info.get("streams") or [{}])[0]
    frame = (info.get("frames") or [{}])[0]
    side = {item.get("side_data_type") for item in frame.get("side_data_list", [])}
    problems = []
    if stream.get("codec_name") != "hevc":
        problems.append(f"codec {stream.get('codec_name')}")
    if hdr:
        if "10" not in stream.get("pix_fmt", "") or stream.get("color_transfer") != "smpte2084":
            problems.append("not 10-bit PQ")
        expected = {"Mastering display metadata", "Content light level metadata"}
        problems += [f"no {name}" for name in sorted(expected - side)]
    decode = [build.ffmpeg, "-hide_banner", "-nostdin", "-v", "error", "-xerror"]
    decode += ["-i", str(output), "-map", "0:v:0", "-f", "null", "-"]
    decoded = await command(report, decode, seconds=600)
    if not decoded.ok or decoded.stderr_text.strip():
        problems.append("the output does not decode without errors")
    if problems:
        return "FAIL", where, "; ".join(problems)
    return "PASS", where, f"encoded and decoded{', HDR10 kept' if hdr else ''}"


def quality_args(encoder: str, cq: float) -> list[str]:
    """The constant quality arguments of a Reframe job."""
    quality = load_definitions().video_encoders[encoder].rate_control.quality
    assert quality is not None
    values = {"value": f"{cq:g}"}
    values |= {name: f"{d.compute(cq):g}" for name, d in quality.derived.items()}
    settings = VideoSettings(encoder=encoder, rate_control=ConstantQuality(value=cq))
    args = [arg.format_map(values) for arg in quality.args]
    return [*args, *nvenc_quality_rate_limit(encoder, settings)]


async def check_quality(report: Report, build: Build) -> None:
    for encoder in build.usable:
        where = f"{build.name}/quality {encoder}"
        definition = load_definitions().video_encoders[encoder]
        quality = definition.rate_control.quality
        assert quality is not None
        sizes: dict[float, int] = {}
        for cq in (*LOW_CQ, 10.0, 20.0, quality.default):
            out = build.work / f"{encoder}-{cq:g}.mkv"
            argv = [build.ffmpeg, "-hide_banner", "-nostdin", "-v", "error", "-y", "-f", "lavfi"]
            argv += ["-i", GRAIN, "-frames:v", str(GRAIN_FRAMES)]
            argv += ["-c:v", encoder, *quality_args(encoder, cq), str(out)]
            if (await command(report, argv, seconds=300)).ok:
                sizes[cq] = out.stat().st_size
        if len(sizes) < len(LOW_CQ) + 3:
            report.add("FAIL", where, "an encode failed")
            continue
        low = ", ".join(f"CQ {cq:g}: {sizes.pop(cq)}" for cq in LOW_CQ)
        report.add("INFO", where, f"bytes at the lowest values: {low}")
        report.extend([judge_quality(where, sizes)])
        # The best quality: a higher CQ value smooths the grain, which lowers the SSIM too.
        best = str(build.work / f"{encoder}-10.mkv")
        compare = [build.ffmpeg, "-hide_banner", "-nostdin", "-i", best, "-f", "lavfi"]
        compare += ["-i", GRAIN, "-lavfi", "[0:v][1:v]ssim=shortest=1", "-f", "null", "-"]
        result = await command(report, compare, seconds=300, quiet=True)
        match = re.search(r"SSIM .*All:([\d.]+)", result.stderr_text)
        ssim = float(match[1]) if match else 0.0
        level: Level = "PASS" if ssim >= MIN_SSIM else "FAIL"
        report.add(level, where, f"SSIM {ssim:.3f} against the source at CQ 10")


def feature_answer(result: RunResult, encoder: str) -> str:
    # FFmpeg exits 0 for an option that only another encoder has.
    if UNUSED_OPTION in result.stderr_text:
        return "not an option of this encoder"
    if result.ok:
        return "yes"
    return f"no ({informative_line(result.stderr_text, encoder)})"


async def check_features(report: Report, build: Build) -> None:
    for encoder in build.usable:
        answers = []
        for name, args in FEATURES.items():
            argv = [build.ffmpeg, "-hide_banner", "-nostdin", "-f", "lavfi", "-i"]
            argv += ["testsrc2=size=640x360:rate=25", "-frames:v", "30", "-pix_fmt", "yuv420p"]
            argv += ["-c:v", encoder, *args, "-f", "null", "-"]
            result = await command(report, argv, seconds=60, quiet=True)
            answers.append(f"{name}: {feature_answer(result, encoder)}")
        report.add("INFO", f"{build.name}/features {encoder}", "; ".join(answers))


def grouped(answers: Mapping[str, str]) -> str:
    """``{"a": "yes", "b": "no", "c": "yes"}`` as ``yes: a, c; no: b``."""
    names: dict[str, list[str]] = {}
    for name, answer in answers.items():
        names.setdefault(answer, []).append(name)
    return "; ".join(f"{answer}: {', '.join(found)}" for answer, found in names.items())


async def check_av1_limits(report: Report, build: Build) -> None:
    """Does NVENC AV1 still refuse what Reframe does not offer, and does its temporal filter need
    4 B-frames in every preset and tune?"""
    where = f"{build.name}/av1 limits"
    encoder = "av1_nvenc"
    definition = load_definitions().video_encoders[encoder]
    quality = definition.rate_control.quality
    assert quality is not None
    assert definition.presets is not None
    rate = quality_args(encoder, quality.default)

    async def encode(args: Sequence[str], pix_fmt: str, output: str) -> RunResult:
        # A small picture: it fits every level.
        argv = [build.ffmpeg, "-hide_banner", "-nostdin", "-f", "lavfi", "-i"]
        argv += ["testsrc2=size=320x240:rate=25,noise=alls=8:allf=t", "-frames:v", "30"]
        argv += ["-pix_fmt", pix_fmt, "-c:v", encoder, *rate, *args, "-f", output, "-"]
        return await command(report, argv, seconds=60, quiet=True)

    async def ask(title: str, choices: Mapping[str, list[str]], pix_fmt: str = "yuv420p") -> None:
        answers = {
            name: feature_answer(await encode(args, pix_fmt, "null"), encoder)
            for name, args in choices.items()
        }
        report.add("INFO", where, f"{title}: {grouped(answers)}")

    await ask("not offered", AV1_NOT_OFFERED)
    levels = {level: ["-level", level] for level in (AV1_KNOWN_LEVEL, *AV1_RESERVED_LEVELS)}
    for depth, pix_fmt in definition.pix_fmts.items():
        await ask(f"levels, {depth}-bit", levels, pix_fmt)
    combinations = {
        f"{preset.value}/{tune}": ["-preset", preset.value, "-tune", tune, *TEMPORAL_FILTER]
        for tune in AV1_TUNES
        for preset in definition.presets.choices
    }
    await ask("temporal filter, B-frames not set", combinations)
    counts = {f"{count} B-frames": ["-bf", str(count), *TEMPORAL_FILTER] for count in range(5)}
    await ask("temporal filter", counts)
    # An option that the encoder takes and ignores leaves the output as it was.
    off, on = [
        await encode(["-tf_level", level], "yuv420p", "md5") for level in ("0", TEMPORAL_FILTER[1])
    ]
    if off.ok and on.ok:
        effect = "no effect" if off.stdout == on.stdout else "changes the output"
        report.add("INFO", where, f"temporal filter, B-frames not set: {effect}")


async def check_sessions(report: Report, build: Build) -> None:
    """Hold encodes open until the detection test encode is refused: it must say "busy"."""
    where = f"{build.name}/sessions"
    encoder = build.usable[-1]
    definition = load_definitions().video_encoders[encoder]
    argv = [build.ffmpeg, "-hide_banner", "-nostdin", "-v", "error", "-re", "-f", "lavfi"]
    argv += ["-i", "color=size=320x240:rate=25", "-c:v", encoder, "-f", "null", "-"]
    stop = CancelToken()
    held: list[asyncio.Task[RunResult]] = []
    try:
        while len(held) < MAX_SESSIONS:
            outcome = await run_hardware_test(build.ffmpeg, definition)
            if outcome.failure is not None:
                failure = outcome.failure
                text = f"{len(held)} encodes at once, then: {failure.reason} [{failure.detail}]"
                report.add("PASS" if failure.reason == NVENC_BUSY else "FAIL", where, text)
                return
            held.append(asyncio.create_task(run(argv, timeout=300, cancel=stop)))
            await asyncio.sleep(1)
            if held[-1].done():
                report.write(held[-1].result().stderr_text)
                report.add(
                    "FAIL", where, f"encode {len(held)} ended although the test before passed"
                )
                return
        report.add("INFO", where, f"no limit reached with {MAX_SESSIONS} encodes at once")
    finally:
        stop.cancel()
        await asyncio.gather(*held, return_exceptions=True)


async def check_kernel_log(report: Report, since: float) -> None:
    argv = ["journalctl", "-k", "--since", f"@{int(since)}", "--no-pager", "-o", "cat"]
    result = await run(argv, timeout=60)
    if not result.ok or "not seeing messages" in result.stderr_text:
        report.add("INFO", "kernel log", "not readable for this user: driver errors not checked")
        return
    lines = [line for line in result.stdout_text.splitlines() if "NVRM" in line]
    report.write("\n".join(lines))
    faults = [line for line in lines if "Xid" in line]
    if faults:
        report.add("FAIL", "kernel log", f"{len(faults)} GPU errors (Xid), first: {faults[0]}")
    else:
        report.add("PASS", "kernel log", "no GPU error (Xid) during the run")


async def guarded[T](report: Report, title: str, check: Awaitable[T]) -> T | None:
    """Run one check; an exception is a finding, not the end of the run."""
    report.section(title)
    try:
        return await check
    except Exception as error:
        report.write(traceback.format_exc())
        report.add("FAIL", title, f"the check stopped: {type(error).__name__}: {error}")
        return None


async def check_all(report: Report, builds: Sequence[str]) -> None:
    started = time.time()
    inhibitor = create_sleep_inhibitor()
    report.write(f"sleep lock: {await inhibitor.acquire('Reframe checks NVENC')}")
    try:
        gpu = await guarded(report, "computer", check_computer(report)) or Gpu()
        with tempfile.TemporaryDirectory(prefix="reframe-nvenc-") as folder:
            for name in builds:
                await check_build(report, name, Path(folder), gpu)
        await guarded(report, "kernel log", check_kernel_log(report, started))
    finally:
        await inhibitor.close()


async def check_build(report: Report, name: str, work: Path, gpu: Gpu) -> None:
    build = await guarded(report, f"{name}/fetch", fetch(report, name, work))
    if build is None:
        return
    await guarded(report, f"{name}/detection", check_detection(report, build, gpu))
    if not build.usable:
        return
    await guarded(report, f"{name}/tests", check_tests(report, build))
    await guarded(report, f"{name}/presets", check_presets(report, build))
    await guarded(report, f"{name}/quality", check_quality(report, build))
    await guarded(report, f"{name}/features", check_features(report, build))
    if "av1_nvenc" in build.usable:
        await guarded(report, f"{name}/av1 limits", check_av1_limits(report, build))
    await guarded(report, f"{name}/sessions", check_sessions(report, build))


def main(argv: list[str] | None = None) -> int:
    offered = [name for name, build in load_manifest().items() if build.offered]
    parser = argparse.ArgumentParser(
        prog="nvenc-report.py",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Exit codes: 0 OK, 1 problems, 2 something was not tested, 3 interrupted.",
    )
    parser.add_argument("--build", action="append", choices=offered, help="default: every one")
    parser.add_argument("--log", type=Path, help="default: nvenc-report-<time>.log here")
    args = parser.parse_args(argv)
    assert sys.platform.startswith("linux"), "Linux only"
    path = args.log or Path(f"nvenc-report-{datetime.now():%Y%m%d-%H%M%S}.log")
    report = Report(path.resolve())
    # A closed terminal or a service stop ends the run like Ctrl+C, so the summary is written.
    if sys.platform != "win32":
        for number in (signal.SIGTERM, signal.SIGHUP):
            if signal.getsignal(number) is not signal.SIG_IGN:
                signal.signal(number, signal.default_int_handler)
    finished = False
    try:
        asyncio.run(check_all(report, args.build or offered))
        finished = True
    except KeyboardInterrupt:
        report.write("interrupted")
    finally:
        code = report.close(finished)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
