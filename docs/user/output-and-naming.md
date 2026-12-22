# Output file and name

The output is the file that Reframe writes. This page tells you how to choose its type, folder and
name. It also tells you what happens when a file with that name exists.

## See where the file goes

- The status bar is the line at the bottom of the Workspace. **Output** there shows the full path of
  the output for the file that you see.
- The **Summary** tab has an **Output** card. It shows the name, the **Folder** and the settings
  below.
- The **Issues** card on the same tab shows problems with the name or the folder. Many of them have
  a button that corrects the problem.

## Choose the container

The container is the type of file that holds the video, audio and subtitle tracks. On the
**Output** card, click **Matroska (MKV)**, **MP4** or **WebM**. The extension of the name changes at
once. **Matroska (MKV)** is the normal choice, unless a preset sets another one.

| Container | Choose it when | It cannot hold |
|---|---|---|
| **Matroska (MKV)** | You keep a film library. It holds almost every format, chapters, fonts and all track flags. | A few rare formats |
| **MP4** | The file must play on Apple devices, in browsers and on almost everything else. | Attached files such as fonts, PGS (picture) subtitles, the **Original language** flag. Text subtitles change to the MP4 text format. |
| **WebM** | The file is for a web page. | Encoded video other than VP9 and AV1, encoded audio other than Opus, subtitles other than WebVTT, attached files, track flags other than **Default** and **Forced** |

The **Output** card also has these switches:

| Switch | What it does | Default |
|---|---|---|
| **Web optimized** (MP4 only) | Puts the index at the start of the file. A player can then start before it has the whole file. | Off |
| **Align A/V start** | Makes audio and video start at the same time, for players that do not handle an offset. | Off |
| **Passthru common metadata** | Copies the title, dates and other common tags of the source. See [Chapters, tags and range](chapters-and-tags.md). | On |

## Choose the folder

At first, Reframe writes the output into the folder of the source.

### For one file

1. Open the **Summary** tab.
2. On the **Output** card, click **Choose folder…**.
3. Choose the folder. The card shows **chosen for this file**.

To go back, click **Use the naming options' folder**.

### For all files

1. Open **Settings → Output**.
2. Set **Output folder** to **Fixed folder**.
3. Type the path in **Folder**, or click **Browse…** and choose the folder.

A folder that you chose for one file stays as it is. To write next to each source again, choose
**Same as source**. A preset with its own output naming does not use this setting: change the folder
in the [preset](presets.md).

In a group, [Encode a season](batch.md) tells you how to set a folder.

### In the web app

The folders are on the server, not on your computer. The output must be inside an output folder of
the server. If it is not, the message says that the file "would be saved outside the output folders
of this server". In the **Issues** card, click **Save it in …** to correct this file, or **Save
outputs in …** to change **Settings → Output** for all files. **Save it in …** shows only when the
server has one output folder.

In the standard Docker set-up, the media folder is read-only. **Same as source** then gives this
message. [Run the web app on a server](deployment.md) tells you how the folders are set.

## Type a name by hand

In a group, first set **Apply edits to** to **This file only** (see [Encode a season](batch.md)).

1. Open the **Summary** tab.
2. On the **Output** card, click **Template and name source**.
3. Set **Name from** to **Manual name**. **File name** contains the current name.
4. Change **File name**. Do not type the folder or the extension.

Reframe uses the text as you type it and fills in no variables. To go back to the automatic name,
click **Reset to template**.

## Correct a wrong title or episode number

Reframe reads the title, year, season, episode and other parts from the name of the file or folder.
In a group, first set **Apply edits to** to **This file only**.

1. Open the **Summary** tab.
2. On the **Output** card, click **Template and name source**.
3. Click **Parsed name**.
4. Correct a field, for example **Title or show**, **Season**, **Episode** or **Year**.

The correction applies to this file only. To remove it, click the round arrow button next to the
field. A season or an episode number makes Reframe use the episode template.

## Where the name comes from

Reframe reads either the file name or the folder name. **Name source** has these choices:

| Choice | Result |
|---|---|
| **Auto** (default) | Reframe chooses the file name or the folder name, as described below. |
| **File name** | Reframe always reads the file name. |
| **Folder name** | Reframe reads the folder name. If there is no usable folder, it reads the file name. |

With **Auto**, Reframe reads the file name when the folder holds two or more episodes, or when only
the file name has an episode number. In other cases, it reads the name with more recognised parts.
It skips general folder names such as `Season 3`, `Extras` or `CD1`.

