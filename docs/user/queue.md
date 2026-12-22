# Queue

The queue holds the jobs that Reframe encodes. A job is one source with its settings. This page
tells you how to add jobs, start and control them, and find out why a job failed.

## Add a job

1. Open the file in the **Workspace** and set it up.
2. Click **Add to queue**, or press Ctrl+Enter.
3. Click **Start**.

The job waits until you start the queue. After the last step, Reframe encodes the waiting jobs from
the top of the list. After a job is added, the button shows **1 queued · Open queue**. A click opens
the queue. The button returns to **Add to queue** when you change the settings, when you remove the
job, or when the job ends.

For one file, **Add to queue** is not available while the file loads, when the job has an error, or
when it has no output path.

For a group, such as a season, the button shows **Add 12 episodes to queue** or **Add 12 files to
queue**. [Encode a season](batch.md) explains the questions that Reframe can ask.

The arrow next to the button (**More ways to add to the queue**) shows when you have a group or
other open files:

| Choice | Result |
|---|---|
| **Add only E01 to queue**, or **Add only this file to queue** | Adds one file of the group. |
| **Add all open files** | Adds every open file with the settings of the current preset. Only a file that is open on its own in the editor keeps your changes. Do not use it for a group that you set up, because it does not use the settings of the group. |

With **Add all open files**, only the file that is open on its own in the editor gets a crop of its
black bars. To remove the bars of the others, add each file on its own, or add them as a group.

### The message after you add

A short message gives the preset and the output folder. Its buttons are:

| Button | Result |
|---|---|
| **Start now** | Starts the queue. It is not there when the queue already takes the job. |
| **Open queue** | Shows the queue. It is not there when you are on the queue. |
| **Undo** | Removes the jobs that you just added and that still wait. |

