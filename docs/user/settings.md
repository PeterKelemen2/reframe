# Settings

This page tells you what each setting does, where Reframe keeps its files, and how to report a
problem. To open the settings, click **Settings** at the bottom of the left bar. The links at the
top of the page go to each section.

## Changes are saved at once

There is no **Save** button. Reframe saves each change when you make it. In **File names and default
folder**, Reframe saves your text a moment after you stop typing. If Reframe does not accept a
value, the reason shows below the field.

## Tools

Here you see which FFmpeg and FFprobe Reframe uses. These are the programs that read and encode your
videos. You can install an FFmpeg build or set the path of your own. See
[Getting FFmpeg](ffmpeg.md).

| Setting | What it does | Default |
|---------|--------------|---------|
| **Check again** | Looks for FFmpeg again. It tests the encoders again only if it finds another FFmpeg. | |
| **FFmpeg builds** | Lists the builds that you can **Download** or **Install from file**. | |
| **Path override** | The path of your own `ffmpeg` or `ffprobe` program. | **Automatic (no override)** |
| **Test** | Saves the path and tells you if the program works. | |
| **Use bundled** | Removes your path and uses the build that Reframe downloaded. It shows only when you set a path and there is such a build. | |
| **Remove override** | Removes your path. It shows when there is no such build. | |

