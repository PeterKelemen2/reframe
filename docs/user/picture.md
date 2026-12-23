# Crop, size and filters

Crop, size and rotation are on the **Dimensions** tab, filters on the **Filters** tab. To see the
result before you encode, use the [preview](preview.md).

If **Video passthrough** is on in the [Video](video.md) tab, Reframe copies the video, and the
settings on this page have no effect.

## Remove black bars

Set **Crop mode** on the **Dimensions** tab. The preset chooses the starting value (see
[Presets](presets.md)).

| Choice | What it does | Use it when |
|---|---|---|
| **Automatic** | Finds the bars on several frames and takes the most common result | The bars are the same all through the film |
| **Conservative** | Removes only what is black on every one of those frames | The picture changes shape during the film |
| **None** | Keeps the whole frame | |
| **Manual** | Uses your values | The automatic result is wrong |

The line **Detected** shows the crop of each edge in pixels (**T**, **B**, **L**, **R**) and on how
many frames Reframe found this result. The line at the top of the tab shows the new size. In the
**Source** view of the preview, the removed area is dark.

Reframe detects the bars when a file is shown in the editor. For a group, it detects them for every
file when you queue the group. **Add all open files** does not detect them: only the file that the
editor shows now keeps its crop. The others get none, even if you showed them before.

### When the frames do not agree

Some films have scenes that fill more of the screen than others. **Automatic** can then cut into the
picture, and this warning appears. A difference of 4 pixels or less gives no warning: Reframe then
uses the larger bar.

**Automatic removes …, but only … is black on every sample frame.**

- Click **Use Conservative** to remove only what is always black.
- Click **Check crop on all frames** to look first.

With **Conservative**, the line **Some frames have more black bars** means that some bars stay in
some scenes. This is normal.

## Set the crop by hand

Set **Crop mode** to **Manual**, type a value in **Top**, **Bottom**, **Left** or **Right**, and
press Enter. You can also drag the four handles in the **Source** view of the preview, or move them
with the arrow keys (see [Keyboard shortcuts](keyboard.md)).

The values are pixels of the source, before **Rotate** and **Flip horizontally**. Reframe adjusts
them to what the video format allows, usually even numbers, and a note tells you when it does.

### Look closely with the magnifier

The **Crop magnifier** shows the pixels along the four crop lines. The yellow line must be where the
black bar ends. The pink area is what Reframe removes.

Choose **2×**, **4×** or **8×**. **Pixel grid** shows the single pixels, and the arrow buttons
go to another frame.

You can move the edges only in **Manual** mode. In that mode, a round magnifier also follows the
mouse over the **Source** picture.

## Check the crop on all frames

1. Click **Check crop on all frames** under the magnifier.
2. Wait for the summary line, for example **The crop removes picture content on no frame.**
3. Look at each frame with the mark **Removes picture**. Click a frame to see it large in the
   preview.

The pink tint is what your crop removes. The blue hatching is the black bars detected on that frame.
**Removes picture** appears when the removed area has detail. A removed area of one flat colour gets
no mark, so also look at the frames yourself.

## Crop in a group

In a group, **Automatic** and **Conservative** find the bars of each file separately, when you queue
the group. **Manual** gives every file the same crop.

To crop one file differently, set **Apply edits to** to **This file only** and change the crop. See
[Encode a season](batch.md).

## Change the size

Choose the output size in the **Size** list on the **Dimensions** tab. The preset chooses the
starting value.

| Size | Result |
|---|---|
| **Same as cropped source** | The size stays. A source with non-square pixels gets its true shape. |
| **Fit within** | The picture keeps its shape and fits inside the **Box** |
| **Exact width** | You give the **Width**, and the height follows |
| **Exact height** | You give the **Height**, and the width follows |

The **Box** can be **2160p (3840×2160)**, **1440p (2560×1440)**, **1080p (1920×1080)**, **720p
(1280×720)**, **576p (1024×576)**, **480p (854×480)** or **Custom W×H**. For a portrait video,
Reframe turns the box. It adds no black bars, so the output can be smaller than the box in one
direction.

Reframe does not make the picture larger than the source unless you turn on **Allow upscaling**.

## Rotate or mirror

- **Rotate** turns the picture clockwise by **90°**, **180°** or **270°**, in addition to any
  rotation that the file already has.
- **Flip horizontally** mirrors the picture left to right.

To flip the picture upside down, use **180°** and **Flip horizontally**.

## DVD video and other special settings

These settings are in the **Advanced** section at the bottom of the **Dimensions** tab. Most people
do not need them.

| Setting | Default | When to change it |
|---|---|---|
| **Pixel aspect** | **Square pixels** | DVD video has pixels that are not square. Choose **Keep source (anamorphic)** only to store it at its original resolution. **Custom PAR** sets the shape of one pixel. |
| **Modulus** | **2** | The width and height become a multiple of this number. Most encoders need 2. |
| **Scaler** | **Lanczos** | The method that changes the size. **Lanczos** and **Spline** are the sharpest, **Bicubic** is a balance, **Bilinear** is the fastest and softest. |

## Read the line at the top of the tab

The line shows the source size, each change, then the output size and its shape:

`Source 1920×1080 (16:9, square) → Crop 1920×800 → Output 1920×800 · 2.40:1 · square pixels`

The notes below it explain each automatic change. A red line means that a setting is not valid. An
amber line means that the picture is enlarged.

## Use a filter

