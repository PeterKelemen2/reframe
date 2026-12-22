# Presets

A preset is a set of encoding settings with a name. You cannot change the built-in presets, only
your own. In the web app, the presets are on the server, and everybody who uses it sees and changes
the same ones.

## Choose a preset

1. Open a source (see [Open files and folders](sources.md)).
2. Click the button next to **Preset** at the top of the **Workspace**.
3. Click a preset, or type part of its name in **Find a preset** first.

The first source that you open gets your default preset. While a source is open, the next one gets
the same preset. The factory default is **H.265 MKV 1080p**.

A new preset replaces all your changes except the range (the part of the file that you encode). To
get your old settings back, use **Undo**. In a group, the preset replaces the shared settings, and
the [exceptions for one file](batch.md#exceptions-for-one-file) stay.

You can also open **Presets** in the left bar, select a preset and click **Use for the open job**,
or double-click the preset.

## Which one to choose

| I want to | Choose |
|---|---|
| Make an H.264 MP4 file of good quality | **Fast 1080p30** |
| Make a small H.264 file | **Very Fast 1080p30** |
| Keep surround sound | **HQ 1080p30 Surround** |
| Keep the frame rate and save space | **H.265 MKV 1080p** |
| Keep a 4K video in 4K | **H.265 MKV 2160p 4K** |
| Publish on a video site | **Creator 1080p60** |
| Send a clip of one minute at most (25 MB or less) | **Social 25 MB 1 Minute 720p60** |
| Play on an Apple device, Android or Chromecast | the preset with that name |
| Encode with the graphics card | a preset in **Hardware** |
| Edit the video in an editing program | a preset in **Production** |

**Social 25 MB 1 Minute 720p60** sets an average bitrate. It does not check the size, so a longer
clip gives a bigger file.

## See what you changed

When your settings differ from the preset, **Modified** shows next to the preset name. Click it to
see the old and new values (**Changes from** and the preset name).

An automatically detected crop does not count as a change, nor do audio and subtitle tracks that you
add, remove or change by hand.

To go back to the values of the preset, do one of these:

- Click **Undo** until **Modified** goes away.
- Choose another preset, then choose the first one again. Your range stays. A click on the preset
  that is already chosen does nothing.

## Save your settings as a preset

1. Click the **…** button next to the preset name (**Preset actions**), then **Save as new
   preset…**.
2. Type a **Name**, and optionally a **Description**.
3. Choose or type a **Category** (a heading in the list of presets). An empty field means
   **Custom**.
4. Click **Save preset**. Your job now uses the new preset.

Names must be different, and capital letters do not count. If the name is taken, click the button
**Use** with the proposed name, or type another name.

For a group, open the **More** menu in the bar above the tabs and click **Save as preset**. See
[Encode a season](batch.md#use-the-settings-for-the-next-season).

## Change your preset

1. Choose your preset and change the settings.
2. Click the **…** button or **Modified**, then **Update preset**.

Reframe replaces the settings without asking. The name, category and description stay.

**Update preset** is only available for your own presets, after a change. For a built-in preset,
save your settings as a new preset, or make a copy with **Duplicate** (see [Manage your
presets](#manage-your-presets)).

## What a preset stores

| Stored in the preset | Not stored |
|---|---|
| Container and its options | The source file |
| Size and filters | The range |
| Video encoder, quality or bitrate, and the other video options | The output folder of the job, and a file name that you typed |
| Audio and subtitle defaults | The name, language and flags of the video track |
| Crop: a detected crop is detected again for each file | Chapter names that you typed |
| Crop that you set by hand: the same crop for every file | |
| Chapter and tag settings | |
| A name template that you changed for the job | |

From a single file, Reframe does **not** store tracks that you added, removed or changed by hand. It
stores the audio and subtitle defaults of the preset. To change them, click **More** above the
output tracks, then **Defaults…**. Change the settings, click **Apply to this job**, then save the
preset.

From a group, your track changes are stored as rules. The exceptions of single files are not stored.

A crop that you set by hand fits one picture. Check it before you use the preset on another file.
See [Crop, size and filters](picture.md#remove-black-bars).

## Manage your presets

Open **Presets** in the left bar and select a preset. A star marks the default, and a lock marks a
built-in preset.

| To | Do this |
|---|---|
| Copy a preset | Click **Duplicate**. A copy of a built-in preset goes to **Custom**. |
| Rename it, or move it to another category | Click **Rename…**, change the fields, click **Save**. |
| Store the settings of the open job in it | Click **Update from the open job**. If that job uses another preset, confirm with **Update preset**. |
| Make it the preset that Reframe starts with | Click **Make default**. |
| Remove it | Click **Delete**, then **Delete** in the question. This cannot be undone. |

**Rename…**, **Update from the open job** and **Delete** are only there for your own presets. If
you delete your default preset, **H.265 MKV 1080p** is the default again.

**Audio defaults…** and **Subtitle defaults…** show which tracks a preset takes. See [Choose tracks
automatically](track-defaults.md).

Your own preset can have its own name template. Under **Output naming**, turn off **Use the naming
of Settings → Output** to set it. See [Name templates](output-and-naming.md#name-templates).

## Export and import presets

Use a preset file to move your presets to another computer.

To export, open **Presets** in the left bar. Select a preset and click **Export**, or click **Export
user presets** for all your own. Reframe saves a `.json` file. In the web app, the browser downloads
it.

To import:

1. Open **Presets** in the left bar and click **Import…**.
2. Choose a preset file that Reframe made.
3. If a preset has the name or id (hidden identifier) of one that you have, choose what to do. Then
   click **Import**.
4. Read the report and click **Close**.

| Choice | Result |
|---|---|
| **Rename** | Imports them under the next free name. This is the preselected choice. |
| **Replace** | Overwrites your presets of the same name. It never replaces a built-in preset: it renames the imported one. |
| **Skip** | Leaves them out. |

The imported file can also set your default preset, if you never chose a default.

If the file is wrong, Reframe shows **The preset file is not a JSON object** or a message that
starts with **The file is not a Reframe preset file**. A preset from a newer Reframe is not
imported: update Reframe first. Reframe cannot import HandBrake presets.

## Built-in presets

The size is a maximum: Reframe scales the picture down to fit. Each encoder has its own quality
scale (RF, CQ, ICQ, QP), so do not compare numbers from different encoders. A lower number gives
better quality and a bigger file. See [Video](video.md).

The audio column shows what a preset makes of each track that it takes. "Surround" means that a
source with 5.1 channels or more gets AC-3 5.1 at up to 640 kb/s, plus an AAC stereo track. A
suitable AC-3 source is copied. Other sources get AAC stereo.

If you have not set preferred languages, every audio and subtitle track of the source is kept. See
[Choose tracks automatically](track-defaults.md#set-your-languages).

### General

| Name | Container | Video encoder | Quality | Largest size | Frame rate | Audio |
|---|---|---|---|---|---|---|
| **Very Fast 1080p30** | MP4 | x264 | RF 24 | 1920×1080 | up to 30 | AAC stereo, up to 160 kb/s |
| **Fast 1080p30** | MP4 | x264 | RF 22 | 1920×1080 | up to 30 | AAC stereo, up to 160 kb/s |
| **Fast 720p30** | MP4 | x264 | RF 21 | 1280×720 | up to 30 | AAC stereo, up to 160 kb/s |
| **HQ 1080p30 Surround** | MP4 | x264 | RF 20 | 1920×1080 | up to 30 | Surround |
| **Super HQ 1080p30 Surround** | MP4 | x264 | RF 18 | 1920×1080 | up to 30 | Surround |
| **Fast 2160p60 4K HEVC** | MP4 | x265, 10-bit | RF 24 | 3840×2160 | up to 60 | AAC stereo, up to 160 kb/s |

### Web

| Name | Container | Video encoder | Quality | Largest size | Frame rate | Audio |
|---|---|---|---|---|---|---|
| **Creator 1080p60** | MP4, **Web optimized** | x264 | RF 20 | 1920×1080 | up to 60 | AAC stereo, up to 320 kb/s, 48 kHz |
| **Social 25 MB 1 Minute 720p60** | MP4, **Web optimized** | x264 | 3000 kb/s average, two passes | 1280×720 | up to 60 | AAC stereo, up to 160 kb/s |

**Web optimized** means that playback over a network can start before the whole file has loaded.

### Devices

| Name | Container | Video encoder | Quality | Largest size | Frame rate | Audio |
|---|---|---|---|---|---|---|
| **Android 1080p30** | MP4 | x264 | RF 22 | 1920×1080 | up to 30 | AAC stereo, up to 160 kb/s |
| **Apple 1080p30 Surround** | MP4 | x264 | RF 22 | 1920×1080 | up to 30 | Surround |
| **Chromecast 1080p30 Surround** | MP4, **Web optimized** | x264 | RF 22 | 1920×1080 | up to 30 | Surround |

### Matroska

| Name | Container | Video encoder | Quality | Largest size | Frame rate | Audio |
|---|---|---|---|---|---|---|
| **H.265 MKV 1080p** | MKV | x265, 10-bit | RF 22 | 1920×1080 | same as source | AAC stereo, up to 160 kb/s |
| **H.265 MKV 720p** | MKV | x265, 10-bit | RF 21 | 1280×720 | same as source | AAC stereo, up to 160 kb/s |
| **H.265 MKV 2160p 4K** | MKV | x265, 10-bit | RF 24 | 3840×2160 | same as source | AAC stereo, up to 160 kb/s |
| **H.264 MKV 1080p** | MKV | x264 | RF 22 | 1920×1080 | same as source | AAC stereo, up to 160 kb/s |
| **AV1 MKV 2160p 4K** | MKV | SVT-AV1, 10-bit | RF 35 | 3840×2160 | same as source | Opus stereo, up to 160 kb/s |
| **VP9 MKV 1080p** | MKV | VP9 | CQ 30 | 1920×1080 | same as source | Opus stereo, up to 160 kb/s |

### Hardware

These presets use the graphics card. They do not crop black bars, deinterlace or burn in subtitles.

| Name | Container | Video encoder | Quality | Largest size | Frame rate | Audio |
|---|---|---|---|---|---|---|
| **H.265 NVENC 1080p** | MP4 | NVIDIA NVENC H.265 | CQ 27 | 1920×1080 | same as source | AAC stereo, up to 160 kb/s |
| **H.265 NVENC 2160p 4K** | MP4 | NVIDIA NVENC H.265, 10-bit | CQ 30 | 3840×2160 | same as source | AAC stereo, up to 160 kb/s |
| **H.265 QSV 1080p** | MP4 | Intel QSV H.265 | ICQ 25 | 1920×1080 | same as source | AAC stereo, up to 160 kb/s |
| **AV1 QSV 2160p 4K** | MP4 | Intel QSV AV1, 10-bit | ICQ 24 | 3840×2160 | same as source | AAC stereo, up to 160 kb/s |
| **H.265 VCN 1080p** | MP4 | AMD AMF H.265 | CQ 25 | 1920×1080 | same as source | AAC stereo, up to 160 kb/s |
| **AV1 VCN 2160p 4K** | MP4 | AMD AMF AV1, 10-bit | CQ 120 | 3840×2160 | same as source | AAC stereo, up to 160 kb/s |
| **H.265 VAAPI 1080p** | MP4 | VAAPI H.265 (Linux) | QP 25 | 1920×1080 | same as source | AAC stereo, up to 160 kb/s |

### Production

These presets are for video editing and do not crop. They take every audio track.

| Name | Container | Video encoder | Quality | Largest size | Frame rate | Audio |
|---|---|---|---|---|---|---|
| **Production Standard** | MP4 | x264 | RF 10 | same as source | same as source, constant | AAC stereo, up to 320 kb/s |
| **Production Proxy 1080p** | MP4 | x264 | RF 18 | 1920×1080 | same as source, constant | AAC stereo, up to 320 kb/s |

**Production Standard** makes very large files.

## Presets for an encoder that you do not have

The list also shows presets whose encoder this computer cannot use. If you choose one, the **Video**
tab shows **The video encoder is not available**. See
[An encoder is not available](video.md#an-encoder-is-not-available). To keep the encoder that you
choose instead, save the settings as a preset: the original preset does not change.

Your presets are in the **Config** folder of Reframe. See [Where Reframe keeps its
files](settings.md#where-reframe-keeps-its-files).
