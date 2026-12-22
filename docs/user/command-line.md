# Command line

The `reframe` command does the work of the app in a terminal. This page tells you how to get it,
and how to look at files, encode them and control the queue with it.

To see all options and exit codes of a command, add `--help`, for example `reframe encode --help`.

## Get the command

| How you installed Reframe | The `reframe` command |
|---------------------------|-----------------------|
| `.deb` or `.rpm` package | Installed with the app |
| Windows `setup.exe` installer | The installer asks "Add the reframe command-line tool to your PATH?". Click **Yes**. |
| Windows `.msi` installer or AppImage | Not added to your PATH (the folders where the system finds commands) |
| Docker | In the container |
| From the source code | You install it, see below |

In Docker, run the command inside the container. Use the paths that the container sees.

```sh
docker compose exec reframe reframe probe /media/film.mkv
```

From the source code, you need the `uv` tool. The Reframe packages are not on PyPI (the public
Python package site). Run this command in the folder of the source code:

```sh
uv tool install './packages/reframe[cli]' --with ./packages/reframe-server \
    --with-executables-from reframe-server
```

The command needs FFmpeg, the program that reads and encodes your videos. See
[FFmpeg and encoders](#ffmpeg-and-encoders).

## See what is in a file

```sh
reframe probe film.mkv
```

The command lists every track with its codec (the format of the track), channels, bit rate,
language, title and flags. Add `--json` to get the result as JSON for a script.

## Encode one file

1. Look for the name of the preset (saved settings with a name) that you want.

   ```sh
   reframe presets list
   ```

2. Encode the file with it.

   ```sh
   reframe encode film.mkv -p "NAME"
   ```

The command shows the progress and the time that is left.

| Option | What it does |
|--------|--------------|
| `-p`, `--preset` | The name or id of the preset. Capital letters do not matter. Without it, Reframe uses your default preset. |
| `-o`, `--output` | The output file, or an existing folder. Use it with one file only. If the file name has no extension, Reframe adds it. |
| `-r`, `--recursive` | Also encode the files in the folders inside a folder |
| `--detach` | Add the jobs to the queue and end the command. See [With the app](#with-the-app). |
| `--in-process` | Run the jobs in this command. See [With the app](#with-the-app). |

You can name several files and folders. Each file becomes one job (one file with its settings).
Reframe lists a file whose job has errors and does not queue it. It encodes the others.
Without `-o`, Reframe names each output from your
[name template](output-and-naming.md#name-templates).

`reframe encode` does not look for black bars, so the output keeps them. To remove them
automatically, use `reframe batch` with a preset that crops automatically. It accepts single
files too.

## Encode a season

`reframe batch` puts files with the same tracks into groups and applies one preset to each group.

1. Look at the result without an encode.

   ```sh
   reframe batch "Season 1" -p "NAME" --dry-run
   ```

2. Read each group and its table. `✓` is an exact match, `≈` is a close match and `✗` means that a
   required track is missing. A dash means that the file does not have an optional track.
3. Start the encode.

   ```sh
   reframe batch "Season 1" -p "NAME"
   ```

Before the jobs start, the command looks for black bars in each file, if the preset crops
automatically. It queues the files without errors in episode order and lists the others. It never
writes over a file of the batch. It replaces another existing file only when [When the file
exists](output-and-naming.md#when-the-file-exists) is **Overwrite**. It leaves out a file that is
the output of an earlier run.

| Option | What it does |
|--------|--------------|
| `--level` | How alike files must be to form a group. `strict` also compares titles and order. `standard` (the default) compares codec, channels, language, role and order. `loose` compares codec family, language and role, in any order. |
| `--dry-run` | Show the groups and tables, and encode nothing |
| `--json` | With `--dry-run` only: show the result as JSON |
| `-p`, `-r`, `--detach`, `--in-process` | As for `reframe encode` |

See [Encode a season](batch.md) and [Choose tracks automatically](track-defaults.md).

## See the command and the name without an encode

To see the problems of a job and the FFmpeg command that it would run, use `plan`. It encodes
nothing.

```sh
reframe plan film.mkv -p "NAME"
```

`plan` also accepts `-o` and `--json`. It does not look for black bars.

To see the output name of a file, use `name`. The file does not need to exist.

```sh
reframe name "Show S01E02.mkv" -t "{name}< ({year})>< - S{season:02}E{episode:02}>"
```

`-t`, `--template` sets a name template, `-p` takes the template of a preset and `--json` gives
JSON. `name` reads only the path, so values from the video itself, such as `{resolution}`, stay
empty.

## The queue

The command line, the desktop app and the web server share one queue when they use the same data
folder (see [Where Reframe keeps its files](settings.md#where-reframe-keeps-its-files)).

| Command | What it does |
|---------|--------------|
| `reframe queue list` | List the jobs with id, state, progress, source and output. `--json` gives JSON. |
| `reframe queue log ID` | Show the log of a job. `-f` follows it until the job ends. |
| `reframe queue pause ID` | Pause a running job |
| `reframe queue resume ID` | Continue a paused job |
| `reframe queue cancel ID` | Cancel a waiting, running or paused job |
| `reframe queue retry ID` | Run a failed, cancelled or interrupted job again, or start a waiting one |
| `reframe queue remove ID` | Remove a job that is not running or paused, with its log |

`pause`, `resume` and `cancel` take several ids, or `--all` for every job. An `ID` can be the
start of an id, if it names one job only. `queue list` shows the first eight characters.
See [Queue](queue.md) for the job states.

## Presets

| Command | What it does |
|---------|--------------|
| `reframe presets list` | List the presets. `*` marks the default. |
| `reframe presets export -o my.json` | Write your own presets to a file |
| `reframe presets export "NAME" -o my.json` | Write the named presets, built-in ones too |
| `reframe presets import my.json` | Add the presets of a file. Use `-` to read from standard input. |

When an imported preset has the name of an existing one, `--on-conflict` decides what happens:

- `rename` (the default) keeps both. The new one gets a number, for example `Name (2)`.
- `replace` replaces your own preset. Reframe never replaces a built-in preset.
- `skip` does not import it.

See [Presets](presets.md).

## FFmpeg and encoders

| Command | What it does |
|---------|--------------|
| `reframe tools status` | Show which FFmpeg Reframe uses, and why it cannot use one |
| `reframe tools fetch` | Download and install the recommended FFmpeg build |
| `reframe tools fetch --build compat` | Install the build for older NVIDIA drivers |
| `reframe tools fetch --file ARCHIVE` | Install a build that you downloaded before |
| `reframe tools fetch --platform windows-x64` | Get the build for another computer (also `linux-x64`) |
| `reframe encoders` | Show which encoders (programs that compress video) work on this computer |

`presets list`, `tools status` and `encoders` also accept `--json`. `reframe version` shows the
version of Reframe. [Getting FFmpeg](ffmpeg.md) explains the builds.

## With the app

`encode` and `batch` give their jobs to the desktop app or the web server that uses the same data
folder. The jobs go to the end of its queue, and its limit of parallel jobs counts them. If none
runs, Reframe starts a server in the background. It stops after 30 seconds without work. If no
server can take the jobs, the command shows a warning and runs them itself.

`Ctrl+C` cancels the jobs of this command that wait or run, and deletes their partial files. The
same happens when the command ends in another way.

- With `--detach`, the command adds the jobs, starts them, shows their ids and ends. The jobs
  continue. It needs a server, so you cannot use it with `--in-process` or `--dry-run`.
- With `--in-process`, the command runs the jobs itself. The limit of parallel jobs counts them
  apart. Reframe saves them in the queue only if no other program owns the queue. The environment
  variable `REFRAME_IN_PROCESS` does the same.

## Exit codes

A script can read the exit code to see the result. When the command itself cannot run, it shows one
line that starts with `error:`. When jobs fail, `encode` and `batch` list them and show a summary.

| Code | Meaning |
|------|---------|
| `0` | The command did its work |
| `1` | Something failed, for example a job failed, was cancelled or was not queued |
| `2` | The command was typed wrongly, or the preset does not exist |
| `3` | A file or folder is missing or cannot be read, or there are no video files |
| `4` | `probe` or `plan` cannot use FFprobe (the FFmpeg tool that reads files), `encoders` cannot use FFmpeg, or `tools status` finds that one of them does not work. `encode` and `batch` give `1`. |
| `130` | You stopped the command with `Ctrl+C` |

## The options of the server

The web server is a separate command, `reframe-server`. Its options, for example the address,
the port and the folders that it can use, are on
[Run the web app on a server](deployment.md).
