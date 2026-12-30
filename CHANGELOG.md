# Changelog

All notable changes to Reframe. A version is the core's `__version__`, and its tag is `v` and
that version. From the second release on, each section is made by git-cliff from conventional
commits ([docs/release.md](docs/release.md)).

## [Unreleased]

## [0.14.0] - 2026-12-31

An Android app for your Reframe server, with a notification when a job is done.

### Added

- **Android app** for phones and tablets with Android 10 or newer: `Reframe_0.14.0_android.apk`.
  It shows the web app of your server on the whole screen. It is not on Google Play, encodes nothing on
  the phone and can't connect to the desktop app. [How to install and use it](https://reframe.petidev.hu/docs/android).
  - It keeps a list of servers. *Switch server* and a long press on the app's icon change between them.
  - For a certificate that the phone does not trust, such as a self-signed one, it shows the fingerprint
    and asks once. It warns if the certificate changes later.
  - Downloads open Android's Save screen, and *Back* closes the topmost dialog.
- **Notifications on phones**, also while the app is closed, when a job is done or has failed and when
  the queue is finished. They are encrypted, and go through Google or, without Google services, through
  an app such as ntfy. The server needs access to the internet, or to your ntfy server:
  `REFRAME_PUSH_HOSTS` allows your own.
- *Settings → Notifications* lists the phones that get them, sends a test and removes a phone.
- The user docs have tested set-ups for nginx and Traefik, with and without Docker.

### Changed

- **A restart of the server no longer signs you out.** To sign out every browser and phone, set a new
  password and restart the server.
- The setting for messages about finished and failed jobs moved from *Settings → Queue* to *Settings →
  Notifications* and is called *Job notifications*.
- *Workspace*, *Queue* and *Presets* open faster when you come back to them, and keep their scroll
  position.
- Corners are larger, and in browsers that can draw them, smooth like those of iOS.
- On a phone, the queue's header and job cards take less room, and a tapped control lights up at once.

### Fixed

- On a busy Windows PC, a cancelled job could take seconds to end.
- In a season, an open *Check group* list moved to the corner of the window when the results changed.
- On a phone, the buttons of a message share one row.

### Known issues

- Not tested: notifications to a phone that slept for a whole night. Through ntfy they were tested only
  in the Android emulator.
- NVENC with a driver from 470 to 569 was tried on Windows (566.36), but not on Linux.
- NVENC AV1 has had little testing.
- The phone layout was tried on Android, but not on an iPhone.
- The *Compatibility* build (FFmpeg 8.1, for NVIDIA drivers 570 to 609) has two problems that the
  recommended build does not have. A retry usually works for both:
  - On Windows, an encode with Detelecine sometimes fails with "ffmpeg crashed".
  - Encoding a part of a file with several audio tracks can stall now and then. Reframe stops such
    a job after 10 minutes.

## [0.13.0] - 2026-12-25

Choose any FFmpeg build from a list, and change a job that is already in the queue.

### Added

- **FFmpeg builds side by side.** *Settings → Tools* lists the installed builds. *Use* changes to
  another one at once, without a download. Running jobs finish with the build they started with. If
  encoders stop working with the new build, a message names them and has *Switch back*.
- **Install another FFmpeg release.** *Available FFmpeg builds* lists the newest build of each version
  from 7.0 on, and older ones, with the NVIDIA driver each needs and its known problems. Reframe reads
  the list from GitHub only when you open it.
- **NVIDIA NVENC with older drivers.** With a driver from 470 to 569, H.264 and H.265 can work with an
  FFmpeg 7.1 build. The warning about a too old driver names the builds to try.
- **Install from file** takes any FFmpeg archive from 7.0 on, also from another site. The desktop app
  asks before it installs a file that Reframe does not know; the web app refuses such a file.
- `reframe tools list`, `install`, `use` and `remove` do the same on the command line.
- A finished job shows the FFmpeg version that made it.
- **Change a job in the queue.** After *Edit in the workspace*, the button is *Update in queue*: the job
  gets the new settings and keeps its place. Before, a second job was added. A failed or cancelled job
  waits again. *Add as a new job* is in the button's menu.

### Changed

- The editor's tabs use the whole width of their row. In a narrow window the row scrolls, instead of
  wrapping to a second row.
- Settings and the queue open faster, most of all while a job runs.
- A tune, a profile or another choice that your FFmpeg build does not have is no longer offered. A job
  that uses one shows an error with a fix.
- Windows treats the desktop app's notifications as a new app's. If you turned Reframe's
  notifications off or changed how they show, set that again in the Windows settings.

### Fixed

- An update on Windows removes the program files of the version before, so an uninstall no longer
  leaves them behind.
- The queue's table fits windows from 1100 pixels wide.

### Known issues

