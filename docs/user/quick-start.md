# Quick start

From a video on your disk to a finished, smaller copy.

## Before you start

If Reframe asks for FFmpeg, choose a build and click **Download**, or see
[Getting FFmpeg](ffmpeg.md). The desktop app then shows **Welcome to Reframe**. Click **Continue**.

In the web app, sign in with the server's password or access token if it asks. The web app cannot
upload files: your videos must be in a media folder on the server. See
[Run the web app on a server](deployment.md).

## Encode one file

1. In the **Workspace**, under **Sources**, click **Open files…** and choose your video. In the web
   app, choose a place under **Places**, select the file and click **Open**.
2. On the **Summary** tab, check the **Tracks** card: these tracks will be in the output.
3. Optional: to use other settings, click the preset's name and choose another preset.
4. Optional: check the picture in **Preview**.
5. Check the **Output** path in the status bar at the bottom, or the **Output** card on the
   **Summary** tab. This is the file that Reframe writes.
6. If the status bar shows an error, open the **Summary** tab and correct what the **Issues** card
   says.
7. Click **Add to queue**, then **Start**.
8. Open **Queue**. The job shows its **Progress** and **Time left**, and **Done** at the end.
9. To find your file in the desktop app, click **Show in folder** (the folder button) on the job. In
   the web app, the file is in the server's output folder. Hold the pointer over the file name in
   the queue to see its full path.

Add the job to the queue before you open another file: Reframe does not keep the settings of a
single file when you show a different one. A queued job keeps its own copy.

In the web app, you can see the message that the file "would be saved outside the output folders of
this server". In the **Issues** card on the **Summary** tab, click **Save it in …** to write this
one file into the output folder, or **Save outputs in …** to do this for all files. **Save it in …**
shows only when the server has one output folder.

## What you get with no other change

The default preset is **H.265 MKV 1080p**:

| Part | Result |
|---|---|
| File | MKV |
| Video | H.265 (10-bit), with a quality value of 22 |
| Picture size | no larger than 1920×1080, and never enlarged |
| Black bars | detected and removed |
| Interlaced video | corrected when Reframe detects it |
| Audio | every track, encoded to AAC with no more than two channels (surround becomes stereo, mono stays mono) |
| Subtitles | every track, copied (text subtitles of an MP4 file become SRT) |

The audio and subtitle rows apply until you set preferred languages.

## Set your languages once

With preferred languages, the built-in presets take the best audio track in each of your languages
and drop the others. If no audio track is in your languages, they keep the file's main track. They
copy no subtitle track. Most of them can burn in forced subtitles for foreign speech.

1. Go to **Settings → Languages**.
2. Under **Preferred audio languages**, click **Add a language…** and choose a language.
3. Under **Preferred subtitle languages**, do the same.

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
| Use the same settings again | the **…** button or **Modified** next to the preset's name, then **Save as new preset…** | [Presets](presets.md) |

## If something stops you

- **Add to queue** is grey when the job has an error, has no output path or is still loading. The
  **Issues** card on the **Summary** tab tells you what is wrong.
- **Start** is grey when no job waits, or when the queue already takes every job.
- For other problems, see [Troubleshooting](troubleshooting.md).
