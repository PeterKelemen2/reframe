# Preview

**Preview** in the **Workspace** shows single frames of the source and the output, and can encode a
short clip.

## Look at a frame

Reframe takes a number of frames spread across the video.

- Click a dot in the **Frames** row of the **Programme** strip.
- With the focus in the preview, press the left or right arrow key for the previous or next frame.
- For another moment, type a number of seconds in **Go to a time (seconds)** and click **Show**.

## Compare before and after

Choose a view above the picture.

| View | What you see |
|---|---|
| **Source** | The frame as it is in the file, with the rotation of the file applied |
| **Output** | The frame after your crop, rotation, filters and size |
| **Split** | Source on the left and output on the right. Drag on the picture to move the divider. |
| **Side by side** | Two pictures, **Source** and **Output** |

The **Dimensions** tab changes to **Source** and is the only tab that shows the crop lines. The
**Filters** tab changes to **Split**. Other tabs return to the view you chose last.

To look at details, set **Zoom** to **100 %** or **200 %**, then hold the Space bar and drag the
picture. **Fit** shows the whole frame again.

## What the preview does not show

The **Output** view is not an encoded frame. It does not show:

- the loss that the video encoder causes,
- [burned-in subtitles](audio-and-subtitles.md#burn-in-subtitles).

A preview clip shows both.

The preview converts HDR video to SDR for the screen, so its colours are not the exact colours of an
HDR output. If **Video passthrough** is on, the output frames are the source picture.

## Encode a preview clip

A preview clip is a short part of the output, encoded with the job's settings, audio and burned-in
subtitles included.

1. Choose the start frame with a dot in **Frames**.
2. Under **Encoded preview**, choose a **Clip length**: **10 s**, **15 s**, **30 s** or **60 s**.
3. Click **Encode preview**. **Cancel** stops it.

Near the end of the file, the clip is shorter. It goes to the cache, not to your output folder.
Reframe encodes it on its own, so it does not match the same seconds of the output exactly. If the
output normalises the loudness, Reframe measures only the clip.

The range that you set for the job does not apply to the clip.

If you change the frame, the length or the settings, the clip disappears. Choose the same values
again to see it. If you show another file, Reframe removes the clips and stops a running one.

### Compare frames of the clip

This is the best way to judge quality. Click **Compare frames**, then step through five frames of
the clip with **Previous frame** and **Next frame**. Each is a split picture of the **Source** and
the **Encoded preview**. **Play the clip** goes back to the player.

### Play it outside Reframe

Click **Open in external player** (desktop app) or **Open in a new tab** (web app).

If the clip cannot play in the window, as with some video formats in some browsers, Reframe shows
the reason and the frame comparison. If it does not play in the new tab either, save the file and
play it in a video player.

## See a larger preview

- In the desktop app, click **Open the preview in its own window**. The window follows the main
  window, and the crop handles work there. Close it to bring the preview back.
- In the web app, click **Show the preview large**. On a phone, this preview is on its side: turn the
  phone to the left. The picture is on the left, the frames are below it, and the controls are on the
  right.

## Hide the preview

Click **Hide the preview** or **Show the preview**. The preview opens by itself on the **Summary**,
**Dimensions**, **Filters** and **Video** tabs, and stays closed on the others until you open it.
Reframe remembers your choice. You cannot change the width of the column.

When the preview is hidden, the **Programme** strip stays above the tabs. Click its title to fold
it.

## The Programme strip

The strip is a timeline of the output. At the top it shows the start and end time, the number of
chapters and the number of lanes. A lane is one audio or subtitle track.

| Row | What it shows | What a click does |
|---|---|---|
| Time ruler | The times. The shaded part is what Reframe encodes. | Nothing |
| **Ch** | The chapters. Point to a block to see its title. | Nothing |
| **Frames** | One dot for each frame of the preview | Shows that frame |
| **A1**, **A2**, then **S1** | The audio and subtitle tracks of the output, with language and role | Opens that track on its tab |

The roles are **forced** (only the lines for foreign speech), **SDH** (for the deaf and hard of
hearing), **signs**, **AD** (audio description), **comm.** (commentary) and **music**. The colour of
a lane shows its language. A pale lane is a commentary, an outlined lane is burned in, and a dashed
lane holds forced lines only.

For a group, a mark at the end of a lane tells you which files do not have that track, for example
**not in E09**, or **−E09** in a narrow strip. For several files, it gives their number.

To set the part to encode, see [Encode only a part](chapters-and-tags.md#encode-only-a-part).

## Preview settings

In **Settings → Preview**:

| Setting | Default | Meaning |
|---|---|---|
| **Number of sample frames** | 10 (1 to 60) | The frames of the preview strip and of crop detection |
| **Cache size limit** | 1024 MiB | The space for frames and clips. When it is full, the least recently used files go first. |
| **Clear cache** | | Frees the space |

In the web app, the cache is on the server.

## Messages

| Message | What to do |
|---|---|
| **Open a file to see its frames.** | Open a file. |
| **This file has no video stream: there are no frames to show.** | Nothing: the file has only sound. |
| **The frames could not be made: …** | Read the reason, check the file and FFmpeg, then click **Try again**. |
| **The output frame could not be made: …** | Correct the filter settings, then click **Try again**. |
| **No frame at … s** | Read the reason. Often the time is after the end: type an earlier one. |
| **The preview could not be encoded: …** | Read the reason. Correct the errors of the job or choose an earlier frame. |
| **The clip cannot be opened: The clip is not in the cache** | Click **Encode preview** again. |
| **… shown without tone mapping (pale)** | Your FFmpeg cannot convert HDR for the screen. See [Getting FFmpeg](ffmpeg.md). |

For other problems, see [Troubleshooting](troubleshooting.md).