- NVENC with a driver from 470 to 569 was tried on Windows (566.36), but not on Linux.
- NVENC AV1 has had little testing.
- The phone layout was tried on Android, but not on an iPhone.
- The *Compatibility* build (FFmpeg 8.1, for NVIDIA drivers 570 to 609) has two problems that the
  recommended build does not have. A retry usually works for both:
  - On Windows, an encode with Detelecine sometimes fails with "ffmpeg crashed".
  - Encoding a part of a file with several audio tracks can stall now and then. Reframe stops such
    a job after 10 minutes.

## [0.12.0] - 2026-12-23

Reframe in the browser of a phone, and the user docs in the app.

### Added

- **Phones and small screens.** The web app has a layout for them: a bar at the bottom, one part of
  the workspace at a time (*Sources*, *Edit*, *Preview*), the queue as cards, and dialogs that fit.
  It works upright and on its side.
- **Touch.** The crop, the split view, the zoomed frame, the range and the programme strip work with
  a finger. What only a tooltip said opens with a tap.
- On a phone, the large preview is on its side: the picture on the left, the time below it, the
  controls on the right. A filter's help opens from the ⓘ before its name.
- **Help in the app.** *Help* or F1 opens the user docs. They can be searched and work offline. They
  are also at [reframe.petidev.hu/docs](https://reframe.petidev.hu/docs/).
- *Upload subtitle…* in the web app adds a subtitle file from your own device, up to 64 MB. Videos
  must still be on the server.
- The queue asks before it cancels a running or paused job.

### Changed

- *Automatic* crop takes bars that differ by 4 pixels or less as the same, and uses the larger one. It
  no longer warns about such a difference.
- A preview frame fades in when it is fully loaded, and a frame that you saw a moment ago shows at
  once.
- Sections and rows open and close with a short movement, unless your system asks for less motion.
- The ends of the speed preset's slider read *Speed* and *Compression*.

### Fixed

- NVIDIA NVENC no longer offers settings that the card refuses, found on an RTX 4060: the temporal
  filter without 4 B-frames, and in AV1 the *Lossless* tune, weighted prediction and the reserved
  levels.
- The sign-in screen says where the access token comes from.

### Known issues

- The phone layout was tried on Android, but not on an iPhone.
- NVENC AV1 has had little testing.
- The *Compatibility* build (FFmpeg 8.1, for NVIDIA drivers 570 to 609) has two problems that the
  recommended build does not have. A retry usually works for both:
  - On Windows, an encode with Detelecine sometimes fails with "ffmpeg crashed".
  - Encoding a part of a file with several audio tracks can stall now and then. Reframe stops such
    a job after 10 minutes.

## [0.11.0] - 2026-12-22

A new look for the whole app, season editing that keeps every edit, and FFmpeg 9.1.

### Breaking

- Running Reframe from a checkout needs Python 3.14; 3.13 no longer works. The desktop packages
  and the Docker image bring their own Python, so nothing changes there.

### Added

- **Seasons.** A season folder opens as one group, and its episodes are listed by number and
  title. The main button adds the whole season to the queue; its menu adds only the shown episode
  or all open files.
- Switching between editing the group and one episode asks what happens to edits that are not
  applied yet, so none is lost.
- *Check group* shows what really differs between the episodes, can apply a fix to the whole
  group, and queues it. Before a season with differences is queued, Reframe says what each
  differing file gets, leaves out files that are in the queue already, and can queue only the
  files like the shown one.
- **Programme strip.** Under the preview, a timeline of the output shows its chapters, the chosen
  range, the sampled frames and every track. On the track and tag tabs it moves above the editor.
- **Crop check in every crop mode.** The magnifier and *Check crop on all frames* also work in
  Automatic and Conservative, and a warning says when the frames disagree about the crop.
- Warnings when a track's name no longer fits what is written (such as "DTS-HD MA 5.1" on an AAC
  stereo track), with a fix that renames it, and when lossless surround becomes lossy stereo.
- Undo and redo buttons in the workspace header.
- The message after adding to the queue says what was added, with *Start now*, *Open queue* and
  *Undo*. Files in the queue are marked in the source list.
- A finished job shows the size of its output, also after a restart, and that size in percent of
  the original's.

### Changed

- **FFmpeg 9.1** is the recommended build. An installed 9.0 keeps working; Settings → Tools offers
  the new one. Its AAC encoder uses a new method by default, so AAC tracks can sound slightly
  different from those made with 9.0. The driver requirement for NVIDIA NVENC stays at 610.
- **A new design** in light and dark: a colour for each language, bundled fonts, and more room for
  the editor on smaller desktop windows.
- The Summary reads as a receipt: the output's tracks first, each with what it was made from
  ("DTS-HD MA 5.1 → AAC Stereo").
- The preview is collapsed on the tabs that do not use the picture, and the FFmpeg command is open
  at first. Both remember your choice.
- A file that you open becomes the shown one.
- Finished jobs keep their place in the queue: they have no drag handle and no move buttons.

