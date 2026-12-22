# Encode a season

A **group** is a set of files with the same tracks, for example the episodes of a season. You set
up the files of a group once. This page shows how to check that each episode gets the correct
tracks, and how to add all of them to the queue.

A **track** is one stream inside a video file: the picture, one audio language or one subtitle
language. A **job** is one file with its settings, as it goes into the queue.

## The short version

1. Click **Open folder…** and choose the folder of the season. In the web app, go into the folder
   and click **Choose this folder**.
2. Make sure that the files opened as a group. The bar above the tabs shows the group name, the
   number of files and **Apply edits to**.
3. Choose a [preset](presets.md), which is a set of saved settings.
4. Keep **Apply edits to** set to **Group**, and change the settings in the tabs.
5. Click **Check group**.
6. Correct the files that have an error, read the warnings, and close the window.
7. Click **Add 12 episodes to queue**, with the number of your group (or press Ctrl+Enter). Reframe
   adds one job for each file.
8. Click **Start**.

If some files have no episode number, the button says **files** in place of **episodes**.

## How Reframe makes a group

Reframe compares the tracks of the files, not their names. Files are in one group when they have:

- the same picture size and the same kind of HDR (a wider range of brightness and colour), or
  no HDR
- the same video, audio and subtitle tracks in the same order
- the same format, number of audio channels, language and role for each track (for example
  commentary or forced)

Track titles do not count. Two different films with the same tracks also form a group.

A **near match** is a file with one or two small differences, for example an extra audio track. It
is in the group, and the **Sources** list shows the difference under its name.

You cannot add a file to a group or move it out by hand. To take a file out, remove it from
**Sources**.

### When the group does not open by itself

**Open folder…** opens the largest group of the folder at once. After **Open files…**, "Open
with" from your system, or a command line start of the desktop app, Reframe shows one file alone.
Click **Edit group** on the group row in **Sources**.

