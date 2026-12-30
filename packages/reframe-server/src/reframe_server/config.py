"""Server configuration: environment variables with the ``REFRAME_`` prefix, then the command
line. A config that would expose an unauthenticated API beyond this machine, or the server's own
files as the frontend, is refused."""

from __future__ import annotations

import ipaddress
import re
import secrets
from pathlib import Path
from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from reframe import paths
from reframe.models.settings import WhenDone
from reframe.models.text import shown

__all__ = ["AuthMode", "ServerConfig", "ServerMode", "is_loopback", "url_origin"]

ServerMode = Literal["web", "desktop"]
AuthMode = Literal["none", "token", "password"]

_LOOPBACK_NAMES = frozenset({"localhost", "localhost."})

PUSH_HOSTS = ("https://fcm.googleapis.com", "https://ntfy.sh")
"""The push services that every server may send to."""
_DEFAULT_PORTS = {"https": 443, "http": 80}
_URL_TEXT = re.compile(r"[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+")
_HOST_NAME = re.compile(r"[a-z0-9_]([a-z0-9_.-]*[a-z0-9_])?")


def is_loopback(host: str) -> bool:
    """``host`` (a name or an address, IPv6 with or without brackets) is this machine only."""
    name = host.strip().lower()
    if name in _LOOPBACK_NAMES:
        return True
    try:
        return ipaddress.ip_address(name.strip("[]")).is_loopback
    except ValueError:
        return False


def url_origin(url: str) -> str | None:
    """``scheme://host[:port]`` of an ``https`` or ``http`` URL: in lower case, without a trailing
    dot and without the scheme's own port, so that the URLs of one server compare equal. ``None``
    for any other text, and for a URL with a user name or a fragment."""
    # urlsplit drops line breaks and tabs, and leaves a backslash in the host.
    if _URL_TEXT.fullmatch(url) is None or "#" in url:
        return None
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return None
    if parts.scheme not in _DEFAULT_PORTS or "@" in parts.netloc or not parts.hostname:
        return None
    host = parts.hostname.removesuffix(".")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        if _HOST_NAME.fullmatch(host) is None:
            return None
    else:
        host = f"[{address}]" if address.version == 6 else str(address)
    if port is None or port == _DEFAULT_PORTS[parts.scheme]:
        return f"{parts.scheme}://{host}"
    return f"{parts.scheme}://{host}:{port}"


def _push_origin(entry: str) -> str | None:
    """The origin that an entry of ``push_hosts`` names; ``None`` when it names more or less."""
    url = entry if "://" in entry else f"https://{entry}"
    return url_origin(url) if not set(url.partition("://")[2]) & set("/?") else None


