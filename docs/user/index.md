# Reframe

Reframe encodes your films and TV episodes into smaller files, files that your TV can play, or files
with only the languages you want. It can also correct the names, languages and flags of the tracks
in an MKV file without re-encoding.

Reframe never changes the file you open, unless you turn on **Edit in place** ([Change a file
without an encode](remux-and-edit.md)).

## Start here

| I want to… | Read |
|---|---|
| encode my first file | [Quick start](quick-start.md) |
| encode a season with the same settings | [Encode a season](batch.md) |
| get FFmpeg, the program that Reframe needs | [Getting FFmpeg](ffmpeg.md) |
| run Reframe on a home server or a NAS | [Run the web app on a server](deployment.md) |
| use my server from an Android phone | [Android app](android.md) |
| find out why something does not work | [Troubleshooting](troubleshooting.md) |
| know what Reframe cannot do | [Known limits](known-limits.md) |

## The desktop app and the web app

Both look the same and do the same work.

- The desktop app runs on Linux and Windows, and opens the files of your computer.
- The web app runs on a server, for example a NAS, and you use it in a browser. It opens the
  server's files, not those of the computer you sit at. The encodes run on the server, so you can
  close the browser.
- The [Android app](android.md) shows the web app of your server.

## The parts of the window

The views of the app:

| View | What it is for |
|---|---|
| **Workspace** | Open files, and choose what the new files contain |
| **Queue** | Start, watch and control the encodes ([Queue](queue.md)) |
| **Presets** | Your saved settings and the built-in ones ([Presets](presets.md)) |
| **Activity** | What happened since you opened Reframe |
| **Appearance** | Light or dark, and how close together things are |
| **Help** | These pages, also with `F1` |
| **Settings** | The settings of the whole app ([Settings](settings.md)) |

The Workspace has these parts:

- At the top: the name of the open file, the part of it that you encode
  ([Range](chapters-and-tags.md#encode-only-a-part)), **Undo**, **Redo** and the **Preset**.
- **Sources**, the open files ([Open files and folders](sources.md)).
- In the middle: eight tabs with the settings of the shown file.
- The **Preview** of the picture ([Preview](preview.md)).
- At the bottom: the status bar, with the errors and warnings, **Add to queue**, **Start** and, in a
  wide window, the output path.

| Tab | What you do there |
|---|---|
| **Summary** | Check the whole output, choose its format, folder and name ([Output file and name](output-and-naming.md)) |
| **Dimensions** | Remove black bars, change the size, rotate ([Crop, size and filters](picture.md)) |
| **Filters** | Remove noise, deinterlace, convert HDR to SDR ([Crop, size and filters](picture.md)) |
| **Video** | Choose the encoder and the quality ([Video](video.md)) |
| **Audio** and **Subtitles** | Choose the tracks, and how each one is written ([Audio and subtitles](audio-and-subtitles.md)) |
| **Chapters** and **Tags** | Rename chapters, write a title and other tags ([Chapters, tags and range](chapters-and-tags.md)) |

## Words in these pages

- **Source**: a video file that is open in Reframe.
- **Output**: the new file that Reframe writes.
- **Job**: one source with its settings, when it is in the queue.
- **Preset**: a set of settings with a name. You choose one, then change only what you want
  different.
- **Group**: files with the same tracks, for example a season, that share one set of settings.
- **Copy**: write a track unchanged, without re-encoding. The app also calls this **Passthru**, and
  for the picture **Video passthrough**.
