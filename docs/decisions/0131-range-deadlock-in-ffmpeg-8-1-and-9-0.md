# 0131 — The range deadlock of FFmpeg 8.1 and 9.0 stays; the builder keeps its range

- Status: accepted
- Date: 2026-12-22
- Steps: C-7, Q-1.2

## Context

The command builder writes a range with an encoded video as `-ss S -i source … -ss 0 -t D`:
the input seek, an output `-ss 0` that drops what copied streams and external subtitles have
before 0 ([0013](0013-command-builder-details.md) "Follow-up"), and an output `-t`, which also
cuts copied chapters (0013 item 1). With video and two audio tracks, FFmpeg 8.1 and 9.0
deadlock now and then on that command, after the output header, with no CPU time
(`testdata/README.md`, "A range can deadlock FFmpeg 9.0.2"). Measured on the `av-offset`
fixture, 800 runs each, 8 at a time:

| FFmpeg | Hangs |
|--------|-------|
| BtbN n8.1.3-9 (`compat`, `override-test`) | 17 |
| BtbN n8.1.3-1018 (autobuild-2026-11-30) | 12 |
| BtbN n8.1.4-43 (autobuild-2026-12-21) | 12 |
| BtbN n9.0.2-17 | 20 |
| BtbN n9.1-7 (`default` since [0130](0130-pin-ffmpeg-9-1.md)), n9.1-55, Arch n9.1 | 0 |

It needs the input seek, the output `-ss` and an output end together: without any one of them,
or without the video or the second audio track, it never hung. `-to` instead of `-t` hung (19),
and so did an input `-t` next to the output `-t` (20 on 8.1.3, 18 on 9.0.2).

An input `-t` alone never hung (0 on 8.1.3 and 9.0.2), but it is not the same range: FFmpeg
cuts a decoded stream that starts after the seek point at `D` after its own first frame. The
`av-offset` video starts 0.32 s into the output, so the output ran to 4.04 s instead of 3.72 s
(93 video packets instead of 85); the audio ended where it should. An input `-t` also does not
cut copied chapters (0013 item 1).

## Decision

The builder keeps `-ss 0 -t D` as output options. The default build (9.1) does not hang. With
`compat` (8.1) or a 9.0 that the user chooses, such a job can stall; the queue's watchdog
stops it after `STALL_AFTER` (10 minutes) and the user can run it again.

`test_align_av_start_starts_every_stream_at_zero_in_sync[mkv-0.3]` skips with FFmpeg 8.1 and 9.0
(the CI job that tests the override path runs 8.1), so a known FFmpeg bug does not fail CI now
and then. The other ranges of that job still run.

## Consequences

- `compat` users keep a small chance of a stalled range encode (about 2 % of such runs on the
  fixture). Re-pin `compat` when an 8.1 build without the deadlock exists; check it with the
  loop of this record's table.
- If stalls are reported, a filter-based range end (`trim` / `atrim` on each encoded stream
  instead of the output `-t`) is the next thing to try; the chapters would then come from the
  chapter file, which the builder can already write cut to the range.

## Plan changes

None: the builder does what 05 §C-7 and 0013 say.
