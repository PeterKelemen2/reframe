"""``reframe.tools.runner``: timeouts, cancel, output limits, missing binaries and tree kill."""

from __future__ import annotations

import asyncio
import contextlib
import os
import re
import subprocess
import sys
import textwrap
import threading
import time
import types
from asyncio import base_subprocess
from collections.abc import Callable
from pathlib import Path
from typing import Any

import psutil
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from reframe.tools import CancelToken, kill_process_tree, run, run_streaming
from reframe.tools import runner as runner_mod
from reframe_testing import fake_tools as ft
from reframe_testing.processes import alive
from reframe_testing.waiting import wait_until, wait_until_sync

pytestmark = pytest.mark.anyio

POSIX = os.name == "posix"


def _scenario(tools: ft.FakeTools, *rules: ft.Rule) -> None:
    tools.set_scenario(ft.Scenario(list(rules)))


async def test_exit_code_and_output_are_returned(fake_tools: ft.FakeTools) -> None:
    _scenario(
        fake_tools,
        ft.Rule(
            argv_has=["-x"],
            exit_code=3,
            actions=[ft.stdout("out line\n"), ft.stderr("err line\n")],
        ),
    )
    result = await run([str(fake_tools.ffmpeg), "-x"], timeout=30)
    assert result.returncode == 3
    assert result.stdout == b"out line\n"
    assert result.stderr == b"err line\n"
    assert result.stdout_text == "out line\n"
    assert result.stderr_text == "err line\n"
    assert not result.ok
    assert result.started
    assert not result.timed_out
    assert not result.cancelled
    assert not result.truncated
    assert result.argv == (str(fake_tools.ffmpeg), "-x")
    assert result.duration > 0


