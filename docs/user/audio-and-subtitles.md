# Audio and subtitles

The **Audio** and **Subtitles** tabs set the tracks of one job. To set them for every new job, see
[Choose tracks automatically](track-defaults.md).

## Where the tracks are

- **Source tracks** lists what the file holds, read-only. The section folds up when the job has
  output tracks. Click its heading to open it. Click a row for all details, such as **Delay**,
  **Duration** and **Dispositions** (the track's flags).
- **Output tracks** lists what the output will hold.

Badges show the role of a track: **Commentary**, **Audio description**, **Music only**, **Forced**,
**Signs & Songs**, **SDH** or **Descriptions**. Point at a badge to see how Reframe knows the role.

| Badge | The role comes from |
|---|---|
| Dark text | A flag in the file |
| Grey text | The track title |
| Grey text, dashed border | A guess, so check it. For example, a subtitle track with far fewer lines than another of the same language may be forced. |

## Choose which tracks to keep

- To remove a track, click its bin button under **Output tracks**. Reframe does not ask first, but
  you can undo it.
- To add one, click **Add track**, then the source track, or **Every source track not added yet
  (…)**.
- To change the order, use the row's arrows, or drag its handle.
- To use another source track in a row, choose it in the row's **Source** list.

## Keep an audio track as it is

Set **Action** to **Passthru** to copy the track. Its mixdown, bitrate, gain and loudness then
cannot be changed.

If the container cannot hold the codec, Reframe encodes the track with the row's **Fallback
encoder**. A message that starts with **Passthru:** confirms that the track is copied.

## Encode an audio track

Set **Action** to **Encode**, then choose an **Encoder**, a **Mixdown** and a **Bitrate**. The
mixdown **As source** keeps the channel layout.

| Encoder | Use it for | Most channels |
|---|---|---|
| AAC | A common choice | 7.1 |
| AAC (FDK) | AAC. Listed only if your FFmpeg has it | 7.1 |
| AC-3 | Older home cinema receivers | 5.1 |
| E-AC-3 | Surround sound at a higher bitrate range than AC-3 | 5.1 |
| Opus | The best quality for a small size. About 96 kb/s stereo sounds like the source | 7.1 |
| FLAC | Lossless archives. Large files | 7.1 |
| MP3 | Very old players only | Stereo |

**AAC (FDK)** and **MP3** also have **Rate control**, where you can choose **Quality** instead of
**Bitrate**. Higher is better for AAC (FDK), lower is better for MP3.

**Sample rate** at **As source** keeps the source's rate, or uses the nearest one the encoder has.
For example, Opus writes 48 kHz for a 44.1 kHz source.

Reframe never adds channels: a stereo source stays stereo, even if you choose 5.1. **Dolby Pro Logic
II** needs a surround source. If an encoder cannot use a value you chose, Reframe uses one it can
and tells you.

## Add a stereo track next to the surround track

For devices that cannot play surround sound:

1. On the **Audio** tab, click **Add track** and choose the surround track.
2. In the new row, set **Action** to **Encode**, **Encoder** to **AAC** and **Mixdown** to
   **Stereo**.
3. Make only one of the two tracks the default. See [Language, name and
   flags](#language-name-and-flags-of-a-track).

## Make quiet or uneven sound better

These settings apply only to encoded tracks.

| Setting | What it does |
|---|---|
| **Gain** | Makes the track louder or quieter, from -20 to 20 dB. The default is 0. |
| **DRC** | Brings loud and quiet parts closer. Works only on AC-3 and E-AC-3 sources. 0 is off. |
| **Normalise loudness** | Sets the average volume to a standard level: **EBU R128 (−23 LUFS)**, or the louder **Streaming (−16 LUFS)**. The job takes longer, because Reframe measures the track first. **Off** is the default. |

To see how loud a source track is, open its row under **Source tracks** and click **Measure
loudness**.

## Keep, convert or burn in a subtitle track

Set the row's **Action**:

| Action | Result |
|---|---|
| **Copy** | The track stays a separate track. This is the default. |
| **Burn in** | The subtitles become part of the picture. |
| **Convert** | A text track changes to the **Format** you choose: **SRT** for MKV, **mov_text** for MP4, **WebVTT** for WebM. |

The **Format** list also shows formats that the container cannot hold. They give an error. Picture
subtitles (PGS, VobSub) cannot be converted to text.

## Burn in subtitles

Set the track's **Action** to **Burn in**. You can burn in only one track, and only when the video
is encoded.

For a PGS or VobSub track, tick **Forced only** to burn in only the forced lines, usually the parts
in another language.

## Add a subtitle file

You can add SRT, ASS, SSA, WebVTT and PGS (`.sup`) files. Reframe does not find files next to the
video by itself.

1. On the **Subtitles** tab, click **Add external subtitle…** and choose one or more files. The web
   app shows only the server's folders. For files on your phone or computer, click **Upload
   subtitle…** (web app only, up to 64 MB for each file).
2. If **Character encoding** says **Not detected: choose one**, choose the file's encoding. Reframe
   cannot read UTF-16: save such a file as UTF-8 first.
3. If the subtitles show too early or too late, set a **Time offset** in milliseconds. A positive
   number makes them later.
4. If **Metadata** says that the language is not set, open it and choose a **Language**.

A new file is set to **Copy** and is not the default track. Reframe reads the language and flags
from the file name: `Film.en.forced.srt` gives English and **Forced**, and `sdh` or `cc` gives
**Hearing impaired**.

You cannot add a subtitle file in a group. Close the group and open the one video.

The server keeps an uploaded file for 30 days, and longer while a job in the queue uses it.

## What each container can hold

| Subtitles | MKV | MP4 | WebM |
|---|---|---|---|
| SRT, ASS, WebVTT | Kept | Changed to mov_text | Changed to WebVTT |
| mov_text | Changed to SRT | Kept | Changed to WebVTT |
| PGS | Kept | Not possible: burn in | Not possible: burn in |
| VobSub | Kept | Kept | Not possible: burn in |

Fonts attached to the source are kept only in an MKV output that keeps an ASS track of the source.

## Language, name and flags of a track

Click **Metadata** in an output row to set:

- **Language**. **As the source** keeps the source's language.
- **Name**. To write none, click the wand button (**Name choices**), then **Write no title**.
- **Flags**, which players may use to choose a track:

| Flag | Meaning for the player |
|---|---|
| **Default** | Play this track first. |
| **Forced** | Show the subtitles even when subtitles are off. |
| **Commentary** | A commentary, not the main sound. |
| **Hearing impaired** | Subtitles for people who are deaf or hard of hearing (SDH). |
| **Visual impaired** | Audio description: a voice that says what happens. |
| **Original language** | The language in which the work was made. |

MKV keeps all six flags. MP4 does not keep **Original language**. WebM keeps only **Default** and
**Forced**. If an MP4 has no default track of a type, the first one becomes the default. The
**Source tracks** table calls two of these flags **Comment** and **Original**.

**Name** also accepts a template. For example, `{lang_name} {channels} {codec}` can give
`Japanese 5.1 Opus`. The variables are `{lang}`, `{lang_name}`, `{lang_native}`, `{channels}`,
`{codec}`, `{bitrate}`, `{title}` and `{source_codec}`. **Name choices** offers ready names.

To set the language or flags of several tracks at once:

1. Tick the rows, or **Select all**, and click **Edit selected…**.
2. Tick **Set the language** and choose one, or set a flag to **On** or **Off**. **Leave** keeps
   each track as it is.
3. Click **Apply**.

## Find the bitrate of a source track

If the file does not give the bitrate, the **Bitrate** column shows **—**, or an estimate with
**≈**. To measure it, click **Measure** on the track under **Source tracks**. Reframe reads the
whole track, so a long file takes a while.

For subtitles, **Count events** counts the lines of all tracks.

## Messages that need an action

| Message | What to do |
|---|---|
| "… is passed through (copied), so its … cannot be applied" | Click **Encode the track (…)** or **Remove the …**. |
| "… has no source track", or "… is not an audio track of the source" | Choose a track in **Source**, or remove the row. |
| Subtitles cannot be burned in when the video is passed through | Choose **Copy the track** or **Encode the video**. |
| Only one subtitle track can be burned in | Change the other track to **Copy**. |
| "… cannot hold the bitmap subtitles of …" | Choose **Burn it in**, change the container, or remove the track. |
| "The bitmap subtitles of … cannot be converted to text" | Set **Action** to **Copy** or **Burn in**. |
| The character encoding of the file was not detected, or does not match | Choose the right **Character encoding**. |
| "… is UTF-16, which FFmpeg reads wrongly" | Save the file as UTF-8 and add it again. |
| "… tracks … and … are both marked default" | Keep one **Default** track. Use the button in the message. |
| "… cannot store the … flag: it will be lost" | Turn that flag off, or use MKV. |

Most messages about a downmix or another bitrate need no action. Check the warning that a lossless
surround track is downmixed: you lose both the lossless quality and channels.