Reframe does not keep the group when you close the window or reload the web app. To keep the
settings, [save them as a preset](#use-the-settings-for-the-next-season).

## The bar above the tabs

| Control | What it does |
|---|---|
| **showing** | Chooses the episode that the tabs and the preview show. It changes no setting. |
| **Apply edits to** | **Group** changes all files. **This file only** changes the shown episode. |
| **Check group** | Opens a table of all files, their tracks and their problems. |
| **More** | Has **Save as preset** and **Close group**. |

## Change all episodes or only one

With **Group**, each change goes to every file. With **This file only**, the change goes to the
shown episode, and the other files keep the settings of the group.

Some settings always belong to one file. You can change them only with **This file only**:

| Setting | In a group |
|---|---|
| Output folder, manual name, corrected name fields | Each file has its own. |
| Chapter names that you type | **Chapter names** offers **From each file** or **Chapter 1, Chapter 2, …** for the group. |
| Title and language of the video track | Each file has its own. |
| Range (encode only a part) | Always for the shown file only. See [Chapters, tags and range](chapters-and-tags.md). |

In a group you cannot use **Add external subtitle…**, also with **This file only**. To add a
subtitle file, see [An extra track or subtitle file for one
episode](#an-extra-track-or-subtitle-file-for-one-episode). **Remux only** works only for a file
that is open on its own.

With **Crop mode** set to **Automatic** or **Conservative**, Reframe finds the black bars of each
file when you add the group to the queue. With **Manual**, all files get the same crop. See
[Crop, size and filters](picture.md).

### The question about your changes

If you change **Apply edits to**, close the group or go back to it after changes, Reframe can ask
where the changes go. The window has the title **Your changes to** and the episode, for example
**E05**.

| Button | Result |
|---|---|
| **Apply to the group** | All files of the group get the changes. |
| **Keep for E05 only** | Only this episode keeps the changes. It is not available if you added or removed a track. |
| **Discard** | Reframe removes the changes. |
| **Cancel** | Nothing changes. |

Press Ctrl+Z to undo your choice.

## Set up the tracks once

Set up the audio and subtitle tracks on one episode, with **Apply edits to** set to **Group**.
Reframe does not remember "track number 2". It remembers a rule, for example "the Japanese
5.1 main track". In each other file, it looks for the track that fits the rule by language, role
and format.

Until you set your languages, the built-in presets keep every audio and subtitle track. See
[Choose tracks automatically](track-defaults.md#set-your-languages).

Use an episode that is not a near match. If you edit tracks while a near match is shown, Reframe
can refuse the change. It then tells you which episode to choose in **showing**.

## Check the group

1. Click **Check group**.
2. Look at the mark beside each file in the **File** column.
3. Click a file to read its problems, or click a track cell to see its tracks.
4. Correct the problems.
5. Close the window.

The table has one row for each file.

| Column | Shows |
|---|---|
| **File** | The episode and the mark for the whole row. |
| **Video** | The picture size. |
| **Audio**, **Subtitles** | The source track that each output track uses. The heading shows the rule. |
| **Output name** | The name of the file that Reframe writes. The pencil button edits its name fields. |

| Mark in a cell | Meaning |
|---|---|
| Tick | **Exact match** |
| Wavy equals sign (≈) | **Matched after relaxing** (not all details are the same) or **Several candidates** |
| Cross | **No matching track** |
| Dash | **Skipped** |
| Warning triangle | The file differs from the shown file in this track. |
| Hand | **Picked by hand** |

A warning does not stop the queue. A file with an error cannot go into the queue. Problems that
most files share are above the table. Tick **Problems only** to hide the files that have no
problem and no difference.

### Choose another track for one episode

1. Click the track cell of the episode.
2. Choose a track in the list, or choose **No track**.

The change is for this file only. To remove it, open the cell and click **Back to the group's
rule**. You cannot add an output track for one file here.

A column that comes from the preset's track settings does not let you choose. First change an audio
setting (for an audio column) or a subtitle setting (for a subtitle column) with **Group**. Then the
column has rules, and you can choose tracks.

### When a file does not have a track

If a file has no track for a rule, its row has an error. To skip the track in such files, click
the file in the **File** column. Then click **Make the rule optional (skip it where no track
matches)**. This applies to all files. The cell then shows **Skipped**.

A skipped track causes no question when you add the group. Look for dashes before you add it.

### Correct a wrong name

1. Click the pencil button in the **Output name** column.
2. Change **Title or show**, **Episode title**, **Season**, **Episode** or **Year**.
3. Press Enter.

The change applies to this file only. To go back to the value from the file name, clear the field.

## Exceptions for one file

An **exception** is a setting of one file that differs from the group.

1. Choose the episode in **showing**.
2. Set **Apply edits to** to **This file only**.
3. Change the setting.

A dot beside a field shows that it differs from the group. To remove the exception, click the dot
and choose **Reset to group**. **Apply to whole group** gives the value to all files. It is not
available for settings that belong to one file.

You see the dots only with **This file only** and with the episode shown. In the table, a hand shows
a track that you chose. In the window of the pencil button, **corrected** shows a name field that
you changed. No list shows all exceptions.

If you later change the tracks of the group, an exception for a track can stop applying. The table
then shows a warning. Make the exception again.

### An extra track or subtitle file for one episode

Exceptions cannot add a track. Queue that episode on its own first:

1. Choose the episode in **showing**.
2. Click **More**, then **Close group**. If Reframe asks about your changes, click **Apply to the
   group**.
3. Add the track on the [Audio or Subtitles tab](audio-and-subtitles.md).
4. Click the arrow **More ways to add to the queue**.
5. Click **Add only E05 to queue**, with the number of your episode.
6. Click **Add 12 episodes to queue**. Reframe says that your changes to E05 are not in the settings
   of the group.
7. Click **Queue without them**.

Reframe queues the other episodes. It leaves out the episode that is in the queue already. Do this
while the episode still waits or runs. If it is done, a message says that its output already exists:
click **Queue the valid files, skip the others**. With **When the file exists** set to
**Overwrite**, there is no message, and Reframe replaces the finished episode.

## Names of the episodes

One template makes the names of all files in the group. A **template** is a name with variables,
for example `{episode_code}`, that Reframe fills for each file. To change it, type in **Template**
on the **Summary** tab. If you do not see the field, open **Template and name source**. See
[name templates](output-and-naming.md#name-templates).

Two errors are common in a group:

| Message says | What to do |
|---|---|
| "… files get the output name …" | Add `{episode_code}` or `{episode}` to the template, or correct the name fields. |
| "… already exists. In a batch an existing output is an error" | Remove the old file, or set **When the file exists** in **Settings → Output** to **Overwrite**. See [When the file exists](output-and-naming.md#when-the-file-exists). |

Reframe never writes over a file that is open in the group.

## Add the group to the queue

Click **Add 12 episodes to queue**. You can also right-click the group row and choose **Add group to
queue**. Reframe first detects the crop, if necessary. **Cancel** stops this, and nothing goes into
the queue.

If some files have errors or get other tracks than the shown episode, Reframe asks you what to do:

| Button | Result |
|---|---|
| **Queue all** | Adds all files. This button shows when no file has an error. |
| **Queue the valid files, skip the others** | Adds the files without errors. |
| **Queue 10 like E01** | Adds only the files that get the same tracks as the shown episode. |
| **Check group** | Opens the table at the first file with a problem. |
| **Cancel** | Adds nothing. |

The table also has buttons to add the files. Files that are already waiting, running or paused in
the queue are not added again. Then see the [Queue](queue.md) page.

## Use the settings for the next season

1. Click **More**, then **Save as preset**.
2. Type a **Name**.
3. Click **Save preset**.

The preset keeps the track rules of the group. It does not keep exceptions for one file. For the
next season, open the folder, choose this preset, check the group and add it to the queue.

## Example: a season with two odd episodes

You have 12 episodes of an anime with Japanese and English audio. E05 has an extra English
commentary. E11 has no English audio.

1. Click **Open folder…** and choose the season folder. One group of 12 files opens, with two near
   matches.
2. Keep E01 in **showing** and **Apply edits to** set to **Group**.
3. On the **Audio** tab, change **Encoder** for both tracks. The group now has a rule for each
   track.
4. Click **Check group**. E05 has a warning. E11 has an error, because it has no English audio.
5. Click E11 in the **File** column, then **Make the rule optional (skip it where no track
   matches)**. E11 now shows a warning.
6. Close the window.
7. Click **Add 12 episodes to queue**.
8. Click **Start**.

E11 gets the Japanese audio only. E05 does not get the commentary, because no rule asks for it.
To keep the commentary, use the steps in
[An extra track or subtitle file for one episode](#an-extra-track-or-subtitle-file-for-one-episode)
before step 7.
