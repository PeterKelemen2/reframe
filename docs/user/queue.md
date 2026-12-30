# Queue

The queue holds the jobs that Reframe encodes. A job is one source with its settings.

## Add a job

1. Open the file in the **Workspace** and set it up.
2. Click **Add to queue**, or press Ctrl+Enter.
3. Click **Start**.

After you add a job, the button shows **1 queued · Open queue** and opens the queue. It returns to
**Add to queue** when you change the settings, remove the job, or the job ends.

For one file, **Add to queue** is not available while the file loads, when the job has an error, or
when it has no output path.

For a group, the button shows **Add 12 episodes to queue** or **Add 12 files to queue**. [Encode a
season](batch.md) explains the questions that Reframe can ask.

With a group or several open files, the arrow next to the button (**More ways to add to the queue**)
offers:

| Choice | Result |
|---|---|
| **Add only E01 to queue**, or **Add only this file to queue** | Adds one file of the group. |
| **Add all open files** | Adds every open file with the settings of the current preset. |

**Add all open files** does not use a group's settings, so do not use it for a group you set up.
Only the file that is open on its own in the editor keeps your changes and gets a crop of its black
bars. To crop the others, add each file on its own, or add them as a group.

### The message after you add

The message shows the preset and the output folder. It can have these buttons:

| Button | Result |
|---|---|
| **Start now** | Starts the queue. Not shown when the queue already takes the job. |
| **Open queue** | Not shown when you are on the queue. |
| **Undo** | Removes the jobs you just added that still wait. |

