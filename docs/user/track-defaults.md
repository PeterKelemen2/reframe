# Choose tracks automatically

Each [preset](presets.md) holds audio and subtitle defaults: the rules that pick the tracks of every
new job. To change the tracks of one job by hand, see [Audio and
subtitles](audio-and-subtitles.md).

## Without any languages

A preset that names no languages keeps every audio and subtitle track of the source. All built-in
presets are like this. The preset still decides how Reframe writes each audio track.

Audio and subtitles each have their own language list. An empty list keeps every track of that kind.

## Set your languages

1. Open **Presets** and choose a preset. Click **Duplicate** first if it is a built-in one.
2. Click **Audio defaults…**.
3. Under **Languages**, click **Add a language…** and choose a language.
4. Add more languages in the order that you prefer. To change the order, drag a row or use its
   arrow buttons. Click **Save**.
5. Do the same in **Subtitle defaults…**.

The lists apply the next time Reframe chooses tracks, for example when you open a source.

A copy of a built-in preset with languages works like this:

- It takes the best audio track of each of your audio languages and drops the other languages. A
  copy of one of the two **Production** presets keeps all languages. All of them drop commentary and
  audio description.
- It copies no subtitle track, until you change **Tracks per language**.
- Most of them look for forced subtitles, the lines for parts in another language, and burn them
  in. This happens when the audio is in your first subtitle language. The hardware presets and the
  **Production** presets do not look for them.

**Favourite languages** in **Settings → Languages** does not choose tracks. It puts your languages
first in the lists that you choose from, and it sets the language colours.

A language such as `pt` also takes `pt-BR`. A language such as `pt-BR` takes only `pt-BR`.

## Change the defaults

From a job:

1. On the **Audio** or **Subtitles** tab, click **More**, then **Defaults…**.
2. Change the settings. Check the **Preview** section.
3. Click **Apply to this job** to change the tracks of this job. The preset does not change.

To keep the settings for future jobs, click **Save to preset…** and then **Save**. For a built-in
preset, the button is **Save as new preset…**. Saving does not change the open job.

From a preset:

1. Open **Presets** and choose a preset.
2. Click **Audio defaults…** or **Subtitle defaults…**.
3. Change the settings and click **Save**.

A built-in preset shows its defaults read-only. Duplicate it to change them.

Some presets, such as one that you saved from a group, can have their own track rules, which decide
the tracks instead of the defaults. The dialog tells you when this happens.

## Which tracks are taken

The section **Which tracks to take** is the same for audio and subtitles. The defaults below apply
when a preset sets nothing else. Built-in presets use other values.

| Setting | Choices | Audio default | Subtitle default |
|---|---|---|---|
| **Languages** | An ordered list. Without one, every track is kept and the other settings do not apply | Empty | Empty |
| **Tracks per language** | **None**, **First matching track**, **All matching tracks** | First matching track | First matching track |
| **If a language has several tracks** | **Source order**, **Most channels**, **Best quality** | Best quality | Best quality |
| **Undetermined (und) tracks** (no known language) | **Treat as the first listed language**, **Treat as another language** | Another | Another |
| **Other languages** | **Drop**, **Keep the first track**, **Keep all** | Drop | Drop |
| **No listed language found** | **Take the default-flagged track**, **Take the first track**, **Take none** | Default-flagged | Take none |
| **Commentary and audio description** (subtitles: **Commentary**) | **Drop**, **Keep, after the main tracks** | Drop | Drop |
| **Output order** | **Language list order**, **Source order** | Language list order | Language list order |
| **Default track** (plays first) | **First output track**, **First track in the first language**, **None**. Subtitles also have **Forced track** | First output track | None |

**Best quality** takes a lossless track first, then the highest bitrate, then more channels. For
subtitles, any choice except **Source order** takes full subtitles first, then SDH. Forced and Signs
& Songs tracks come last.

## Codec rules

Codec rules say how Reframe writes each audio track that it takes. A track gets the first rule that
matches it, from the top. The last rule takes every other track, and you cannot move or remove it.

| Column | Meaning |
|---|---|
| **Language** | The rule applies to these languages, or to **Any language**. |
| **Source channels** | **Any**, **Mono**, **Stereo or less**, **5.1 or more** or **7.1 or more**. |
| **Codec** | The encoder, or **Passthru** to copy the track. |
| **Mixdown** | The channel layout of the output. Reframe never adds channels. |
| **Max bitrate** | The highest bitrate in kb/s. Empty means **None**. |
| **If the source already fits** | **Passthru** copies the track. **Re-encode** always makes a new one, except when **Codec** is **Passthru**. |

A source fits when all of these are true:

- Its codec is in **Allowed passthru codecs**.
- The container can hold it.
- It has no more channels than the mixdown.
- The rule changes no gain, sample rate, loudness or dynamic range.

A lossy source passes at any bitrate. A lossless source passes only at or below the maximum. If
**Max bitrate** is empty, the normal bitrate of the encoder is the limit. A rule with **Passthru**
or FLAC then has no limit. If Reframe must encode a lossy source that is already below the maximum,
it uses the smallest bitrate that is not lower than that of the source.

