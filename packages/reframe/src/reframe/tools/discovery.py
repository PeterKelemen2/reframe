"""Find the external tools and check that they work.

The order: an environment variable, a Settings path, the installed build that the settings
choose, a build at a bundled location, ``PATH``. A choice of the user (one of the first three)
that is missing, broken or too old is reported, never replaced: discovery never falls back
behind the user's back. A bundled FFmpeg folder without ffprobe leaves ffprobe missing.

On Windows only ``.exe`` programs run: a ``.cmd`` or ``.bat`` file goes through ``cmd.exe``,
which interprets ``& | % ^ < >`` in the arguments.
"""

from __future__ import annotations

import asyncio
import os
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path

from pydantic import BaseModel

from reframe import paths
from reframe.models.issues import Fix, RemoveOp, ReplaceOp
from reframe.models.tools import ToolInfo, ToolName, ToolOrigin, ToolSet, ToolStatus
from reframe.platform.longpath import missing_text
from reframe.tools import versions
from reframe.tools.builds import (
    InstalledBuild,
    build_containing,
    find_build,
    library_env,
    list_builds,
)
from reframe.tools.runner import run

__all__ = [
    "ALLOW_SCRIPT_TOOLS_ENV",
    "ENV_VARS",
    "LIBVA_DRIVER_DIRS",
    "TOOL_NAMES",
    "VERSION_TIMEOUT",
    "ToolLocation",
    "ToolPathSettings",
    "check_tool",
    "discover_tools",
    "locate_tools",
]

#: Test-only opt-in: accept ``.cmd`` / ``.bat`` tools on Windows. Nothing else should set it.
ALLOW_SCRIPT_TOOLS_ENV = "REFRAME_ALLOW_SCRIPT_TOOLS"

TOOL_NAMES: tuple[ToolName, ...] = ("ffmpeg", "ffprobe")
ENV_VARS: Mapping[ToolName, str] = {"ffmpeg": "REFRAME_FFMPEG", "ffprobe": "REFRAME_FFPROBE"}
#: Distro folders with libva drivers, in search order: Debian/Ubuntu, Fedora (RPM Fusion's
#: drivers first, as Fedora's libva has them), Arch. The bundled FFmpeg on Linux gets those that
#: exist as ``LIBVA_DRIVERS_PATH``.
LIBVA_DRIVER_DIRS = (
    Path("/usr/lib/x86_64-linux-gnu/dri"),
    Path("/usr/lib64/dri-nonfree"),
    Path("/usr/lib64/dri-freeworld"),
    Path("/usr/lib64/dri"),
    Path("/usr/lib/dri"),
)
#: Seconds for a ``-version`` call. Generous: the first start of a binary on a network share
#: or under a virus scanner can be slow.
VERSION_TIMEOUT = 20.0

_DISPLAY: Mapping[ToolName, str] = {"ffmpeg": "FFmpeg", "ffprobe": "ffprobe"}

#: Tool paths by tool name, and the id of the chosen build as ``build``. A model with the same
#: fields (``AppSettings.tools``) is accepted too.
ToolPathSettings = Mapping[str, str | os.PathLike[str] | None]


@dataclass(frozen=True)
class ToolLocation:
    """Where a tool is, before it is run (the result of :func:`locate_tools`)."""

    name: ToolName
    path: Path | None
    origin: ToolOrigin | None
    problem: str | None = None
    """Set when the tool cannot be used without running it (missing file)."""
    env_var: str | None = None
    next_to_ffmpeg: bool = False
    env: dict[str, str] = field(default_factory=dict)
    fixes: list[Fix] = field(default_factory=list)
    problem_status: ToolStatus = ToolStatus.MISSING
    """The status that ``problem`` gives (``broken`` for a script tool on Windows)."""
    bundled: bool = False
    """A bundled build of the tool's family exists."""
    build_id: str | None = None
    """The installed build that has ``path`` in its folder."""