Each filter is off until you or the preset turn it on. Use one only for a problem that you see: on a
clean source, some filters make the picture softer.

1. On the **Filters** tab, turn on the filter's switch.
2. Set what the filter offers: the method (**Implementation**), the strength (**Preset**) and the
   variant (**Tune**).
3. Compare the two halves of the preview.

This **Preset** is not the job's [preset](presets.md). **Tune** has no effect with the preset
**Custom**.

Click a filter (on a phone, the ⓘ before its name) to read its help: **What it does**, **Use it when**, **Avoid when**, **Speed cost**
and the settings. Reframe applies the filters in the order of the list.

## Which filter for which problem

| What you see | Filter | Start with | Speed cost |
|---|---|---|---|
| Comb-like lines on moving things, film on an NTSC DVD | **Detelecine** | **Default** | Low |
| Comb-like lines on moving things, only in some parts | **Interlace detection** with **Deinterlace** | **Default** for both | Low |
| Comb-like lines on moving things, everywhere | **Deinterlace** | **Bwdif**, **Default** | Low |
| Noise or grain in an old or dark film | **Denoise** | **Light** | High |
| Square blocks from heavy compression | **Deblock** | **Medium** | Low |
| A soft picture | **Sharpen** | **Unsharp**, **Light** | Low |
| Coloured noise or rainbow edges | **Chroma smooth** | **Light** | Low |
| A black-and-white film with a colour tint | **Grayscale** | **On** | Low |
| Grey, pale colours from an HDR source | **HDR → SDR tone mapping** | **On** | Medium |

In **Denoise**, **NLMeans** gives the better picture and is slow. **HQDN3D** is much faster and can
smear detail.

### Interlaced video and film on NTSC DVDs

- For interlaced video, such as sports and news, use **Deinterlace**. Its preset **Bob** gives twice
  the frames per second.
- For a source that is interlaced only in some parts, also turn on **Interlace detection**.
  **Deinterlace** then changes only the combed frames.
- For a film on an NTSC DVD (North America and Japan) with combing on two of every five frames, use
  **Detelecine**. It gives back the original 24 frames per second.

Several built-in presets already turn on **Interlace detection** and **Deinterlace**.

## Convert HDR to SDR

On a normal screen, HDR video looks pale unless you convert it. This is called tone mapping.

1. On the **Filters** tab, check **HDR format** in the **Source colour** box, under the
   **Colorspace** filter. Tone mapping does nothing for an SDR source.
2. Turn on **HDR → SDR tone mapping**. The line at the bottom of the box then says **Tone mapping
   converts … to BT.709 SDR.**
3. For another look, choose a **Tune** and compare the two halves in the [preview](preview.md).

| Implementation | Runs on | Tunes |
|---|---|---|
| **zscale + tonemap** | The processor | **Hable** (default), **Mobius**, **Reinhard** |
| **libplacebo** | The graphics card, with Vulkan | **BT.2390** (default), **Hable**, **Mobius**, **Reinhard** |

**Hable** is a little darker with more contrast. **Mobius** keeps the colours of the middle tones.
**Reinhard** makes the bright areas brighter. **BT.2390** looks natural. With **libplacebo**, the
preset **On** measures the brightness of each scene. **On, no peak detection** uses one curve for
the whole video.

The output has the bit depth set on the **Video** tab, and no HDR data.

To keep HDR instead, see [keep HDR](video.md#keep-hdr).

## Change the colour standard

**Colorspace** converts the colours to another standard and marks the output with it, for example
for an old DVD or TV source that must play like HD video.

| Preset | For |
|---|---|
| **BT.709** | HD and normal SDR video |
| **BT.2020** | UHD video in SDR |
| **BT.601 SMPTE-C (NTSC)** | Old NTSC video |
| **BT.601 EBU (PAL)** | Old PAL video |
| **Custom** | Your own settings |

For an HDR source, also turn on tone mapping, or the picture looks washed out. The warning has the
button **Enable tone mapping**.

## Your own filter text

**Custom filter** adds your own FFmpeg filters after the crop and before the size change. You need
to know the FFmpeg filter syntax.

1. Turn on **Custom filter**.
2. Type the text in **Filter chain**.
3. Wait for **FFmpeg accepts it (one-frame test).**

Some filters also have the preset **Custom**, with a field **Parameters**.

In the web app, you can use only filters from a fixed list of safe filters, in one chain and without
names in square brackets.

## Messages

| Message | What to do |
|---|---|
| **The custom preset of … needs its parameters.** | Type the text, or click the button that offers another preset or turns off the filter. |
| **… with … cannot run** | Choose the other **Implementation** or turn the filter off. Your FFmpeg may lack the filter. See [Getting FFmpeg](ffmpeg.md). |
| **… has not been tested on this computer** | The encode fails if the method cannot run. Choose the other **Implementation** to be safe. |
| **The test encode of one frame failed** or **FFmpeg refused** | Correct your filter text. |
| **Manual crop has no values: no crop is applied.** | Type values, or click **Do not crop**. |
| **Crop detection failed** | Click **Detect again**. |
| **Crop left + right (…) removes the full width**, or **Crop top + bottom (…) removes the full height** | Make the crop smaller. This can happen when one crop applies to smaller files. |
| **Colorspace converts HDR … to SDR without tone mapping** | Click **Enable tone mapping**. |
| **… source encoded in 8 bits without tone mapping** | Click **Turn on tone mapping (SDR output)** or **Encode 10-bit (keep HDR)**. |
