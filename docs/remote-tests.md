# Tests on another computer

`scripts/remote-tests.sh` runs the test suites on another Linux computer over SSH. Use it when your
own computer is slow or busy: under load, some tests go over their time limits (5 s for a unit test,
2 or 5 min for a browser test) without a defect.

## What the other computer needs

- x86-64 Linux, Docker, git, and an SSH login with a key. The user must be in the `docker` group.
- About 4 GB of disk (the images 2.7 GB, `~/reframe-tests` 1.3 GB), and 3.5 GB of free memory.

Nothing else is installed on it. Everything runs in a container from Playwright's image, which has
Node and the browsers, WebKit included. The script adds uv, the pinned FFmpeg, MKVToolNix, zsh and
fish.

## Use

`HOST` is a name from your `~/.ssh/config`.

```sh
scripts/remote-tests.sh HOST setup                 # after each commit you want to test
scripts/remote-tests.sh HOST run 'uv run pytest -q -n 10 -m "not needs_gpu and not benchmark"'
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

The container gets at most 16 CPU threads and 3.5 GB of memory, and gives way when other programs want
the CPU. Change this with `REMOTE_TESTS_CPUS` and `REMOTE_TESTS_MEMORY`. Run one command at a time:
each has its own container with its own limit.

Memory is what runs out first. The most seen in the runs below was 2.1 GB, with eight Vitest workers.
Three phone browsers used up to 2.0 GB, so more than three or four at once need a higher limit.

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
- The whole suites were not measured.

## What the first tries showed

- **Python tests skipped without an error** (102 of 557): the container had no FFmpeg on its `PATH`.
  The script sets `PATH` and `REFRAME_TEST_TOOLS_DIR`. Read pytest's *skipped* count: here it is 1,
  for libplacebo, which needs a Vulkan driver.
- **WebKit runs directly.** On a distribution that Playwright has no WebKit for, it needs a separate
  container; the image here has it.
- **Two browser runs cannot share a checkout.** Each builds `frontend/dist` first, which empties it
  under the other. So each part has its own git worktree in `~/reframe-tests/partN`.
- The GPU tests (`needs_gpu`) and the benchmarks do not run there. For NVIDIA see
  [scripts/README.md](../scripts/README.md#an-nvidia-test-machine).
