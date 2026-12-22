# Change a file without an encode

Change track languages, names, flags or the container without re-encoding the video.

## Which way to use

| You want to | Use | Source file | Time |
|---|---|---|---|
| Change the container, or remove tracks | **Remux only**, the job type **Remux** | Does not change | About as long as a file copy |
| Keep the video, but change the audio format | **Video passthrough** | Does not change | The audio encode |
| Change only languages, names, flags or the title of an MKV | **Edit in place** | **Changes** | Seconds |

The **Job type** card on the **Summary** tab shows **Encode**, **Remux** or **Metadata edit**, with
the reason.

## Copy all tracks into a new file

**Remux only** works on a file that is open on its own. It does nothing while you edit a
[group](batch.md).

1. On the **Summary** tab, click **Remux only**. The job type becomes **Remux**.
2. If you want another container, choose it in **Container**.
3. Change languages, names or flags, or remove tracks (see below).
4. Click **Add to queue**, then start the [queue](queue.md).

Click **Remux only** before you make other changes, because it resets your choices. One **Undo**
reverses it.

- Every audio and subtitle track of the source comes back, in source order, as a copy.
- The video is copied, and the range is **Whole source**.
- The chapters are those of the source.
- The **Tags** fields are empty, and **Passthru common metadata** is on.
- Subtitle files that you added are removed.
- The container is that of the preset again, and the output name and folder are the automatic ones.

To change a track, open its **Metadata** on the **Audio** or **Subtitles** tab and change
**Language**, **Name** or the flag switches. The video track has the same fields on the **Video**
tab, under **Track metadata**. To remove a track, click its remove button. See [Audio and
subtitles](audio-and-subtitles.md).

A new file does not get the cover picture, and it gets fonts only in some cases. See [Covers, fonts
and other attachments](chapters-and-tags.md#covers-fonts-and-other-attachments).

If the job type shows **Encode**, or an error shows, the container cannot hold one of the tracks.
Choose MKV in **Container**.

## Copy the video, encode only the audio

1. On the **Video** tab, turn **Video passthrough** on. The video settings, dimensions and filters
   no longer apply.
2. On the **Audio** tab, set the track's **Action** to **Encode** and choose the **Encoder**.
3. If the **Issues** card on the **Summary** tab says that subtitles cannot be burned in, click
   **Copy the track**.
4. Click **Add to queue**, then start the [queue](queue.md).

The job type shows **Encode**, because one track is encoded. The video is still copied.

## Edit in place

**Edit in place** writes the changes into the source file itself. The output name and folder are not
used.

**The original file changes. Reframe asks no question, and you cannot undo it.** Before you start,
keep a copy of the file, or write down the old values.

You can change:

- the language, name and flags of the video, audio and subtitle tracks,
- the title of the file, in **Title** on the **Tags** tab. An empty field leaves the title as it is.

All these conditions must be true:

- The source is an MKV file, and the **Container** is MKV.
- The video is copied, and the file has one video track.
- All audio and subtitle tracks stay, in the same order, as copies. You add no file.
- The range is **Whole source**.
- The chapters do not change.
- **Passthru common metadata** is on, and you set no tag other than **Title**.
- In the web app, Reframe can write to the folder of the file.

To edit a file in place:

1. Open the MKV file on its own.
2. On the **Summary** tab, turn **Edit in place** on. An error can say that this is not possible
   yet.
3. Click **Remux only**. The job type becomes **Metadata edit**, and a warning names the file that
   changes.
4. Change languages, names or flags on the **Audio**, **Subtitles** or **Video** tab, and **Title**
   on the **Tags** tab.
5. Check that the job type still shows **Metadata edit** and that the warning names the correct
   file.
6. Click **Add to queue**, then start the queue.

If another job reads or writes the same file, this job waits for it. Once Reframe starts to write, a
cancel, or closing Reframe, does not stop the write. The job ends as cancelled or interrupted, and
its message says that the edit was written. If Reframe stops during the write, the file has all the
old values or all the new ones. A power failure is different: check that the file still opens.

In the web app, **Edit in place** does not work in a folder that the server can only read, such as
the media folder of the standard Docker set-up. Make a new file instead.

## Why Edit in place is not possible

The **Job type** card lists the reasons under **Why Edit in place is not possible**.

| Reason | What to do |
|---|---|
| The source is not an MKV file | Make a new file with **Remux only** |
| The output container is not MKV | Choose MKV in **Container** |
| The video is encoded | Click **Remux only**, or turn **Video passthrough** on |
| Only the first video track is kept | Make a new file |
| A range is set | Choose **Whole source** |
| Audio or subtitle tracks changed, added, encoded, converted or burned in | Click **Remux only** again |
| Chapters are removed, renamed or generated | Click **Remux only**, or undo the chapter change |
| The source tags are not kept | Turn **Passthru common metadata** on |
| Tags other than the title are set | Clear those fields, or make a new file |
| The folder can only be read | Make a new file in an output folder |

If you turn **Edit in place** on and it is not possible, an error says so. To make a new file
instead, click the button that starts with **Write a new file**. It also shows when the file itself
is read-only.

## Messages in the queue

| Message starts with or says | What to do |
|---|---|
| "Reframe cannot edit the Matroska header" | Nothing was written. Turn **Edit in place** off and make a new file |
| "Writing the Matroska header … failed" | Read the end of the message: it says what the file holds now |
| "The disk has … free; writing the header safely needs …" | Free some disk space, then add the job again |
| "The header of the file may be damaged" | The message names a saved copy of the old header in the job log folder. Keep it |
| "The edited source does not have the values of the job" | Open the file and check its tracks |
| "The file changed while its header was read" | Check that no other program writes the file, then try again |

The header is the part of an MKV that lists the tracks and the title. For the job log, see
[Queue](queue.md).