async def test_crash_is_a_normal_result(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-crash"], actions=[ft.crash()]))
    result = await run([str(fake_tools.ffmpeg), "-crash"], timeout=30)
    assert result.returncode not in (0, None)
    if POSIX:
        assert result.returncode == -11  # SIGSEGV
    assert not result.ok


async def test_cwd_and_extra_env(tmp_path: Path) -> None:
    code = "import os, sys; sys.stdout.write(os.environ['REFRAME_TEST_X'] + '|' + os.getcwd())"
    result = await run(
        [sys.executable, "-c", code],
        timeout=30,
        cwd=tmp_path,
        extra_env={"REFRAME_TEST_X": "42"},
    )
    assert result.ok, result.stderr_text
    value, cwd = result.stdout_text.split("|")
    assert value == "42"
    assert await asyncio.to_thread(os.path.samefile, cwd, tmp_path)


@pytest.mark.skipif(sys.platform == "win32", reason="LD_LIBRARY_PATH")
def test_a_build_with_a_library_path_starts_in_its_own_folder(tmp_path: Path) -> None:
    """Its programs look for libraries in ``../lib`` of the folder they start in, before
    ``LD_LIBRARY_PATH``."""
    lib = tmp_path / "build" / "lib"
    lib.mkdir(parents=True)
    argv = [sys.executable, "-c", "import os; print(os.getcwd(), end='')"]
    env = {"LD_LIBRARY_PATH": f"{lib}:/usr/local/lib"}
    found = asyncio.run(run(argv, timeout=30, extra_env=env))
    assert Path(found.stdout_text) == lib.resolve()
    own = asyncio.run(run(argv, timeout=30, extra_env=env, cwd=tmp_path))
    assert Path(own.stdout_text) == tmp_path.resolve()


async def test_stdin_is_the_null_device_by_default() -> None:
    result = await run(
        [sys.executable, "-c", "import sys; print(len(sys.stdin.read()))"], timeout=30
    )
    assert result.stdout_text.strip() == "0"


@pytest.mark.parametrize(
    ("argv", "kwargs", "error"),
    [
        ([], {"timeout": 1}, ValueError),
        ("ffmpeg -version", {"timeout": 1}, TypeError),
        (["x"], {"timeout": 0}, ValueError),
        (["x"], {"timeout": -1}, ValueError),
        (["x"], {"timeout": 1, "max_output": -1}, ValueError),
    ],
)
async def test_programming_errors_raise(
    argv: object, kwargs: dict[str, float], error: type[Exception]
) -> None:
    with pytest.raises(error):
        await run(argv, **kwargs)  # type: ignore[arg-type]


async def test_missing_binary_is_a_result_not_an_exception(tmp_path: Path) -> None:
    result = await run([str(tmp_path / "no-such-ffmpeg"), "-version"], timeout=5)
    assert result.returncode is None
    assert not result.started
    assert not result.ok
    assert result.error is not None
    assert result.error.startswith("FileNotFoundError")
    assert result.stdout == result.stderr == b""


@pytest.mark.skipif(not POSIX, reason="POSIX file modes")
async def test_not_executable_file_is_a_result(tmp_path: Path) -> None:
    script = tmp_path / "ffmpeg"
    script.write_text("#!/bin/sh\necho hi\n", encoding="utf-8")
    script.chmod(0o644)
    result = await run([str(script)], timeout=5)
    assert result.error is not None
    assert result.error.startswith("PermissionError")


async def test_directory_is_a_result(tmp_path: Path) -> None:
    result = await run([str(tmp_path)], timeout=5)
    assert result.error is not None
    assert result.returncode is None


async def test_timeout_kills_the_process(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-hang"], actions=[ft.stderr("started\n"), ft.hang()]))
    started = time.monotonic()
    result = await run([str(fake_tools.ffmpeg), "-hang"], timeout=1.5)
    elapsed = time.monotonic() - started
    assert result.timed_out
    assert not result.cancelled
    assert result.returncode not in (0, None)
    assert 1.4 <= elapsed < 10
    assert b"started" in result.stderr
    for pid in fake_tools.pids():
        assert not alive(pid)


async def test_timeout_kills_the_whole_tree(fake_tools: ft.FakeTools) -> None:
    _scenario(
        fake_tools,
        ft.Rule(argv_has=["-tree"], actions=[ft.spawn_grandchild(), ft.hang()]),
    )
    result = await run([str(fake_tools.ffmpeg), "-tree"], timeout=3)
    assert result.timed_out
    roles = {inv.role for inv in fake_tools.invocations()}
    assert roles == {"main", "grandchild"}
    for pid in fake_tools.pids():
        assert not alive(pid), f"process {pid} survived the tree kill"


@pytest.mark.skipif(not POSIX, reason="SIGTERM handling exists on POSIX only")
async def test_timeout_does_not_depend_on_sigterm(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-stubborn"], actions=[ft.ignore_sigterm(), ft.hang()]))
    result = await run([str(fake_tools.ffmpeg), "-stubborn"], timeout=1)
    assert result.timed_out
    assert result.returncode == -9  # SIGKILL


async def test_cancel_from_a_coroutine(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-hang"], actions=[ft.spawn_grandchild(), ft.hang()]))
    token = CancelToken()
    task = asyncio.ensure_future(run([str(fake_tools.ffmpeg), "-hang"], timeout=60, cancel=token))
    await wait_until(lambda: len(fake_tools.pids()) == 2)
    cancelled_at = time.monotonic()
    token.cancel()
    result = await task
    latency = time.monotonic() - cancelled_at
    assert result.cancelled
    assert not result.timed_out
    assert token.cancelled
    assert latency < 1.0, f"cancel took {latency:.3f} s"
    for pid in fake_tools.pids():
        assert not alive(pid)


async def test_cancel_from_another_thread_reacts_quickly(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-hang"], actions=[ft.stdout("ready\n"), ft.hang()]))
    token = CancelToken()
    cancelled_at: list[float] = []
    returned = threading.Event()

    def cancel_later() -> None:
        deadline = time.monotonic() + 30.0
        while not fake_tools.pids():
            if returned.is_set() or time.monotonic() > deadline:
                token.cancel()  # never started: let run() return, the assert below fails
                return
            time.sleep(0.01)
        time.sleep(0.2)
        cancelled_at.append(time.monotonic())
        token.cancel()

    thread = threading.Thread(target=cancel_later)
    thread.start()
    try:
        result = await run([str(fake_tools.ffmpeg), "-hang"], timeout=60, cancel=token)
        returned_at = time.monotonic()
    finally:
        returned.set()
        thread.join()
    assert cancelled_at, f"the fake ffmpeg never started: {result.error or result.stderr_text}"
    assert result.cancelled
    latency = returned_at - cancelled_at[0]
    # The token wakes the loop at once; the rest is the kill and the reap.
    assert latency < 1.0, f"cancel took {latency:.3f} s"
    assert not any(alive(pid) for pid in fake_tools.pids())


async def test_token_reaction_time_is_below_100_ms() -> None:
    token = CancelToken()
    waiter = asyncio.ensure_future(token.wait())
    await asyncio.sleep(0.05)
    started = time.monotonic()
    threading.Thread(target=token.cancel).start()
    await asyncio.wait_for(waiter, 5)
    assert time.monotonic() - started < 0.1


async def test_cancelled_token_does_not_start_the_process(fake_tools: ft.FakeTools) -> None:
    token = CancelToken()
    token.cancel()
    token.cancel()  # idempotent
    result = await run([str(fake_tools.ffmpeg), "-version"], timeout=10, cancel=token)
    assert result.cancelled
    assert result.returncode is None
    assert fake_tools.pids() == []
    await token.wait()


async def test_one_token_cancels_several_runs(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-hang"], actions=[ft.hang()]))
    token = CancelToken()
    tasks = [
        asyncio.ensure_future(run([str(fake_tools.ffmpeg), "-hang"], timeout=60, cancel=token))
        for _ in range(3)
    ]
    await wait_until(lambda: len(fake_tools.pids()) == 3)
    token.cancel()
    results = await asyncio.gather(*tasks)
    assert all(r.cancelled for r in results)


async def test_cancelling_the_calling_task_kills_the_tree(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-hang"], actions=[ft.spawn_grandchild(), ft.hang()]))
    task = asyncio.ensure_future(run([str(fake_tools.ffmpeg), "-hang"], timeout=60))
    await wait_until(lambda: len(fake_tools.pids()) == 2)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    await wait_until(lambda: not any(alive(pid) for pid in fake_tools.pids()), limit=10)


async def test_a_cancel_while_the_pipes_connect_kills_the_tree_and_closes_every_pipe(
    fake_tools: ft.FakeTools, monkeypatch: pytest.MonkeyPatch
) -> None:
    transports: list[Any] = []
    connecting = asyncio.Event()
    connect = base_subprocess.BaseSubprocessTransport._connect_pipes

    async def spy(self: Any, waiter: asyncio.Future[Any] | None) -> None:
        transports.append(self)
        connecting.set()
        await connect(self, waiter)

    monkeypatch.setattr(base_subprocess.BaseSubprocessTransport, "_connect_pipes", spy)
    _scenario(fake_tools, ft.Rule(argv_has=["-hang"], actions=[ft.spawn_grandchild(), ft.hang()]))
    task = asyncio.ensure_future(run([str(fake_tools.ffmpeg), "-hang"], timeout=60))
    await connecting.wait()  # the child is forked, and its pipes are not connected yet
    # Block the loop, as a busy machine does, so the tree starts before the pipes connect.
    wait_until_sync(lambda: len(fake_tools.pids()) == 2, 10)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    await wait_until(lambda: not any(alive(pid) for pid in fake_tools.pids()), limit=10)
    [transport] = transports
    pipes = transport._pipes.values()
    assert pipes
    assert all(p is not None and p.pipe.is_closing() for p in pipes)


def _spy_on_kills(
    monkeypatch: pytest.MonkeyPatch, then: Callable[[], object], *, slow: bool = False
) -> list[Any]:
    """The transports of the processes started from here; ``then`` runs at each tree kill. With
    ``slow`` the first kill has no effect yet."""
    transports: list[Any] = []
    connect = base_subprocess.BaseSubprocessTransport._connect_pipes
    kill = runner_mod.kill_process_tree

    async def spy(self: Any, waiter: asyncio.Future[Any] | None) -> None:
        transports.append(self)
        await connect(self, waiter)

    kills: list[int] = []

    def kill_then(pid: int) -> list[psutil.Process]:
        kills.append(pid)
        killed = [] if slow and len(kills) == 1 else kill(pid)
        then()
        return killed

    monkeypatch.setattr(base_subprocess.BaseSubprocessTransport, "_connect_pipes", spy)
    monkeypatch.setattr(runner_mod, "kill_process_tree", kill_then)
    return transports


async def test_a_second_cancel_during_the_kill_still_reaps_the_process(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    started = asyncio.Event()
    loop = asyncio.get_running_loop()
    transports = _spy_on_kills(monkeypatch, lambda: loop.call_soon(task.cancel))
    task = asyncio.ensure_future(
        run_streaming(
            [sys.executable, "-c", "import time; time.sleep(60)"],
            on_stdout_line=None,
            on_stderr_line=None,
            cancel=None,
            on_start=lambda _pid: started.set(),
        )
    )
    await started.wait()
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    [transport] = transports
    assert transport.get_returncode() is not None
    assert transport.is_closing()


def test_a_loop_that_ends_during_the_kill_still_reaps_the_process(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """``asyncio.run`` cancels every task at its end, the one that waits for the exit too."""
    killing = asyncio.Event()
    transports = _spy_on_kills(monkeypatch, killing.set, slow=True)

    async def main() -> None:
        started = asyncio.Event()
        task = asyncio.ensure_future(
            run_streaming(
                [sys.executable, "-c", "import time; time.sleep(60)"],
                on_stdout_line=None,
                on_stderr_line=None,
                cancel=None,
                on_start=lambda _pid: started.set(),
            )
        )
        await started.wait()
        task.cancel()
        await killing.wait()

    asyncio.run(main())
    [transport] = transports
    assert transport.get_returncode() is not None
    assert transport.is_closing()


async def test_cancel_after_exit_is_a_normal_result(fake_tools: ft.FakeTools) -> None:
    token = CancelToken()
    result = await run([str(fake_tools.ffmpeg), "-version"], timeout=30, cancel=token)
    token.cancel()
    assert result.ok
    assert not result.cancelled


async def test_large_output_is_limited_and_drained(fake_tools: ft.FakeTools) -> None:
    _scenario(
        fake_tools,
        ft.Rule(
            argv_has=["-flood"],
            exit_code=0,
            actions=[ft.flood(24 * 2**20, "stdout"), ft.flood(6 * 2**20, "stderr")],
        ),
    )
    result = await run([str(fake_tools.ffmpeg), "-flood"], timeout=120, max_output=2**20)
    assert result.returncode == 0  # the fake wrote everything: the pipes were drained
    assert result.truncated
    assert len(result.stdout) == 2**20
    assert len(result.stderr) == 2**20
    assert result.stdout.startswith(b"x" * 63 + b"\n")


async def test_default_output_limit_is_16_mib(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-flood"], actions=[ft.flood(20 * 2**20, "stdout")]))
    result = await run([str(fake_tools.ffmpeg), "-flood"], timeout=120)
    assert result.returncode == 0
    assert result.truncated
    assert len(result.stdout) == 16 * 2**20 == runner_mod.DEFAULT_MAX_OUTPUT


async def test_output_below_the_limit_is_complete(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-flood"], actions=[ft.flood(3 * 2**20, "stderr")]))
    result = await run([str(fake_tools.ffmpeg), "-flood"], timeout=120, max_output=4 * 2**20)
    assert not result.truncated
    assert len(result.stderr) == 3 * 2**20


async def test_a_grandchild_holding_the_pipe_does_not_block(tmp_path: Path) -> None:
    """A grandchild that keeps stdout open does not block ``run()``. The base interpreter
    runs both, so no venv launcher sits in between on Windows."""
    code = (
        "import subprocess, sys; "
        "p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)']); "
        "print(p.pid, flush=True)"
    )
    started = time.monotonic()
    result = await run([ft.PYTHON, "-c", code], timeout=30)
    elapsed = time.monotonic() - started
    grandchild = int(result.stdout_text.split()[0])
    try:
        assert result.returncode == 0
        assert not result.timed_out
        assert elapsed < 2 * runner_mod.PIPE_DRAIN_GRACE + 5
        assert not alive(grandchild), "the grandchild that held the pipe is still running"
    finally:
        with contextlib.suppress(psutil.Error):
            psutil.Process(grandchild).kill()


def test_kill_leftovers_on_windows_kills_the_orphans(monkeypatch: pytest.MonkeyPatch) -> None:
    """Windows branch (mocked): orphans keep the dead child's pid as ppid; one that started
    before the child (a reused pid) is left alone."""

    class Proc:
        def __init__(self, pid: int, ppid: int, created: float) -> None:
            self.pid = pid
            self.info = {"ppid": ppid, "create_time": created}

    procs = [Proc(10, 4242, 1000.5), Proc(11, 4242, 500.0), Proc(12, 1, 1000.5)]
    trees: list[int] = []

    def fake_tree(pid: int, **kwargs: object) -> list[psutil.Process]:
        trees.append(pid)
        return []

    monkeypatch.setattr(psutil, "process_iter", lambda attrs=None: iter(procs))
    monkeypatch.setattr(runner_mod, "kill_process_tree", fake_tree)
    killed = runner_mod.kill_leftovers(4242, created_after=1000.0, platform="win32")
    assert trees == [10]
    assert [p.pid for p in killed] == [10]


def test_kill_leftovers_on_posix_kills_the_process_group(monkeypatch: pytest.MonkeyPatch) -> None:
    """POSIX branch (mocked, as Windows has no process groups): every member of the group."""

    class Proc:
        def __init__(self, pid: int) -> None:
            self.pid = pid

    groups = {10: 4242, 11: 4242, 12: 1}
    signalled: list[tuple[int, int]] = []

    def getpgid(pid: int) -> int:
        return groups[pid]

    def killpg(pgid: int, signum: int) -> None:
        signalled.append((pgid, int(signum)))

    monkeypatch.setattr(psutil, "process_iter", lambda attrs=None: iter(map(Proc, groups)))
    monkeypatch.setattr(os, "getpgid", getpgid, raising=False)
    monkeypatch.setattr(os, "killpg", killpg, raising=False)
    monkeypatch.setattr(runner_mod, "sys", types.SimpleNamespace(platform="win32"))
    killed = runner_mod.kill_leftovers(4242, platform="linux")
    assert [p.pid for p in killed] == [10, 11]
    assert signalled == [(4242, 9)]


async def test_zero_output_limit_stores_nothing(fake_tools: ft.FakeTools) -> None:
    result = await run([str(fake_tools.ffmpeg), "-version"], timeout=30, max_output=0)
    assert result.ok
    assert result.stdout == b""
    assert result.truncated


async def test_streaming_passes_lines_to_callbacks(fake_tools: ft.FakeTools) -> None:
    out: list[str] = []
    err: list[str] = []
    argv = [str(fake_tools.ffmpeg), "-i", "in.mkv", "-progress", "pipe:1", "-f", "null", "-"]
    async with asyncio.timeout(60):
        result = await run_streaming(
            argv, on_stdout_line=out.append, on_stderr_line=err.append, cancel=None
        )
    assert result.ok
    assert out.count("progress=continue") == 4
    assert out[-1] == "progress=end"
    assert all("\n" not in line and "\r" not in line for line in out + err)
    assert err[0].startswith("ffmpeg version")  # the banner
    # The result keeps the tail of each stream.
    assert result.stdout.endswith(b"progress=end\n")


async def test_streaming_with_async_callbacks(fake_tools: ft.FakeTools) -> None:
    seen: list[str] = []

    async def on_line(line: str) -> None:
        await asyncio.sleep(0)
        seen.append(line)

    _scenario(fake_tools, ft.Rule(argv_has=["-l"], actions=[ft.stdout("a\r\nb\rc\n\nd")]))
    result = await run_streaming(
        [str(fake_tools.ffmpeg), "-l"], on_stdout_line=on_line, on_stderr_line=None, cancel=None
    )
    assert result.ok
    assert seen == ["a", "b", "c", "", "d"]


async def test_streaming_cancel_from_a_callback(fake_tools: ft.FakeTools) -> None:
    _scenario(
        fake_tools,
        ft.Rule(
            argv_has=["-tree"], actions=[ft.spawn_grandchild(), ft.stdout("ready\n"), ft.hang()]
        ),
    )
    token = CancelToken()

    def on_line(line: str) -> None:
        if line == "ready":
            token.cancel()

    result = await run_streaming(
        [str(fake_tools.ffmpeg), "-tree"], on_stdout_line=on_line, on_stderr_line=None, cancel=token
    )
    assert result.cancelled
    assert len(fake_tools.pids()) == 2
    for pid in fake_tools.pids():
        assert not alive(pid)


async def test_streaming_callback_error_kills_and_propagates(fake_tools: ft.FakeTools) -> None:
    _scenario(fake_tools, ft.Rule(argv_has=["-hang"], actions=[ft.stdout("boom\n"), ft.hang()]))

    def on_line(line: str) -> None:
        raise RuntimeError(f"callback failed on {line!r}")

    with pytest.raises(RuntimeError, match="callback failed on 'boom'"):
        async with asyncio.timeout(60):
            await run_streaming(
                [str(fake_tools.ffmpeg), "-hang"],
                on_stdout_line=on_line,
                on_stderr_line=None,
                cancel=None,
            )
    await wait_until(lambda: not any(alive(pid) for pid in fake_tools.pids()))


async def test_streaming_keeps_the_tail(fake_tools: ft.FakeTools) -> None:
    _scenario(
        fake_tools,
        ft.Rule(argv_has=["-f"], actions=[ft.flood(3 * 2**20, "stderr"), ft.stderr("LAST\n")]),
    )
    lines: list[str] = []
    result = await run_streaming(
        [str(fake_tools.ffmpeg), "-f"],
        on_stdout_line=None,
        on_stderr_line=lines.append,
        cancel=None,
    )
    assert result.truncated
    assert len(result.stderr) == runner_mod.DEFAULT_STREAMING_TAIL
    assert result.stderr.endswith(b"LAST\n")
    assert lines[-1] == "LAST"
    assert len(lines) == 3 * 2**20 // 64 + 1


async def test_streaming_splits_very_long_lines(fake_tools: ft.FakeTools) -> None:
    _scenario(
        fake_tools, ft.Rule(argv_has=["-l"], actions=[ft.stdout("y" * (2 * 2**20 + 5) + "\n")])
    )
    lines: list[str] = []
    await run_streaming(
        [str(fake_tools.ffmpeg), "-l"],
        on_stdout_line=lines.append,
        on_stderr_line=None,
        cancel=None,
    )
    assert [len(line) for line in lines] == [2**20, 2**20, 5]


def _reference_lines(data: bytes) -> list[str]:
    parts = re.split(rb"\r\n|\r|\n", data)
    if parts and parts[-1] == b"":
        parts.pop()
    return [p.decode("utf-8", errors="replace") for p in parts]


@settings(max_examples=200, deadline=None)
@given(
    data=st.lists(
        st.sampled_from([b"a", b"bc", b"\n", b"\r", b"\r\n", b"\xc3\xa9", b" "]), max_size=40
    ).map(b"".join),
    cuts=st.lists(st.integers(min_value=0, max_value=200), max_size=8),
)
def test_line_splitting_does_not_depend_on_chunk_boundaries(data: bytes, cuts: list[int]) -> None:
    lines: list[str] = []
    sink = runner_mod._LineSink(lines.append, tail=10)

    async def feed() -> None:
        points = sorted({c for c in cuts if 0 < c < len(data)})
        start = 0
        for point in [*points, len(data)]:
            await sink.feed(data[start:point])
            start = point
        await sink.close()

    asyncio.run(feed())
    # A trailing lone \r cannot be told apart from \r\n until EOF; at EOF it ends the line.
    assert lines == _reference_lines(data)
    assert sink.value() == data[-10:]


def test_kill_process_tree_on_a_dead_pid_is_harmless() -> None:
    proc = subprocess.Popen([sys.executable, "-c", "pass"])
    proc.wait()
    assert kill_process_tree(proc.pid) == []


@pytest.mark.parametrize("refused", [False, True])
def test_on_windows_a_process_gets_a_high_priority_before_the_kill(
    monkeypatch: pytest.MonkeyPatch, refused: bool
) -> None:
    """Windows branch (mocked). A process whose priority cannot be changed is still killed."""
    calls: list[tuple[int, str]] = []

    class Proc:
        def __init__(self, pid: int) -> None:
            self.pid = pid

        def suspend(self) -> None:
            pass

        def children(self, *, recursive: bool) -> list[Proc]:
            return [Proc(11)] if self.pid == 10 else []

        def nice(self, value: int) -> None:
            assert value == 0x80
            calls.append((self.pid, "high"))
            if refused:
                raise psutil.AccessDenied(self.pid)

        def kill(self) -> None:
            calls.append((self.pid, "kill"))

    monkeypatch.setattr(psutil, "Process", Proc)
    monkeypatch.setattr(psutil, "HIGH_PRIORITY_CLASS", 0x80, raising=False)
    monkeypatch.setattr(runner_mod, "sys", types.SimpleNamespace(platform="win32"))
    kill_process_tree(10)
    assert calls == [(11, "high"), (11, "kill"), (10, "high"), (10, "kill")]


def test_kill_process_tree_kills_children_first(tmp_path: Path) -> None:
    tools = ft.make_fake_tools(
        tmp_path / "fake", ft.Scenario([ft.Rule(actions=[ft.spawn_grandchild(), ft.hang()])])
    )
    proc = subprocess.Popen([str(tools.ffmpeg), "-x"], env=tools.env())
    try:
        deadline = time.monotonic() + 10
        while len(tools.pids()) < 2 and time.monotonic() < deadline:
            time.sleep(0.02)
        killed = kill_process_tree(proc.pid)
        proc.wait(timeout=10)
        assert {p.pid for p in killed} >= {
            inv.pid for inv in tools.invocations() if inv.role == "grandchild"
        }
        psutil.wait_procs(killed, timeout=5)
        assert not any(alive(pid) for pid in tools.pids())
    finally:
        tools.kill_leftovers()
        if proc.poll() is None:
            proc.kill()


@pytest.mark.skipif(not POSIX, reason="on Windows the root is cmd.exe, which exits with its child")
def test_kill_process_tree_can_keep_the_root(tmp_path: Path) -> None:
    tools = ft.make_fake_tools(
        tmp_path / "fake", ft.Scenario([ft.Rule(actions=[ft.spawn_grandchild(), ft.hang()])])
    )
    proc = subprocess.Popen([str(tools.ffmpeg), "-x"], env=tools.env())
    try:
        deadline = time.monotonic() + 10
        while len(tools.pids()) < 2 and time.monotonic() < deadline:
            time.sleep(0.02)
        grandchildren = [inv.pid for inv in tools.invocations() if inv.role == "grandchild"]
        kill_process_tree(proc.pid, kill_root=False)
        wait_until_sync(lambda: not any(alive(pid) for pid in grandchildren), 5)
        assert not any(alive(pid) for pid in grandchildren)
        root = psutil.Process(proc.pid)
        assert root.status() != psutil.STATUS_STOPPED  # resumed after the kill
        assert proc.poll() is None
    finally:
        tools.kill_leftovers()
        if proc.poll() is None:
            proc.kill()
            proc.wait()


@pytest.mark.skipif(
    not (sys.platform.startswith("linux") or sys.platform == "win32"),
    reason="PR_SET_PDEATHSIG (Linux) or the kill-on-close job (Windows)",
)
def test_children_die_when_reframe_is_killed(fake_tools: ft.FakeTools) -> None:
    """Kill the process that called run() (SIGKILL / TerminateProcess): its FFmpeg dies too."""
    fake_tools.set_scenario(ft.Scenario([ft.Rule(argv_has=["-hang"], actions=[ft.hang()])]))
    helper = textwrap.dedent(
        f"""
        import asyncio, sys
        sys.path[:0] = {sys.path!r}
        from reframe.tools import run
        asyncio.run(run([sys.argv[1], "-hang"], timeout=60))
        """
    )
    parent = subprocess.Popen([ft.PYTHON, "-c", helper, str(fake_tools.ffmpeg)])
    try:
        deadline = time.monotonic() + 30
        while not fake_tools.pids() and time.monotonic() < deadline:
            time.sleep(0.02)
        (child_pid,) = fake_tools.pids()
        child = psutil.Process(child_pid)
        assert parent.pid in {p.pid for p in child.parents()}
        parent.kill()
        parent.wait(timeout=10)
        _, alive = psutil.wait_procs([child], timeout=10)
        assert not alive, "FFmpeg survived the death of its parent"
    finally:
        if parent.poll() is None:
            parent.kill()


async def test_on_start_gets_the_pid_of_the_running_process() -> None:
    seen: list[tuple[int, bool]] = []
    code = "import time; print('ready', flush=True); time.sleep(0.3)"

    def on_start(pid: int) -> None:
        seen.append((pid, alive(pid)))

    async with asyncio.timeout(30):
        result = await run_streaming(
            [sys.executable, "-c", code],
            on_stdout_line=None,
            on_stderr_line=None,
            cancel=None,
            on_start=on_start,
        )
    assert result.ok
    assert len(seen) == 1
    pid, was_alive = seen[0]
    assert was_alive
    assert not alive(pid)


async def test_the_pid_lets_the_caller_suspend_and_resume_the_tree() -> None:
    # The queue runner pauses a job with psutil suspend()/resume().
    lines: list[str] = []
    pids: list[int] = []
    code = "import time\nfor i in range(100):\n    print(i, flush=True)\n    time.sleep(0.01)"
    task = asyncio.ensure_future(
        run_streaming(
            [ft.PYTHON, "-c", code],  # not a Windows venv launcher, whose child prints on
            on_stdout_line=lines.append,
            on_stderr_line=None,
            cancel=None,
            on_start=pids.append,
        )
    )
    await wait_until(lambda: len(lines) > 5)
    proc = psutil.Process(pids[0])
    proc.suspend()
    await asyncio.sleep(0.3)  # let the pipe drain what was printed before the suspend
    count = len(lines)
    await asyncio.sleep(0.3)
    assert len(lines) == count, "a suspended process printed more lines"
    proc.resume()
    result = await asyncio.wait_for(task, 60)
    assert result.ok
    assert lines[-1] == "99"


async def test_a_raising_on_start_kills_the_process_and_propagates() -> None:
    pids: list[int] = []

    def on_start(pid: int) -> None:
        pids.append(pid)
        raise RuntimeError("boom")

    with pytest.raises(RuntimeError, match="boom"):
        await run_streaming(
            [sys.executable, "-c", "import time; time.sleep(60)"],
            on_stdout_line=None,
            on_stderr_line=None,
            cancel=None,
            on_start=on_start,
        )
    assert pids
    await wait_until(lambda: not alive(pids[0]))


@pytest.mark.skipif(sys.platform != "linux", reason="a frozen Linux app's library path")
async def test_a_tool_started_from_a_frozen_app_gets_the_users_library_path(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setenv("LD_LIBRARY_PATH", "/app/_internal:/opt/mine/lib")
    monkeypatch.setenv("LD_LIBRARY_PATH_ORIG", "/opt/mine/lib")
    code = (
        "import os; print(os.environ.get('LD_LIBRARY_PATH'), 'LD_LIBRARY_PATH_ORIG' in os.environ)"
    )
    result = await run([sys.executable, "-c", code], timeout=30)
    assert result.stdout_text.split() == ["/opt/mine/lib", "False"]
