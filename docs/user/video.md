# Video

This page helps you get a good picture at a reasonable file size. All settings are on the **Video**
tab. An encoder is the part of FFmpeg that writes the video in one format (a codec).

## Choose an encoder

Choose the encoder from the **Video encoder** list.

| I want | Encoder | Codec |
|---|---|---|
| A file that plays on almost every device | **x264** | H.264 |
| A smaller file, and my players support H.265 | **x265** | H.265 |
| The smallest file at a given quality, and my players support AV1 | **SVT-AV1** | AV1 |
| A WebM file | **SVT-AV1**, or **VP9** (slow, and the files are larger) | AV1 or VP9 |
| A very fast encode on a graphics card | an encoder of **NVIDIA NVENC**, **Intel QSV**, **AMD AMF** or **VAAPI** | depends |

The **Software** encoders (x264, x265, SVT-AV1 and VP9) use the processor. The other groups are
hardware encoders, which use the graphics card. Hardware encoders are much faster. At the same
quality, their files are often larger. The info button of **Video encoder** says what the chosen
encoder is good for.

The container (the file type) limits your choice:

| Codec | Containers |
|---|---|
| H.264 and H.265 | MKV, MP4 |
| AV1 and VP9 | MKV, MP4, WebM |

See [Output file and name](output-and-naming.md) to change the container.

When you change the encoder, Reframe does these things:

- It converts the quality value to the scale of the new encoder. The result is approximate.
- It resets or removes the settings that the new encoder does not have, also advanced options.
- It removes your custom parameters and shows **Custom parameters removed**. Undo brings them
  back.

## Set the quality

With **Constant quality**, you choose how good the picture is, and the file size follows the
content. This is the default for **Rate control**.

1. Open the **Video** tab.
2. Keep **Rate control** on **Constant quality**.
3. Move the **Quality** slider, or type the quality value.

A lower number gives a better picture and a bigger file. The label shows the scale, for example
**Quality (RF)** or **Quality (CQ)**. Do not compare numbers of different encoders. RF 22 and CQ 22
are not the same quality.

For x264, x265 and SVT-AV1, a bracket under the slider shows the recommended range. The range
depends on the number of lines of the output picture, which is its shorter side.

| Output lines | x264 and x265 (RF) | SVT-AV1 (RF) |
|---|---|---|
| Up to 576 | 18 to 22 | 22 to 32 |
| Up to 720 | 19 to 23 | 25 to 35 |
| Up to 1080 | 20 to 24 | 25 to 35 |
| More than 1080 | 22 to 28 | 25 to 40 |

With x264 and x265, RF 0 is lossless in 8-bit. With NVENC, the **Tune** choice **Lossless** does
this.

## Aim for a file size

Use **Average bitrate** when the size matters more than the exact quality. The bitrate is the amount
of data for each second of video.

1. Open the **Video** tab.
2. Set **Rate control** to **Average bitrate**.
3. Type the value in **Average bitrate** (in kb/s, from 100 to 200,000).
4. Turn on **2-pass encoding**. The encoder analyses the video twice for a better result, so the
   encode takes longer.
5. Open the **Summary** tab.
6. Read the **Estimate** card, which shows the expected size.

**Turbo first pass** makes the first pass faster. It has an effect only for x264, x265 and NVENC.
The Intel QSV, AMD AMF and VAAPI encoders have no 2-pass mode.

In **Constant quality** mode, the **Estimate** card shows **Depends on content**.

## Choose the speed preset

The **Speed preset** slider trades encode time for file size. A slower preset gives a smaller file
at the same quality, and the encode takes longer. **Faster** is at the left end, and **Better
compression** is at the right end.

- Keep the default if you are not sure.
- With x264, **Placebo** is much slower than **Very slow** for almost no gain.
- With SVT-AV1, a value from 4 to 6 is a good balance for an archive.
- Click **Use the encoder's default** to undo your choice.

VAAPI encoders have no speed preset.

## Change the frame rate

Keep **Frame rate** on **Same as source** unless a player needs a different rate. The frame rate is
the number of pictures for each second.

| **Frame rate mode** | With **Same as source** | With a chosen rate |
|---|---|---|
| **Variable** (default) | Keeps the timing of the source | The rate is a maximum |
| **Peak** | Keeps the timing of the source | The rate is a maximum |
| **Constant** | Writes every frame at the average rate of the source | Writes every frame at that rate |

"The rate is a maximum" means this. A slower source keeps its rate. A faster or variable source
gets the chosen rate.

## Choose 8-bit or 10-bit

The bit depth is the number of steps for each colour. With **10-bit**, smooth areas such as a sky
show less banding (visible stripes), and you can keep HDR. The default is **8-bit**.

Choose **8-bit** or **10-bit** under **Bit depth**. The control shows only for encoders that have a
10-bit mode. Your graphics card can lack that mode, and then **10-bit** is grey with the reason.
Some old players do not play 10-bit video.

## Keep HDR

HDR is video with a wider range of brightness and colour than normal video (SDR). You get good HDR
when all of these are true:

- The source is HDR.
- **HDR → SDR tone mapping** is off on the **Filters** tab.
- **Colorspace** is off on the **Filters** tab.
- **Bit depth** is **10-bit**.

To keep HDR, do these steps:

1. Choose an encoder that has a 10-bit mode. For HDR10, choose x265 or SVT-AV1.
2. Set **Bit depth** to **10-bit**.
3. Make sure that **HDR → SDR tone mapping** and **Colorspace** are off.