You find **Name source** in **Settings → Output**. For one job, use the list under **Template and
name source**. There, **As the naming options say** follows the setting.

## Name templates

A name template is a pattern for the name. It contains variables such as `{main_title}`, which
Reframe replaces with text from the file. There are two templates:

- **Movie template**
- **Episode template**, for names with a season or episode number

Both are `{main_title}` at first. You can change them in three places:

| Applies to | Where |
|---|---|
| All jobs | **Settings → Output**: **Movie template** and **Episode template** |
| One preset | **Presets**: in **Output naming**, turn off **Use the naming of Settings → Output**. See [Presets](presets.md) for built-in presets, which you cannot change. |
| One job | **Summary** tab, **Output** card, **Template and name source**: the **Template** field |

A template of a job replaces both templates for that job. A job comes before a preset, and a preset
comes before the settings. To remove the template of a job, click **Use the preset's template**.

The **Output name** list in **Settings → Output** shows the result for each open file.

### Write a template

1. Click in a template field.
2. Type `{`. Reframe shows a list of variables.
3. Use the arrow keys to move to a variable.
4. Press Enter or Tab.

You can also open **Variables** and click a variable to insert it.

| Syntax | Meaning |
|---|---|
| `{name}` | A variable |
| `{season:02}` | A variable with a format |
| `< … >` | An optional part. It disappears when a variable directly in it is empty. |
| `/` | A subfolder under the output folder |

To write a brace as text, type it two times:

```text
{{ gives {
}} gives }
```

### Examples

The first source is `hacksawridge.2160p.remux-henderson.mkv` in a folder with the full release name
of Hacksaw Ridge (2016). The second is
`The.Sopranos.S03E02.Proshai.Livushka.1080p.BluRay.REMUX-Kataklysm.mkv`. The output is MKV.

| Template | **Word separator** | Result |
|---|---|---|
| `{main_title}` | **Keep the source's** | `Hacksaw.Ridge.mkv` |
| `{main_title}.{resolution}` (1080p output) | **Keep the source's** | `Hacksaw.Ridge.1080p.mkv` |
| `{name}< ({year})>< - S{season:02}E{episode:02}>< - {sub_title}>` | **Space** | `Hacksaw Ridge (2016).mkv` |
| The same template, for the episode | **Space** | `The Sopranos - S03E02 - Proshai Livushka.mkv` |
| `{name}/<Season {season:02}/>{main_title}` | **Keep the source's** | `The.Sopranos/Season 03/The.Sopranos.S03E02.Proshai.Livushka.mkv` |

### Formats

| Format | For | Result |
|---|---|---|
| `02`, `03` | Numbers | At least two or three digits: 3 becomes `03` or `003` |
| `upper`, `lower`, `title` | Text | Upper case, lower case, or a capital at the start of each word |
| `%Y-%m-%d`, `%d.%m.%Y`, `%Y` | Dates | `2026-10-11`, `11.10.2026`, `2026` |
| `%H-%M`, `%H-%M-%S` | Times | `14-30`, `14-30-05` |

### Variables from the name

| Variable | Meaning |
|---|---|
| `{main_title}` | The name up to the first release tag such as `1080p`. For an episode, it keeps the episode code and title. |
| `{name}` | The film title or show name only |
| `{sub_title}` | The episode title |
| `{season}`, `{episode}` | The season and episode numbers. A file with two episodes gives the first one. |
| `{episode_code}` | The code as written, for example `S03E02` |
| `{year}` | The release year |
| `{edition}` | For example Director's Cut or Extended |
| `{source_type}` | For example BluRay or WEB-DL |
| `{release_group}` | The group that released the file |
| `{file_name}`, `{folder_name}` | The raw name of the file (without extension) or of its folder |
| `{container_title}` | The title tag in the source |

### Variables of the output

| Variable | Meaning |
|---|---|
| `{resolution}` | For example `1080p` or `2160p`. An unusual size gives width and height, such as `720x432`. |
| `{hdr}` | For example `HDR10`. Empty for SDR, and empty when the encode does not keep HDR. |
| `{acodec}` | The format of the first audio track, for example AAC or Opus |
| `{audio_channels}` | The channels of the first audio track, for example `5.1` |
| `{audio_langs}`, `{sub_langs}` | The language codes of all audio or subtitle tracks, for example `HUN-ENG` |
| `{container}` | MKV, MP4 or WebM |