If the message says "The file was not queued", see [Jobs with the same
output](#jobs-with-the-same-output).

### What a job keeps

A job keeps its own copy of the settings from the moment you add it. Later changes in the editor or
in a preset do not change it.

Reframe reads these only when the job runs:

- the settings **When the file exists**, **Partial file**, **Parallel jobs**, **When done**,
  **Prevent sleep while encoding** and **Job notifications** ([Settings](settings.md)),
- the FFmpeg that Reframe uses,
- the source, which it checks again.

## Start and stop the queue

Use the buttons on the queue, or **Start** in the status bar of the **Workspace**:

| Button | Result |
|---|---|
| **Start** | Runs the waiting jobs from the top of the list. The queue stays on: a job you add later starts when its turn comes. |
| **Stop** | Takes no new job. Running jobs continue to the end. |

The line at the top of the queue shows the state, for example **Stopped: 2 jobs wait for Start**.

To run one waiting job, click **Start this job only** on its row. It shows only when the queue does
not take that job now. While only some jobs run, **Start** becomes **Start all**, which takes every
waiting job.

After Reframe or the server restarts, the queue is stopped. Click **Start**.

## Pause, resume and cancel

| Button | Result |
|---|---|
| **Pause** on a row, or **Pause all** | Halts the encode. |
| **Resume** on a row, or **Resume all** | Continues it. |
| **Cancel** on a row | Ends the job and deletes its unfinished output. Asks **Cancel this job?** first if the job is running or paused: click **Cancel job** or **Keep it**. |
| **Cancel all** | Ends every waiting, running and paused job, also those that the [command line](command-line.md) added. Asks **Cancel all jobs?** first: click **Cancel all jobs** or **Keep them**. |

A cancelled job cannot continue where it stopped. **Retry** starts it from the beginning.

## Change the order

Drag a row by its handle (**Drag to reorder**), or use its arrow buttons. Finished jobs (**Done**)
do not move. A job that writes the same file as a running job waits until that job ends.

**Remove** takes a job out and deletes its log, without asking. Cancel a running or paused job
before you remove it. No button removes all finished jobs.

## Change a job that waits

This also works for a failed, cancelled or interrupted job, which then waits again.

First, add the settings that are in the editor now to the queue, or save them as a
[preset](presets.md). Step 1 replaces them.

1. Click **Edit in the workspace** on the job's row.
2. Change the settings.
3. Click **Update in queue**. The job keeps its place in the queue.

To keep the old job too, change the output name, then click the arrow next to the button and
**Add as a new job**.

You can't update a job that runs, is paused or is done: there the button is **Add to queue**. A
job that starts while you edit it keeps its old settings.

## Run a finished job again

Click **Duplicate** on the job, then **Start**. With **When the file exists** on **Auto-rename**,
the new output gets a number in its name. See [when the file
exists](output-and-naming.md#when-the-file-exists).

**Duplicate** fails on a waiting, running or paused job, because both jobs would write the same
file.

## Encode several jobs at the same time

In **Settings → Queue**, set **Parallel jobs** to a number from 1 to 16. The default is 1.

A higher number takes effect when a running job ends or when you add a job. More jobs use more
memory, and graphics cards limit how many encodes they run at once.

## Read a row

| Column | Shows |
|---|---|
| **State** | The [state of the job](#job-states). |
| **Job** | The title of the job and the name of the output file. **Source, edited in place** means that Reframe writes into the source itself. |
| **Preset and encoder** | The preset and the encoder, or **Video copied**, or **Metadata edit** (names and tags change, without an encode). |
| **Progress** | A bar, the percentage and the current step, for example **Encoding · step 1 of 2** or **Pass 1 of 2 · step 1 of 3**. |
| **FPS** | Video frames encoded each second. |
| **Speed** | Seconds of video encoded each second. |
| **Time left** | Shows only while the job runs. |
| **Size** | The size of the output so far. A finished job can also show its share of the source size. |

The buttons at the end of a row are icons: point at one to read its name. In the desktop app, a
finished job also has **Show in folder**.

Under the output name, a job that has started shows the version of **FFmpeg** it ran with, and the
**Build** ID if that differs. A **Metadata edit** job, and a job run by an older Reframe, show none.

At a window width of about 1350 px and less, **FPS**, **Speed** and **Time left** are under the progress
bar.

In a narrow window each job is a card instead: **Start this job only** reads **Start**, and
**Move up**, **Move down**, **Edit in the workspace**, **Duplicate** and **Remove** are in the card's
**⋯** menu. The **FFmpeg** version is beside the encoder, and a finished job has no progress bar.

The **Activity** page lists what happened in this session. See [Settings](settings.md).

## Job states

| State | Meaning | What you can do |
|---|---|---|
| **Waiting** | The job waits for its turn, or for **Start**. | **Start this job only** (when it shows), **Cancel**, **Remove** |
| **Running** | Reframe encodes it now. | **Pause**, **Cancel** |
| **Paused** | The encode is halted. | **Resume**, **Cancel** |
| **Done** | The output is finished and checked. | **Duplicate**, **Remove** |
| **Failed** | An error stopped the job. The text under the row says why. | **Retry**, **Log**, **Edit in the workspace** |
| **Failed — encoder unavailable** | The encoder of the job cannot be used now. | See [the next section](#a-job-whose-encoder-is-not-available) |
| **Cancelled** | You cancelled the job. | **Retry**, **Remove** |
| **Interrupted** | Reframe closed, crashed, or the server stopped during the job. | **Retry**, **Remove** |

## When a job fails

1. Read the red text under the row. It gives the step that failed and the reason.
2. For the checks, the commands and FFmpeg's output, click **Log**.
3. Correct the cause. If you must change a setting, [replace the job](#change-a-job-that-waits).
4. Click **Retry**. The job waits again in the same place and starts from the beginning.

In the log, **Follow** keeps the newest lines in view, and Escape closes it. A log contains file
names and full paths, so read it before you send it to someone.

The most usual reasons:

| Text | What to do |
|---|---|
| No space left on device: the disk is full. | Free some space or choose another output folder. |
| Permission denied. | Choose a folder that you can write to. |
| The output folder is on a read-only file system. | Choose another output folder. |
| The source … cannot be read | Check that the file is still there and that its drive is connected. |
| Not enough memory. | Close other programs, or set **Parallel jobs** lower. |
| Every NVENC session of the GPU is in use by other programs | Wait until the other programs finish. NVENC is the encoder of NVIDIA graphics cards. |
| The job has errors | Open the job, correct the errors, and add it again. |
| FFmpeg made no progress for 10 minutes | Check network drives and the graphics driver, then click **Retry**. |

[Troubleshooting](troubleshooting.md) has more problems and answers.

### A job whose encoder is not available

The row can show these buttons under the error:

- buttons that replace the encoder with another one,
- **Choose encoder** opens the job in the **Workspace** at its encoder,
- **Use another FFmpeg…** opens **Settings → Tools**. It shows only when another FFmpeg build can
  help,
- **Show the FFmpeg builds** opens the list of builds. It shows for a too old NVIDIA driver, below
  the builds of an older FFmpeg whose H.264 and H.265 NVENC worked with the driver they name, if
  there are any,
- **Check again** tests the encoders again, and retries the job if its encoder works now.

See [an encoder is not available](video.md#an-encoder-is-not-available).

### Partial files and the check of the output

Reframe writes to a temporary file with `.part` in its name. It gives the file its final name after
it checks that the file can be read and has the planned tracks. The check does not play the whole
file.

If a job fails, **Partial file** decides what happens to the partial file: **Delete** (default) or
**Keep**. The partial file of a cancelled or interrupted job is always deleted.

Reframe never changes the source, except when you [edit a file in
place](remux-and-edit.md#edit-in-place).

## Jobs with the same output

Two waiting, running or paused jobs cannot write the same file. Reframe refuses the second one, with
a message such as "a job in the queue writes the same output with other settings". Remove the
waiting job, or choose another output name, then add the new job.

Reframe also leaves out a job that is in the queue already, with the message "already in the queue".
A finished, failed or cancelled job does not block its output name.

## When the queue is done

**When done** is on the queue and in **Settings → Queue**.

| Choice | Result |
|---|---|
| **Do nothing** | The default. |
| **Notify** | A message "Queue finished" with the number of jobs done and failed. A single job that already sent its own notification gets no second one. |
| **Quit Reframe** | Closes the app. Desktop app only. |
| **Sleep**, **Shut down** | Acts on the computer that runs Reframe. In the web app, that is the server. A server in a container, such as Docker, does not offer them. |

Before **Quit Reframe**, **Sleep** or **Shut down**, a countdown of 60 seconds shows with a
**Cancel** button. The countdown also stops when a job starts, when Reframe closes, or when you
choose something else. On Windows, a shut down then shows a second warning of 60 seconds.

The action also runs if some jobs failed. It does not run:

- when you cancelled the last job,
- after **Stop**, while jobs still wait.

If you used **Start this job only** and other jobs wait, **Quit Reframe**, **Sleep** and **Shut
down** wait for those jobs.

If sleep or shut down fails, the reason shows only in **Activity → Warnings**. On Linux, Reframe
does not ask for a password, so your account must have the right to do this.

## Notifications and sleep during an encode

**Job notifications** in **Settings → Notifications** is on by default: Reframe shows a message when
a job is done or fails. If the window is hidden or not in front, you also get a system notification.
In the web app, your browser asks for permission the first time. In the [Android app](android.md),
turn on [Notifications on this phone](settings.md#notifications-on-phones) instead.

**Prevent sleep while encoding**, also on by default, stops the computer from sleeping on its own
while jobs run. Your own **Sleep** choice, the power button and the lid still work. A paused job
does not keep the computer awake. If Reframe cannot prevent sleep, **Activity → Warnings** says so.

The progress also shows in the browser's tab title, or on the taskbar or dock if your system
supports that.

## Quit, restart and crash

The queue is saved. After a restart, jobs that ran or were paused are **Interrupted**. Click
**Retry** to run them from the beginning. Other jobs keep their state.

In the web app, the jobs run on the server, so they continue when you close or reload the tab.

In the desktop app, closing the window quits Reframe, even with waiting jobs. With a running or
paused job, Reframe asks **Quit Reframe?**

| Button | Result |
|---|---|
| **Cancel** | Keeps Reframe open. |
| **Keep running in tray** | Closes the window and continues the jobs. Shows only with the tray icon on, see [Settings](settings.md). |
| **Stop jobs and quit** | Ends the jobs as **Interrupted**, or as **Cancelled** if the app uses a server that another program started. |

## More than one Reframe on one computer

All Reframe programs that use the same data folder share one queue and its **Parallel jobs** limit,
including the desktop app and the [command line](command-line.md).

Do not run two web servers with a password on one data folder: a sign-out on one of them can be undone
when the other one restarts.

The desktop app can show **The queue of this window is not saved and not shared.** This happens when
another Reframe, for example a different version or a web server, holds the shared queue and the app
cannot use it. Jobs that you add in this window are lost when you quit. Close or update the other
Reframe, then start the app again.