**Add rule** adds a rule above the last one. To see the optional settings of a rule, click the small
arrow in its row, before the buttons that move and remove the rule: **Sample rate**, **Gain**,
**Dynamic range compression**, **Normalise loudness**, **Track name**, **Only for the first track of
this language** and **Extra outputs**. An extra output is a second track made from the same source
track. See [Audio and subtitles](audio-and-subtitles.md) for the sound settings and name templates.

### Keep surround sound and add a stereo track

This example gives each track with 5.1 or more channels two outputs: AC-3 5.1 and AAC stereo. It
copies a 5.1 source that is already AC-3 or E-AC-3. All other tracks become AAC with no more than
two channels. The built-in presets with **Surround** in their name already have a rule like this
one, so start from another preset, for example **Fast 1080p30**.

1. Open the audio defaults.
2. In **Allowed passthru codecs**, tick only **AC-3** and **E-AC-3**.
3. In the last rule, set **Codec** to **AAC**, **Mixdown** to **Stereo** and **Max bitrate** to 160.
4. Click **Add rule**.
5. In the new rule, set **Source channels** to **5.1 or more**, **Codec** to **AC-3**, **Mixdown**
   to **5.1** and **Max bitrate** to 640. Keep **If the source already fits** set to **Passthru**.
6. Click the small arrow in the row of the new rule, before the buttons that move it.
7. Click **Add extra output**. The new output is AAC stereo. Set its **Bitrate** to 160 kb/s.
8. Check the **Preview** section.
9. Click **Apply to this job** or **Save to preset…** (for a built-in preset, **Save as new
   preset…**). If you opened the defaults from **Presets**, click **Save**.

## Passthru and fallback

**Allowed passthru codecs** lists the formats that a rule may copy: AC-3, E-AC-3, DTS, DTS-HD,
TrueHD, AAC, MP3, FLAC and Opus. A rule cannot copy other formats, for example PCM. The built-in
presets allow no codec, except the **Surround** presets, which allow AC-3.

The **Fallback encoder** encodes a track whose rule says **Passthru** when the codec is not allowed
or the container cannot hold it. The basic value is AAC.

The list of allowed codecs affects only these defaults. A track that you set to **Passthru** by hand
is copied whenever the container can hold it.

## Foreign audio and burn-in

This section is for subtitles.

**Foreign audio search** finds the forced subtitles for parts of a film in another language, from
the flag, the title or the small number of lines of a track. It runs when the audio is in your first
subtitle language. The track that it finds goes first and gets the forced flag.

**Burn in** draws at most one track into the picture. A burned-in track is not copied.

| Choice | What it burns in |
|---|---|
| **None** | Nothing. This is the basic value. |
| **Foreign audio subtitles** | The track that the search finds. If the audio is not in your first subtitle language, the first main subtitle track that Reframe takes in that language. |
| **The first subtitle track** | The first subtitle track that Reframe takes. |
| **Foreign audio subtitles, else the first track** | The first choice. If there is none, the first track. |

The last three choices can only burn a track that the rules take, plus the one that the search
finds. If your settings take no subtitle track, only the search finds one.

The presets screen shows shorter names for two choices: **The first track** and **Foreign audio,
else the first track**.

## Check the result in the preview

The **Preview** section shows what the defaults do with each track of the open source: **Taken** or
**Dropped**, the rule, the output and the reason. If no source is open, open one first.

If a rule depends on an unknown bitrate, click **Measure** to see the real result.

## When Reframe applies the defaults

| Action | Result |
|---|---|
| You open a source with a preset | Reframe chooses the tracks. |
| You choose another preset for the job | Its defaults replace the tracks of the job. |
| You click **Apply to this job** | The tracks of that tab change. You can undo it. |
| You click **More**, then **Reload from preset rules** | The tracks of that tab come back from the saved defaults of the preset. The **Defaults…** window still shows the settings that you applied to this job. |

When you change tracks by hand and then update the preset from one file, Reframe does not save those
changes. It saves the defaults of the preset, including the ones that you applied with **Apply to
this job**. See [Presets](presets.md#what-a-preset-stores).

## In a group

The defaults of a group decide the tracks of every file in it.

1. In the group, on the **Audio** or **Subtitles** tab, click **More**, then **Defaults…**.
2. Change the settings.
3. Click **Apply to the group**. The preset of the group does not change.

If you edit tracks of a group by hand, those edits become rules of the group and replace the
defaults. **Apply to the group** removes these rules. In a group you cannot use **Reload from preset
rules**. See [Encode a season](batch.md).

## If a job says that a track is missing

The message **This source has no audio track in …, and the audio defaults take no track** means that
**No listed language found** is set to **Take none**. To correct it:

1. On the **Audio** tab, click **More**, then **Defaults…**.
2. Set **No listed language found** to **Take the default-flagged track** or **Take the first
   track**.
3. Click **Apply to this job**.

You can also add the language of the source to your list. In a group, the message has buttons for
the first two choices.
