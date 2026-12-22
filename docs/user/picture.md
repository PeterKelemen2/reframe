# Crop, size and filters

This page tells you how to change the picture of the output. You can remove black bars, change the
size, rotate the picture, clean up a bad source and convert HDR video for normal screens.

The **Dimensions** tab holds crop, size and rotation. The **Filters** tab holds the filters. To see
the result before you encode, use the [preview](preview.md).

## Remove black bars

Black bars are the empty strips above and below a film, or at its left and right. To crop is to cut
them off. The **Crop mode** setting on the **Dimensions** tab has four choices.

| Choice | What it does | Use it when |
|---|---|---|
| **Automatic** | Finds the bars on several frames and takes the most common result | The bars are the same all through the film |
| **Conservative** | Removes only what is black on every one of those frames | The picture changes shape during the film |
| **None** | Keeps the whole frame | You do not want a crop |
| **Manual** | Uses your values | The automatic result is wrong |

The preset chooses the mode at the start. For the built-in presets, see [Presets](presets.md).

To remove the bars automatically:

1. Open the **Dimensions** tab.
2. Set **Crop mode** to **Automatic**.
3. Wait for the line with **Detected**.
4. Read the line at the top of the tab to see the new size.

The line **Detected** shows the crop of each edge in pixels. **T**, **B**, **L** and **R** mean top,
bottom, left and right. It also tells on how many frames Reframe found this result.

In the **Source** view of the preview, the removed area is dark and a thin frame shows what stays.

Reframe detects the bars when a file is shown in the editor. For a group, it detects them for every
file when you queue the group. **Add all open files** does not detect them. Only the file that the
editor shows now keeps its crop. The other files get no crop, also those that you showed before.

### When the frames do not agree

Some films have scenes that fill more of the screen than others. **Automatic** can then cut into the
picture, and this warning appears:

**Automatic removes …, but only … is black on every sample frame.**

- Click **Use Conservative** to remove only what is always black.
- Click **Check crop on all frames** to look first.

With **Conservative**, the line **Some frames have more black bars** tells you that some bars stay
in some scenes. This is normal.

## Set the crop by hand

1. Set **Crop mode** to **Manual**.
2. Type a value in **Top**, **Bottom**, **Left** or **Right**.
3. Press Enter.

The values are pixels of the source. Reframe adjusts them to values that the video format allows,
usually even numbers. A short note tells you when it changes a value.

You can also drag the edges on the preview. Use the **Source** view and drag one of the four
handles. The handles also work with the arrow keys (see [Keyboard shortcuts](keyboard.md)).

Reframe measures the crop on the source picture, before **Rotate** and **Flip horizontally**.

### Look closely with the magnifier

The **Crop magnifier** shows the pixels along the four crop lines. In **Manual** mode, you can also
move the mouse over the **Source** picture to see a round magnifier.

- Choose **2×**, **4×** or **8×**.
- Tick **Pixel grid** to see the single pixels.
- Use the arrow buttons to go to another frame.

The yellow line must be where the black bar ends. The pink area is the part that Reframe removes. In
**Automatic** and **Conservative** mode, the magnifier only shows the result. Choose **Manual** to
move the edges.

## Check the crop on all frames

1. Click **Check crop on all frames** under the magnifier.
2. Wait for the summary line, for example **The crop removes picture content on no frame.**
3. Look at each frame with the mark **Removes picture**.
4. Click a frame to see it large in the preview.

On each frame, the pink tint is what your crop removes. The blue hatching is the black bars that
detection found on that frame. The mark **Removes picture** appears when the removed area has
detail. A removed area of one flat colour gets no mark, so also look at the frames yourself.

## Crop in a group

In a group (for example, a season), **Automatic** and **Conservative** find the bars of each file
separately, when you queue the group. **Manual** gives every file the same crop.

To crop one file differently, set **Apply edits to** to **This file only** and change the crop. See
[Encode a season](batch.md).

## Change the size

The **Size** list on the **Dimensions** tab sets the output size. The preset chooses it at the
start.

| Size | Result |
|---|---|
| **Same as cropped source** | The size stays. A source with non-square pixels gets its true shape. |
| **Fit within** | The picture keeps its shape and fits inside the **Box** |
| **Exact width** | You give the **Width**, and the height follows |
| **Exact height** | You give the **Height**, and the width follows |

For **Fit within**, choose a **Box**: **2160p (3840×2160)**, **1440p (2560×1440)**,
**1080p (1920×1080)**, **720p (1280×720)**, **576p (1024×576)**, **480p (854×480)** or
**Custom W×H**. For a portrait video, Reframe turns the box.

Reframe does not make the picture larger than the source. To allow that, turn on
**Allow upscaling**. A larger picture gets no new detail.

Reframe does not add black bars to fill a box. The output can thus be smaller than the box in one
direction.

## Rotate or mirror

- Under **Rotate**, choose **90°**, **180°** or **270°** to turn the picture clockwise.
- Turn on **Flip horizontally** to mirror the picture left to right.

Use **Rotate** for a phone video that lies on its side. The turn is added to any rotation that the
file already has. To flip the picture upside down, use **180°** and **Flip horizontally**.

## DVD video and other special settings

