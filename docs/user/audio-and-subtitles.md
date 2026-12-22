# Audio and subtitles

This page helps you set the audio and subtitle tracks of one job. A job is one source with its
settings. To let Reframe choose the tracks for every new job, see
[Choose tracks automatically](track-defaults.md).

## Where the tracks are

Open the **Audio** tab or the **Subtitles** tab. The two tabs work the same way.

- **Source tracks** shows what the file holds. You cannot change it. The section folds up when the
  job has output tracks. Click its heading to open it.
- **Output tracks** shows what the output will hold. The output is the file that Reframe writes.

To see all facts of a source track, click its row. The details include **Delay**, **Duration** and
**Dispositions** (the flags that the file sets on a track).

A badge next to a track tells you its role. Examples are **Commentary**, **Audio description**,
**Music only**, **Forced** and **Signs & Songs**. **SDH** marks subtitles for people who are deaf or
hard of hearing. Subtitle tracks can also show **Descriptions**. The look of a badge shows how
Reframe knows the role. Point at the badge to read the reason.

| Badge | Reason |
|---|---|
| Dark text | The file sets a flag for this. |
| Grey text | The track title says it. |
| Grey text with a dashed border | Reframe guessed it from the track layout, so check it. |

For example, Reframe can guess that a subtitle track is forced because it has far fewer lines than
another track of the same language.

## Choose which tracks to keep

Remove a track:

1. Find the track under **Output tracks**.
2. Click the bin button of its row. Reframe does not ask you to confirm. You can undo the step.

Add a track:

1. Click **Add track**.
2. Click the source track that you want. To add all tracks that are missing, click **Every source
   track not added yet (…)**, which shows their number.

To change the order, click the up or down arrow of a row, or drag the row by its handle. To change
which source track a row uses, choose another one in its **Source** list.

## Keep an audio track as it is

**Passthru** copies a track without a change. It loses no quality.

1. Open the **Audio** tab.
2. In the row of the track, set **Action** to **Passthru**.
3. Check for the message that starts with **Passthru:**. It says that the track is copied as it is.

If the message does not show, the container of the output cannot hold this codec (the format of the
track). Reframe then encodes the track with the **Fallback encoder** of that row.

While Reframe copies a track, you cannot change its mixdown, bitrate, gain or loudness.

## Encode an audio track

Encode means that Reframe makes a new, compressed track.

1. Set **Action** to **Encode**.
2. Choose an **Encoder**.
3. Choose a **Mixdown** (the number of channels). **As source** keeps the layout.
4. Choose a **Bitrate**. A higher bitrate gives better quality and a larger file.

| Encoder | Use it for | Most channels |
|---|---|---|
| AAC | A common choice | 7.1 |
| AAC (FDK) | AAC. The list shows it only if your FFmpeg has it | 7.1 |
| AC-3 | Older home cinema receivers | 5.1 |
| E-AC-3 | Surround sound at a higher bitrate range than AC-3 | 5.1 |
| Opus | The best quality for a small size. About 96 kb/s stereo sounds like the source | 7.1 |
| FLAC | Lossless copies for an archive. The files are large | 7.1 |
| MP3 | Very old players only | Stereo |

FLAC is lossless, so it has no bitrate. **AAC (FDK)** and **MP3** also have **Rate control**, where
you can choose **Quality** instead of **Bitrate**. For AAC (FDK), a higher number is better. For
MP3, a lower number is better.

You can also set **Sample rate**. **As source** keeps the rate of the source, or uses the nearest
one that the encoder has. For example, Opus writes 48 kHz for a source of 44.1 kHz.

Reframe never adds channels. A stereo source stays stereo, even if you choose 5.1. **Dolby Pro Logic
II** needs a surround source. If an encoder cannot use a value that you chose, Reframe uses one that
it can and tells you.

## Add a stereo track next to the surround track

Some devices cannot play surround sound. This gives them a second track.

1. Open the **Audio** tab.
2. Click **Add track**.
3. Click the surround source track. A new row shows.
4. Set **Action** of the new row to **Encode**.
5. Set **Encoder** to **AAC**.
6. Set **Mixdown** to **Stereo**.

