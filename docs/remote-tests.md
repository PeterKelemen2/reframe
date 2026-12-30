# Tests on another computer

`scripts/remote-tests.sh` runs the test suites on another Linux computer over SSH. Use it when your
own computer is slow or busy: under load, some tests go over their time limits (5 s for a unit test,
2 or 5 min for a browser test) without a defect.

## What the other computer needs

- x86-64 Linux, Docker, git, and an SSH login with a key. The user must be in the `docker` group.
- About 4 GB of disk (the images 2.7 GB, `~/reframe-tests` 1.3 GB), and 5.5 GB of available memory:
  4.5 GB for the tests, the rest for its other programs.

Nothing else is installed on it. Everything runs in a container from Playwright's image, which has
Node and the browsers, WebKit included. The script adds uv, the pinned FFmpeg, MKVToolNix, zsh and
fish.

## Use

`HOST` is a name from your `~/.ssh/config`.

```sh
scripts/remote-tests.sh HOST setup                 # after each commit you want to test
scripts/remote-tests.sh HOST run 'uv run pytest -q -n 4 -m "not needs_gpu and not benchmark"'
scripts/remote-tests.sh HOST run 'cd frontend && npx vitest run --project unit --maxWorkers=8'
scripts/remote-tests.sh HOST run 'cd frontend && npm run test:server'
scripts/remote-tests.sh HOST e2e phone,firefox 2   # both browsers, in two parts at once
scripts/remote-tests.sh HOST e2e webkit 1 -g "large preview"   # the rest goes to Playwright
scripts/remote-tests.sh HOST stop                  # Ctrl+C here does not stop the container
scripts/remote-tests.sh HOST clean                 # removes ~/reframe-tests and its image, not Playwright's
```

- `setup` copies the **last commit**, not your uncommitted changes. Nothing is pushed.
- The exit code is that of the tests. 255 is a lost connection: the container goes on, and the log
  of an `e2e` run has the result.
- The browser logs are in `~/reframe-tests/logs` on the other computer. Screenshots and traces are in
  `~/reframe-tests/partN/frontend/e2e/.results`.
- `e2e` starts one browser for each project in each part: `phone,firefox 2` is four browsers.

## Limits on a computer that does other work

The container gets at most 16 CPU threads and 4.5 GB of memory, and gives way when other programs want
the CPU. Change this with `REMOTE_TESTS_CPUS` and `REMOTE_TESTS_MEMORY`. Run one command at a time:
each has its own container with its own limit.

`setup`, `run` and `e2e` do not start when the computer is not free. They say why and end with exit
code 75, before they change the checkout:

| Refusal | What to do |
|---------|------------|
| Another test container runs | Wait. If it is left over from your own command that was stopped, run `stop` |
| Less than 5.5 GB of memory is available | Try again later |
| Another program encodes on the NVIDIA card (only with the option below) | Try again when it has ended |

The checkout is shared. Hold one lock from `setup` to the end of the tests, so that nobody changes it
in between:

```sh
flock /tmp/reframe-remote.lock sh -c 'scripts/remote-tests.sh HOST setup && scripts/remote-tests.sh HOST run "COMMAND"'
```

Memory is what runs out first. **The whole Python suite needs `-n 4`**: with 10 workers every worker
died, and with 7 (at a limit of 3.5 GB) the kernel killed 16 encodes, which looks like 35 failed tests. An encode takes
threads and memory for all 20 threads of the computer. `grep oom_kill /sys/fs/cgroup/memory.events` at
the end of a `run` command shows if it happened. With `-n 4` and 4.5 GB: 8575 passed, 24 skipped, in 9 min,
and the cache filled the rest of the memory.

The most seen in the runs below was 2.1 GB, with eight Vitest workers.
Three phone browsers used up to 2.0 GB. Desktop browsers need more: with 4.5 GB, three parts of
`chromium,firefox` (six browsers) ended 26 tests with "Target crashed". Run one of the two projects at
a time, in two parts: all their tests pass so.

## Measured on 2026-12-23