Open the **Advanced** section at the bottom of the **Dimensions** tab. Most people can leave it
closed.

| Setting | Default | When to change it |
|---|---|---|
| **Pixel aspect** | **Square pixels** | DVD video has pixels that are not square. Choose **Keep source (anamorphic)** only if you want to store it at its original resolution. **Custom PAR** lets you give the shape of one pixel yourself. |
| **Modulus** | **2** | The width and height become a multiple of this number. Most encoders need 2. |
| **Scaler** | **Lanczos** | The method that changes the size. **Lanczos** and **Spline** are the sharpest. **Bicubic** is a balance. **Bilinear** is the fastest and the softest. |

## Read the line at the top of the tab

The line shows each step, for example:

`Source 1920×1080 (16:9, square) → Crop 1920×800 → Output 1920×800 · 2.40:1 · square pixels`

It shows the source size, then each change, then the output size and its shape. The notes below
explain each automatic change. A red line means that a setting is not valid. An amber line means
that the picture is enlarged.

If **Video passthrough** is on in the [Video](video.md) tab, Reframe copies the video. The settings
on this page then have no effect.

## Use a filter

A filter changes the picture, for example to remove noise. Each filter is off until you or the
preset turn it on.

1. Open the **Filters** tab. The preview shows **Split**.
2. Turn on the switch of the filter.
3. If the **Implementation** list appears, choose a method or keep the one that is shown.
4. If the **Preset** list appears, choose the strength.
5. If the **Tune** list appears, choose a variant or keep **Default**.
6. Look at the right half of the preview.

This **Preset** is the strength of one filter. It is not the [preset](presets.md) of the job. A
**Tune** has no effect with the preset **Custom**.

Click a filter to read its help. The help shows **What it does**, **Use it when**, **Avoid when**,
**Speed cost** and the settings. Reframe applies the filters in the order of the list.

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
smear detail. Use a filter only for a problem that you see. On a clean source, some filters make
the picture softer.

### Interlaced video and film on NTSC DVDs

Interlaced video stores every second line at a different moment. On a modern screen, moving things
then get comb-like edges.

- For sports, news and other video that is interlaced, use **Deinterlace**.
- For a source that is interlaced only in some parts, also turn on **Interlace detection**.
  **Deinterlace** then changes only the combed frames.
- For a film on an NTSC DVD (the system of North America and Japan) with combing in a regular
  pattern (two of every five frames), use **Detelecine**. It gives back the original 24 frames per
  second.

The **Deinterlace** preset **Bob** gives twice the frames per second. Several built-in presets
already turn on **Interlace detection** and **Deinterlace**.

## Convert HDR to SDR

HDR video has a wider range of brightness than normal (SDR) video. On a normal screen, HDR video
looks pale unless you convert it. This conversion is called tone mapping.

1. Open the **Filters** tab.
2. Look at **HDR format** in the **Source colour** box, under the **Colorspace** filter. It shows
   what the source is.
3. Turn on **HDR → SDR tone mapping**.
4. Read the line at the bottom of the box. It says **Tone mapping converts … to BT.709 SDR.**
5. Choose a **Tune** if you want another look.
6. Compare the two halves in the [preview](preview.md).

There are two methods under **Implementation**:

| Method | Runs on | Tunes |
|---|---|---|
| **zscale + tonemap** | The processor | **Hable** (default), **Mobius**, **Reinhard** |
| **libplacebo** | The graphics card, with Vulkan | **BT.2390** (default), **Hable**, **Mobius**, **Reinhard** |

**Hable** is a little darker with more contrast. **Mobius** keeps the colours of the middle tones.
**Reinhard** makes the bright areas brighter. **BT.2390** looks natural. With **libplacebo**, the
preset **On** measures the brightness of each scene. **On, no peak detection** uses one curve for
the whole video.

Tone mapping does nothing for a source that is already SDR. The output bit depth is the one on the
**Video** tab.

To keep HDR instead, leave **HDR → SDR tone mapping** and **Colorspace** off and encode in 10-bit.
See [keep HDR](video.md#keep-hdr). When Reframe converts HDR, it removes the HDR data from the
output.

## Change the colour standard

**Colorspace** converts the colours to another standard and marks the output with it. Use it, for
example, for an old DVD or TV source that must play like HD video.

| Preset | For |
|---|---|
| **BT.709** | HD and normal SDR video |
| **BT.2020** | UHD video in SDR |
| **BT.601 SMPTE-C (NTSC)** | Old NTSC video |
| **BT.601 EBU (PAL)** | Old PAL video |
| **Custom** | Your own settings |

For an HDR source, also turn on tone mapping. Without it, the picture looks washed out. Click
**Enable tone mapping** in the warning.

## Your own filter text

**Custom filter** adds your own FFmpeg filters after the crop and before the size change. You need
to know the FFmpeg filter syntax.

1. Turn on **Custom filter**.
2. Type the text in **Filter chain**.
3. Wait for **FFmpeg accepts it (one-frame test).**

Some filters also have the preset **Custom**, with a field **Parameters**. In the web app, you can
use only filters from a fixed list of safe filters, in one chain and without names in square
brackets. Reframe refuses other text.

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