If the message says "The file was not queued", see [Jobs with the same
output](#jobs-with-the-same-output).

### What a job keeps

A job keeps its own copy of the settings from the moment you add it. Later changes in the editor or
in a preset do not change it.

Some things are not copied. Reframe reads them when the job runs:

- the settings **When the file exists**, **Partial file**, **Parallel jobs**, **When done**,
  **Prevent sleep while encoding** and **Notifications**,
- the FFmpeg that Reframe uses.

Reframe also reads and checks the source again. [Settings](settings.md) explains these settings.

## Start and stop the queue

Click **Start** in the status bar at the bottom of the **Workspace**, or on the queue. After that,
the queue stays on: a job that you add later starts when its turn comes.

| Button | Result |
|---|---|
| **Start** | Takes the waiting jobs in order. |
| **Stop** | Takes no new job. Jobs that run now continue to the end. |

The line at the top of the queue shows the state, for example **Stopped: 2 jobs wait for Start**.

To run one waiting job only, click **Start this job only** on its row. This button shows for a
waiting job that the queue does not take now. When only some jobs run, the button **Start** changes
to **Start all**, which takes every waiting job.

After Reframe or the server starts again, the queue is stopped. Click **Start**.

## Pause, resume and cancel

| Button | Result |
|---|---|
| **Pause** on a row, or **Pause all** | Halts the encode. |
| **Resume** on a row, or **Resume all** | Continues it. |
| **Cancel** on a row | Ends the job and deletes its unfinished output. Reframe does not ask first. |
| **Cancel all** | Asks **Cancel all jobs?** Click **Cancel all jobs** to end every waiting, running and paused job, or **Keep them**. |

A cancelled job cannot continue where it stopped. **Retry** starts it from the beginning.

**Cancel all** also ends jobs that the [command line](command-line.md) added.

## Change the order

Drag a row by its handle (**Drag to reorder**), or use the arrow buttons of the row. Finished jobs
(**Done**) do not move. The queue takes jobs from the top. A job that writes the same file as a
running job waits until that job ends.

To take a job out, click **Remove**. Reframe does not ask first, and it deletes the log of the job
also. You cannot remove a running or paused job. Cancel it first. There is no button that removes
all finished jobs.

## Change a job that waits

A change in the editor does not change a job that is in the queue. Replace the job.

Before you start, add the settings of the file in the editor to the queue, or save them as a
[preset](presets.md). The next step replaces them.

1. Click **Edit in the workspace** on the row of the job. Its settings open in the editor.
2. Change the settings.
3. Open the queue.
4. Click **Remove** on the old job.
5. Open the **Workspace**.
6. Click **Add to queue**. For a file of a group, click the arrow next to the button, then **Add
   only E01 to queue**.

If you do not remove the old job first, Reframe refuses the new one.

## Run a finished job again

1. Click **Duplicate** on the finished job. A copy shows after it.
2. Click **Start**.

With **When the file exists** on **Auto-rename**, the new output gets a number in its name. See
[when the file exists](output-and-naming.md#when-the-file-exists).

Use **Duplicate** for a finished job. A copy of a waiting, running or paused job fails, because both
jobs write the same file.

## Encode several jobs at the same time

1. Open **Settings → Queue**.
2. Set **Parallel jobs** to a number from 1 to 16. The default is 1.

A higher number takes effect when a running job ends or when you add a job. More jobs use more
memory. Graphics cards also limit how many encodes they run at the same time.

## Read a row

| Column | Shows |
|---|---|
| **State** | The [state of the job](#job-states). |
| **Job** | The title of the job and the name of the output file. **Source, edited in place** means that Reframe writes into the source itself. |
| **Preset and encoder** | The preset and the encoder, or **Video copied**, or **Metadata edit** (a change of names and tags without an encode). |
| **Progress** | A bar, the percentage and the current step, for example **Encoding · step 1 of 2** or **Pass 1 of 2 · step 1 of 3**. |
| **FPS** | Video frames that Reframe encodes each second. |
| **Speed** | Seconds of video that Reframe encodes each second. |
| **Time left** | Shows only while the job runs. |
| **Size** | The size of the output so far. A finished job can also show its share of the source size. |

The buttons at the end of a row are icons. The two arrows move the job. Point to one of the others
to read its name. The names are the ones on this page, for example **Start this job only**,
**Cancel**, **Log**, **Edit in the workspace**, **Duplicate** and **Remove**. In the desktop app, a
finished job also has **Show in folder**.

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
2. Click **Log** for the details. The log shows the checks, the commands and the output of FFmpeg.
3. Correct the cause.
4. Click **Retry**. The job waits again in the same place and starts from the beginning.

If you must change a setting, use [Change a job that waits](#change-a-job-that-waits).

In the log, **Follow** keeps the newest lines in view, and **Copy all** copies the text. Press
Escape to close the log. A log contains file names and full paths, so read it before you send it to
someone.

The most usual reasons:

| Text | What to do |
|---|---|
| No space left on device: the disk is full. | Free some space or choose another output folder. |
| Permission denied. | Choose a folder that you can write to. |
| The output folder is on a read-only file system. | Choose another output folder. |
| The source … cannot be read | Make sure that the file is still there and that its drive is connected. |
| Not enough memory. | Close other programs, or set **Parallel jobs** lower. |
| Every NVENC session of the GPU is in use by other programs | NVENC is the encoder of NVIDIA graphics cards. Wait until the other programs finish. |
| The job has errors | Open the job, correct the errors, and add it again. |
| FFmpeg made no progress for 10 minutes | Check network drives and the graphics driver, then click **Retry**. |

[Troubleshooting](troubleshooting.md) has more problems and answers.

### A job whose encoder is not available

The row can show buttons under the error. Some replace the encoder of the job with another one.
**Choose encoder** opens the job in the **Workspace** at its encoder. **Use another FFmpeg…** opens
**Settings → Tools**, and shows only when another FFmpeg build can help. **Check again** tests the
encoders again, and retries the job if its encoder works now.

See [an encoder is not available](video.md#an-encoder-is-not-available).

### Partial files and the check of the output

Reframe writes to a temporary file with `.part` in its name. It checks the finished file and then
gives it the final name. The check makes sure that the file can be read and has the planned tracks.
It does not play the whole file.

| The job | The partial file |
|---|---|
| Failed | **Partial file** decides: **Delete** (default) or **Keep**. |
| Cancelled or interrupted | Always deleted. |

Reframe never changes the source, except when you [edit a file in
place](remux-and-edit.md#edit-in-place).

## Jobs with the same output

Two waiting, running or paused jobs cannot write the same file. Reframe then refuses the second job,
with a message such as "a job in the queue writes the same output with other settings". Do one of
these:

- Remove the job that waits, then add the new one.
- Choose another output name, then add the job.

Reframe also leaves out a job that is in the queue already, with the message "already in the queue".
A finished, failed or cancelled job does not block its output name.

## When the queue is done

**When done** is on the queue and in **Settings → Queue**.

| Choice | Result |
|---|---|
| **Do nothing** | Nothing. This is the default. |
| **Notify** | A message "Queue finished" with the number of jobs done and failed. A single job that already sent its own notification gets no second one. |
| **Quit Reframe** | Closes the app. Desktop app only. |
| **Sleep** | Puts the computer to sleep. |
| **Shut down** | Shuts the computer down. |

**Sleep** and **Shut down** act on the computer that runs Reframe. In the web app, that is the
server, not the computer with your browser. A server in a container, such as Docker, does not offer
them.

Before **Quit Reframe**, **Sleep** or **Shut down**, a countdown of 60 seconds shows with a
**Cancel** button. Reframe also cancels the countdown when a job starts, when Reframe closes, or
when you choose something else. On Windows, a shut down then shows a second warning of 60 seconds
from Windows.

The action also runs if some jobs failed. It does not run:

- when you cancelled the last job,
- after **Stop**, while jobs still wait.

If you used **Start this job only** and other jobs wait, **Quit Reframe**, **Sleep** and **Shut
down** wait for those jobs.

If sleep or shut down fails, the reason shows only in **Activity → Warnings**. On Linux, Reframe
does not ask for a password, so your account must have the right to do this.

## Notifications and sleep during an encode

**Notifications** in **Settings → Queue** is on by default. Reframe shows a message when a job is
done or fails. If the window is hidden or not in front, you also get a system notification. In the
web app, your browser asks for permission the first time.

**Prevent sleep while encoding** is on by default. It stops the computer from sleeping on its own
while jobs run. Your own **Sleep** choice, the power button and the lid still work. A paused job
does not keep the computer awake. If Reframe cannot prevent sleep, **Activity → Warnings** says so.

The progress also shows outside the window. The web app puts it in the tab title. The desktop app
puts it on the taskbar or dock, if your system supports that.

## Quit, restart and crash

The queue is saved. After a restart, waiting, done, failed and cancelled jobs are still there. Jobs
that ran or were paused become **Interrupted**. Click **Retry** to run them from the beginning.

In the web app, the jobs run on the server. You can close or reload the browser tab, and the jobs
continue.

In the desktop app, you can close the window with waiting jobs and Reframe quits. With a running or
paused job, Reframe asks **Quit Reframe?** and offers:

| Button | Result |
|---|---|
| **Cancel** | Keeps Reframe open. |
| **Keep running in tray** | Closes the window and continues the jobs. It shows only with the tray icon on, see [Settings](settings.md). |
| **Stop jobs and quit** | Ends the jobs as **Interrupted**. If the app uses a server that another program started, they end as **Cancelled**. |

## More than one Reframe on one computer

All Reframe programs that use the same data folder share one queue. This includes the desktop app
and the [command line](command-line.md). They share the **Parallel jobs** limit too.

The desktop app can show **The queue of this window is not saved and not shared.** This happens when
another Reframe holds the shared queue and the app cannot use it. An example is a different version
of Reframe or a web server. Jobs that you add in this window are lost when you quit. Close or update
the other Reframe, then start the app again.
