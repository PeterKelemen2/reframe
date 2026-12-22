# 0141 — NVENC AV1 has no weighted prediction

- Status: accepted
- Date: 2026-12-22
- Steps: C-4, C-6

## Context

`scripts/nvenc-report.py` ran again on the GeForce RTX 4060 after
[0140](0140-nvenc-choices-that-an-rtx-4060-refuses.md), with the same driver and both builds. The
fixes of 0140 work. Two GPU tests failed:

1. `av1_nvenc -bf 0 -weighted_pred 1`: `Weighted Prediction not supported`. H.264 and H.265 take it.
2. H.265 CQ 1 and 2 give the same file on the 320x240 test picture. At 1080p they differ, and CQ 1
   to 3 are within 0.5 % of each other, at the rate buffer that Reframe writes.

The first result also shows an error in 0140. It explained the 23 failed AV1 choices of the first
run as 2 lossless, 1 temporal filter and 20 levels. Weighted prediction was one of them too, so
the temporal filter probably did not fail in AV1.

## Decision

1. NVENC AV1 does not offer weighted prediction. A preset or job that has it gets
   `encoder.option_unknown` with a fix that removes it. No migration: advanced options are free
   keys in the documents.
2. The H.265 range of CQ 1 to 51 stays. The GPU test compares CQ 1 with CQ 5 for H.265.
3. The temporal filter keeps its condition (4 B-frames) in AV1 until a GPU shows more: with it the
   option works, and nothing shows yet in which presets and tunes it works without.
4. The report script has a new check, "av1 limits". It tries the temporal filter in every AV1
   preset and tune without a B-frame count, and with 0 to 4 B-frames, and the ten reserved levels.

## Consequences

- An AV1 job with the temporal filter and no B-frame count is encoded without the filter, with the
  warning `encoder.option_inactive`, although the GPU may be able to do it.
- The RTX 4060 is no longer available, and no other NVIDIA GPU at hand encodes AV1, so NVENC AV1
  testing is postponed with no date. The user docs say that NVENC AV1 has had little testing.
- To revisit when `scripts/nvenc-report.py` can run on an NVIDIA GPU with an AV1 encoder: the
  condition of the temporal filter in AV1, and the ten levels. The new check and the CQ 1 / 5
  comparison have not run on an NVIDIA GPU.

## Plan changes

None: the plan does not list these choices.
