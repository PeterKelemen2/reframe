# Troubleshooting

This page helps when something does not work, or when an output is not what you wanted. Find what
you see, then do what the right column says. For things that Reframe cannot do at all, see [Known
limits](known-limits.md).

## The app does not start or does not connect

| What you see | Why | What to do |
|---|---|---|
| "The Reframe server is not running" (desktop app) | The program in the background that does the work did not start, or stopped several times. | Click **Try again**. If the screen comes back, read the log file that the screen names. If files of the app are missing, install the app again. |
| "Reconnecting…" (desktop app) | The background program stopped, or does not answer. If it stopped, a job that was running ends as interrupted. | Wait. Then click **Retry** on an interrupted job in [Queue](queue.md). |
| "The Reframe server cannot be reached" (web app) | The server does not run, or the network is down. | Make sure that the server runs and that your network works. The web app tries again by itself. |
| "The queue of this window is not saved and not shared." (desktop app) | Another Reframe program uses the shared queue. | Read the reason under the message. Close the other program or server, then start the app again. |
| Jobs stay **Waiting** | The queue is stopped. It is also stopped each time the app or server starts. | Open **Queue** and click **Start**. |

## FFmpeg and encoders

FFmpeg is the program that reads and encodes your videos. See [Getting FFmpeg](ffmpeg.md).

