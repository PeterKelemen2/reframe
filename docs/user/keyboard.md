# Keyboard shortcuts

This page lists the keys that you can use in Reframe. The first table has the shortcuts of the whole
app. The other tables have the keys that work in one list or control.

## Shortcuts of the app

| Keys | What it does | Where |
|------|--------------|-------|
| `Ctrl+O` | Open the file chooser, like **Open files…**, and go to the Workspace | Every view |
| `Ctrl+1` | Open the **Summary** tab | Workspace |
| `Ctrl+2` | Open the **Dimensions** tab | Workspace |
| `Ctrl+3` | Open the **Filters** tab | Workspace |
| `Ctrl+4` | Open the **Video** tab | Workspace |
| `Ctrl+5` | Open the **Audio** tab | Workspace |
| `Ctrl+6` | Open the **Subtitles** tab | Workspace |
| `Ctrl+7` | Open the **Chapters** tab | Workspace |
| `Ctrl+8` | Open the **Tags** tab | Workspace |
| `Ctrl+Enter` | Add to the queue, like the main add button. For a group, add the group. | Workspace |
| `Ctrl+Z` | Undo | Workspace, **Check group** and the range window |
| `Ctrl+Y` or `Ctrl+Shift+Z` | Redo | Workspace, **Check group** and the range window |
| `F1` | Open **Help** | Every view |

The keys `1` to `8` work on the number row and on the number pad.

### When a shortcut does not work

- A dialog is open. Only undo and redo work in **Check group** and in the range window. `F1` does
  nothing.
- You type in a text field. There, `Ctrl+Z` and `Ctrl+Y` undo and redo your typing. In a number
  field, they undo and redo your last change in Reframe. `Ctrl+Enter` still adds to the queue.
- Reframe cannot use FFmpeg, the program that reads and encodes your videos. Then only `F1` works.
  See [Getting FFmpeg](ffmpeg.md).
- The preview is in its own window. That window does not have these shortcuts.

In the web app, the browser keeps its own use of a key when Reframe does not use it. For example,
`Ctrl+1` can then change the browser tab. In a browser on a Mac, you can use `Cmd` in place of
`Ctrl`.

## Keys in a list or control

These keys work when the list or control has the focus. Use `Tab` to move the focus.

### Sources

| Keys | What it does |
|------|--------------|
| `Up`, `Down` | Go to the previous or next item |
| `Home`, `End` | Go to the first or last item |
| `Right` | Open a group, or go into it |
| `Left` | Close a group, or go to the group of a file |
| `Enter` or `Space` | Show the file. On a group, open or close it. |
| `Delete` or `Backspace` | Remove the item. Reframe asks you first. `Escape` keeps the files. |
| `Shift+F10` or the menu key | Open the menu of the item |
| Letters | Go to the next name that starts with them |

### File browser of the web app

| Keys | What it does |
|------|--------------|
| `Up`, `Down`, `Home`, `End` | Move in the list. With `Shift`, select more files. |
| `Alt+Up` or `Backspace` | Go to the folder above |
| `Space` | Open a folder, or select or clear a file |
| `Enter` | Open a folder. On a file, use the selected files, or this file if you selected none. |
| `Ctrl+A` | Select all files, when you can select more than one |
| Letters | Go to a name |

With the mouse, `Shift` and a click selects a range. `Ctrl` and a click adds or removes one file.

### Presets list

| Keys | What it does |
|------|--------------|
| `Up`, `Down`, `Home`, `End` | Move in the list |
| `Right` | Open a category, or go into it |
| `Left` | Close a category, or go to the category of a preset |
| `Enter` | Use the preset for the open file. On a category, open or close it. |
| `Space` | Show the details of the preset |
| `Delete` | Delete a preset of your own. You cannot delete a built-in preset. |
| Letters | Go to a name |

### Preview

| Keys | What it does |
|------|--------------|
| `Left`, `Right` | Show the previous or next sample frame (a still picture from the video) |
| `Space` and drag | Move a picture that is larger than its box |
| `Enter` | In the time field, go to the time that you typed |
| `Left`, `Right`, `Home`, `End` on **Split position** | Move the divider between the source and the output |

`Left` and `Right` do not change the frame while you are in a text field, on a slider or on a crop
handle. On a zoomed picture that can move sideways, they move the picture. See
[Preview](preview.md).

### Programme strip

The **Programme** strip is the time line with the tracks of the file.

| Keys | What it does |
|------|--------------|
| `Left`, `Right` on a frame dot | Show the previous or next sample frame |
| `Home`, `End` on a frame dot | Show the first or last sample frame |
| `Up`, `Down` on a track row | Go to the previous or next track row |
| `Home`, `End` on a track row | Go to the first or last track row |
| `Enter` or `Space` on a track row | Open that track |

In the separate preview window, the track rows do nothing.

### Crop handles

The crop handles are on the picture when you set the crop to **Manual** on the **Dimensions** tab.
See [Crop, size and filters](picture.md). Use `Tab` to go to a handle.

| Keys | What it does |
|------|--------------|
| Arrow keys | Move the edge one step in the direction of the arrow |
| `Shift` and an arrow key | Move the edge eight steps |
| `Page Up`, `Page Down` | Move the edge eight steps. On a side edge, `Page Up` crops more. |
| `Home` | Set the edge to zero |
| `End` | Set the edge to its largest crop |

### Quality slider

| Keys | What it does |
|------|--------------|
| `Left` or `Down` | Make the quality value one step smaller |
| `Right` or `Up` | Make the quality value one step larger |
| `Page Down`, `Page Up` | Change the value by a larger step |
| `Home`, `End` | Set the smallest or largest value |

See [Video](video.md) to learn which direction gives a better picture. The **Speed preset** slider
and the **DRC** slider of an audio track also use the arrow keys, `Home` and `End`.

### Language picker

| Keys | What it does |
|------|--------------|
| `Up`, `Down` or a letter | Open the closed list. A letter also starts a search. |
| `Up`, `Down` | Move one language |
| `Page Up`, `Page Down` | Move ten languages |
| `Enter` | Choose the language |
| `Escape` | Close the list |

### Name template field

These keys work in the list of suggestions. See
[Name templates](output-and-naming.md#name-templates).

| Keys | What it does |
|------|--------------|
| `Up`, `Down` | Choose a suggestion |
| `Enter` or `Tab` | Insert it |
| `Escape` | Close the list |

### Check group

| Keys | What it does |
|------|--------------|
| `Tab` | Move through the cells |
| `Enter` | Open a cell |
| `Escape` | Close the open cell, then the window |

See [Check the group](batch.md#check-the-group).

### Help

| Keys | What it does |
|------|--------------|
| `Up`, `Down` | Move between the search field and the results |
| `Enter` in the search field | Open the first result |
| `Escape` in the search field | Clear the search. Press it again to close **Help**. |

### Menus and dialogs

| Keys | What it does |
|------|--------------|
| `Escape` | Close the open dialog, menu or small window |
| `Tab` or `Shift+Tab` in a menu | Leave the menu and close it |
| `Enter` in a chapter name, a range time or a name in **Check group** | Keep what you typed |
| `Enter` in a path field in **Settings** | Test the path or use it |