@dataclass(frozen=True)
class _Context:
    environ: Mapping[str, str]
    settings: Mapping[str, str | os.PathLike[str] | None]
    roots: Sequence[Path]
    search_path: str | None
    platform: str
    data_dir: Path | None
    chosen: str | None
    """``AppSettings.tools.build``."""
    build: InstalledBuild | None
    """The installed build that ``chosen`` names."""

    @property
    def windows(self) -> bool:
        return self.platform == "win32"

    @property
    def allow_scripts(self) -> bool:
        value = self.environ.get(ALLOW_SCRIPT_TOOLS_ENV, "").strip().lower()
        return value not in ("", "0", "false", "no")

    def runnable(self, path: Path) -> bool:
        """On Windows only ``.exe`` (unless script tools are allowed); elsewhere anything."""
        return not self.windows or self.allow_scripts or path.suffix.lower() == ".exe"

    def exe_names(self, tool: str) -> list[str]:
        if not self.windows:
            return [tool]
        if not self.allow_scripts:
            return [tool + ".exe"]
        exts = [
            e.strip().lower()
            for e in self.environ.get("PATHEXT", ".COM;.EXE;.BAT;.CMD").split(";")
            if e.strip()
        ]
        ordered = [".exe", *(e for e in exts if e != ".exe")]
        return [tool + ext for ext in ordered]


def _find_in_dirs(ctx: _Context, tool: str, dirs: Sequence[Path]) -> Path | None:
    for directory in dirs:
        for name in ctx.exe_names(tool):
            candidate = directory / name
            if candidate.is_file():
                return candidate
    return None


def _use_bundled_fix(tool: ToolName, bundled_exists: bool) -> Fix:
    label = f"Use bundled {_DISPLAY[tool]}" if bundled_exists else "Remove the path override"
    return Fix(label=label, patch=[RemoveOp(path=f"/tools/{tool}")], target="settings")


def _bundled_dir(ctx: _Context, tool: ToolName) -> tuple[Path | None, Path | None]:
    """``(binary, family_dir)``: the bundled binary (or None), and the bundled FFmpeg folder if
    one exists (the first root with ffmpeg or ffprobe in it)."""
    subdir = paths.BUNDLED_SUBDIRS[tool]
    for root in ctx.roots:
        family_dir = root / subdir
        search = [family_dir / "bin", family_dir]
        if any(_find_in_dirs(ctx, m, search) for m in TOOL_NAMES):
            return _find_in_dirs(ctx, tool, search), family_dir
    return None, None


def _libva_env(ctx: _Context) -> dict[str, str]:
    if not ctx.platform.startswith("linux") or ctx.environ.get("LIBVA_DRIVERS_PATH"):
        return {}
    found = [str(directory) for directory in LIBVA_DRIVER_DIRS if directory.is_dir()]
    return {"LIBVA_DRIVERS_PATH": ":".join(found)} if found else {}


def _override(
    ctx: _Context, tool: ToolName, value: str, origin: ToolOrigin, bundled_exists: bool
) -> ToolLocation:
    env_var = ENV_VARS[tool]
    given = Path(value).expanduser()
    path: Path | None = given
    if given.is_dir():
        path = _find_in_dirs(ctx, tool, [given / "bin", given])
    if origin is ToolOrigin.ENV:
        where = f"{env_var}={value}"
        fixes: list[Fix] = []
        cannot_fix = (
            f" The environment sets this path, so it cannot be changed in Reframe: "
            f"change or unset {env_var} and restart."
        )
    else:
        where = f"The {_DISPLAY[tool]} path in Settings ({value})"
        fixes = [_use_bundled_fix(tool, bundled_exists)]
        cannot_fix = ""
    if path is None:
        problem = f"{where}: the folder has no {tool} executable.{cannot_fix}"
        return ToolLocation(tool, given, origin, problem, env_var, fixes=fixes)
    if not path.is_file():
        problem = f"{where}: {missing_text(path, 'the file does not exist.')}{cannot_fix}"
        return ToolLocation(tool, path, origin, problem, env_var, fixes=fixes)
    if not ctx.runnable(path):
        problem = (
            f"{where}: not an .exe file. On Windows Reframe runs only .exe programs: a .cmd "
            f"or .bat file goes through cmd.exe, which interprets & | % ^ < > in file "
            f"names.{cannot_fix}"
        )
        return ToolLocation(
            tool, path, origin, problem, env_var, problem_status=ToolStatus.BROKEN, fixes=fixes
        )
    return ToolLocation(tool, path, origin, None, env_var, fixes=fixes)


