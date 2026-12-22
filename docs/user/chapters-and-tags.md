# Chapters, tags and range

This page helps you set the chapter markers and the file information of the output. It also shows
you how to encode only a part of a file.

Chapters are markers in a file. A player uses them to jump to a scene. Tags are information about
the whole file, for example its title.

## Keep or remove chapters

The output keeps the chapters of the source. To remove them:

1. Open the **Chapters** tab.
2. Turn **Create chapter markers** off. The output gets no chapters.

The table shows the chapters that the output gets, with **Start**, **Duration** and **Name**. You
can change only the names. You cannot add or delete one chapter, or change its times.

## Rename chapters

To rename one chapter:

1. Open the **Chapters** tab.
2. Type the new text in the **Name** field of the chapter.
3. Press Enter, or click elsewhere.

The source name shows under the field as **Source:** when the two names differ. If you clear the
field, the name from the source comes back. A generated chapter gets its number name again, for
example **Chapter 3**.

To number all chapters, click **Reset names** and choose **To Chapter 1, Chapter 2, …**. To get the
names of the source back, click **Reset names** and choose **To the source names**.

In a [group](batch.md), **Chapter names** sets the names for every file. Choose **From each file**
or **Chapter 1, Chapter 2, …**. To type a name for one file, set **Apply edits to** to **This file
only**.

## Make chapters for a file that has none

1. Open the **Chapters** tab.
2. Turn **Generate chapters** on. This switch shows only when the source has no chapters.
3. Type the number of minutes in **every … min**. The default is 5.

Reframe merges a very short last chapter into the one before it. The maximum is 1000 chapters. If
your interval makes more, an error shows with a button that sets a longer interval.

## Import names from a file

Import takes only the names. It ignores the times in the file, and applies the names in order.

1. Open the **Chapters** tab.
2. Click **Import…**.
3. Choose a chapter file.

In the desktop app, you choose a file on your computer. In the web app, you choose a file on the
server, in a folder that the server allows. You cannot upload a file from your own computer.

Reframe reads these formats:

| Format | What it looks like |
|---|---|
| CSV | One line for each chapter: the number, a comma, the name |
| OGM text | Lines such as `CHAPTER01=00:00:00.000` and `CHAPTER01NAME=Intro` |
| Matroska XML | An XML chapter file, as MKV tools use |

The file can be 4 MiB at most. A message tells you when the number of chapters or their times differ
from the output. Check the names then. If the import fails, the message gives the reason, for
example a bad line.

## Export the chapters

1. Open the **Chapters** tab.
2. Click **Export**.
3. Choose **CSV**, **OGM text** or **Matroska XML**.

Reframe saves a file with the chapters of the output, after your changes. In the web app, the
browser saves it as a download. CSV holds numbers and names. OGM text also holds the start times.
Matroska XML holds the start and end times.

To use the names of one episode for another, export them from the first and import them into the
second.

## Tags

The **Tags** tab has these fields:

| Field | Use it for |
|---|---|
| **Title** | The title of the film or episode |
| **Actors** | The actors |
| **Director** | The director |
| **Release date** | The date of release, in any format |
| **Comment** | A free comment |
| **Genre** | The genre |
| **Description** | A short description |
| **Plot** | A longer summary of the story |

Under each field, **Written:** shows what the output gets, and **Source:** shows what the source
has.

A tag can use variables, for example the episode number. Type `{` in a field for the list. See
[Name templates](output-and-naming.md#name-templates). Each tag can have 3000 characters at most.

### Where the values come from

The fields start empty, unless your preset has tags. The **Passthru common metadata** switch is on
the **Summary** tab, and it is on by default.

| **Passthru common metadata** | Empty field | Filled field |
|---|---|---|
| On | The output keeps the tag of the source | Your text replaces the tag of the source |
| Off | The output has no such tag | The output gets your text |

With the switch on, Reframe copies all tags of the source, not only the eight above.

To delete the tags of the source:

1. Open the **Summary** tab.
2. Turn **Passthru common metadata** off.
3. Open the **Tags** tab.
4. Type again each tag that you want to keep.

In a group, a tag applies to every file. For one file, choose **This file only** under
**Apply edits to**.

## Covers, fonts and other attachments

Some files hold extra items: a cover picture, or the fonts that subtitles use. Reframe has no
controls for them.

- A new file does not get the cover picture.
- A new file gets the fonts only when it is MKV and keeps an ASS subtitle track of the source. ASS
  is a subtitle format with its own styles.
- [Edit in place](remux-and-edit.md#edit-in-place) leaves covers and fonts as they are.

## Encode only a part

A range is the part of the source that goes into the output. Use it to make a short sample, or to
cut off the credits.

The range button is at the top of the Workspace. It shows **Whole source** and the length until you
set a range.

To encode some chapters:

1. Click the range button. The **Range** box opens.
2. Choose **Chapters** under **Encode**.
3. Choose the first chapter under **From**.
4. Choose the last chapter under **To**. Both chapters are included.

To encode a time span:

1. Click the range button.
2. Choose **Seconds** under **Encode**.
3. Type the time in **Start**. Press Enter.
4. Type the time in **End**, or leave it empty to go to the end. Press Enter.

Type a time as `H:MM:SS.mmm`, `MM:SS` or seconds, for example `1:02:30`, `05:00` or `90.5`.

To encode by frame numbers:

1. Click the range button.
2. Choose **Frames** under **Encode**.
3. Type the first frame in **From frame**. The first frame of the file is 0.
4. Type the end in **To frame (not included)**.

The **To frame** is not encoded: 0 to 25 gives the first 25 frames. On a video with a variable frame
rate, frame numbers are approximate.

To go back to the full file, choose **Whole source**. **Undo** also reverses a range change.

### What happens to the rest

- Audio and subtitles are cut to the same part.
- The output keeps the chapters that are inside the range, also in part. Their times start at 0
  again.
- When the video is encoded, a subtitle line from a separate file that is on screen at the start of
  the range is dropped.
- When the video is encoded, the cut is exact to the frame.
- When the video is copied (**Video passthrough**), the output can start some seconds early. A copy
  can only start at a keyframe, a full picture that the video stores now and then. Reframe shows no
  message about this.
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
