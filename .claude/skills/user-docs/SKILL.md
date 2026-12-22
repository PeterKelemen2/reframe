---
name: user-docs
description: How to write Reframe's user docs (docs/user/ and README.md) in as few words as possible, and how to trim existing pages without losing facts. Use it before you write or change text in those files, including the page update that goes with a code step, and when asked to clean up, shorten or de-slop documentation (/user-docs [paths]).
argument-hint: "[pages to clean up]"
---

# User docs

People open these pages in the middle of a task, to find one fact. Every sentence that does not
help them hides the one that does. Use the fewest words that keep the facts and stay clear.

For these files, this skill replaces `ste-writing`. The plan, decision records and code comments
are out of its scope.

## The reader

Knows video basics, as a HandBrake user does: codec, container, track, bitrate, lossless, HDR,
frame rate, burned-in subtitles. Does not know Reframe, its code, or FFmpeg's options and
messages.

- Never define a video basic.
- Define Reframe's own terms (job, group, preset, source, output) only under "Words in these pages"
  in `docs/user/index.md`. A page about one of them may say what it is in its first sentence.
- Give an FFmpeg or Matroska term a few words, once, on the page that is mainly about it:
  "**Dispositions** (the track's flags)".

## What to cut

Test each sentence: if it were gone, would a reader do something wrong, or fail to find something?
If not, delete it.

| Cut | Example |
|---|---|
| Text about the page | "This page tells you how to…", "The table below shows…" |
| What the control's name already says | "**Open queue**: shows the queue" |
| What the screen shows at that moment | "A new row shows.", "The encode begins.", "The button turns grey." |
| The obvious consequence | "FLAC is lossless, so it has no bitrate", "The viewer cannot turn burned-in subtitles off" |
| The same fact again, as its opposite or in other words | "You cannot change it" after "read-only" |
| A fact that another page owns | One link to that page |
| A step that only opens what the next step names | "Open the **Audio** tab." before "On the **Audio** tab, click…" |
| An example of something already clear | "for example a NAS" the second time |
| Reassurance and comment | "Do not worry", "This is useful when…" |
| A closing summary | |

## What to keep

Short is not the goal if the reader then gets it wrong. Keep:

- what a reader would **not** expect: no confirmation, no undo, lost data, a setting that does not
  apply, a control that appears only sometimes;
- defaults, limits, units, ranges, and which way a number goes ("lower is better");
- differences between the desktop app and the web app, or between Linux and Windows;
- control names and messages exactly as the app shows them: readers search for them;
- hedges that carry a fact. "Usually works" must not become "works";
- a reason, if without it the reader would ignore the instruction. One clause is enough;
- the words that a reader would search for. The Help search shows a section only if it has every
  word of the query, unless no section does.

## How to say it

- Start with the fact or the action, not with its background.
- Address the reader with an imperative: "Click **Retry**", not "You can click **Retry**".
- Plain words, active voice, present tense, one name for one thing. Contractions are allowed.
- Do not split a sentence only to make it short, if the two halves then repeat a subject.
  Do not join two unrelated facts.
- Drop "that", "the" and "of the" where the sentence reads well without them. Do not write
  telegram style: "Click button, choose file".
- Put a condition before its instruction: "If the timing is off, set **Time offset**."

| Not | But |
|---|---|
| in order to; make sure that; in place of | to; check that; instead of |
| at the same time; at the moment when | at once; when |
| is able to, has the ability to | can |
| without a new encode; take a track over as it is | without re-encoding; copy a track |
| The file that you open; the settings of the job | The file you open; the job's settings |
| X is not available while Y | You can't X while Y |

Never write AI filler:

- **Words**: leverage, utilize, seamless, robust, powerful, comprehensive, streamline, effortless,
  intuitive, crucial, key (as an adjective), ensure, facilitate, delve, dive into, unlock, empower,
  elevate, landscape, journey, under the hood, out of the box, first-class, "simply", "just",
  "easily".
- **Openers**: "It is important to note that", "Note that", "Keep in mind", "Whether you are…",
  "When it comes to", "Additionally", "Furthermore", "Moreover".
- **Patterns**: "not just X, but Y"; "X, never Y" as a slogan; three adjectives or examples where
  one is enough; a rhetorical question; a bold label on each bullet that the bullet then repeats;
  an em dash where a comma, a colon or a full stop works.

A banned word stays if it is the app's own text.

## Structure

- Under a title or heading, start with content. An introduction is one or two sentences: what the
  page covers, if the title does not say it, and where to go instead.
- **Steps**: a numbered list only for two or more actions in order. Put the actions in one place
  on the screen in one step. One action is a sentence.
- **Bold**: only for text that the app shows, such as a control's name. Not for labels, and
  not for emphasis, except a warning that data is lost.
- **Tables**: for values that a reader looks up. A cell is a phrase, not a sentence with "This".
  Drop a column that repeats another or is mostly empty. A table with one row is a sentence.
- One fact has one home. Other pages link to it.
- Keep headings as they are: they are link targets. If you must change one, `grep` for its anchor
  in `docs/`, `docker/`, `frontend/` and the README.
- Keep to what GitHub, the app and the docs site all show: no raw HTML in `docs/user/`, no `{{`.
  Wrap at 100 characters.

## Clean-up run

Input: the pages in the arguments. With none, the files in scope that this branch changed.

1. Read `docs/user/index.md` and the whole page before you change it. Rewrite section by section:
   cut first, then shorten what is left.
2. Do not add facts, and do not correct any. If a statement looks wrong, or two pages disagree,
   check the app's code. Report it to the user as its own item, not as part of the trim.
3. Check what the page lost:

   ```sh
   # add --base main for commits
   uv run python .claude/skills/user-docs/scripts/lost_facts.py docs/user/PAGE.md
   ```

   It lists the headings, links, control names, code, quoted messages and numbers that are gone
   from the page, and those that are new. For each one gone: was it padding, or is it on the page
   you link to? If neither, put it back. New ones should be rare. The script cannot see a lost
   sentence without such a mark, so also read `git diff --word-diff` once for conditions and
   exceptions.
4. In `frontend/`: `npx vitest run plugins/help.test.ts src/composables/useShortcuts.docs.test.ts`,
   and `npm run build:web`, which fails on a dead link or anchor.
5. Report the word count before and after for each page, and any fact you removed on purpose.

There is no target length. A page that is already short stays as it is.

## Examples from these pages

> **Before.** This page helps you set the audio and subtitle tracks of one job. A job is one source
> with its settings. To let Reframe choose the tracks for every new job, see [Choose tracks
> automatically](track-defaults.md).
>
> **After.** These tabs set the tracks of one job. To set them for every new job, see [Choose tracks
> automatically](track-defaults.md).

> **Before.** If the message does not show, the container of the output cannot hold this codec (the
> format of the track). Reframe then encodes the track with the **Fallback encoder** of that row.
>
> **After.** If the container cannot hold the codec, Reframe encodes the track with the row's
> **Fallback encoder**.

> **Before.** 1. Open the **Audio** tab. 2. Click **Add track**. 3. Click the surround source track.
> A new row shows. 4. Set **Action** of the new row to **Encode**. 5. Set **Encoder** to **AAC**.
>
> **After.** 1. On the **Audio** tab, click **Add track** and choose the surround track. 2. In the
> new row, set **Action** to **Encode** and **Encoder** to **AAC**.

Too short, because the exception is lost:

> **Before.** **Cancel** ends the job and deletes its unfinished output. Reframe does not ask first.
>
> **Wrong.** **Cancel** ends the job.
>
> **Right.** **Cancel** ends the job and deletes its unfinished output, without asking.
