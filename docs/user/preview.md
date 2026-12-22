# Preview

This page tells you how to check the picture before you encode. You can look at single frames,
compare the source with the output, and encode a short clip.

The preview is the column on the right of the **Workspace**. To change what you see, use the tabs
described in [Crop, size and filters](picture.md).

## Look at a frame

A frame is one picture of the video. Reframe takes a number of frames spread across the video.

- Click a dot in the **Frames** row of the **Programme** strip to see that frame.
- With the focus in the preview, press the right arrow key for the next frame and the left arrow key
  for the previous frame.
- To see another moment, type a number of seconds in **Go to a time (seconds)** and click **Show**.

The line under the strip shows the number of the frame and its time.

## Compare before and after

Choose a view above the picture.

| View | What you see |
|---|---|
| **Source** | The frame as it is in the file, with the rotation of the file applied |
| **Output** | The frame after your crop, rotation, filters and size |
| **Split** | Source on the left and output on the right, with a divider |
| **Side by side** | Two pictures, **Source** and **Output** |

In **Split**, drag on the picture to move the divider. In the **Source** view, the crop lines appear
on the **Dimensions** tab only. The **Dimensions** tab changes to **Source** and the **Filters** tab
to **Split**. Other tabs return to the view you chose last.

To look at details:

1. Set **Zoom** to **100 %** or **200 %**.
2. Hold the Space bar and drag the picture to move it.

**Fit** shows the whole frame again.

## What the preview does not show

The **Output** view is not an encoded frame. It does not show these things:

- The loss that the video encoder causes. To see it, encode a preview clip.
- Subtitles that you burn in (draw into the picture). A preview clip shows them. See
  [Burn in subtitles](audio-and-subtitles.md#burn-in-subtitles).

A screen preview of HDR video is converted to SDR. The colours in the preview are thus not the exact
colours of an HDR output. A note under the picture tells you this.

If **Video passthrough** is on, the output frames are the source picture.

## Encode a preview clip

A preview clip is a short part of the output that Reframe encodes with the settings of your job. It
shows the loss of the encoder, the filters, the audio tracks and the burned-in subtitles.

1. Choose the start frame with a dot in **Frames**.
2. Under **Encoded preview**, choose a **Clip length**: **10 s**, **15 s**, **30 s** or **60 s**.
3. Click **Encode preview**. The button **Cancel** stops the work.
4. Play the clip in the player.

The clip starts at the frame you see. Near the end of the file it is shorter. It goes to the cache
and not to your output folder. Reframe encodes it on its own, so do not expect an exact match with
the same seconds of the output.

The range that you set for the job does not apply to the clip. If the output normalises the
loudness, Reframe measures only the clip.

A clip belongs to its frame, length and settings. If you change one of them, the clip disappears
from view. Choose the same values again to see it. If you show another file, Reframe removes the
clips and stops a running one.

### Compare frames of the clip

1. Click **Compare frames**.
2. Use **Previous frame** and **Next frame** to step through five frames of the clip.
3. Use **Zoom** to look closely.
4. Click **Play the clip** to go back to the player.

Each frame is a split picture of the **Source** and the **Encoded preview**. This is the best way to
judge quality.

### Play it outside Reframe

In the desktop app, click **Open in external player** to use the video player of your system. In the
web app, click **Open in a new tab**.

Sometimes the clip does not play in the window, for example some video formats in some browsers. A
message gives the reason and Reframe shows the frame comparison. Use the button above to play the
clip. If the browser cannot play it in the new tab either, save the file and play it in a video
player.

## See a larger preview

- In the desktop app, click **Open the preview in its own window**. The window follows the main
  window, and the crop handles work there. Close it to bring the preview back.
- In the web app, click **Show the preview large**.

## Hide the preview

Click **Hide the preview**. Click **Show the preview** to bring it back. The preview opens by itself
on the **Summary**, **Dimensions**, **Filters** and **Video** tabs, and stays closed on the others
until you open it. Reframe remembers your choice. You cannot change the width of the column.

When the preview is hidden, the **Programme** strip stays above the tabs. Click its title to fold
it.

## The Programme strip

The strip is a timeline of the output. At the top it shows the start and end time, the number of
chapters if there are any, and the number of lanes. A lane is one audio or subtitle track. It does
not show the bitrate (the amount of data per second).

| Row | What it shows | What a click does |
|---|---|---|
| Time ruler | The times. The shaded part is what Reframe encodes. | Nothing |
| **Ch** | The chapters. Point to a block to see its title. | Nothing |
| **Frames** | One dot for each frame of the preview | Shows that frame |
| **A1**, **A2**, then **S1** | The audio and subtitle tracks of the output, with language and role | Opens that track on its tab |

The roles are **forced** (only the lines for foreign speech), **SDH** (for the deaf and hard of
hearing), **signs**, **AD** (audio description), **comm.** (commentary) and **music**. The colour of
a lane shows its language. A pale lane is a commentary. An outlined lane is burned in. A dashed lane
holds forced lines only.

For a group, a mark at the end of a lane tells you which files do not have that track, for example
**not in E09**. In a narrow strip it is shorter: **−E09**. For several files, it gives their number.
To set the part to encode, see [Encode only a part](chapters-and-tags.md#encode-only-a-part).

## Preview settings

Open **Settings → Preview**.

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
| **This file has no video stream: there are no frames to show.** | The file has only sound, so there is nothing to show. |
| **The frames could not be made: …** | Read the reason, check the file and FFmpeg, then click **Try again**. |
| **The output frame could not be made: …** | Correct the filter settings, then click **Try again**. |
| **No frame at … s** | Read the reason in the message. Often the time is after the end: type an earlier one. |
| **The preview could not be encoded: …** | Read the reason. Correct the errors of the job or choose an earlier frame. |
| **The clip cannot be opened: The clip is not in the cache** | Click **Encode preview** again. |
| **… shown without tone mapping (pale)** | Your FFmpeg cannot convert HDR for the screen. See [Getting FFmpeg](ffmpeg.md). |

For other problems, see [Troubleshooting](troubleshooting.md).