def _sibling_ffprobe(ctx: _Context, ffmpeg: Path) -> Path | None:
    directory = ffmpeg.parent
    names: list[str] = []
    if "ffmpeg" in ffmpeg.name:
        names.append(ffmpeg.name.replace("ffmpeg", "ffprobe", 1))
    names += ctx.exe_names("ffprobe")
    for name in names:
        candidate = directory / name
        if candidate != ffmpeg and candidate.is_file() and ctx.runnable(candidate):
            return candidate
    return None


def _search_path(ctx: _Context, tool: str) -> Path | None:
    """Search the absolute folders of ``PATH``. Never the current folder: ``shutil.which``
    checks it first on Windows."""
    separator = ";" if ctx.windows else ":"
    for entry in (ctx.search_path or "").split(separator):
        folder = entry.strip().strip('"')
        if not folder or not os.path.isabs(folder):
            continue
        for name in ctx.exe_names(tool):
            candidate = Path(folder) / name
            if candidate.is_file() and (ctx.windows or os.access(candidate, os.X_OK)):
                return candidate
    return None


def _locate(
    ctx: _Context, tool: ToolName, located: Mapping[ToolName, ToolLocation]
) -> ToolLocation:
    bundled, family_dir = _bundled_dir(ctx, tool)
    has_bundled = family_dir is not None if ctx.chosen is None else ctx.build is not None
    loc = _locate_in(ctx, tool, located, bundled, family_dir, has_bundled)
    owner = None
    if ctx.data_dir is not None and loc.path is not None:
        owner = build_containing(ctx.data_dir, loc.path)
    folder = family_dir if owner is None and loc.origin is ToolOrigin.BUNDLED else None
    if owner is not None:
        folder = owner.path
    env = loc.env
    if folder is not None and loc.path is not None:
        env = env | library_env(folder, loc.path, environ=ctx.environ, platform=ctx.platform)
    return replace(loc, bundled=has_bundled, build_id=None if owner is None else owner.id, env=env)


def _use_build_fixes(ctx: _Context) -> list[Fix]:
    """*Use* for each installed build that is not damaged, but the chosen one."""
    if ctx.data_dir is None:
        return []
    return [
        Fix(
            label=f"Use FFmpeg {build.version}",
            patch=[ReplaceOp(path="/tools/build", value=build.id)],
            target="settings",
        )
        for build in list_builds(ctx.data_dir)
        if build.id != ctx.chosen and build.problem() is None
    ]


def _chosen_build(ctx: _Context, tool: ToolName) -> ToolLocation:
    """``tool`` of the build that the settings choose."""
    env_var, build = ENV_VARS[tool], ctx.build
    fixes = _use_build_fixes(ctx)
    other = " Use another installed build, or install" if fixes else " Install"
    if build is None:
        problem = (
            f"The FFmpeg build {ctx.chosen}, which the settings choose, is not installed.{other} "
            "one in Settings > Tools or with `reframe tools fetch`."
        )
        return ToolLocation(tool, None, ToolOrigin.BUNDLED, problem, env_var, fixes=fixes)
    path = _find_in_dirs(ctx, tool, build.tool_dirs())
    if path is None:
        command = f"fetch --build {build.name}" if build.name else "install"
        problem = (
            f"The FFmpeg build {build.id} in {build.path} has no {tool}: it is damaged.{other} "
            f"it again in Settings > Tools or with `reframe tools {command}`."
        )
        return ToolLocation(
            tool,
            None,
            ToolOrigin.BUNDLED,
            problem,
            env_var,
            fixes=fixes,
            problem_status=ToolStatus.BROKEN,
        )
    return ToolLocation(
        tool, path, ToolOrigin.BUNDLED, None, env_var, env=_libva_env(ctx), fixes=fixes
    )


