# Getting FFmpeg

Reframe uses FFmpeg to read and encode your videos, but does not contain it: you get it once, the
first time you use Reframe. If a suitable FFmpeg (7.0 or newer) is already installed, Reframe finds
and uses it.

## Why Reframe downloads FFmpeg

- One build does not fit every computer. For example, the newest build needs a newer NVIDIA driver
  than older graphics cards can get.
- The download is a build that Reframe is tested with. Reframe checks its size and checksum before
  it installs it.
- The app and its installers are much smaller.

You can also use your own FFmpeg build.

## The desktop app: the first start

When the app finds no FFmpeg that works, the Workspace shows the first-run screen, **FFmpeg cannot
be used**, with the builds you can install. **Source code and archive** under a build gives its
source code, and the address (URL) and SHA-256 checksum of its archive for your computer. You have
three choices:

- **Download** gets the build you choose, checks it and installs it.
- **Install from file** installs an FFmpeg archive that you downloaded before, for example on
  another computer (see [Without internet](#without-internet)). It can be another build than the two
  on the screen, see [Install an archive from another site](#install-an-archive-from-another-site).
- **Choose path** opens **Settings → Tools** to use your own FFmpeg. Set the path to your `ffmpeg`
  program with **Programs in use → Set path** and click **Test**. Reframe finds `ffprobe` in the
  same folder.

**More FFmpeg builds** opens the [full list](#install-another-ffmpeg-release) in the settings.

If the build that Reframe is set to use is gone or damaged, the screen has **Use FFmpeg …** for each
other installed build.

If you installed FFmpeg yourself, click **Check again**.

If `REFRAME_FFMPEG` or `REFRAME_FFPROBE` is set and does not work, the screen offers no build.
Correct or remove that variable, then start Reframe again.

When the app finds an FFmpeg that works, its first start shows **Welcome to Reframe** with the
programs that it found. Click **Continue**.

Until FFmpeg is installed, you can look at presets and settings, but you cannot encode.

On Linux, the app also puts its own copy of the VA-API library (libva) into the build it installs,
so that hardware encoding with VAAPI works on older distributions too.

## The web app

The web app shows the same first-run screen, with two differences:

- **Install from file** shows the files in the server's media folders. Copy the archive there first.
  Only builds that Reframe knows can be installed this way.
- There is no **Choose path**. Set `REFRAME_FFMPEG` on the server and restart it.

## Docker

The Docker image does not contain FFmpeg. Reframe downloads it into the data folder,
`/data/tools/builds/`, when you ask it to. Mount a folder of the host at `/data`, as [Run the web
app on a server](deployment.md#docker) shows. If `/data` is empty or deleted, the next start must
download FFmpeg again.

Choose one way to get it:

- Download it on the first-run screen of the web UI.
- To download at start, set `REFRAME_FFMPEG_BUILD=default` (or `compat`). When the server finds no
  FFmpeg that works (none in `/data`, or only one on the `PATH` that is too old or does not run), it
  downloads that build in the background. Watch it with `docker logs`. The server does not download
  when `REFRAME_FFMPEG` / `REFRAME_FFPROBE` or a path in **Settings → Tools** is set (a download
  never replaces your own path, even one that does not work), or when another Reframe process uses
  the same data folder. The log and the first-run screen then say why.
- To install from a file, put the archive into a media folder of the container (for example
  `/media`), then use **Install from file** on the first-run screen or in **Settings → Tools**.
- To use your own build, see [Your own FFmpeg in Docker](deployment.md#your-own-ffmpeg-in-docker).

For hardware encoding in Docker, see [GPU](deployment.md#gpu).

## A server without Docker

Install FFmpeg with the `reframe` command:

```sh
reframe tools fetch                    # the default build
reframe tools fetch --build compat     # the compatibility build
reframe tools status                   # what Reframe uses now
```

The build goes into Reframe's data folder (on Linux `~/.local/share/reframe/tools/builds/`, on
Windows `%LOCALAPPDATA%\Reframe\tools\builds\`). For VAAPI on Linux, your distribution's libva must
be new enough for the build. If it is not, `reframe encoders` tells you (see [The "needs newer
system software" warning](#the-needs-newer-system-software-warning)).

## Without internet

1. Find the build's download address (URL) and SHA-256 checksum under **Source code and archive**,
   on the first-run screen or in **Settings → Tools → Available FFmpeg builds**. The message of a
   download that cannot reach the internet names the archive too, and `reframe tools fetch` prints
   it:

   ```text
   hint: download https://github.com/…/ffmpeg-….tar.xz on another computer, then run "reframe tools fetch --file ARCHIVE" here.
   ```

2. Download the archive on a computer with internet, and copy it to the computer with Reframe.
3. On the first-run screen or in **Settings → Tools**, click **Install from file** and choose the
   archive. Its name does not matter. Or use the command line:

   ```sh
   reframe tools fetch --file ffmpeg-….tar.xz
   ```

   The command finds the build by the name of the file. With another file name, name the
   build: `reframe tools fetch --file ARCHIVE --build compat`.

The command checks the size and the SHA-256 checksum before it unpacks anything. It refuses a file
that is not the archive of the build, for example:

```text
ffmpeg-n9.1-7-gb19b76de55-linux64-gpl-shared-9.1.tar.xz is not the archive of the FFmpeg build 'compat' for linux-x64 (ffmpeg-n8.1.3-9-g29e619e767-linux64-gpl-shared-8.1.tar.xz), or it is damaged: the size is 54834744 bytes, expected 71911604
```

## Which build to choose

| Build | Choose it when |
|-------|----------------|
| **Recommended** (`default`) | Almost always. It is the build that Reframe is tested with. NVIDIA hardware encoding (NVENC) needs NVIDIA driver 610 or newer. |
| **Compatibility** (`compat`) | Your NVIDIA driver is 570 to 609, for example a GeForce 10 series card (GTX 1050, 1060, 1070, 1080) with driver 580, its last driver series. It is an older FFmpeg version. NVENC needs NVIDIA driver 570 or newer. |

If you are not sure, take **Recommended**. If Reframe then shows the warning below for an
NVIDIA encoder, change to **Compatibility**.

For ARM computers (linux/arm64) there is only **Recommended**.

On Windows, an encode with the Detelecine filter sometimes fails with "ffmpeg crashed" with
**Compatibility** (and with the FFmpeg 9.0 of Reframe 0.10). Run the job again, or use
**Recommended** (FFmpeg 9.1), which does not have this problem.

With an NVIDIA driver older than 570, neither build can use NVENC. For example, Debian 13 has
driver 550. Update the driver to 570 or newer, install
[an FFmpeg 7.1 release](#install-another-ffmpeg-release), or use your own FFmpeg that was built for
your driver.

## Install another FFmpeg release

Reframe is not tested with these builds. Some were [tried](#tried-releases).

1. In **Settings → Tools**, click **Choose a version** next to **Available FFmpeg builds**. Reframe
   then reads the list of releases from GitHub, and at no other time. The list has the newest build
   of each FFmpeg version from 7.0 on, and under **Older builds** the last build of each month.
2. Click **Install and use**, or **Install only** to keep the build you use now.

**Cancel** ends an install; the build you use now stays.

**Install and use** and **Install from file** also remove your own paths in **Path override**.

If Reframe can't reach GitHub, or GitHub accepts no more requests from your network for now, the
last list stays and the reason is above it. **Refresh** reads the list again. Without a list, you
can download only the tested builds. Installed builds switch without internet.

On the command line:

```sh
reframe tools list --available        # the newest build of each FFmpeg branch from 7.0 on
reframe tools list --available --all  # also the last build of each month
reframe tools install VERSION         # an id from the list
```

The list shows the known problems of a build, and the NVIDIA driver it needs. Reframe checks the
download against the checksums that the release gives. For the two builds above, it has its own.

### Install an archive from another site

**Install from file** in **Settings → Tools** takes any FFmpeg build for your computer from 7.0 on,
as a zip file, or a tar file with xz, gz, bz2 or zst. Unpack a 7z file and set the path of its
`ffmpeg` with **Programs in use → Set path**, or in `REFRAME_FFMPEG` on a server.

If Reframe does not know the archive, the desktop app shows its name, size and SHA-256 checksum, and
asks before it installs it. Nothing has checked such a file: install it only if you trust the site.

The web app refuses an unknown archive. On the server, do one of these:

- Run `reframe tools install --file ARCHIVE --allow-unknown`.
- Unpack the archive, set `REFRAME_FFMPEG` and `REFRAME_FFPROBE` to its programs, and restart
  Reframe.

A release archive of BtbN is unknown too until the list of releases has been read: click **Choose a
version** first, then install the file again.

### Tried releases

NVENC was tried with these builds:

| Release | NVENC tried with |
|---------|------------------|
| 8.1.3 (**Compatibility**) | Drivers 580.159.04 on Linux and 582.78 on Windows (GTX 1050 Ti): H.264 and H.265. Needs 570 or newer. |
| 8.1.4 of 2026-12-23 | Driver 580.159.04 on Linux: the same. |
| 7.1.5 of 2026-07-31 | Driver 580.159.04 on Linux: the same. Driver 566.36 on Windows (GTX 1070). Needs 470.57.02 (Linux) or 471.41 (Windows) or newer; no driver from 470 to 569 was tried on Linux. |

Known problems:

- 7.1.5: **NVIDIA NVENC AV1** is not in the build, and **NVIDIA NVENC H.265** has no **Tune**
  **Ultra high quality**.
- 8.0.1: an **SVT-AV1** job with **Hierarchical levels** set to **1 frame** or **2 frames** fails.
- 7.1 and 8.0: track names in MP4 files are not read, so an output made from an MP4 file loses them.
- 7.1 and 8.0: audio tracks of MKV files show a small delay, for example "delay -21 ms", and the
  video of an output can start up to one frame late.
- 8.1 and 9.0: a job that [encodes only a part](chapters-and-tags.md#encode-only-a-part) of a file
  with several audio tracks can stall. Reframe stops it after 10 minutes; a second try usually
  works.

## Change to another installed build

Each build gets its own folder, and stays when you install another one. To change back without a
download, click **Use** at a build under **Installed FFmpeg builds** in **Settings → Tools**. If
encoders that worked before do not work with this build, a message names them and has **Switch
back**. **Remove** deletes a build.

On the command line:

```sh
reframe tools list          # the installed builds; * marks the one in use
reframe tools use ID        # an id from the list
reframe tools remove ID     # deletes the build, without asking
```

An app or server that already runs changes at once. Running jobs finish with the build they started
with. `use` names the encoders that worked before and do not work with this build.

You can't remove the build in use, the chosen one, or one that a running or paused job uses: it has
no **Remove**. While an environment variable or your own path decides which FFmpeg is used, **Use**
says so. For a path, it offers to remove it.

A build that Reframe 0.12 or older installed is in the list too.

## The "needs newer system software" warning

The encoder is in the FFmpeg build, but your computer cannot use it with this build: for example,
the NVIDIA driver is older than the build needs. Do one of these:

- Update the driver, if your graphics card can get a newer one.
- Use another build. **Use another FFmpeg…** on the **Video** tab opens **Settings → Tools**, where
  you can install another build, install one from a file, or set your own path. If the NVIDIA driver
  is too old for H.264 or H.265, the warning also names the older builds that Reframe was tried
  with, and their driver. **Show the FFmpeg builds** opens the list. On the command line, use
  `reframe tools fetch --build compat`, or set `REFRAME_FFMPEG`.

`reframe encoders` and `reframe tools status` print the same advice as a `hint:` line, for
example:

```text
hint: hevc_nvenc needs newer system software than this FFmpeg build expects: update the driver, or use another build (reframe tools fetch --build compat, or REFRAME_FFMPEG / tools.ffmpeg).
```

On Linux, the cause can also be the VA-API library (libva) of your system: it is missing, or older
than the build needs. Another build does not help then. Install or update libva, or use your own
FFmpeg.

When the **Compatibility** build already shows this warning, **Recommended** does not help either.
Update the driver, use your own FFmpeg, or install
[an FFmpeg release that needs an older driver](#install-another-ffmpeg-release).

An encoder that works only in 8-bit is not this warning: you can still use it for 8-bit video.

## "Every NVENC session of the GPU is in use"

A GeForce card runs only a few NVENC encodes at once, for all programs together. When other programs
(for example a media server that transcodes) use all of them, Reframe cannot check its NVIDIA
encoders. It tries again a few times, and then shows the encoder as "The check failed" with this
reason. A job that starts at that moment fails with the same reason. When the other encodes finish,
click **Re-scan** in **Settings → Encoders**, or run `reframe encoders` again, and run the job
again.

## After an app update

A new version of Reframe can expect a newer FFmpeg build. In **Settings → Tools**, your build then
says: "This release pins another version of the build …". The button next to it, for example
**Download Recommended**, installs and uses the new one. Your old build keeps working until you do,
and stays installed until you [remove it](#change-to-another-installed-build).
`reframe tools status` says the same, and the server log has a warning at start (below).

## What the server log says

The server writes these lines to its console (`docker logs`, or the systemd journal) and to its log
file. In these examples, the data folder is `/data`, as in Docker. Your versions and paths may
differ.

- At start without FFmpeg:

  ```text
  WARNING:  Reframe cannot encode yet: no usable FFmpeg (ffmpeg: ffmpeg was not found: no bundled build, nothing on PATH. Install a build in Settings > Tools or with `reframe tools fetch`, or set its path in REFRAME_FFMPEG; ffprobe: ffprobe was not found: no bundled build, nothing on PATH. Install a build in Settings > Tools or with `reframe tools fetch`, or set its path in REFRAME_FFPROBE). Ways out: open the web UI and download a build on its first-run screen; or set REFRAME_FFMPEG_BUILD=default to download one at start; or mount your own build and set REFRAME_FFMPEG (and REFRAME_FFPROBE).
  ```

  When `REFRAME_FFMPEG_BUILD` is set, the warning does not suggest it again.
- With `REFRAME_FFMPEG_BUILD`, one line says what the server does with it:

  ```text
  INFO:     REFRAME_FFMPEG_BUILD=default: no usable FFmpeg found, so the download of the FFmpeg build 'default' starts (task t-4763b6-1)
  INFO:     REFRAME_FFMPEG_BUILD=default: FFmpeg is found, so nothing is downloaded
  ```

  When it downloads nothing for another reason, a warning says why:

  ```text
  WARNING:  REFRAME_FFMPEG_BUILD=Default names no offered FFmpeg build (the offered builds: default, compat), so nothing is downloaded
  WARNING:  REFRAME_FFMPEG_BUILD=default: nothing is downloaded, because the FFmpeg path comes from REFRAME_FFMPEG. A download never replaces a path set in the environment or in Settings → Tools. Correct or remove that path.
  WARNING:  REFRAME_FFMPEG_BUILD=default: nothing is downloaded, because another Reframe process uses this data folder. Let the process that owns the data folder download it, or download a build on the web UI's first-run screen.
  ```

- When a download or file install starts:

  ```text
  INFO:     FFmpeg build 'default' (n9.1-7-gb19b76de55-20261130, linux-x64, 52.3 MiB): installing from https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-n9.1-7-gb19b76de55-linux64-gpl-shared-9.1.tar.xz into /data/tools/builds/n9.1-7-gb19b76de55-20261130. Licence GPL-3.0-or-later; source: https://github.com/FFmpeg/FFmpeg/commit/b19b76de5528db185d0887a931957afbb16d3194
  ```

- During the transfer, at most every 10 % (`copied` instead of `downloaded` for a file install):

  ```text
  INFO:     FFmpeg build 'default': downloaded 40 % (20.9 MiB of 52.3 MiB)
  ```

- At the end, the result:

  ```text
  INFO:     Installed FFmpeg build 'default' (n9.1-7-gb19b76de55-20261130) into /data/tools/builds/n9.1-7-gb19b76de55-20261130; checked: the size and SHA-256 of the archive, ffmpeg -version and ffprobe -version
  ```

  or an error line with the reason. When the server could not reach the internet, the line
  ends with the other choices:

  ```text
  ERROR:    FFmpeg download of build 'default' failed: cannot reach the download server github.com (Connection refused; 2 attempt(s)). Without a connection, install the build from its archive file (downloaded on another computer), or use an FFmpeg that is already on this computer (REFRAME_FFMPEG and REFRAME_FFPROBE, or its path in the desktop app's Settings > Tools).
  ```

  When the download was the one of `REFRAME_FFMPEG_BUILD`, one more line follows:

  ```text
  WARNING:  REFRAME_FFMPEG_BUILD=default: the download failed, so Reframe cannot encode yet (the download's error line says why)
  ```

- When the build is already installed and intact:

  ```text
  INFO:     FFmpeg build 'default' (n9.1-7-gb19b76de55-20261130) is already installed in /data/tools/builds/n9.1-7-gb19b76de55-20261130 and every file is intact: nothing to do
  ```

- At start with an outdated build:

  ```text
  WARNING:  The downloaded FFmpeg build 'default' (version n9.0.1-1-gdeadbeef-20260801) is not the one this release pins: download it again (the web UI's Settings → Tools, or reframe tools fetch --build default). It keeps working until then.
  ```
