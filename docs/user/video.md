# Video

The **Video** tab sets the encoder, the quality and the frame rate.

## Choose an encoder

Choose from the **Video encoder** list:

| I want | Encoder | Codec |
|---|---|---|
| A file that plays on almost every device | **x264** | H.264 |
| A smaller file, and my players support H.265 | **x265** | H.265 |
| The smallest file at a given quality, and my players support AV1 | **SVT-AV1** | AV1 |
| A WebM file | **SVT-AV1**, or **VP9** (slow, and the files are larger) | AV1 or VP9 |
| A very fast encode on a graphics card | an encoder of **NVIDIA NVENC**, **Intel QSV**, **AMD AMF** or **VAAPI** | depends |

The **Software** encoders (x264, x265, SVT-AV1 and VP9) use the processor. The other groups are
hardware encoders, which use the graphics card. They are much faster, but their files are often
larger at the same quality. The info button of **Video encoder** says what the chosen encoder is
good for.

MKV and MP4 can hold every codec here. WebM can hold only AV1 and VP9. To change the container, see
[Output file and name](output-and-naming.md).

When you change the encoder, Reframe:

- converts the quality value to the scale of the new encoder, approximately,
- resets or removes the settings that the new encoder does not have, also advanced options,
- removes your custom parameters and shows **Custom parameters removed**. Undo brings them back.

## Set the quality

Keep **Rate control** on **Constant quality** (the default), and move the **Quality** slider or type
a value. A lower number gives a better picture and a bigger file.

The label shows the scale, for example **Quality (RF)** or **Quality (CQ)**. Do not compare numbers
of different encoders: RF 22 and CQ 22 are not the same quality.

For x264, x265 and SVT-AV1, a bracket under the slider shows the recommended range. It depends on
the shorter side of the output picture:

| Output lines | x264 and x265 (RF) | SVT-AV1 (RF) |
|---|---|---|
| Up to 576 | 18 to 22 | 22 to 32 |
| Up to 720 | 19 to 23 | 25 to 35 |
| Up to 1080 | 20 to 24 | 25 to 35 |
| More than 1080 | 22 to 28 | 25 to 40 |

With x264 and x265, RF 0 is lossless in 8-bit. With NVENC H.264 and H.265, the **Tune** choice
**Lossless** does this.

## Aim for a file size

When the size matters more than the exact quality:

1. Set **Rate control** to **Average bitrate**.
2. Type the value in **Average bitrate** (in kb/s, from 100 to 200,000).
3. Turn on **2-pass encoding** for a better result. The encode takes longer.
4. Read the expected size on the **Estimate** card of the **Summary** tab. With **Constant
   quality**, the card shows only **Depends on content**.

**Turbo first pass** makes the first pass faster. It has an effect only for x264, x265 and NVENC.
The Intel QSV, AMD AMF and VAAPI encoders have no 2-pass mode.

## Choose the speed preset

A slower **Speed preset** gives a smaller file at the same quality. Move the slider to **Speed** for
a faster encode, or to **Compression** for a smaller file.

- Keep the default if you are not sure. **Use the encoder's default** brings it back.
- With x264, **Placebo** is much slower than **Very slow** for almost no gain.
- With SVT-AV1, a value from 4 to 6 is a good balance for an archive.

VAAPI encoders have no speed preset.

## Change the frame rate

Keep **Frame rate** on **Same as source** unless a player needs a different rate.

| **Frame rate mode** | With **Same as source** | With a chosen rate |
|---|---|---|
| **Variable** (default) or **Peak** | Keeps the timing of the source | The rate is a maximum: a slower source keeps its rate, a faster or variable one gets the chosen rate |
| **Constant** | Writes every frame at the average rate of the source | Writes every frame at that rate |

## Choose 8-bit or 10-bit

With **Bit depth** at **10-bit**, smooth areas such as a sky show less banding (visible stripes),
and you can keep HDR. The default is **8-bit**. Some old players do not play 10-bit video.