def _locate_in(
    ctx: _Context,
    tool: ToolName,
    located: Mapping[ToolName, ToolLocation],
    bundled: Path | None,
    family_dir: Path | None,
    bundled_exists: bool,
) -> ToolLocation:
    env_var = ENV_VARS[tool]

    env_value = ctx.environ.get(env_var, "").strip()
    if env_value:
        return _override(ctx, tool, env_value, ToolOrigin.ENV, bundled_exists)
    setting = ctx.settings.get(tool)
    if setting is not None and str(setting).strip():
        return _override(ctx, tool, os.fspath(setting).strip(), ToolOrigin.SETTINGS, bundled_exists)

    if tool == "ffprobe":
        ffmpeg = located.get("ffmpeg")
        if (
            ffmpeg is not None
            and ffmpeg.origin in (ToolOrigin.ENV, ToolOrigin.SETTINGS)
            and ffmpeg.problem is None
            and ffmpeg.path is not None
        ):
            sibling = _sibling_ffprobe(ctx, ffmpeg.path)
            if sibling is not None:
                return ToolLocation(
                    tool,
                    sibling,
                    ffmpeg.origin,
                    None,
                    env_var,
                    next_to_ffmpeg=True,
                    fixes=list(ffmpeg.fixes),
                )

    if ctx.chosen is not None:
        return _chosen_build(ctx, tool)

    if family_dir is not None:
        env = _libva_env(ctx)
        if bundled is None:
            problem = (
                f"The bundled FFmpeg in {family_dir} has no {tool}: the "
                f"installation is damaged. Reinstall Reframe (or run `reframe tools fetch`)."
            )
            fixes = _use_build_fixes(ctx)
            return ToolLocation(tool, None, ToolOrigin.BUNDLED, problem, env_var, fixes=fixes)
        return ToolLocation(tool, bundled, ToolOrigin.BUNDLED, None, env_var, env=env)

    found = _search_path(ctx, tool)
    if found is not None:
        return ToolLocation(tool, found, ToolOrigin.PATH, None, env_var)
    fixes = _use_build_fixes(ctx)
    if fixes:
        problem = (
            f"{tool} was not found: an FFmpeg build is installed, but none is chosen, and there "
            "is nothing on PATH. Choose a build in Settings > Tools or with `reframe tools use`."
        )
    else:
        problem = (
            f"{tool} was not found: no bundled build, nothing on PATH. Install a build in "
            f"Settings > Tools or with `reframe tools fetch`, or set its path in {env_var}."
        )
    return ToolLocation(tool, None, None, problem, env_var, fixes=fixes)


def locate_tools(
    settings: ToolPathSettings | BaseModel | None = None,
    *,
    environ: Mapping[str, str] | None = None,
    bundled_roots: Sequence[Path] | None = None,
    data_dir: Path | None = None,
    search_path: str | None = None,
    platform: str | None = None,
) -> dict[ToolName, ToolLocation]:
    """Find every tool without running it (file checks only). ``data_dir``: the data folder with
    the installed builds; ``None``: this user's, or no folder when ``bundled_roots`` is given."""
    env = dict(os.environ if environ is None else environ)
    if data_dir is None and bundled_roots is None:
        data_dir = paths.data_dir(env)
    choices = _settings_mapping(settings)
    chosen = str(choices.get("build") or "").strip() or None
    ctx = _Context(
        environ=env,
        settings=choices,
        data_dir=data_dir,
        chosen=chosen,
        build=find_build(data_dir, chosen) if chosen and data_dir is not None else None,
        roots=list(
            paths.bundled_tool_roots(environ=env, platform=platform)
            if bundled_roots is None
            else bundled_roots
        ),
        search_path=env.get("PATH", "") if search_path is None else search_path,
        platform=sys.platform if platform is None else platform,
    )
    located: dict[ToolName, ToolLocation] = {}
    for tool in TOOL_NAMES:
        located[tool] = _locate(ctx, tool, located)
    return located


def _settings_mapping(settings: ToolPathSettings | BaseModel | None) -> ToolPathSettings:
    if settings is None:
        return {}
    if isinstance(settings, BaseModel):
        dumped: dict[str, str | None] = settings.model_dump(mode="json")
        return dumped
    return settings


def _last_line(text: str) -> str:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return lines[-1] if lines else ""


def _info(loc: ToolLocation, status: ToolStatus, reason: str | None, **kw: object) -> ToolInfo:
    fixes = loc.fixes if status is not ToolStatus.FOUND else []
    return ToolInfo.model_validate(
        {
            "name": loc.name,
            "status": status,
            "path": loc.path,
            "origin": loc.origin,
            "reason": reason,
            "env": loc.env,
            "env_var": loc.env_var,
            "next_to_ffmpeg": loc.next_to_ffmpeg,
            "bundled": loc.bundled,
            "build_id": loc.build_id,
            "fixes": fixes,
            **kw,
        }
    )


