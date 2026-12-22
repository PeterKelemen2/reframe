# 0138 — The user docs are for readers who know video basics

- Status: accepted
- Date: 2026-12-22
- Steps: Q-8

## Context

The plan wrote the pages for people who do not know Reframe's code or FFmpeg. The pages took that
as "knows nothing about video": they explain words like codec, job and preset again on many pages,
and state what the screen already shows. The owner finds them too long (2026-12-22). They hold no
typical AI vocabulary; the length is repetition and padding.

They were written in Simplified Technical English (`ste-writing`). Its rules against contractions
and long sentences can make a text longer.

## Decision

1. The reader knows video basics, as a HandBrake user does (codec, container, bitrate, HDR). The
   pages explain only Reframe's own terms, once, in `index.md`, and an FFmpeg term where it is
   needed.
2. Brevity comes before the rules of Simplified Technical English. The skill
   `.claude/skills/user-docs/` has the rules for `docs/user/` and the README, and a script that
   lists the facts a rewrite removed.
3. The pages are trimmed in steps: `audio-and-subtitles.md` and `queue.md` first, the others after
   the owner has read these two.

## Consequences

- A complete beginner has to look up some words elsewhere.
- Until all pages are trimmed, they differ in how much they explain.

## Plan changes

`09-quality-and-release.md` (Q-8, the reader). `CLAUDE.md` and `PRODUCT.md` point to the skill.