class ServerConfig(BaseSettings):
    """How one server process runs."""

    model_config = SettingsConfigDict(
        env_prefix="REFRAME_", extra="ignore", use_attribute_docstrings=True
    )

    host: str = "127.0.0.1"
    port: int = Field(default=0, ge=0, le=65535)
    """0: a free port chosen by the OS (desktop mode prints it in the ready line)."""
    mode: ServerMode = "web"
    auth: AuthMode | None = None
    """``None``: ``token`` in desktop mode; in web mode ``none`` on a loopback host, else an
    error (set it)."""
    token: SecretStr | None = None
    """The bearer token of this run (``REFRAME_TOKEN``); a random one when not set."""
    media_roots: list[Path] = Field(default_factory=list)
    """Web mode: folders the client may read from. Empty: none."""
    output_roots: list[Path] = Field(default_factory=list)
    """Web mode: folders the client may write to. Empty: none."""
    static_dir: Path | None = None
    """Web mode: the frontend build, served without a login. It must hold ``index.html`` and
    none of the server's folders, media roots or output roots. ``None``: no frontend."""
    cors_origins: list[str] = Field(default_factory=list)
    config_dir: Path | None = None
    """``None``: the core's default (``REFRAME_CONFIG_DIR`` or the platform folder)."""
    data_dir: Path | None = None
    """``None``: the core's default (``REFRAME_DATA_DIR`` or the platform folder)."""
    endpoint_file: Path | None = None
    """Where ``server.json`` is written (blanks around it are cut). ``None`` or blank:
    ``<data dir>/server.json``."""
    idle_exit: float | None = Field(default=None, gt=0)
    """Exit after this many idle seconds. ``None``: never."""
    owner_only: bool = False
    """Exit with code 75 when another process owns the queue."""
    allowed_hosts: list[str] | None = None
    """``Host`` names accepted besides the loopback names. ``None``: the defaults."""
    push_hosts: list[str] = Field(default_factory=list)
    """Push services besides :data:`PUSH_HOSTS` that a registered phone may name: ``host``,
    ``host:port``, ``https://host[:port]`` or ``http://host[:port]``. Without a port only the
    scheme's own port; without a scheme ``https``."""
    parent_pid: int | None = Field(default=None, gt=0)
    """Stop when this process ends (the desktop shell's pid). ``None``: no watch."""
    ffmpeg_build: str | None = None
    """An offered FFmpeg build (``default``) that the server downloads at start when tool
    discovery finds no usable FFmpeg and no path override. ``None``: no download without the
    UI."""
    container: bool = False
    """The server runs in a container (``REFRAME_CONTAINER=1``, set by the Docker image): it
    cannot put its computer to sleep or shut it down."""

    @field_validator("endpoint_file", mode="before")
    @classmethod
    def _blank_is_unset(cls, value: object) -> object:
        # The client reads REFRAME_ENDPOINT_FILE by the same rule, or it would wait for a file
        # that this server writes elsewhere.
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("push_hosts")
    @classmethod
    def _names_push_hosts(cls, value: list[str]) -> list[str]:
        for entry in value:
            if _push_origin(entry) is None:
                # What stands before "@" may be a password.
                named = shown(entry.rpartition("@")[2], limit=100)
                raise ValueError(
                    f"REFRAME_PUSH_HOSTS: {named} is not host, host:port, https://host[:port] or "
                    "http://host[:port] (no path, no wildcard, no user name)"
                )
        return value

    @model_validator(mode="after")
    def _resolve(self) -> Self:
        if self.mode == "desktop":
            if self.auth not in (None, "token"):
                raise ValueError("desktop mode always uses token auth")
            self.auth = "token"
        elif self.auth is None:
            if not is_loopback(self.host):
                raise ValueError(f"auth must be set when the server binds {self.host}")
            self.auth = "none"
        if self.auth == "none" and not is_loopback(self.host):
            raise ValueError("auth none is allowed only on a loopback host")
        if self.token is None or not self.token.get_secret_value():
            self.token = SecretStr(secrets.token_urlsafe(32))
        return self

    @model_validator(mode="after")
    def _check_static_dir(self) -> Self:
        if self.mode != "web" or self.static_dir is None:
            return self
        if not (self.static_dir / "index.html").is_file():
            raise ValueError(f"static_dir {self.static_dir} has no index.html")
        served = self.static_dir.resolve()
        kept = [
            ("config folder", self.config_dir or paths.config_dir()),
            ("data folder", self.data_dir or paths.data_dir()),
            ("cache folder", paths.cache_dir()),
            *(("media root", root) for root in self.media_roots),
            *(("output root", root) for root in self.output_roots),
        ]
        if self.endpoint_file is not None:
            kept.append(("endpoint file", self.endpoint_file))
        for name, path in kept:
            if path.resolve().is_relative_to(served):
                raise ValueError(
                    f"static_dir {self.static_dir} holds the {name} {path}: "
                    "every file in it would be served without a login"
                )
        return self

    @property
    def auth_mode(self) -> AuthMode:
        """The resolved auth mode (never ``None`` after validation)."""
        assert self.auth is not None
        return self.auth

    @property
    def push_origins(self) -> frozenset[str]:
        """The :func:`url_origin` of every push service that this server may send to."""
        entries = (_push_origin(entry) for entry in (*PUSH_HOSTS, *self.push_hosts))
        return frozenset(origin for origin in entries if origin is not None)

    @property
    def unavailable_when_done(self) -> dict[WhenDone, str]:
        """The when-done actions this server cannot carry out, each with the reason."""
        unavailable: dict[WhenDone, str] = {}
        if self.mode != "desktop":
            unavailable["quit"] = (
                "Quit Reframe is for the desktop app: a server for browsers keeps running."
            )
        if self.container:
            reason = (
                "The server runs in a container, which cannot put its computer to sleep or "
                "shut it down."
            )
            unavailable["sleep"] = unavailable["shutdown"] = reason
        return unavailable

    @property
    def secret_token(self) -> str:
        assert self.token is not None
        return self.token.get_secret_value()