def _with_origin_note(loc: ToolLocation, reason: str) -> str:
    if loc.origin is ToolOrigin.ENV:
        return (
            f"{reason} The path comes from {loc.env_var}, so it cannot be changed in Reframe: "
            f"change or unset {loc.env_var} and restart."
        )
    if loc.origin is ToolOrigin.BUNDLED and loc.build_id is not None:
        other = ", or use another installed build" if loc.fixes else ""
        return f"{reason} Install the build again{other}."
    if loc.origin is ToolOrigin.SETTINGS and loc.next_to_ffmpeg:
        return f"{reason} (found next to the ffmpeg set in Settings)"
    return reason


async def check_tool(
    loc: ToolLocation,
    *,
    timeout: float = VERSION_TIMEOUT,  # noqa: ASYNC109 - passed to run()
) -> ToolInfo:
    """Run the tool's version command and turn the result into a :class:`ToolInfo`."""
    if loc.problem is not None or loc.path is None:
        return _info(loc, loc.problem_status, loc.problem or f"{loc.name} was not found.")
    result = await run([str(loc.path), "-version"], timeout=timeout, extra_env=loc.env)
    label = f"{loc.path}"
    if result.error is not None:
        return _info(
            loc, ToolStatus.BROKEN, _with_origin_note(loc, f"{label} cannot run: {result.error}.")
        )
    if result.timed_out:
        reason = f"{label} did not answer the version check within {timeout:g} s."
        return _info(loc, ToolStatus.BROKEN, _with_origin_note(loc, reason))
    if result.returncode != 0:
        detail = _last_line(result.stderr_text) or _last_line(result.stdout_text)
        reason = f"{label}: the version check exited with code {result.returncode}"
        reason += f": {detail}." if detail else "."
        return _info(loc, ToolStatus.BROKEN, _with_origin_note(loc, reason))
    return _ffmpeg_info(loc, result.stdout_text)


def _ffmpeg_info(loc: ToolLocation, out: str) -> ToolInfo:
    parsed = versions.parse_ffmpeg_version(out)
    if parsed is None or parsed.tool != loc.name:
        first = out.strip().splitlines()[0] if out.strip() else ""
        reason = f"{loc.path} does not look like {loc.name} (version output: {first[:120]!r})."
        return _info(loc, ToolStatus.BROKEN, _with_origin_note(loc, reason))
    series = parsed.series
    details: dict[str, object] = {
        "version": parsed.version,
        "release": parsed.release_text,
        "release_series": None if series is None else f"{series[0]}.{series[1]}",
        "build_flags": parsed.build_flags,
        "library_versions": {name: ".".join(map(str, v)) for name, v in parsed.libraries.items()},
    }
    if series is None:
        note = f"The version of {loc.name} ({parsed.version}) could not be checked."
        return _info(loc, ToolStatus.FOUND, note, **details)
    if series < versions.MIN_FFMPEG:
        minimum = ".".join(map(str, versions.MIN_FFMPEG))
        shown = parsed.release_text or f"{parsed.version} (series {series[0]}.{series[1]})"
        reason = (
            f"{_DISPLAY[loc.name]} {shown} at {loc.path} is too old: "
            f"Reframe needs {minimum} or newer."
        )
        return _info(loc, ToolStatus.TOO_OLD, _with_origin_note(loc, reason), **details)
    return _info(loc, ToolStatus.FOUND, None, **details)


async def discover_tools(
    settings: ToolPathSettings | BaseModel | None = None,
    *,
    environ: Mapping[str, str] | None = None,
    bundled_roots: Sequence[Path] | None = None,
    data_dir: Path | None = None,
    search_path: str | None = None,
    platform: str | None = None,
    timeout: float = VERSION_TIMEOUT,  # noqa: ASYNC109 - passed to run()
) -> ToolSet:
    """Locate every tool and check its version (in parallel). Never raises for tool problems."""
    # locate_tools() runs in a thread: a network share can be slow to stat.
    located = await asyncio.to_thread(
        locate_tools,
        settings,
        environ=environ,
        bundled_roots=bundled_roots,
        data_dir=data_dir,
        search_path=search_path,
        platform=platform,
    )
    # A TaskGroup, not gather(): a cancelled gather() returns at its first child's end, so the
    # other children's process kills can be dropped (orphaned ffmpeg). A TaskGroup waits for all.
    async with asyncio.TaskGroup() as group:
        checks = [group.create_task(check_tool(located[t], timeout=timeout)) for t in TOOL_NAMES]
    return ToolSet(**{check.result().name: check.result() for check in checks})