| What you see | Why | What to do |
|---|---|---|
| "FFmpeg cannot be used" | Reframe finds no FFmpeg, or cannot run it. | Download a build or install one from a file, as in [Getting FFmpeg](ffmpeg.md). After you change FFmpeg outside Reframe, click **Check again**. |
| The download server cannot be reached | The computer or server has no connection to the download site. | Install the build from an archive file. See [Without internet](ffmpeg.md#without-internet). |
| "The video encoder is not available" | This computer, its driver or the FFmpeg build cannot use the encoder. | Click the suggested button, or **Choose encoder**. See [An encoder is not available](video.md#an-encoder-is-not-available). |
| An encoder needs newer system software | Your graphics driver, or on Linux the libva library, is older than the FFmpeg build needs. | See [the "needs newer system software" warning](ffmpeg.md#the-needs-newer-system-software-warning). |
| You updated a driver, but the encoder is still unavailable | Reframe did not test the encoders again. **Check again** in **Settings → Tools** does this only when it finds another FFmpeg. | Click **Re-scan** in **Settings → Encoders**. |

## Opening files

| What you see | Why | What to do |
|---|---|---|
| "The folder has no media files." | The folder has no video file of a type that Reframe lists. The files can be in subfolders. | Use **Open a folder and its subfolders…**, or choose another folder. |
| "The file does not exist." | The file was moved or deleted, or a drive is not connected. | Check the drive and the path. |
| "ffprobe could not read the file" | The file is damaged, or it is not a video file. ffprobe is the part of FFmpeg that reads files. | Make sure that the file plays in a video player. |
| "ffprobe did not finish" | A slow network drive or a damaged file. | Copy the file to a local disk and open it again. |
| "The path is outside the allowed folders" (web app) | The server can read only its media folders. | Move the file into a media folder, or ask the owner of the server to add the folder. |
| Windows refuses the path, because it is too long | Long paths are turned off in Windows. | Turn on long paths in Windows, or use a shorter path. |
| "The file changed or is gone since it was read." | The file changed after you opened it. | Click **Read it again**, or remove the file from **Sources**. |

For more on this, see [Open files and folders](sources.md).

## You cannot add a job

For one file, the **Add to queue** button is grey while the job has an error, has no output path, or
still loads. For a group, the button stays on, and a question or message after the click names the
files with errors. The **Summary** tab shows the errors. Most have a button that fixes them.

| What you see | Why | What to do |
|---|---|---|
| "… already exists." | **When the file exists** is **Ask**, and the name is taken. | Use a fix button, or choose another name. See [When the file exists](output-and-naming.md#when-the-file-exists). |
| "In a batch an existing output is an error" | In a group, an output that exists is an error, unless **When the file exists** is **Overwrite**. | Remove the old file, choose another name, or choose **Overwrite**. |
| "The output … is the source file" | The output would replace the file that Reframe reads. | Click the fix button, or choose another name or folder. |
| "… would be saved outside the output folders of this server." (web app) | The server writes only to its output folders. In the standard Docker set-up, the media folder is read-only. | Click **Save it in …** for this file, or **Save outputs in …** for all files. See [In the web app](output-and-naming.md#in-the-web-app). |
| "The file was not queued … already in the queue" | A job in the queue already writes this output. | Remove the old job from the queue, or choose another output name. |
| "… cannot hold … video" (or audio, or subtitles) | The container, the file type of the output, does not take this format. | Use a fix button, or choose another container or encoder. |
| "Subtitles cannot be burned in when the video is passed through." | Burned-in subtitles are part of the picture, so Reframe must encode the video. | Click **Copy the track** or **Encode the video**. |
| "The custom preset of … needs its parameters." | A filter is set to **Custom** and its text field is empty. | Type the text, or use a fix button. |
| "The character encoding of … was not detected" or "is UTF-16" | Reframe cannot read the text of the subtitle file safely. | Choose the encoding, or save the file as UTF-8. See [Add a subtitle file](audio-and-subtitles.md#add-a-subtitle-file). |
| Red text under **Custom parameters** | FFmpeg refused your text on a test of one frame. **Add to queue** stays available. | Correct the text before you add the job. |

## A job fails

A failed job shows the reason under its row. To read all messages, click **Log** on the job. After
you remove the cause, click **Retry**. See [Queue](queue.md#job-states).

| What you see | What to do |
|---|---|
| "No space left on device" or "Disk quota exceeded." | Free some space, or choose another output folder. |
| "Permission denied." or "read-only file system" | Choose a folder that you can write to. |
| "Not enough memory." | Close other programs, or lower **Parallel jobs**. |
| "Every NVENC session of the GPU is in use" | Wait until the other programs finish their encodes, or lower **Parallel jobs**. |
| "This GPU has no B-frames for this codec" | Set **B-frames** to 0. |
| "The source … cannot be read" | Make sure that the file and its drive are still there. |
| "… already exists … The finished encode is kept as …" | Rename or move the kept file yourself, or choose **Auto-rename** for **When the file exists**. **Retry** encodes the file again. |
| "FFmpeg made no progress for 10 minutes" | Check the network drive or graphics driver, then click **Retry**. |
| "ffmpeg crashed" on Windows with the **Detelecine** filter | This happens with the **Compatibility** FFmpeg build. Run the job again, or use the **Recommended** build. |
| The job is **Interrupted** | Reframe closed or stopped during the job. Click **Retry**. After **Edit in place**, check that the file still opens. |

**Sleep** or **Shut down** after the queue did not happen: look in **Activity → Warnings**.

## The result is not what you wanted

| What you see | Why | What to do |
|---|---|---|
| Black bars are still there | Reframe detects them when it shows a file, and for each file of a group when you add the group. **Add all open files** does not detect them. | Show each file and add it on its own, or add a group. See [Remove black bars](picture.md#remove-black-bars). |
| Part of the picture is cut off | The black bars differ between scenes. | Click **Use Conservative**, or **Check crop on all frames**. See [Remove black bars](picture.md#remove-black-bars). |
| Colours look washed out | The HDR video was converted to SDR without tone mapping. HDR is video with a wider range of brightness. SDR is normal video. | See [Convert HDR to SDR](picture.md#convert-hdr-to-sdr). |
| All languages are in the output | No preferred language is set. Reframe then keeps every audio and subtitle track. | [Set your languages](track-defaults.md#set-your-languages). |
| There are no subtitles in the output | With languages set, the built-in presets copy no subtitle track. Most of them burn in forced subtitles for foreign speech. | Add the tracks on the **Subtitles** tab, or [change the defaults](track-defaults.md#change-the-defaults) of the subtitles. |
| The wrong language is in the output | The languages in **Settings → Languages** or in the preset do not match. | Set them, or change the tracks of the job. See [Audio and subtitles](audio-and-subtitles.md). |
| The output is too large | A low quality value gives a bigger file. | Raise the number of the **Quality** slider, or use **Average bitrate**. See [Video](video.md). |
| The name is wrong, or shows 1 as the title | The name template builds the name. `{title}` is always 1. | For the name of a film, use `{main_title}` or `{name}`. See [Name templates](output-and-naming.md#name-templates). |
| The output starts some seconds early | With **Video passthrough**, the output starts at the last keyframe before your start. A keyframe is a full picture in the video. | Encode the video. See [Encode only a part](chapters-and-tags.md#encode-only-a-part). |

## Preview and playback

| What you see | Why | What to do |
|---|---|---|
| "The clip does not play here" | The app or browser cannot play the video codec (format). Reframe shows frames to compare instead. | Click **Open in external player** (desktop app) or **Open in a new tab** (web app). |
| Burned-in subtitles are missing from the output frames | The frames do not show them. | Make a preview clip. See [Encode a preview clip](preview.md#encode-a-preview-clip). |
| "The clip cannot be opened" | The stored clip was removed. | Click **Encode preview** again. |
| "No frame at … s" | Often the time is after the last frame. The message gives the reason. | Choose an earlier time. |

## Seasons

| What you see | Why | What to do |
|---|---|---|
| Files do not form a group | A group needs files with the same tracks. Names and folders do not count. | Compare the tracks. See [Encode a season](batch.md). |
| A group opened only one file | **Open files…**, dropped files and "Open with" show one file first. | Click **Edit group**. |
| "No source track matches rule …" | One file has no track that fits. | Choose another track in [Check the group](batch.md#check-the-group), or make the rule optional with the button shown. |
| "… files get the output name …" | The name template gives several files the same name. | Put the episode, for example `{episode}`, into the template. |
| You cannot add a track or a subtitle file in a group | Some changes work only for one file. | See [Exceptions for one file](batch.md#exceptions-for-one-file). |

## Settings are gone or cannot be saved

| What you see | Why | What to do |
|---|---|---|
| Your settings for a file are gone after you showed another file | Reframe does not keep the settings of a file that is open on its own, and **Undo** does not bring them back. | Before you change files, add the job to the queue or save a [preset](presets.md). |
| A group is gone after you closed the window | Reframe keeps a group only while the window stays open. | Save the group as a preset. |
| The settings are shown read-only | The settings file is from a newer Reframe, or cannot be read. | Update Reframe, or check the file and its permissions. See [Where Reframe keeps its files](settings.md#where-reframe-keeps-its-files). |
| "The presets could not be saved" | The disk is full, or Reframe cannot write there. | Free space, and make the folder writable. |
| "The presets file … was written by a newer Reframe." | An older Reframe reads a newer file. It shows the built-in presets only and changes nothing. | Update Reframe. |
| "The presets file was damaged." | Reframe saved a copy of the damaged file under the name in the message. | Get your presets back from that copy. |

## The web app

| What you see | Why | What to do |
|---|---|---|
| "The password is wrong." | The password does not match. | Type it again. To set a new one, run `reframe-server --set-password` on the server. |
| "Too many wrong passwords" | Five wrong passwords in one minute. | Wait for the time that the message shows. |
| "No password is set" | The server has a password sign-in, but no password. | Run `reframe-server --set-password` on the server. See [Run the web app on a server](deployment.md). |
| "The server does not accept this token." | The access token is wrong or old. | Set `REFRAME_TOKEN` on the server, start the server again, and type that value. The server does not print a token, although the sign-in screen says so. |
| You are signed out | The server restarted, or 30 days passed. | Sign in again. |
| The **Sources** list is empty after a reload | A reload empties the list and the settings that are not in the queue. Queued jobs stay. | Open the files again. |
| You cannot drop or upload a file | The web app sees only the files on the server. | Copy the files into a media folder of the server. |

## Report a problem

If this page does not help, see [Report a problem](settings.md#report-a-problem).
