# Reframe

Reframe makes new video files from your films and TV episodes: smaller files, files that your TV
can play, or files with only the languages that you want. It can also correct the names, languages
and flags of the tracks in an MKV file without a new encode.

To **encode** is to compress the picture or the sound again. It takes time, and it makes the file
smaller or gives it another format. Reframe never changes the file that you open, unless you turn
on **Edit in place** ([Change a file without an encode](remux-and-edit.md)).

## Start here

| I want to… | Read |
|---|---|
| encode my first file | [Quick start](quick-start.md) |
| encode all episodes of a season in the same way | [Encode a season](batch.md) |
| get FFmpeg, the program that Reframe needs | [Getting FFmpeg](ffmpeg.md) |
| run Reframe on a home server or a NAS | [Run the web app on a server](deployment.md) |
| find out why something does not work | [Troubleshooting](troubleshooting.md) |
| know what Reframe cannot do | [Known limits](known-limits.md) |

## The desktop app and the web app

Reframe has two forms. They look the same and do the same work.

- **The desktop app** runs in its own window on Linux and Windows. It opens the files of your
  computer.
- **The web app** runs on a server, for example a NAS, and you use it in a browser. It opens the
  files of the server, not the files of the computer that you sit at. The encodes run on the
  server, so you can close the browser.

These pages say "In the desktop app" or "In the web app" where the two differ.

## The parts of the window

The bar on the left opens the views:

| View | What it is for |
|---|---|
| **Workspace** | Open files, and choose what the new files contain |
| **Queue** | Start, watch and control the encodes ([Queue](queue.md)) |
| **Presets** | Your saved settings and the built-in ones ([Presets](presets.md)) |
| **Activity** | What happened since you opened Reframe |
| **Appearance** | Light or dark, and how close together things are |
| **Help** | These pages. `F1` opens them too |
| **Settings** | The settings of the whole app ([Settings](settings.md)) |

The Workspace has these parts:

- **At the top**: the name of the open file, the part of it that you encode
  ([Range](chapters-and-tags.md#encode-only-a-part)), **Undo**, **Redo** and the **Preset**.
- **On the left**: **Sources**, the files that are open ([Open files and folders](sources.md)).
- **In the middle**: eight tabs with the settings of the shown file.
- **On the right**: the **Preview** of the picture ([Preview](preview.md)).
- **At the bottom**: the status bar. It shows where the new file goes, the errors and warnings, and
  the buttons **Add to queue** and **Start**.

| Tab | What you do there |
|---|---|
| **Summary** | See everything that the new file gets, choose its format, its folder and its name ([Output file and name](output-and-naming.md)) |
| **Dimensions** | Remove black bars, change the size, rotate ([Crop, size and filters](picture.md)) |
| **Filters** | Remove noise, deinterlace, make HDR video normal ([Crop, size and filters](picture.md)) |
| **Video** | Choose the encoder and the quality ([Video](video.md)) |
| **Audio** and **Subtitles** | Choose the tracks, and how each one is written ([Audio and subtitles](audio-and-subtitles.md)) |
| **Chapters** and **Tags** | Rename chapters, write a title and other tags ([Chapters, tags and range](chapters-and-tags.md)) |

## Words in these pages

- **Source**: a video file that is open in Reframe.
- **Output**: the new file that Reframe writes.
- **Track**: one part of a video file, for example the picture, the Japanese sound or the English
  subtitles.
- **Preset**: a set of settings with a name. You choose one, and then you change only what you want
  different.
- **Job**: one source with its settings, when it is in the queue.
- **Group**: files with the same tracks, for example a season. They share one set of settings.
- **Copy**: take a track over as it is, without an encode. The app also calls this **Passthru**,
  and for the picture **Video passthrough**.
- **Container**: the format of the file that holds the tracks: MKV, MP4 or WebM.
