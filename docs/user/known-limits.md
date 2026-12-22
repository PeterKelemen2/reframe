# Known limits

This page lists what Reframe cannot do, and what you can do instead. For problems that you can
solve, see [Troubleshooting](troubleshooting.md).

## Installation

| Limit | What to do |
|---|---|
| There is no macOS version. | Run the web app on a Linux computer or a server, and use it from a browser. |
| The desktop packages are for x86-64 computers only, not for ARM. | On ARM, use Docker (linux/arm64) or build from the source code. Both have software encoders only. |
| The Windows installers are not signed. Windows SmartScreen warns before the first start. | Download only from the [release page](https://github.com/PeterKelemen2/reframe/releases). Compare the download with the `SHA256SUMS` file of the release. |
| Only the Windows `setup.exe` installation offers updates in the app. The AppImage, .deb, .rpm, .msi and Docker installations do not. | Install each new release yourself. |
| Reframe does not contain FFmpeg. | Get it at the first start. See [Getting FFmpeg](ffmpeg.md). |
| The AppImage and the Windows `.msi` installer do not put the `reframe` command on your system. | If you need the [command line](command-line.md), use the .deb or .rpm package, or `setup.exe` on Windows. |

## Screens

- Phones and other small screens are not fully supported. In the queue you must scroll sideways. Use
  a larger screen.
- The window of the desktop app cannot be smaller than 1100 by 700 pixels. On a small screen with
  display scaling, the editor is crowded. Hide the preview to get more room.

## Files and sources

- Reframe cannot open DVD or Blu-ray discs, ISO images or disc folders with a choice of title. It
  removes no copy protection. Make video files, for example MKV, with another program first.
- The web app has no upload and no drag and drop. The files must be on the server, in its media
  folders. Outputs go to its output folders.
- Reframe does not find subtitle files next to a video by itself. See
  [Add a subtitle file](audio-and-subtitles.md#add-a-subtitle-file).

## Picture and HDR

- HDR10+ and Dolby Vision are extra brightness data for HDR video. Reframe shows them, but does not
  promise to keep them in an encode. To keep the video as it is, use **Video passthrough**. HDR10 is
  kept with 10-bit. See [Keep HDR](video.md#keep-hdr).
- Reframe adds no borders around the picture.
- **Add all open files** finds the black bars only for the file that the editor shows. The command
  `reframe encode` finds none. Use a group, or `reframe batch`. See [Remove black
  bars](picture.md#remove-black-bars).

## Audio, subtitles and attachments

- Reframe cannot turn picture subtitles (PGS, VobSub) into text. Keep them as they are, or burn them
  into the picture.
- Reframe cannot read a subtitle file in UTF-16. Save it as UTF-8 first.
- Cover pictures are not taken into a new file. Fonts in an MKV are kept only when you keep an ASS
  subtitle track in an MKV output. **Edit in place** leaves both as they are.

## Preview

- Some video codecs do not play in a browser or in the AppImage. Reframe then compares frames. Open
  the clip in another player, as the message says.
- The output frames do not show burned-in subtitles. A preview clip shows them.

## Hardware encoders

A hardware encoder uses your graphics card. It needs a suitable card and driver.

- For NVIDIA cards, the **Recommended** FFmpeg build needs driver 610 or newer. Drivers 570 to 609
  need the **Compatibility** build. With a driver older than 570, neither build can use the card.
  See [Which build to choose](ffmpeg.md#which-build-to-choose).
- The **Compatibility** build has two faults that the **Recommended** build does not have. On
  Windows, an encode with **Detelecine** sometimes fails. A part of a file with several audio tracks
  can stall, and Reframe stops the job after 10 minutes. A second try usually works.
- Not every card was tested. The tested hardware is in [GPU](deployment.md#gpu).

## Seasons

- You cannot make a group by hand or add a file to a group. To take a file out, remove it from
  **Sources**. Reframe groups files by their tracks, so two different films with the same tracks
  also form a group.
- A group and its exceptions for single files are not saved when you close the window. Save the
  group as a preset. A preset does not keep the exceptions.

## Presets

- Reframe cannot import HandBrake presets. Make your own preset in Reframe. See
  [Presets](presets.md).
