# 0149 — The ARM claim gets tests

- Status: accepted
- Date: 2026-12-24
- Steps: Q-13

## Context

The README, `deployment.md` and `known-limits.md` offer Reframe for `linux/arm64`: the Docker image, and
a build from the source code, with software encoders.

- [0079](0079-q5-release-process.md) (task A) says "The arm64 binaries were not run (no aarch64 host, no
  emulation)". No later record has a run on ARM. `docs/release.md` asks for a start of the image on arm64
  after each release; no result is recorded.
- The release job builds the image on `ubuntu-24.04-arm`. Since
  [0094](0094-docker-image-without-ffmpeg.md) the image has no FFmpeg, so the build does not run FFmpeg
  either.
- M12 widened the claim. The recorded release list gives ARM the newest build of 7.1, 8.0, 8.1, 9.0 and
  9.1. [0139](0139-choose-any-ffmpeg-build.md) says "arm64 not tried".
- The tests of a fake build skip on every computer but `linux-x64`
  (`testing/reframe_testing/fetch_server.py`), and the cache keys of the workflows do not name the
  processor.

The owner asked for a plan, so that the claim can be backed.

## Decision

1. A new step Q-13 before v1.0.0, in no milestone. M12 and M13 do not wait for it.
2. One script checks an image. The same script runs in an emulated computer, in the release job and on a
   real device.
3. The first run is in a VM (`qemu-system-aarch64`): it needs no push and no administrator rights. Docker's
   `--platform linux/arm64` on an x64 host is not used: it needs QEMU registered in the host's kernel, and
   it runs on the host's kernel, whose page size is 4 KB.
4. GitHub's ARM runners give the lasting proof, because they run at each change and each release.
5. The docs name a device only after a run on it.

## Consequences

- Three more CI jobs for each pull request, and five for each week.
- A broken ARM image stops the tags of a release for both platforms.
- Speed on ARM stays unknown until the owner has a device.
- ARM desktop packages, 32-bit ARM and GPU encoders of ARM boards stay out.

## Plan changes

[09 §Q-13](../plan/09-quality-and-release.md#q-13-tests-on-arm) (new), and the release checklist in
[08](../plan/08-roadmap.md#release-checklist).
