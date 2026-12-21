# 0130 — The default FFmpeg build is n9.1

- Status: accepted
- Date: 2026-12-21
- Steps: Q-1.2, C-21

## Context

The `default` build in `tools/ffmpeg.toml` was BtbN `n9.0.2-17-g2a571b6068-20260930`
(`autobuild-2026-09-30-13-08`). With it, the command builder's command for a range with an
encoded video and two audio tracks deadlocks now and then: 20 of 800 runs of the
`av-offset` command hung, asleep with no CPU time (`testdata/README.md`, "A range can deadlock
FFmpeg 9.0.2"). The queue's watchdog stops such a job as stalled after 10 minutes, and
`test_align_av_start_starts_every_stream_at_zero_in_sync[mkv-0.3]` timed out in CI.

FFmpeg 9.1 does not hang: 0 of 800 runs each with BtbN `n9.1-55` and Arch's `n9.1`, and 0 of 800
with the build pinned here. BtbN builds only the 9.1 branch since mid-December, and its newest
month-end release is `autobuild-2026-11-30-12-45` (the retention rule of `tools/README.md`).

## Decision

The `default` build is BtbN `n9.1-7-gb19b76de55-20261130` from `autobuild-2026-11-30-12-45`,
release/9.1, GPL, shared libraries, for linux-x64, linux-arm64 and windows-x64. The SHA-256 of
each archive was computed and matched both the release's `checksums.sha256` and the API's
`digest`. `compat` and `override-test` stay on n8.1.3 (decision
[0093](0093-ffmpeg-download-and-build-choice.md)).

The NVENC driver minimum does not change: both builds' `libavcodec` contain `610.00`.

## Consequences

- The full suite with `REFRAME_REQUIRE_FFMPEG=1` on the new build failed 8 tests; 2 were load
  (they pass alone). The other 6 were changes in FFmpeg, recorded in `testdata/README.md`, and
  the captures made again (below) changed the expected versions, library names and the AAC
  options in 10 more:
  - The AMF encoders have a new private option, `qp_stats`: added to `custom_params.toml`.
  - A copied `svq1` stream in Matroska reads back again (only 9.0 cannot). It stays in
    `copy_except`, because a user may choose a 9.0 build.
  - A re-encoded stream no longer keeps mkvmerge's statistics tags. The stale-tag check stays
    for files from older FFmpeg; its test writes such tags itself.
  - Where encoded audio starts after an input `-ss` moves within one frame (0.700 → 0.695); the
    sync marks are the same. The test allows one frame, as for MP4.
  - A `-progress` start-up block says `speed=0x` where n9.0.2 said `N/A`. The parser reads a
    speed that is not above 0 as unknown, so the queue does not show "0.00x" at the start.
- The native AAC encoder's default coder is `nmr` (new in 9.1, with `aac_rc`, default CBR)
  instead of `twoloop`. Reframe sets only the bit rate, so every AAC track it encodes now uses
  the new coder. The tests that read AAC output pass; nobody has listened to the difference.
- The fake FFmpeg's captures were made again with n9.1-7. The hardware captures (`hw_*`,
  `detect_*`) need their GPUs and are still from n9.0.2 on the AMD and NVIDIA test machines;
  `library_strings.json` confirms their texts in n9.1-7. Make them again on those machines.
- Not checked on Windows: the Windows archive's checksum only. The Detelecine crash of BtbN
  n9.0.2 win64 (`docs/status.md`) is to be checked again with n9.1 in the next Windows run.
- The pin should stay downloadable until about 2028-11.

## Plan changes

None: the plan does not name an FFmpeg version. `tools/README.md`, `docs/status.md` (Q-1.2) and
`docs/user/ffmpeg.md` (the example log lines) say n9.1.
