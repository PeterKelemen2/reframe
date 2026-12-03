# 0118 — A lossless surround track made stereo is a warning

- Status: accepted
- Date: 2026-11-26
- Steps: C-8, F-6

## Context

[0109](0109-stale-track-names-and-lossless-downmix.md) item 3 made `audio.lossless_downmix`
an info note: the default preset asks for a downmix, and info is the severity of the other
audio notes. The Workspace critique of 2026-11-26 looked at a season of lossless remuxes with
the default preset "H.265 MKV 1080p": a TrueHD 5.1 or DTS-HD MA 5.1 track is written as AAC
Stereo at 160 kb/s, and the Summary shows it only in the grey "2 notes" line. For a person who
encodes lossless remuxes, losing the surround channels and the lossless codec at once is a
surprise (PRODUCT.md principle 2, "Never surprise the output"), not a detail.

## Decision

1. `audio.lossless_downmix` is a **warning** when a lossless source track with 6 or more
   channels (5.1, 7.1) is written by a lossy encoder with 2 or fewer channels (stereo, mono,
   Dolby Pro Logic II). Any other lossless downmix (7.1 → 5.1, stereo → mono) stays **info**.
2. The message names the source and the output, with the written bitrate when there is one:
   "Audio track 1: lossless 5.1 (TrueHD) is downmixed to AAC Stereo at 160 kb/s." The fixes
   do not change: pass the track through when the container can copy the codec, keep the
   source layout when the encoder can write it.
3. A warning does not block the queue. `ValidationIssue.severity` keeps its values and the
   issue is not persisted, so there is no schema change.

## Consequences

- The default preset on a lossless 5.1 source shows two warnings per track (this one and
  `metadata.name_stale` when the title names the source) and no note for the downmix.
  `reframe plan` prints it as a warning.
- The queue guard and the Summary count it with the warnings.

## Plan changes

- `05-core.md` §C-8 (Output truth).
- `03-features.md` §Audio (output tracks).
