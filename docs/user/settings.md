# Settings

To open the settings, click **Settings**.

## Changes are saved at once

There is no **Save** button. In **File names and default folder**, Reframe saves your text a moment
after you stop typing. If Reframe does not accept a value, the reason shows below the field.

## Tools

Here you see which FFmpeg and FFprobe Reframe uses. You can install a build or set the path of your
own. See [Getting FFmpeg](ffmpeg.md).

| Setting | What it does | Default |
|---------|--------------|---------|
| **Check again** | Looks for FFmpeg again. It tests the encoders again only if it finds another FFmpeg. | |
| **Installed FFmpeg builds** | The builds Reframe has installed. **Use** [changes to a build](ffmpeg.md#change-to-another-installed-build), **Remove** deletes it. | |
| **Install from file** | Installs an FFmpeg build [from its archive](ffmpeg.md#install-an-archive-from-another-site). | |
| **Choose a version** | Opens **Available FFmpeg builds**, the builds you can [download](ffmpeg.md#install-another-ffmpeg-release), and reads the list of releases from GitHub. | Closed |
| **Programs in use** | Which `ffmpeg` and `ffprobe` Reframe runs, and where it found them. It looks in this order: an environment variable, your path, an installed build, the system `PATH`. | Closed, unless a program does not work |
| **Set path** | Shows **Path override**, the path of your own `ffmpeg` or `ffprobe` program. Only in the desktop app. | **Automatic (no override)** |
| **Test** | Saves the path and tells you if the program works. | |
| **Use bundled** | Removes your path and uses the build that Reframe installed. Shows only when you set a path and there is such a build. | |
| **Remove override** | Removes your path. Shows when there is no such build. | |

In the web app, you cannot change the path. Set it on the server, see
[Settings from the environment](#settings-from-the-environment).

## Encoders

The table shows each encoder with its **Kind**, **Status** and **Last check**.

| Setting | What it does | Default |
|---------|--------------|---------|
| **Re-scan** | Tests all encoders again. Use it after a driver update. | |
| **Hardware test encodes** | Encodes a few frames with each hardware encoder to find out if it works. When off, hardware encoders stay "not tested". | On |
| **VAAPI device** | The Intel or AMD graphics card to use through VAAPI, on Linux. Choose one if the computer has two. | **Automatic** |

For a card that the list does not show, choose **Another render node…**, type the path in **Render
node** and click **Use this node**. In the web app, the path must have the form
`/dev/dri/renderD129`.

If an encoder is not available, see [Video](video.md#an-encoder-is-not-available).

## Output

| Setting | What it does | Default |
|---------|--------------|---------|
| **When the file exists** | **Ask**, **Auto-rename** or **Overwrite**. **Ask** asks nothing: the job gets an error with buttons that fix it. | **Auto-rename** |
| **Partial file** | What happens to the unfinished output of a failed job: **Delete** or **Keep**. That of a cancelled or interrupted job is always deleted. | **Delete** |
| **File names and default folder** | The name templates, the output folder and the MP4 extension. | Output folder: **Same as source** |

In a group, an output that already exists is an error unless you choose **Overwrite**. See
[Output file and name](output-and-naming.md).

## Languages

| Setting | What it does | Default |
|---------|--------------|---------|
| **Favourite languages** | These show first, in this order, in every language list. | Empty |
| **Preferred audio languages** | A preset without its own languages takes audio tracks in this order. | Empty: every audio track is kept |
| **Preferred subtitle languages** | The same for subtitle tracks. | Empty: every subtitle track is kept |

See [Choose tracks automatically](track-defaults.md#set-your-languages).

## Preview

| Setting | What it does | Default |
|---------|--------------|---------|
| **Number of sample frames** | How many frames, spread evenly over the video, the preview and crop detection use (1 to 60). | 10 |
| **Cache size limit** | The space for preview frames and preview clips, in MiB. When it is full, Reframe removes the least recently used files. | 1024 |
| **Clear cache** | Removes the cached frames and clips and shows how much space is free again. | |

See [Preview](preview.md).

## Queue

| Setting | What it does | Default |
|---------|--------------|---------|
| **Parallel jobs** | How many jobs encode at once (1 to 16). | 1 |
| **When done** | What happens when the queue is finished. | **Do nothing** |
| **Prevent sleep while encoding** | Stops the computer from sleeping on its own while jobs run. | On |

In the web app, **Sleep** and **Shut down** act on the server, not on the computer with your
browser. See [Queue](queue.md#when-the-queue-is-done).

## Notifications

**Job notifications**, on by default, shows a message when a job is done or fails.

### Notifications on phones

**Notifications on this phone**, only in the [Android app](android.md#notifications), sends the server's messages to the phone,
also while the app is closed: a finished or failed job (with **Job notifications** on) and
"Queue finished" (with **When done** on **Notify**).

**Sent through** shows if the phone has several ways: Google, or a UnifiedPush app such as ntfy. It
applies to every server in the app. After a change, each server gets the phone's new address when you
next open it.

| If the switch says | Do this |
|---|---|
| **Android blocks Reframe's notifications.** | Click **Open Android's settings**, allow them, then turn the switch on. |
| The app, such as ntfy, **did not answer.** | Open that app, then turn the switch on again. If the switch is still on, choose the app again in **Sent through**. |
| **This phone has no way to get notifications** | Install a UnifiedPush app such as ntfy. |
| A push service **is not a push service that this server may use.** | [Add it on the server](deployment.md#push-services). |

**Phones that get notifications**, also in a browser, lists each phone with the result of its last
message.

- **Send a test** sends one message.
- **Remove** only stops the messages: the phone stays signed in. See
  [a lost phone](deployment.md#a-lost-phone).

A phone stays on the list after its login ends. It leaves the list when you sign out on it, **Remove**
it, or change the server's password or token. The desktop app sends nothing to phones.

## Appearance

| Setting | What it does | Default |
|---------|--------------|---------|
| **Theme** | **System**, **Light** or **Dark**. **System** follows the computer. | **System** |
| **Density** | **Comfortable** or **Compact** spacing. | **Comfortable** |
| **Language** | At present, only English. | |

**Appearance**, beside the views, has the same **Theme** and **Density**.

## Diagnostics

| Setting | What it does | Default |
|---------|--------------|---------|
| **Log level** | How much Reframe writes to its app log: **Errors only**, **Warnings and errors**, **Normal** or **Detailed (debug)**. A change applies at once. | **Normal** |
| **Logs folder** | Shows the folder with the logs. You cannot change it here. | |
| **Copy diagnostics** | See [Report a problem](#report-a-problem). | |

## Desktop app

Only in the desktop app.

| Setting | What it does | Default |
|---------|--------------|---------|
| **Tray icon** | An icon near the clock shows the queue progress. Its menu has **Pause all**, **Show Reframe** and **Quit**. | Off |

With the icon on, you can close the window while jobs run and keep Reframe running. On Linux, the
icon needs a desktop with a system tray. If the desktop cannot show one, Reframe tells you why.

## Application menu

Only in the desktop app that runs from an AppImage file on Linux.

| Setting | What it does |
|---------|--------------|
| **Reframe in the application menu** | Adds an entry for the AppImage file. The entry gives progress on the taskbar button and **Open with** in the file manager. |

If you move the file, start it once from its new folder, and the entry follows it. Reframe cannot
add an entry if the path of the file has a `%` sign.

## Updates of the desktop app

No setting or button checks for updates.

- On Windows, if you installed Reframe with the `setup.exe` file, the app checks at each start. When
  a new version exists, the **Update Reframe** window offers **Install and restart** and **Later**.
  If jobs are running, Reframe asks you first.
- With any other package (AppImage, .deb, .rpm or .msi) and with Docker, install the new release
  yourself.

After an update, Reframe can ask for a newer FFmpeg build. See
[Getting FFmpeg](ffmpeg.md#after-an-app-update).

## The Activity view

Click **Activity** to see what happened in this session, newest first: jobs, queue changes, tool
checks, warnings, notifications and background tasks. **Warnings** says why the computer did not
sleep or shut down.

The list is not a log file. A restart of the app, or a reload of the web page, empties it.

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

If the settings file is damaged, Reframe saves a copy with `corrupt` in its name and uses the
default settings.

## Settings from the environment

Set these variables on the computer that runs Reframe. In the web app, that is the server. An empty
variable has no effect.

| Variable | What it sets |
|----------|--------------|
| `REFRAME_CONFIG_DIR` | The config folder |
| `REFRAME_DATA_DIR` | The data folder |
| `REFRAME_CACHE_DIR` | The cache folder |
| `REFRAME_FFMPEG` | Your own `ffmpeg`. Wins over the path in **Settings → Tools**. |
| `REFRAME_FFPROBE` | Your own `ffprobe`. Wins over the path in **Settings → Tools**. |

The server has more variables, for example for the password and the media folders. See
[Run the web app on a server](deployment.md).

## Report a problem

1. In **Settings → Diagnostics**, set **Log level** to **Detailed (debug)**.
2. Do the thing that fails again.
3. If a job failed, click **Log** on the job in the **Queue**, then **Copy all**. Paste the log into
   a text file, because the next step replaces what you copied.
4. In **Settings → Diagnostics**, click **Copy diagnostics**.
5. On the [issue page of Reframe](https://github.com/PeterKelemen2/reframe/issues), describe what
   you did and what happened. Add the report and the job log.
6. Set **Log level** back to **Normal**.

If the clipboard refuses the report, copy it from the **Diagnostics report** box that shows.

Read both texts before you post them:

- The report holds the versions, the system, the tools, the encoders and your settings. It holds no
  password or token, no video file names and no log text. Reframe writes your home folder as `~`.
  Other folder paths stay complete.
- A job log holds file names and full paths.

## When settings are read-only

The settings page can show this message: **The server's settings file is newer than this Reframe or
cannot be read, so changes would not be saved. The settings are shown read-only.**

Reframe does not change the file. If a newer version wrote it, use that version or a newer one. If
not, check that your user account can read the file in the config folder.
