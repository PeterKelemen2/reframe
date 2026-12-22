# Quick start

This page takes one video from a file on your disk to a finished, smaller copy. You do not need to
know about FFmpeg, the program that Reframe uses to read and encode videos.

## Before you start

The first time, Reframe can ask you for FFmpeg. Choose a build and click **Download**, or see
[Getting FFmpeg](ffmpeg.md). The desktop app then shows **Welcome to Reframe**. Click **Continue**.

In the web app, sign in if the server asks you, with the password or access token of that server.
Your videos must be in a media folder on the server. The web app cannot upload files.
[Run the web app on a server](deployment.md) tells you how to set up the folders.

## Encode one file

1. Open the **Workspace** in the left bar.
2. In **Sources**, click **Open files…**.
3. Choose your video. In the desktop app, use the file dialog of your system. In the web app, choose
   a place under **Places**, select the file and click **Open**.
4. Look at the **Tracks** card on the **Summary** tab. It shows the video, audio and subtitle tracks
   that the output will have.
5. Optional: to use other settings, click the button next to **Preset** and choose a preset. A
   preset is a set of saved settings with a name.
6. Optional: look at the frames in **Preview** to check the picture.
7. Look at the **Output** path in the status bar, the line at the bottom of the Workspace. This is
   the file that Reframe writes.
8. If the status bar shows an error, open the **Summary** tab and correct what the **Issues** card
   says.
9. Click **Add to queue**. The job (the file with its settings) is now in the queue.
10. Click **Start**. The encode begins.
11. Open **Queue** in the left bar. The job shows its **Progress** and the **Time left**, and at the
    end the state **Done**.
12. Find your file. In the desktop app, click **Show in folder** (the folder button) on the job. In
    the web app, the file is in the output folder on the server. Hold the pointer over the file name
    in the queue to see its full path.

Add the job to the queue before you open another file. Reframe does not keep the settings of a
single file when you show a different one. A queued job keeps its own copy of the settings.

In the web app, you can see the message that the file "would be saved outside the output folders of
this server". Open the **Summary** tab. In the **Issues** card, click **Save it in …** to write this
one file into the output folder, or **Save outputs in …** to do this for all files. **Save it in …**
shows only when the server has one output folder.

## What you get with no other change

The default preset is **H.265 MKV 1080p**. With it, and with no other change:

| Part | Result |
|---|---|
| File | an MKV file |
| Video | encoded to H.265 (10-bit), with a quality value of 22 |
| Picture size | no larger than 1920×1080, and never enlarged |
| Black bars | detected and removed |
| Interlaced video (comb-like lines) | corrected when Reframe detects it |
| Audio | every track, encoded to AAC with no more than two channels (a surround track becomes stereo, a mono track stays mono) |
| Subtitles | every track, copied (text subtitles of an MP4 file become SRT) |

The audio and subtitle rows apply when you have set no preferred languages. This is the state after
installation.

## Set your languages once

With preferred languages, the built-in presets take the best audio track in each of your languages
and drop the others. If no audio track is in your languages, they keep the main track of the file.
They copy no subtitle track. Most of them can burn in (draw into the picture) forced subtitles for
foreign speech.

1. Open **Settings** in the left bar.
2. Go to **Settings → Languages**.
3. Under **Preferred audio languages**, click **Add a language…** and choose a language.
4. Under **Preferred subtitle languages**, do the same.

A file that is already open keeps its tracks. To use the new languages, remove it from **Sources**
and open it again.

[Choose tracks automatically](track-defaults.md) explains the rules and how to keep subtitle tracks.

## Change the most usual things

Make your changes before you click **Add to queue**.

| I want to… | Where | More |
|---|---|---|
| Make a better or a smaller file | **Video** tab, **Quality** slider. A lower number gives better quality and a bigger file. | [Video](video.md) |
| Make the picture smaller | **Dimensions** tab | [Crop, size and filters](picture.md) |
| Keep an audio track as it is, for example DTS | **Audio** tab, set **Action** to **Passthru** | [Audio and subtitles](audio-and-subtitles.md) |
| Remove or add a track | **Audio** or **Subtitles** tab | [Audio and subtitles](audio-and-subtitles.md) |
| Draw subtitles into the picture | **Subtitles** tab, set **Action** to **Burn in** | [Audio and subtitles](audio-and-subtitles.md#burn-in-subtitles) |
| Encode only a part | the range button above the tabs | [Chapters, tags and range](chapters-and-tags.md#encode-only-a-part) |
| Only change names, languages or flags of an MKV file | **Summary** tab, **Edit in place**, then **Remux only** | [Change a file without an encode](remux-and-edit.md#edit-in-place) |
| Save to another folder | **Summary** tab, **Choose folder…** | [Output file and name](output-and-naming.md) |
| Encode a whole season | **Open folder…** in **Sources** | [Encode a season](batch.md) |
| Use the same settings again | the **…** button next to **Preset**, then **Save as new preset…** | [Presets](presets.md) |

## If something stops you

- The **Add to queue** button is grey when the job has an error, has no output path or is still
  loading. The **Issues** card on the **Summary** tab tells you what is wrong.
- The **Start** button is grey when no job waits, or when the queue already takes every job.
- For other problems, see [Troubleshooting](troubleshooting.md).
