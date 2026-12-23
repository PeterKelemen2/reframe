# Open files and folders

A source is a video that is open in **Sources** in the **Workspace**.

## Open files

1. Click **Open files…** in **Sources**, or press Ctrl+O.
2. In the desktop app, choose one or more files. In the web app, choose a folder under **Places**,
   select the files (Ctrl+click or Shift+click for more than one) and click **Open**.

The tabs show the first of the files. A file that is already open is not added again.

If the files make a group, the first file opens on its own. Click **Edit group** to change them all
together. The button **Add … files to queue** (or **episodes**) always adds the whole group. To add
only one file of a group, use the arrow next to it (see [Queue](queue.md#add-a-job)).

## Open a folder

1. Click **Open folder…** in **Sources**.
2. In the desktop app, choose the folder. In the web app, go into the folder, then click **Choose
   this folder**.

Reframe opens the video files directly in the folder. To include the subfolders, click the small
arrow next to **Open folder…** (**More ways to open a folder**), then **Open a folder and its
subfolders…**.

If files of the folder make a group, for example a season, the largest group opens for editing. If
not, the first file opens. See [Encode a season](batch.md).

## Drag and drop, and Open with

These work in the desktop app only.

Drag files or folders from your file manager into the window while the **Workspace** is open.
Reframe reads a dropped folder without its subfolders.

You can also use **Open with** in your file manager for `.mkv`, `.mp4`, `.m2ts`, `.ts`, `.avi`,
`.mov` and `.webm` files. If Reframe already runs, the same window opens the files. A season opened
this way does not open as a group: click **Edit group**. With the AppImage, first add Reframe to the
application menu (see [Settings](settings.md#application-menu)).

## Choose files in the web app

The web app shows only the server's files. You cannot upload a file, or drag one into the browser.

| To | Do this |
|---|---|
| Go to another place | Click a **Media folder** under **Places**. |
| Open a folder | Click it. |
| Go up | Click **Up one folder**, or a part of the folder path at the top. |
| Go to a path that you know | Type it in **Path**, then click **Go**. |
| Select several files | Ctrl+click adds or removes a file. Shift+click selects a range. |
| Open one file at once | Double-click it. |

Open your videos from a **Media folder**. An **Output folder** is where the server writes. A file
there does not open unless the folder is also a media folder. You cannot go above the top folder of
a place.

**Choose this folder** takes the folder that the window shows, so go into the folder first. The
window does not show hidden files or folders (names that start with a dot).

## Which files a folder shows

A folder, and the file window of the web app, show these video types:

`mkv`, `mp4`, `m4v`, `mov`, `avi`, `webm`, `ts`, `m2ts`, `mts`, `mpg`, `mpeg`, `vob`, `wmv`, `asf`,
`flv`, `ogm`, `ogv`, `3gp`, `divx`, `mxf`

When you open a folder, Reframe also leaves out hidden files and unfinished outputs (names that
contain `.part.`). In the desktop app, a file that you choose yourself can have any type: Reframe
tries to read it.

## The Sources list

Files with the same tracks become a group, which shares one set of settings. Reframe compares the
tracks, not the names, so two different films can form a group.

| You see | It means |
|---|---|
| The group name, a number of files and **Same tracks** | A group. Click the arrow to hide or show its files. |
| **Edit group** | Click it to change all files of the group at once. |
| **Editing** | The tabs edit this group. |
| Lines under a file, such as an extra track | A **Near match**: the file is in the group but differs a little. |
| **Other files** | The files that are in no group. |
| An icon on a row | The file is in a job that waits, runs or is paused in the [Queue](queue.md). |
| **The file changed or is gone since it was read.** | Click **Read it again**. |

A warning about a file also shows on its row. For group work, such as **Apply edits to** and **Check
group**, see [Encode a season](batch.md).

## Remove a file

1. Point to the file and click its × button, or select the file and press Delete. On a phone or a
   touch screen, tap the file's **…** button, then **Remove**.
2. Click **Remove** to confirm, or **Keep** to cancel.

This does not delete the file from your disk, and it does not remove jobs from the queue. To remove
all files of a group, select the group row and press Delete, or use its **…** button, then
**Remove**.

## Copy settings to another file

You can copy one part of the settings from one file to another: dimensions, filters, video, audio,
subtitles, chapter options, tags or output naming.

1. Open the first file on its own, or edit a group.
2. Right-click the file or the group row, or tap its **…** button, and click a copy item, for
   example **Copy audio settings**. The copy items are dimmed on every other row.
3. If you still need the first file, add it to the queue. Its settings are lost when another file
   opens.
4. Right-click the other file or group, or tap its **…** button, and click the paste item, for
   example **Paste audio settings**.

Reframe opens the target and fits the copied settings to its tracks. **Undo** takes the paste back.
A new copy replaces the old one. A reload of the web app clears it.

## Which edits are kept

Reframe keeps the settings of a file that is open on its own only while the tabs show that file.
Before you show another file, add the job to the queue. A [preset](presets.md) also keeps many
settings, but not the range or the tracks that you changed by hand. **Undo** does not bring the lost
settings back.

| What you do | What happens to the settings |
|---|---|
| Show another file, or open more files, while one file is open on its own | The settings of the first file are lost. |
| Show another file of the group that you edit | The group keeps its settings. |
| Go to another file or group, then click **Edit group** again | The group keeps its settings and its [exceptions](batch.md#exceptions-for-one-file). |
| Add the job to the queue | The job keeps its settings. |
| Reload the web app | **Sources** becomes empty and settings that are not queued are lost. Queued jobs stay. |
| Close the window | Reframe does not keep a group. Save it as a preset first. |

The chosen preset carries over to the next file that you show.

## Undo and redo

Click **Undo** or **Redo** at the top of the **Workspace**, or press Ctrl+Z or Ctrl+Y. In a text
field, these keys change the typed text instead.

Undo works on changes to settings. It does not bring back a removed file. The history starts again
when you open another file on its own. See [Keyboard shortcuts](keyboard.md) for all keys.

## When a file does not open

Reframe shows **Some paths could not be opened**, with the reason for each file or folder. The other
files open. In the web app, one chosen path outside the media folders stops all of them: Reframe
then opens none of the chosen files.

| Message | What to do |
|---|---|
| **The folder has no media files.** | Choose the correct folder, or open it with its subfolders. |
| **The file does not exist.** | Check that the file is still there and that its drive is connected. |
| **The file cannot be read.** | Check that you have permission to read the file. |
| **ffprobe could not read the file** | Check that the file plays. It can be damaged, or not a video. `ffprobe` is the part of [FFmpeg](ffmpeg.md) that reads a file. |
| **ffprobe did not finish** | Copy the file to a local disk, then open it again. |
| **The path is outside the allowed folders** | In the web app, move the file into a media folder, or ask the owner of the server. |
| **Windows refuses this path** | Turn on long paths in Windows, or use a shorter path. |

In the desktop app, a dialog says **A file name cannot be read** if Reframe cannot read a name.
Choose the file with **Open files…** instead.
