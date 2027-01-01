# Known limits

What Reframe cannot do, and what you can do instead. For problems you can solve, see
[Troubleshooting](troubleshooting.md).

## Installation

| Limit | What to do |
|---|---|
| There is no macOS version. | Run the web app on a Linux computer or a server, and use it from a browser. |
| The desktop packages are for x86-64 only, not for ARM. | On ARM, use Docker (linux/arm64) or build from the source code. Both have software encoders only. |
| The Windows installers are not signed. Windows SmartScreen warns before the first start. | Download only from the [release page](https://github.com/PeterKelemen2/reframe/releases). Compare the download with the release's `SHA256SUMS` file. |
| Only the Windows `setup.exe` installation offers updates in the app. The AppImage, .deb, .rpm, .msi and Docker installations do not. | Install each new release yourself. |
| Reframe does not contain FFmpeg. | Get it at the first start. See [Getting FFmpeg](ffmpeg.md). |
| The AppImage and the Windows `.msi` installer do not put the `reframe` command on your system. | For the [command line](command-line.md), use the .deb or .rpm package, or `setup.exe` on Windows. |

## Screens

The desktop window cannot be smaller than 1100 by 700 pixels. On a small screen with display
scaling, hide the preview to get more room for the editor.

The web app also works on a phone. It was tried on Android, but not on an iPhone.

## Android app

- The [app](android.md) needs Android 10 and Android System WebView 119 or newer, and a Reframe
  server. There is no app for iPhones or Android TV.
- It is not on Google Play or F-Droid, and does not [update itself](android.md#update). Google
  [restricts such apps from 2027](android.md#from-2027-unverified-developers).
- It shows only the server's own address. A proxy with a login page on another host, or one that
  asks for a user name and password itself, does not work.
- [Notifications](android.md#notifications) need Google services or a UnifiedPush app. A server that
  reaches the internet only through a proxy sends none. The phone keeps the newest 10.

## Files and sources

- Reframe cannot open DVD or Blu-ray discs, ISO images or disc folders with a choice of title, and
  removes no copy protection. Make video files, for example MKV, with another program first.
- The web app uploads only subtitle files, and has no drag and drop. Videos must be in the server's
  media folders. Outputs go to its output folders.
- Reframe does not find subtitle files next to a video by itself. See
  [Add a subtitle file](audio-and-subtitles.md#add-a-subtitle-file).

## Picture and HDR

- Reframe shows HDR10+ and Dolby Vision (extra brightness data for HDR), but does not promise to
  keep them in an encode. To keep the video as it is, use **Video passthrough**. HDR10 is kept with
  10-bit. See [Keep HDR](video.md#keep-hdr).
- Reframe adds no borders around the picture.
- **Add all open files** finds the black bars only for the file that the editor shows, and
  `reframe encode` finds none. Use a group, or `reframe batch`. See [Remove black
  bars](picture.md#remove-black-bars).

## Audio, subtitles and attachments

- Reframe cannot turn picture subtitles (PGS, VobSub) into text. Copy them or burn them in.
- Reframe cannot read a subtitle file in UTF-16. Save it as UTF-8 first.
- Cover pictures are not taken into a new file. Fonts in an MKV are kept only when you keep an ASS
  subtitle track in an MKV output. **Edit in place** leaves both as they are.

## Preview

- Some video codecs do not play in a browser or in the AppImage. Reframe then compares frames. Open
  the clip in another player, as the message says.
- The output frames do not show burned-in subtitles. A preview clip shows them.

## Hardware encoders

- For NVIDIA cards, the **Recommended** FFmpeg build needs driver 610 or newer. Drivers 570 to 609
  need the **Compatibility** build. With a driver older than 570, neither build can use the card,
  but an older FFmpeg release may. See [Which build to choose](ffmpeg.md#which-build-to-choose).
- The **Compatibility** build has two faults that the **Recommended** build does not have. On
  Windows, an encode with **Detelecine** sometimes fails. A part of a file with several audio tracks
  can stall, and Reframe stops the job after 10 minutes. A second try usually works.
- Not every card was tested. The tested hardware is in [GPU](deployment.md#gpu).

## FFmpeg builds

Once you have chosen a build, no button goes back to the FFmpeg on your `PATH`. To use that one, put
the path of its `ffmpeg` in **Settings → Tools → Programs in use** and click **Test**; on a server,
set `REFRAME_FFMPEG` to it and restart Reframe.

The web app installs an archive only if Reframe knows it, and Reframe opens no 7z file. See
[Install an archive from another site](ffmpeg.md#install-an-archive-from-another-site).

Reframe does not remove or replace a build that a running or paused job uses. It cannot see the jobs
of a command with `--in-process` that runs beside the app or a server: let that command end first.

## Seasons

- You cannot make a group by hand or add a file to one. To take a file out, remove it from
  **Sources**. Reframe groups files by their tracks, so two different films with the same tracks
  also form a group.
- A group and its exceptions for single files are not saved when you close the window. Save the
  group as a preset. A preset does not keep the exceptions.

## Presets

- Reframe cannot import HandBrake presets. Make your own in Reframe. See [Presets](presets.md).