The control shows only for encoders that have a 10-bit mode. If your graphics card lacks that mode,
**10-bit** is grey with the reason.

## Keep HDR

For good HDR from an HDR source:

1. Choose an encoder that has a 10-bit mode. For HDR10, choose x265 or SVT-AV1.
2. Set **Bit depth** to **10-bit**.
3. On the **Filters** tab, check that **HDR → SDR tone mapping** and **Colorspace** are off.

With **8-bit** and both filters off, the output is still marked as HDR, but smooth areas show
banding. A warning then appears at **Bit depth**. If the encoder can write 10-bit on your computer,
the **Issues** card on the **Summary** tab has the button **Encode 10-bit (keep HDR)**.

To make an SDR file instead, see [Convert HDR to SDR](picture.md#convert-hdr-to-sdr).

With x264, x265 and SVT-AV1, Reframe writes the colour information of the source into the output.
With x265 and SVT-AV1, it also writes the HDR10 brightness values. x264 cannot write these.

To see or change the HDR10 values, open **Advanced options**, then **HDR / colour**. The button
**Copy HDR metadata from source** fills the fields. It is not available for a group, because each
file gets the values of its own source.

Reframe shows HDR10+ and Dolby Vision information, but does not promise to keep it in an encode. A
copy of the video keeps it.

## Copy the video unchanged

Turn on **Video passthrough** to copy the video, for example to change only the audio, the subtitles
or the container. This is fast and loses no quality.

The video settings, the size and crop, and the filters then do not apply. Your video settings come
back when you turn the switch off. You cannot burn subtitles into a copied video. If you encode
[only a part](chapters-and-tags.md#encode-only-a-part), a copied video can start some seconds early.

If the container cannot hold the codec of the source, an error offers a fix. To change a file
without any encode, see [Change a file without an encode](remux-and-edit.md).

## Tune, profile, level and fast decode

Most encodes do not need these settings. The choices depend on the encoder.

| Setting | What it does | When to change it |
|---|---|---|
| **Tune** | Adjusts the encoder to a kind of picture, for example **Film**, **Animation** or **Grain** | When the picture is of that kind |
| **Profile** | Limits the features for older players | When a device asks for a profile |
| **Level** | Limits bitrate and resolution for a class of player | When a device asks for a level. Keep **Automatic** otherwise |
| **Fast decode** | Makes a file that is easier to play, a little bigger | When a slow device stutters |

With x265, you cannot use **Fast decode** and a **Tune** together.

## Change advanced options

Click **Advanced options**, then type a word in **Search options…** or choose a category. The list
shows only the options of the chosen encoder. An option's info button explains it and shows its
command line name.

**Show only changed** lists what you changed. To reset an option, click the reset button of its row.

A change can cause a warning or an error under the field, for example when one option needs another.

## Add custom parameters

Custom parameters are encoder settings that you type as text. Use them only when you know the names
that the encoder accepts.

1. In **Advanced options**, choose the category **Custom parameters**.
2. Type the parameters as `key=value:key=value`.
3. Wait for **The encoder accepts them (one-frame test).** If the test refuses a parameter, correct
   the text before you click **Add to queue**. The test does not stop you.

Custom parameters win over advanced options with the same name. Reframe refuses parameters that
make the encoder read or write files.

## See the FFmpeg command

The **FFmpeg command** area at the bottom of the tab shows what Reframe runs for this job. Click its
header to open or close it.

The command is written for the shell of the computer that runs Reframe. In the web app, that is the
server. On Windows it is for the Command Prompt, not for PowerShell.

The command can have more than one line. For example, 2-pass can run FFmpeg twice, and a last step
gives the finished file its name.

## Name the video track

Under **Track metadata**, you can set the **Language**, the **Name** and the **Flags** of the video
track, also with **Video passthrough**. See [Language, name and
flags](audio-and-subtitles.md#language-name-and-flags-of-a-track).

## All encoders

A lower quality value is always better.

| Encoder | Codec | Quality scale and range (default) | 10-bit | 2-pass |
|---|---|---|---|---|
| **x264** | H.264 | RF 0 to 51 (22) | Yes | Yes |
| **x265** | H.265 | RF 0 to 51 (22) | Yes | Yes |
| **SVT-AV1** | AV1 | RF 1 to 63 (30) | Yes | Yes |
| **VP9** | VP9 | CQ 0 to 63 (30) | Yes | Yes |
| **NVIDIA NVENC H.264** | H.264 | CQ 1 to 51 (27) | Yes | Yes |
| **NVIDIA NVENC H.265** | H.265 | CQ 1 to 51 (27) | Yes | Yes |
| **NVIDIA NVENC AV1** | AV1 | CQ 1 to 63 (33) | Yes | Yes |
| **Intel QSV H.264** | H.264 | ICQ 1 to 51 (25) | No | No |
| **Intel QSV H.265** | H.265 | ICQ 1 to 51 (25) | Yes | No |
| **Intel QSV AV1** | AV1 | ICQ 1 to 51 (22) | Yes | No |
| **AMD AMF H.264** | H.264 | CQ 0 to 51 (25) | No | No |
| **AMD AMF H.265** | H.265 | CQ 0 to 51 (25) | Yes | No |
| **AMD AMF AV1** | AV1 | CQ 1 to 255 (110) | Yes | No |
| **VAAPI H.264** | H.264 | QP 1 to 51 (25) | No | No |
| **VAAPI H.265** | H.265 | QP 1 to 51 (25) | Yes | No |
| **VAAPI AV1** | AV1 | QP 1 to 255 (110) | Yes | No |

VAAPI works only on Linux. "Yes" for 10-bit means that the encoder has the mode. Your graphics card
can still lack it.

**NVIDIA NVENC AV1** has had little testing, on one card (GeForce RTX 4060), so your results may
vary. An advanced option can still make a job fail. If one does, reset the advanced options, or use
**SVT-AV1**.

## An encoder is not available

Reframe tests the encoders on your computer. You cannot choose an encoder with the status
**Unavailable** or **The check failed**. The list shows the reason.

If the job uses such an encoder, the message **The video encoder is not available** appears at the
top of the **Video** tab, with these buttons:

| Button | What it does |
|---|---|
| **Use …** (closest match) | Changes to a similar encoder that works |
| **Choose encoder** | Opens the encoder list |
| **Use another FFmpeg…** | Opens **Settings → Tools**. It shows only when another FFmpeg build can help |
| **Check again** | Tests the encoders again |

| Reason | What to do |
|---|---|
| Not in this FFmpeg build | Use [another FFmpeg build](ffmpeg.md#which-build-to-choose) |
| The NVIDIA driver is too old | Update the driver, or use another FFmpeg build. For H.264 and H.265, Reframe names older builds it tried, with their driver, if there are any |
| No NVIDIA driver or GPU, no Intel QSV device, no VAAPI device or no AMD AMF runtime | Use a different encoder. In Docker, see [GPU](deployment.md#gpu) |
| The GPU cannot encode the codec, or the VAAPI driver has no encoder for it | Use a different codec or a software encoder |
| Every NVENC session of the GPU is in use | Wait until the other encodes finish, then click **Check again** |
| Not available on Windows | Use a different encoder |
| 10-bit is not supported by this GPU | Use **8-bit**, or a different encoder |

**Settings → Encoders** shows the **Status** of every encoder. After you correct a cause, click
**Re-scan** there to test them all again.

**Hardware test encodes** is on by default. When it is off, hardware encoders are **Not tested**,
and an encode can fail. On a computer with two graphics cards, **VAAPI device** selects which one
Reframe uses.