With **8-bit** and both filters off, the output is still marked as HDR, but smooth areas show
banding. A warning then appears at **Bit depth**. If the encoder can write 10-bit on your computer,
the **Issues** card on the **Summary** tab has the button **Encode 10-bit (keep HDR)**, which
corrects it.

To make an SDR file instead, see [Convert HDR to SDR](picture.md#convert-hdr-to-sdr).

With x264, x265 and SVT-AV1, Reframe writes the colour information of the source into the output.
With x265 and SVT-AV1, it also writes the HDR10 brightness values of the source. x264 cannot write
these values. You do not have to copy them yourself.

If you want to see or change the HDR10 values, open **Advanced options**, then **HDR / colour**.
The button **Copy HDR metadata from source** fills the fields. It is not available for a group,
because each file of the group gets the values of its own source.

Reframe shows HDR10+ and Dolby Vision information, but does not promise to keep it in an encode. A
copy of the video keeps it.

## Copy the video unchanged

Turn on **Video passthrough** to take the video over without an encode. There is no quality loss,
and it is fast. Use it to change only the audio, the subtitles or the container.

The video settings, the size and crop, and the filters then do not apply. Reframe keeps your video
settings, so they come back when you turn the switch off. You cannot burn subtitles into a copied
video. If you encode [only a part](chapters-and-tags.md#encode-only-a-part), a copied video can
start some seconds early.

The container must accept the codec of the source. If it does not, an error offers a fix. To change
a file without any encode, see [Change a file without an encode](remux-and-edit.md).

## Tune, profile, level and fast decode

Most encodes do not need these settings. The choices depend on the encoder.

| Setting | What it does | When to change it |
|---|---|---|
| **Tune** | Adjusts the encoder to a kind of picture, for example **Film**, **Animation** or **Grain** | When the picture is of that kind |
| **Profile** | Limits the features for older players | When a device asks for a profile |
| **Level** | Limits bitrate and resolution for a class of player | When a device asks for a level. Keep **Automatic** otherwise |
| **Fast decode** | Makes a file that is easier to play on slow devices, a little bigger | When a slow device stutters |

With x265, you cannot use **Fast decode** and a **Tune** together.

## Change advanced options

1. Click **Advanced options** to open the section.
2. Type a word in **Search options…**, or choose a category.
3. Change the value of the option. The row is highlighted.

Tick **Show only changed** to see what you changed. To reset an option, click the reset button of
its row. The info button of an option explains it and shows its command line name.

The list shows only the options of the chosen encoder. A change can cause a warning or an error
under the field, for example when one option needs another.

## Add custom parameters

Custom parameters are settings for the encoder that you type as text. Use them only when you know
the names that the encoder accepts.

1. Open **Advanced options**.
2. Choose the category **Custom parameters**.
3. Type the parameters as `key=value:key=value`.
4. Wait for the result of the test, which encodes one frame.

The result **The encoder accepts them (one-frame test).** means that you can continue. If the test
refuses a parameter, correct the text before you click **Add to queue**. The test does not stop you.

Custom parameters win over advanced options with the same name. Reframe refuses parameters that
make the encoder read or write files.

## See the FFmpeg command

The **FFmpeg command** area at the bottom of the tab shows what Reframe runs for this job. Click its
header to open or close it. Click **Copy** to copy the command.

The command is written for the shell of the computer that runs Reframe. In the web app, this is the
server. On Linux it is for a normal Linux shell. On Windows it is for the Command Prompt, not for
PowerShell.

The command can have more than one line. For example, 2-pass can run FFmpeg twice, and a last step
gives the finished file its name.

## Name the video track

Under **Track metadata**, you can set the **Language**, the **Name** and the **Flags** of the video
track. This also works with **Video passthrough**. See
[Audio and subtitles](audio-and-subtitles.md) for more about these values.

## All encoders

A lower quality value is always better. The speed preset list is not in this table.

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

## An encoder is not available

Reframe tests the encoders on your computer. You cannot choose an encoder with the status
**Unavailable** or **The check failed**. The list shows the reason.

If the job uses such an encoder, the message **The video encoder is not available** appears at the
top of the **Video** tab. Choose one of these buttons:

| Button | What it does |
|---|---|
| **Use …** (closest match) | Changes to a similar encoder that works |
| **Choose encoder** | Opens the encoder list |
| **Use another FFmpeg…** | Opens **Settings → Tools**. It shows only when another FFmpeg build can help |
| **Check again** | Tests the encoders again |

| Reason | What to do |
|---|---|
| Not in this FFmpeg build | Use [another FFmpeg build](ffmpeg.md#which-build-to-choose) |
| The NVIDIA driver is too old | Update the driver, or use another FFmpeg build |
| No NVIDIA driver or GPU, no Intel QSV device, no VAAPI device or no AMD AMF runtime | Use a different encoder. In Docker, see [GPU](deployment.md#gpu) |
| The GPU cannot encode the codec, or the VAAPI driver has no encoder for it | Use a different codec or a software encoder |
| Every NVENC session of the GPU is in use | Wait until the other encodes finish, then click **Check again** |
| Not available on Windows | Use a different encoder |
| 10-bit is not supported by this GPU | Use **8-bit**, or a different encoder |

To see the status of every encoder, open **Settings → Encoders**:

1. Read the **Status** column.
2. Correct the cause.
3. Click **Re-scan** to test all encoders again.

**Hardware test encodes** is on by default. When it is off, hardware encoders are **Not tested**,
and an encode can fail. On a computer with two graphics cards, **VAAPI device** selects which one
Reframe uses. See [Getting FFmpeg](ffmpeg.md) for how to get a different build.
