# Chapters, tags and range

Set the chapters and tags of the output, or encode only a part of a file.

## Keep or remove chapters

The output keeps the chapters of the source. To remove them, turn off **Create chapter markers** on
the **Chapters** tab.

The table shows the chapters that the output gets. You can change only their names. You cannot add
or delete one chapter, or change its times.

## Rename chapters

On the **Chapters** tab, type the new text in the chapter's **Name** field and press Enter. If the
name differs from the source, **Source:** shows the old one. Clear the field to get the source name
back, or the number name of a generated chapter, for example **Chapter 3**.

To change all names, click **Reset names** and choose **To Chapter 1, Chapter 2, …** or **To the
source names**.

In a [group](batch.md), **Chapter names** sets the names for every file: **From each file** or
**Chapter 1, Chapter 2, …**. To type a name for one file, set **Apply edits to** to **This file
only**.

## Make chapters for a file that has none

On the **Chapters** tab, turn on **Generate chapters** and type the number of minutes in **every …
min**. The default is 5. The switch shows only when the source has no chapters.

Reframe merges a very short last chapter into the one before it. The maximum is 1000 chapters. If
your interval makes more, an error shows with a button that sets a longer interval.

## Import names from a file

On the **Chapters** tab, click **Import…** and choose a chapter file. Reframe takes only the names,
in order, and ignores the times.

In the web app, the file must be on the server, in a folder that the server allows. You cannot
upload one from your own computer.

| Format | What it looks like |
|---|---|
| CSV | One line for each chapter: the number, a comma, the name |
| OGM text | Lines such as `CHAPTER01=00:00:00.000` and `CHAPTER01NAME=Intro` |
| Matroska XML | An XML chapter file, as MKV tools use |

The file can be 4 MiB at most. If a message says that the number of chapters or their times differ
from the output, check the names.

## Export the chapters

On the **Chapters** tab, click **Export** and choose a format. The file has the chapters of the
output, after your changes. In the web app, the browser downloads it.

| Format | Holds |
|---|---|
| **CSV** | Numbers and names |
| **OGM text** | Also the start times |
| **Matroska XML** | Also the start and end times |

To use the names of one episode for another, export them from the first and import them into the
second.

## Tags

The **Tags** tab has the fields **Title**, **Actors**, **Director**, **Release date** (in any
format), **Comment**, **Genre**, **Description** (short) and **Plot** (a longer summary of the
story).

Under each field, **Written:** shows what the output gets, and **Source:** shows what the source
has.

A tag can use variables, for example the episode number. Type `{` in a field for the list. See
[Name templates](output-and-naming.md#name-templates). Each tag can have 3000 characters at most.

### Where the values come from

The fields start empty, unless your preset has tags. What the output gets depends on **Passthru
common metadata** on the **Summary** tab, which is on by default:

| **Passthru common metadata** | Empty field | Filled field |
|---|---|---|
| On | The output keeps the tag of the source | Your text replaces the tag of the source |
| Off | The output has no such tag | The output gets your text |

When it is on, Reframe copies all tags of the source, not only the eight above.

To delete the tags of the source, turn it off, then type again each tag that you want to keep.

In a group, a tag applies to every file. For one file, choose **This file only** under
**Apply edits to**.

## Covers, fonts and other attachments

Reframe has no controls for cover pictures or attached fonts.

- A new file does not get the cover picture.
- A new file gets the fonts only when it is MKV and keeps an ASS subtitle track of the source.
- [Edit in place](remux-and-edit.md#edit-in-place) leaves covers and fonts as they are.

## Encode only a part

The range is the part of the source that goes into the output. Click the range button at the top of
the Workspace, which shows **Whole source** until you set a range. Then choose under **Encode**:

| Choice | What to set |
|---|---|
| **Chapters** | The first chapter in **From** and the last in **To**. Both are included. |
| **Seconds** | **Start** and **End**. An empty **End** goes to the end of the file. Type a time as `H:MM:SS.mmm`, `MM:SS` or seconds, for example `1:02:30`, `05:00` or `90.5`, and press Enter. |
| **Frames** | **From frame** and **To frame (not included)**. The first frame of the file is 0, so 0 to 25 gives the first 25 frames. On a video with a variable frame rate, frame numbers are approximate. |
| **Whole source** | Nothing. This removes the range. |

### What happens to the rest

- Audio and subtitles are cut to the same part.
- The output keeps the chapters that are inside the range, also in part. Their times start at 0
  again.
- When the video is encoded, the cut is exact to the frame. A subtitle line from a separate file
  that is on screen at the start of the range is dropped.
- When the video is copied (**Video passthrough**), the output can start some seconds early, because
  a copy can only start at a keyframe. Reframe shows no message about this.
- [Edit in place](remux-and-edit.md#edit-in-place) is not possible with a range.

In a group, a range is for the shown file only. To remove it from that file, click **Reset to
group**.

With the **Compatibility** FFmpeg build, a range with several audio tracks can stall. Reframe stops
the job after 10 minutes. The **Recommended** build does not have this problem. See [Getting
FFmpeg](ffmpeg.md#which-build-to-choose).

## Messages

| Message | What to do |
|---|---|
| "The range starts at …, after the end of the source" | Choose an earlier start, or click **Encode the whole source** |
| "The range ends at …, after the end of the source" | The encode stops at the end. Click **End at the end of the source** to clear the message |
| "The range is empty" | Set an end that is after the start |
| "The source does not say its frame rate" | Use **Seconds** or **Chapters** |
| "This is not a time" | Type the time in one of the formats above |
| "The … tag is … characters long" | Shorten the text to 3000 characters |
| "The … tag has a NUL character" | Click **Remove the NUL characters** |
