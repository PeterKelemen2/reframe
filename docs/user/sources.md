# Open files and folders

This page tells you how to get your videos into Reframe and how to use the **Sources** list. It also
tells you which settings Reframe keeps when you move between files. A source is a video that is open
in **Sources**, on the left of the **Workspace**.

## Open files

In the desktop app:

1. Click **Open files…** in **Sources**, or press Ctrl+O.
2. Choose one or more files in the file dialog of your system.

In the web app:

1. Click **Open files…** in **Sources**, or press Ctrl+O.
2. In the **Open files** window, choose a folder under **Places**.
3. Click the files that you want. Use Ctrl+click or Shift+click to select more than one.
4. Click **Open**.

Reframe shows **Reading** and a progress bar while it reads the files. Then the files are in
**Sources**, and the tabs show the first of them. A file that is already open is not added again.

If the files that you open make a group, the first file opens on its own. Click **Edit group** to
change them all together. The button **Add … files to queue** (or **episodes**) always adds the
whole group. To add one file of a group only, use the arrow next to it (see
[Queue](queue.md#add-a-job)).

## Open a folder

1. Click **Open folder…** in **Sources**.
2. In the desktop app, choose the folder in the dialog of your system. In the web app, go into the
   folder, then click **Choose this folder**.

Reframe opens the video files that are directly in the folder. To include the subfolders, click the
small arrow next to **Open folder…** (**More ways to open a folder**). Then click **Open a folder
and its subfolders…**.

If two or more files of the folder make a group, that group opens for editing. If there are several
groups, the largest one opens. If there is no group, the first file opens. A season folder is the
usual case. See [Encode a season](batch.md).

## Drag and drop, and Open with

These work in the desktop app only.

To drag and drop:

1. Open the **Workspace**.
2. Drag files or folders from your file manager into the window.

The result is the same as with **Open files…** or **Open folder…**. Reframe reads a dropped folder
without its subfolders.

You can also use **Open with** in your file manager for `.mkv`, `.mp4`, `.m2ts`, `.ts`, `.avi`,
`.mov` and `.webm` files. If Reframe already runs, the same window opens the files. Opened in this
way, a season does not open as a group. The first file opens on its own, so click **Edit group**.
With the AppImage, first add Reframe to the application menu (see
[Settings](settings.md#application-menu)).

## Choose files in the web app

The web app shows the files of the server only. The server is the computer that the web app runs on.
You cannot upload a file from your own computer, and you cannot drag one into the browser.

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

To choose a folder, go into it first. **Choose this folder** takes the folder that the window shows.
The window does not show hidden files or folders (names that start with a dot).

## Which files a folder shows

A folder, and the file window of the web app, show these video types:

`mkv`, `mp4`, `m4v`, `mov`, `avi`, `webm`, `ts`, `m2ts`, `mts`, `mpg`, `mpeg`, `vob`, `wmv`, `asf`,
`flv`, `ogm`, `ogv`, `3gp`, `divx`, `mxf`

When you open a folder, Reframe also leaves out hidden files and unfinished outputs (names that
contain `.part.`). In the desktop app, a file that you choose yourself can have any type. Reframe
tries to read it.

## The Sources list

A file that is not in a group shows its name. Below the name are the container (the file type), the
length, the video format and the picture size. A warning about the file also shows on its row.

Files with the same tracks become a group. A group shares one set of settings, for example the
episodes of a season. Reframe compares the tracks and not the names, so two different films can form
a group.

| You see | It means |
|---|---|
| The group name, a number of files and **Same tracks** | A group. Click the arrow to hide or show its files. |
| **Edit group** | Click it to change all files of the group at once. |
| **Editing** | The tabs edit this group. |
| Lines under a file, such as an extra track | A **Near match**: the file is in the group but differs a little. |
| **Other files** | The files that are in no group. |
| An icon on a row | The file is in a job that waits, runs or is paused in the [Queue](queue.md). |
| **The file changed or is gone since it was read.** | Click **Read it again**. |

For **Apply edits to**, **Check group** and the rest of group work, see [Encode a season](batch.md).

## Remove a file

1. Point to the file and click its × button, or select the file and press Delete.
2. Click **Remove** to confirm, or **Keep** to cancel.

This takes the file out of the list. It does not delete the file from your disk, and it does not
remove jobs from the queue. To remove all files of a group, select the group row and press Delete.

## Copy settings to another file

You can copy one part of the settings, for example audio, from one file to another.

1. Open the first file on its own, or edit a group.
2. Right-click the file, or the group row.
3. Click a copy item, for example **Copy audio settings**.
4. If you still need the first file, add it to the queue. Its settings are lost when another file
   opens.
5. Right-click the other file or group.
6. Click the paste item, for example **Paste audio settings**.

Reframe opens the target and fits the copied settings to its tracks. A message confirms the paste,
and **Undo** takes it back. The copy items are dimmed on every other row.

The other items are for dimensions, filters, video, subtitles, chapter options, tags and output
naming. A new copy replaces the old one. A reload of the web app clears it.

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

Click **Undo** or **Redo** at the top of the **Workspace**. You can also press Ctrl+Z to undo and
Ctrl+Y to redo. In a text field, these keys change the typed text instead.

Undo works on changes to settings. It does not bring back a removed file. The history starts again
when you open another file on its own. All keys are on [Keyboard shortcuts](keyboard.md).

## When a file does not open

Reframe shows **Some paths could not be opened**, with the reason for each file or folder. The other
files open. In the web app, one chosen path outside the media folders stops all of them: Reframe
then opens none of the chosen files.

| Message | What to do |
|---|---|
| **The folder has no media files.** | Choose the correct folder, or open it with its subfolders. |
| **The file does not exist.** | Make sure that the file is still there and that its drive is connected. |
| **The file cannot be read.** | Make sure that you have permission to read the file. |
| **ffprobe could not read the file** | Make sure that the file plays. It can be damaged, or not a video. `ffprobe` is the part of [FFmpeg](ffmpeg.md) that reads a file. |
| **ffprobe did not finish** | Copy the file to a local disk, then open it again. |
| **The path is outside the allowed folders** | In the web app, move the file into a media folder, or ask the owner of the server. |
| **Windows refuses this path** | Turn on long paths in Windows, or use a shorter path. |

In the desktop app, a dialog says **A file name cannot be read** if Reframe cannot read a name.
Choose the file with **Open files…** instead.
