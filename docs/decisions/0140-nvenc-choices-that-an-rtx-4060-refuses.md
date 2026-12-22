# 0140 — NVENC choices that an RTX 4060 refuses

- Status: accepted
- Date: 2026-12-22
- Steps: C-4, C-6

## Context

`scripts/nvenc-report.py` ran for the first time on an NVIDIA GPU: a GeForce RTX 4060 with driver
620.85.02, on Linux, with the `default` and `compat` builds. Until then only a GTX 1050 Ti was
checked, which has no AV1 encoder. The results are in `testdata/README.md` ("NVENC on Linux").
Reframe offered three things that this GPU refuses, so the job failed:

1. The temporal filter (`tf_level`) without 4 B-frames, in every codec.
2. The **Lossless** tune of NVENC AV1.
3. Ten AV1 levels (2.2, 2.3, 3.2, 3.3, 4.2, 4.3, 7.0 to 7.3). FFmpeg lists them, but AV1 reserves
   the numbers and defines no limits for them. The log names only the first of the 23 failed AV1
   choices; that the levels are among them is inferred from the count.

**Correction** (second run, [0141](0141-nvenc-av1-has-no-weighted-prediction.md)): item 1 is proved
for H.264 and H.265 only. In AV1 the temporal filter probably works without 4 B-frames. The
decision stays until a GPU has shown it.

## Decision

1. `tf_level` requires `bf` = 4, the highest value of that option. As for weighted prediction, the
   option is not written without it, and `encoder.option_inactive` offers to set it.
2. NVENC AV1 offers neither **Lossless** nor the ten levels.
3. No migration and no `schema_version` bump. `tune` and `level` are free text in the documents, so
   every version of Reframe loads the old values. A preset or job that has one gets
   `encoder.tune_unsupported` or `encoder.level_unsupported` with a fix. A migration would turn a
   lossless job into a lossy one without a message.

## Consequences

- **Off** of the temporal filter is not written without 4 B-frames either, with the same warning.
- To revisit: run the script again on the RTX 4060. It now prints every failed choice with NVENC's
  own message, and the file sizes at the lowest CQ values: H.265 CQ 1 and 2 gave the same file
  there, and the reason is not known.

## Plan changes

None: the plan does not list these choices.