### Fixed

- Encoding progress could stop, for example at 52 %, while a subtitle or short audio track had
  ended and the video went on.
- *Add to queue* for a season could do nothing, without a message.
- *Choose this folder* could open the folder above the one just clicked.
- Switching to Manual crop just after opening a file could lose the detected crop, and a crop
  typed that early was dropped.
- The queue shows the preset of jobs that were queued as a group, and `{preset}` works in their
  names.
- On Windows, a preview could miss a frame when two previews of one file were made at once.
- On Windows, encodes with Detelecine sometimes failed with "ffmpeg crashed". FFmpeg 9.1 fixes
  it: install it in Settings → Tools.
- Security updates for the web interface's libraries.

### Known issues

- Phones and other small screens are not fully supported yet: in the queue you have to scroll
  sideways. A layout for them is planned for 0.12.0.
- The *Compatibility* build (FFmpeg 8.1, for NVIDIA drivers 570 to 609) has two problems that the
  recommended build does not have. A retry usually works for both:
  - On Windows, an encode with Detelecine sometimes fails with "ffmpeg crashed".
  - Encoding a part of a file with several audio tracks can stall now and then. Reframe stops such
    a job after 10 minutes.

## [0.10.0] - 2026-11-24

### Added

- A preview clip is kept for each frame, clip length and set of job settings: another frame or
  a changed setting hides it, and going back shows it again, for an easy comparison. The frames
  of *Compare frames* are decoded once per clip.
- The web app shows the preview large in a modal (the desktop app opens it in its own window).
- Audio and subtitle defaults applied to a job stay with it while it is open: the preset shows
  *modified*, the dialog opens with them again, and *Save as new preset* keeps them.
- The Summary's Output card shows the output name, folder and path first, then the container
  and its options, then the naming; the variables and the parsed name start folded.
- The Summary's top row gives Source, Job type and Picture pipeline (with Video under it) parts
  of 3, 2 and 1 on a wide screen, and the source picture takes the card's width.
- `docker/compose.nvidia.yml`: the published image on an NVIDIA host, with the drives under one
  folder read and written in place.
- The Docker image carries the app icon for log viewers such as Dozzle.

### Fixed

- Encoding progress stayed at 0 % with the `compat` FFmpeg build when a subtitle track started
  late; it now counts the frames when FFmpeg reports no position.
- A changed output folder in Settings did not reach an open file, which also called the old
  folder "chosen for this file". The file now offers the new folder.
- The defaults dialog's preview lists the tracks in the order they are written.
- The web app had no favicon.
- The Docker image's health checks no longer fill the server's console.
- A track row's number, buttons, drag handle and check box are centred on its source field.
- The web app's clip button says that it opens the clip in a new tab.
- The preview column fits the clip lengths and *Encode preview* on one row.
- The highlight of a field reached through a link fades in and out instead of vanishing.
- The corners of button groups are concentric with their selected button.

## [0.9.0] - 2026-11-24

The first release, a rehearsal of the release before v1.0.0. The Windows installers are not
signed.

### Added

- Source information: commercial codec names, bitrates with their source, track roles such as
  commentary, SDH and signs with the evidence for each, and HDR10, HDR10+, HLG and Dolby
  Vision detection.
- Encoding with x264, x265, SVT-AV1 and the NVIDIA NVENC, Intel QSV, AMD AMF and VAAPI
  hardware encoders. Encoder detection runs in the background, and an unavailable encoder is
  explained and offers a fallback.
- Advanced options for x264, x265 and SVT-AV1, with search, help, a command preview and a dry
  run that checks custom parameters.
- Built-in presets modelled on HandBrake's, user presets, and preset import and export.
- A Range selector, dimensions and crop (automatic, conservative and manual, with a magnifier
  and a check on many frames), filters with a before and after preview, HDR to SDR tone
  mapping and a live preview clip.
- Audio and subtitle defaults with per-language codec and maximum bitrate rules, track names
  with templates, languages and flags, external subtitles, chapters and tags.
- Metadata changes written in place, and remux-only jobs, with Reframe's own Matroska header
  writer.
- Batch and season mode: groups of files, track rules, *Apply to group*, a per-file matrix and
  crop detection for each file.
- Output naming with every HandBrake variable and release-name parsing.
- A persistent queue with parallel jobs, pause, retry, logs, when-done actions and sleep
  inhibit while encoding.
- The `reframe` command line: `probe`, `plan`, `encode`, `batch`, `name`, `presets`, `queue`
  and `tools`.
- The web app for one user, with a login, and a Docker image.
- The desktop app for Linux (AppImage, deb, rpm) and Windows (NSIS installer and MSI), with
  an updater.
- FFmpeg is downloaded at the first start, with a choice of builds and a warning when a build
  does not suit the GPU driver.
- Keyboard navigation, and an accessibility check of each screen in Chromium, Firefox and
  WebKit.