The same tests at the same commit, all passed on both:

- **Server:** Xeon E5-2640 v4 (10 cores, 20 threads, 2.4 GHz, up to 3.4), 8 GB, SSD, Debian 13. It ran
  other services, at a load below 1.
- **Laptop:** Core i5-8250U (4 cores, 8 threads), otherwise idle.

| Sample | Laptop | Server |
|--------|--------|--------|
| One unit test file, one worker | 28 s | 26 s |
| `src/components` unit tests (1800) | 173 s, 4 workers | 58 s, 8 workers |
| Python: `command`, `dimensions`, subtitle routes (557) | 42 s, 5 workers | 15 s, 10 workers |
| Two phone browser test files (24 tests), one browser | 2.0 min | 2.1 min |
| Four phone browser test files (37 tests) | 4.3 min, one browser | 2.4 min, three browsers |
| The turned preview and the settings walk, in WebKit and Firefox (3 tests) | | 1.3 min, three browsers |
| `setup` from nothing, with the Playwright image there | | 57 s |

- One test is **not** faster there. The gain is from more tests at once: about 3 times for the unit and
  Python tests.
- The browser tests gain less, because a part takes as long as its slowest file. `E2E_SHARD` splits by
  file and by screen of the accessibility gate.

## What the first tries showed

- **Python tests skipped without an error** (102 of 557): the container had no FFmpeg on its `PATH`.
  The script sets `PATH` and `REFRAME_TEST_TOOLS_DIR`. Read pytest's *skipped* count: here it is 1,
  for libplacebo, which needs a Vulkan driver.
- **WebKit runs directly.** On a distribution that Playwright has no WebKit for, it needs a separate
  container; the image here has it.
- **Two browser runs cannot share a checkout.** Each builds `frontend/dist` first, which empties it
  under the other. So each part has its own git worktree in `~/reframe-tests/partN`.
- The benchmarks do not run there.

## A Windows computer

The tests also run in a WSL2 distribution with Docker and git, whose user is in the `docker` group.
`HOST` is the SSH login of Windows. Nothing listens in the distribution, and it needs no key:

```sh
REMOTE_TESTS_WSL=Debian scripts/remote-tests.sh HOST setup
```

These are Linux tests: they check nothing of Windows. WSL gets half of the computer's memory.

## Two computers at once

Give each computer a part of the suite and a lock of its own. The parts are those of CI
(`.test_durations`):

```sh
scripts/remote-tests.sh HOST run 'uv run pytest -q -n 4 -m "not needs_gpu and not benchmark" --ignore=packages/reframe/tests/remote/test_shared_queue_real.py --splits 2 --group 1 --snapshot-warn-unused'
```

Run `packages/reframe/tests/remote/test_shared_queue_real.py` on its own with `-n 1`, on the faster
computer: four of its encodes at once need more than 4.5 GB. Use the same `--ignore` for each part, or
the parts do not fit together. The tests of all the runs must add up to those of the whole suite.

The first half of the suite has previews of 4K video: with 4 workers it once ran out of 4.5 GB, with 3 it
needs 3.7 GB.

## NVIDIA

`REMOTE_TESTS_GPU=1` gives the container the NVIDIA card. The computer needs the NVIDIA Container
Toolkit. Run GPU tests one at a time:

```sh
REMOTE_TESTS_GPU=1 scripts/remote-tests.sh HOST run 'uv run pytest -q -n 0 -m needs_gpu -k nvenc'
```

The FFmpeg build decides which driver NVENC needs. Checked on 2026-12-23 with a GeForce GTX 1050 Ti
and driver 580.159.04:

| Build | `h264_nvenc`, `hevc_nvenc` |
|-------|----------------------------|
| 9.1, the default pin | Refused: "The minimum required Nvidia driver for nvenc is 610.00 or newer" |
| 8.1 and 7.1 of 2026-07-31 | Work. The builds start only with `LD_LIBRARY_PATH=<build>/lib` |

For more checks on a card see
[scripts/README.md](../scripts/README.md#an-nvidia-test-machine).