Only one track should be the default. See [Language, name and
flags](#language-name-and-flags-of-a-track).

## Make quiet or uneven sound better

These settings apply to an encoded track.

| Setting | What it does |
|---|---|
| **Gain** | Makes the track louder or quieter, from -20 to 20 dB. The default is 0. |
| **DRC** | Makes loud and quiet parts closer. It works only on AC-3 and E-AC-3 sources. 0 is off. |
| **Normalise loudness** | Sets the average volume to a standard level. **Off** is the default. |

**Normalise loudness** has two levels. **EBU R128 (−23 LUFS)** is the quieter one.
**Streaming (−16 LUFS)** is louder. Reframe measures the track first, so the job takes longer.

To see how loud a source track is, open its row under **Source tracks** and click
**Measure loudness**. This only gives information. It does not change the job.

## Keep, convert or burn in a subtitle track

Each subtitle row has an **Action**.

| Action | Result |
|---|---|
| **Copy** | The track stays a separate track that the viewer can turn on or off. This is the default. |
| **Burn in** | The subtitles become part of the picture. The viewer cannot turn them off. |
| **Convert** | Reframe changes a text track to another format. |

Text subtitles hold words, for example SRT and ASS. Picture subtitles hold images of the words, for
example PGS and VobSub. Reframe cannot convert picture subtitles to text.

To convert a track:

1. Set **Action** to **Convert**.
2. Choose a **Format**. Use **SRT** for MKV, **mov_text** for MP4 and **WebVTT** for WebM.

The list shows all formats. A format that the container cannot hold gives an error.

## Burn in subtitles

You can burn in only one track, and only when the video is encoded.

1. Open the **Subtitles** tab.
2. In the row of the track, set **Action** to **Burn in**.
3. For a PGS or VobSub track, tick **Forced only** if you want only the forced lines. These are
   usually the lines for parts in another language.

The metadata fields of the row turn grey, because a burned-in subtitle is not a track.

## Add a subtitle file

You can add SRT, ASS, SSA, WebVTT and PGS (`.sup`) files. Reframe does not look for subtitle files
next to the video. You add each file yourself.

1. Open the **Subtitles** tab of a file that is open on its own.
2. Click **Add external subtitle…**.
3. Choose one or more files. The desktop app uses the file dialog of your system. The web app shows
   the folders of the server only.
4. Read the line under the file name. It shows the format, the number of events (lines) and the
   character encoding.
5. If **Character encoding** says **Not detected: choose one**, choose the encoding in which the
   file was saved.
6. If the text shows too early or too late, type a **Time offset** in milliseconds. A positive
   number makes the subtitles later.
7. Open **Metadata** and set **Language** if it says that the language is not set.

A new file is set to **Copy** and is not the default track. Reframe reads the language from the file
name. For example, `Film.en.forced.srt` gives English and **Forced**. The words `sdh` and `cc` give
**Hearing impaired**.

A character encoding says how the letters are stored. Reframe needs it for every text file that is
not UTF-8. It cannot use UTF-16 files. Save such a file as UTF-8 first. A `.sup` file needs no
encoding.

**Add external subtitle…** is not available in a group, because a file belongs to one video. Close
the group and open that video.

## What each container can hold

| Subtitles | MKV | MP4 | WebM |
|---|---|---|---|
| SRT, ASS, WebVTT | Kept | Changed to mov_text | Changed to WebVTT |
| mov_text | Changed to SRT | Kept | Changed to WebVTT |
| PGS | Kept | Not possible: burn in | Not possible: burn in |
| VobSub | Kept | Kept | Not possible: burn in |

When Reframe must change a text track that you copy, the row tells you.

Fonts that are attached to the source go into an MKV output only when the output keeps an ASS track
of the source.

## Language, name and flags of a track

Each output row has a **Metadata** line that sums up the language, the name and the flags.

1. Click **Metadata** in the row.
2. Choose a **Language**. **As the source** keeps the language of the source.
3. Type a **Name**. To write no title, click the wand button next to the field (**Name choices**),
   then **Write no title**.
4. Turn the **Flags** switches on or off.

A flag is a mark that players may use to choose a track.

| Flag | What a player may do with it |
|---|---|
| **Default** | Play this track first. |
| **Forced** | Show the subtitles even when subtitles are off. |
| **Commentary** | Treat it as a commentary and not as the main sound. |
| **Hearing impaired** | Treat it as subtitles for people who are deaf or hard of hearing. |
| **Visual impaired** | Treat it as audio description, a voice that says what happens. |
| **Original language** | Treat it as the language in which the work was made. |

MKV keeps all six flags. MP4 does not keep **Original language**. WebM keeps only **Default** and
**Forced**. If an MP4 has no default track of a type, the first one becomes the default. The
**Source tracks** table calls two of these flags **Comment** and **Original**.

The **Name** field also accepts a name template. Reframe fills the words in braces from the track.
For example, `{lang_name} {channels} {codec}` can give `Japanese 5.1 Opus`. The variables are
`{lang}`, `{lang_name}`, `{lang_native}`, `{channels}`, `{codec}`, `{bitrate}`, `{title}` and
`{source_codec}`. The wand button (**Name choices**) offers ready names and writes the text for you.

To set the language or the flags of several tracks at once:

1. Tick the rows, or tick **Select all**.
2. Click **Edit selected…**.
3. Tick **Set the language** and choose one, or set a flag to **On** or **Off**. **Leave** keeps
   each track as it is.
4. Click **Apply**.

## Find the bitrate of a source track

When the file does not say the bitrate, the **Bitrate** column shows **—**, or an estimate with
**≈** before it.

1. Open **Source tracks**.
2. Click **Measure** on the track. Reframe reads the whole track, so a long file takes a while.

For subtitles, click **Count events** to count the lines of all tracks.

## Messages that need an action

| Message | What to do |
|---|---|
| "… is passed through (copied), so its … cannot be applied" | Click **Encode the track (…)** or **Remove the …**. |
| "… has no source track", or "… is not an audio track of the source" | Choose a track in **Source**, or remove the row. |
| Subtitles cannot be burned in when the video is passed through | Choose **Copy the track** or **Encode the video**. |
| Only one subtitle track can be burned in | Change the other track to **Copy**. |
| "… cannot hold the bitmap subtitles of …" (bitmap means picture) | Choose **Burn it in**, change the container, or remove the track. |
| "The bitmap subtitles of … cannot be converted to text" | Set **Action** to **Copy** or **Burn in**. |
| The character encoding of the file was not detected, or does not match | Choose the right **Character encoding**. |
| "… is UTF-16, which FFmpeg reads wrongly" | Save the file as UTF-8 and add it again. |
| "… tracks … and … are both marked default" | Keep one **Default** track. Use the button in the message. |
| "… cannot store the … flag: it will be lost" | Turn that flag off, or use MKV. |

Most messages about a downmix (fewer channels) or another bitrate are information. A warning that a
lossless surround track is downmixed means that you lose sound quality in two ways. Check that you
want this.