In the web app, you cannot change the path. Set it on the server, as
[Settings from the environment](#settings-from-the-environment) describes.

## Encoders

An encoder writes one video or audio format. Some encoders use the graphics card, which is called
hardware encoding. The table shows each encoder, its **Kind**, its **Status** and its **Last
check**.

| Setting | What it does | Default |
|---------|--------------|---------|
| **Re-scan** | Tests all encoders again. Use it after a driver update. | |
| **Hardware test encodes** | Encodes a few frames with each hardware encoder to find out if it works. When off, hardware encoders stay "not tested". | On |
| **VAAPI device** | VAAPI is a Linux way to use an Intel or AMD graphics card. Choose a card here if the computer has two. | **Automatic** |

To choose a card that the list does not show, choose **Another render node…**. Then type the path in
**Render node** and click **Use this node**. In the web app, the path must have the form
`/dev/dri/renderD129`.

If an encoder is not available, see [Video](video.md#an-encoder-is-not-available).

## Output

| Setting | What it does | Default |
|---------|--------------|---------|
| **When the file exists** | **Ask**, **Auto-rename** or **Overwrite**. **Ask** opens no question: the job gets an error with buttons that fix it. | **Auto-rename** |
| **Partial file** | What happens to the unfinished output of a failed job: **Delete** or **Keep**. Reframe always removes it for a cancelled or interrupted job. | **Delete** |
| **File names and default folder** | The name templates, the output folder and the MP4 extension. | Output folder: **Same as source** |

In a group, an output that already exists is an error unless you choose **Overwrite**. See
[Output file and name](output-and-naming.md).

## Languages

| Setting | What it does | Default |
|---------|--------------|---------|
| **Favourite languages** | These show first, in this order, in every language list. | Empty |
| **Preferred audio languages** | A preset without its own languages takes audio tracks in this order. | Empty: every audio track is kept |
| **Preferred subtitle languages** | The same for subtitle tracks. | Empty: every subtitle track is kept |

To add a language, click **Add a language…**. To change the order, drag an item or use its arrows.
See [Choose tracks automatically](track-defaults.md#set-your-languages).

## Preview

| Setting | What it does | Default |
|---------|--------------|---------|
| **Number of sample frames** | How many frames, spread evenly over the video, the preview and crop detection use (1 to 60). | 10 |
| **Cache size limit** | The space for preview frames and preview clips, in MiB (about one million bytes each). When it is full, Reframe removes the least recently used files. | 1024 |
| **Clear cache** | Removes the cached frames and clips and shows how much space is free again. | |

See [Preview](preview.md).

## Queue

| Setting | What it does | Default |
|---------|--------------|---------|
| **Parallel jobs** | How many jobs encode at the same time (1 to 16). A higher number takes effect when a running job ends or when you add a job. | 1 |
| **When done** | What happens when the queue is finished. | **Do nothing** |
| **Prevent sleep while encoding** | Stops the computer from sleeping on its own while jobs run. Your own sleep command, the power button and the lid still work. | On |
| **Notifications** | A message when a job is done or fails. | On |

**Sleep** and **Shut down** act on the computer that runs the server. A server in Docker does not
offer them. See [Queue](queue.md#when-the-queue-is-done).

## Appearance

| Setting | What it does | Default |
|---------|--------------|---------|
| **Theme** | **System**, **Light** or **Dark**. **System** follows the computer. | **System** |
| **Density** | **Comfortable** or **Compact** spacing. | **Comfortable** |
| **Language** | The language of the app. At present, there is only English. | |

The **Appearance** button in the left bar offers the same **Theme** and **Density** choices.

## Diagnostics

| Setting | What it does | Default |
|---------|--------------|---------|
| **Log level** | How much Reframe writes to its app log: **Errors only**, **Warnings and errors**, **Normal** or **Detailed (debug)**. A change applies at once. | **Normal** |
| **Logs folder** | Shows the folder with the logs. You cannot change it here. | |
| **Copy diagnostics** | Copies a report for a bug report. See [Report a problem](#report-a-problem). | |

## Desktop app

This section shows only in the desktop app.

| Setting | What it does | Default |
|---------|--------------|---------|
| **Tray icon** | An icon near the clock shows the queue progress. Its menu has **Pause all**, **Show Reframe** and **Quit**. | Off |

With the icon on, you can close the window while jobs run and keep Reframe running. On Linux, the
icon needs a desktop with a system tray. If the desktop cannot show one, Reframe tells you why.

## Application menu

This section shows only in the desktop app that runs from an AppImage file on Linux.

| Setting | What it does |
|---------|--------------|
| **Reframe in the application menu** | Adds an entry for the AppImage file. The entry gives progress on the taskbar button and **Open with** in the file manager. |

If you move the file, start it once from its new folder. The entry then follows it. Reframe cannot
add an entry if the path of the file has a `%` sign.

## Updates of the desktop app

There is no update setting and no button that checks for updates.

- On Windows, if you installed Reframe with the `setup.exe` file, the app checks at each start. When
  a new version exists, the **Update Reframe** window offers **Install and restart** and **Later**.
  If jobs are running, Reframe asks you first.
- With any other package (AppImage, .deb, .rpm or .msi) and with Docker, install the new release
  yourself.

After an update, Reframe can ask for a newer FFmpeg build. See
[Getting FFmpeg](ffmpeg.md#after-an-app-update).

## The Activity view

Click **Activity** in the left bar to see what happened in this session, newest first: jobs, queue
changes, tool checks, warnings, notifications and background tasks.

- To see one kind of entry, click **Jobs**, **Queue**, **Tools and encoders**, **Warnings**,
  **Notifications** or **Tasks**. **All** shows every entry.
- To empty the list, click **Clear**.

The list is not a log file. A restart of the app, or a reload of the web page, empties it. Look at
**Warnings** if the computer did not sleep or shut down as you expected.

## Where Reframe keeps its files

| Folder | Holds | Linux | Windows | Docker |
|--------|-------|-------|---------|--------|
| Config | Settings, your presets, the web password | `~/.config/reframe` | `%LOCALAPPDATA%\Reframe` | `/config` |
| Data | The queue, the logs, downloaded FFmpeg builds | `~/.local/share/reframe` | `%LOCALAPPDATA%\Reframe` | `/data` |
| Cache | Preview frames and clips, and other data that Reframe can make again | `~/.cache/reframe` | `%LOCALAPPDATA%\Reframe\Cache` | `/data/cache` |

To use other folders:

1. Close Reframe, or stop the server.
2. Copy the files from the old folder to the new folder.
3. Set `REFRAME_CONFIG_DIR`, `REFRAME_DATA_DIR` or `REFRAME_CACHE_DIR` to the new folder.
4. Start Reframe again.

Reframe does not move the old files for you.

If the settings file is damaged, Reframe saves a copy with `corrupt` in its name. It then uses the
default settings.

## Settings from the environment

An environment variable is a value that the system gives to a program when it starts. Set it on the
computer that runs Reframe. In the web app, that is the server. An empty variable has no effect.

| Variable | What it sets |
|----------|--------------|
| `REFRAME_CONFIG_DIR` | The config folder |
| `REFRAME_DATA_DIR` | The data folder |
| `REFRAME_CACHE_DIR` | The cache folder |
| `REFRAME_FFMPEG` | Your own `ffmpeg`. It wins over the path in **Settings → Tools**. |
| `REFRAME_FFPROBE` | Your own `ffprobe`. It wins over the path in **Settings → Tools**. |

The server has more variables, for example for the password and the media folders. See
[Run the web app on a server](deployment.md).

## Report a problem

1. Open **Settings → Diagnostics**.
2. In **Log level**, choose **Detailed (debug)**.
3. Do the thing that fails again.
4. If a job failed, open the **Queue** and click the **Log** button of the job.
5. Click **Copy all** to copy the job log, and paste it into a text file. Step 7 replaces what you
   copied.
6. Return to **Settings → Diagnostics**.
7. Click **Copy diagnostics**. The app shows **Diagnostics copied to the clipboard.**
8. Open the [issue page of Reframe](https://github.com/PeterKelemen2/reframe/issues).
9. Describe what you did and what happened.
10. Add the report and the job log.
11. Set **Log level** back to **Normal**.

If the clipboard refuses the report, the app shows it in the **Diagnostics report** box. Select the
text there and copy it.

Read both texts before you post them:

- The report holds the versions, the system, the tools, the encoders and your settings. It holds no
  password or token, no video file names and no log text. Reframe writes your home folder as `~`.
  Other folder paths stay complete.
- A job log holds file names and full paths.

## When settings are read-only

The settings page can show this message: **The server's settings file is newer than this Reframe or
cannot be read, so changes would not be saved. The settings are shown read-only.**

A newer Reframe wrote the file, or Reframe cannot read it. Reframe does not change the file. If a
newer version wrote it, use that version or a newer one. If not, make sure that your user account
can read the file in the config folder.