`{hdr}` needs a copied video, or a 10-bit encode without tone mapping. See
[Video](video.md#keep-hdr). Burned-in subtitles do not count in `{sub_langs}`.

### HandBrake variables

These names are the same as in the program HandBrake.

| Variable | Meaning |
|---|---|
| `{source}` | The whole text of the name source |
| `{title}` | Always `1`. For the title of the film, use `{main_title}` or `{name}`. |
| `{chapters}` | The chapter numbers of the encode, for example `3-5` |
| `{date}`, `{time}` | The current date and time |
| `{creation-date}`, `{creation-time}` | When the file was made. Empty on Linux, unless the file has a creation time tag. |
| `{modification-date}`, `{modification-time}` | When the source file last changed |
| `{preset}` | The name of the preset |
| `{width}`, `{height}` | The size of the output picture |
| `{codec}` | For example H.264 or H.265 |
| `{encoder}`, `{encoder_bit_depth}` | The encoder, for example x265, and its bit depth |
| `{quality_bitrate}`, `{quality_type}` | The quality value or bitrate, and `Q` or `kbps` |

When the video is copied, `{encoder}`, `{quality_bitrate}` and `{quality_type}` are empty.

### Clean up names

These settings in **Settings → Output**, and in **Output naming** of a preset, change the text that
Reframe reads from the name.

| Setting | What it does |
|---|---|
| **Word separator** | **Keep the source's** (default), **Space**, **Dot** or **Underscore** |
| **Replace underscores with spaces** | Changes `_` to a space. |
| **Remove dashes, periods and commas** | Removes these characters. |
| **Title case** | Starts each word with a capital and makes the other letters small. |

With **MP4 extension**, you choose **.mp4** (default), **.m4v** or **Auto**. **Auto** uses `.m4v`
when the output has AC-3 audio, chapters or 3GPP subtitles (the MP4 text format).

## When the file exists

1. Open **Settings → Output**.
2. Choose a value of **When the file exists**.

| Value | What happens |
|---|---|
| **Auto-rename** (default) | Reframe adds a number, for example `Name (1).mkv`. |
| **Overwrite** | Reframe replaces the file. A warning tells you before you add the job. |
| **Ask** | The job shows an error. No question opens. Click **Save as …** or **Always overwrite (Settings → Output)**. The second button changes the setting for all jobs. |

With **Ask**, a file with the same name can appear after you add the job. The job then fails.
Reframe keeps the finished encode with `.part` before the extension.

In a group, an output that exists is an error unless the setting is **Overwrite**. Reframe never
writes over the source file. To change a source file itself, see
[Change a file without an encode](remux-and-edit.md#edit-in-place).

## Characters that Reframe replaces

Reframe makes the name safe for Windows on every system. A note under the name tells you each
change.

| In the name | Becomes |
|---|---|
| A colon and a space | ` - ` |
| `:` `\` `\|` | `-` |
| `"` | `'` |
| `<` `>` `?` `*` and control characters | Removed |
| Leading spaces, final dots and spaces | Removed |
| A name that Windows reserves, such as `CON` | The name with `_` added |

A `/` in a template makes a folder. A `/` in a **Manual name** becomes `-`. A name that is too long
gets shorter. Reframe cuts the episode title first.

## How big will the file be?

The **Estimate** card on the **Summary** tab shows the **Size** and the **Range** (the part of the
source that you encode).

| **Size** shows | Reason |
|---|---|
| "About" and a size | The video has an average bitrate, or Reframe copies it. |
| "Depends on content" | The video uses a quality value. For a size that you can plan, choose an average bitrate. See [Video](video.md). |
| "Cannot be estimated" | Reframe does not know the bitrate of the copied video or the length of the source. |

The size does not include subtitles, chapters or the container itself. Some audio tracks have a
bitrate that Reframe knows only after the encode. The card says how many tracks the size leaves out.

## Messages about the output

| Message | What to do |
|---|---|
| "The output file has no name yet." | Click **Save as …**. |
| "… is the source file: it would be overwritten" | Click **Save as …**, or choose another folder or name. |
| "… is a folder." | Change the name. |
| "The output folder … cannot be created" or "Reframe cannot write to the folder …" | Connect the drive, or choose another folder. You can click **Save next to the source**. |
| "The output folder is set to a fixed folder, but no folder is chosen." | Choose a folder in **Settings → Output**, or in the preset. |
| "The output needs about …, but only … is free" | Free some space, or choose a folder on another drive. |
| "… does not have a … extension" | Click **Save as …**. |
| "The naming now gives …" | The folder or name is out of date. Click **Use this path**. |
| "The naming template has errors: the source file name is used." | Correct the template. The red message under the field says what is wrong. |
