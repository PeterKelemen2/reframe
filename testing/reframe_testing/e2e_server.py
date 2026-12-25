"""``reframe-server`` for the end-to-end tests. It reads the FFmpeg releases from
``--releases-url`` instead of GitHub and resolves no name but loopback's, so no test can ask the
network for anything. The product has no option for either: it would let somebody send a download
elsewhere.

``python -m reframe_testing.e2e_server --releases-url URL [...] -- SERVER_ARGUMENTS``
"""

from __future__ import annotations

import argparse
import socket
import sys
import urllib.parse
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from fastapi import FastAPI

from reframe.tools import fetch, releases
from reframe_server import static
from reframe_server.__main__ import main as server_main
from reframe_server.config import ServerConfig

__all__ = ["main"]

_LOOPBACK = frozenset({None, "", "localhost", "127.0.0.1", "::1"})


def _loopback_only() -> None:
    resolve = socket.getaddrinfo

    def guarded(host: str | bytes | None, *args: Any, **kwargs: Any) -> Any:
        name = host.decode() if isinstance(host, bytes) else host
        if name not in _LOOPBACK:
            raise socket.gaierror(socket.EAI_NONAME, f"the end-to-end server has no {name}")
        return resolve(host, *args, **kwargs)

    socket.getaddrinfo = guarded


def _serve_page(folder: Path) -> None:
    """Serve the built page in desktop mode too, where the desktop shell has it in real use."""
    install = static.install

    def also_desktop(app: FastAPI, config: ServerConfig) -> None:
        install(app, config.model_copy(update={"mode": "web", "static_dir": folder}))

    static.install = also_desktop


def main(argv: Sequence[str] | None = None) -> int:
    given = list(sys.argv[1:] if argv is None else argv)
    split = given.index("--")
    parser = argparse.ArgumentParser()
    parser.add_argument("--releases-url", required=True)
    parser.add_argument("--manifest", type=Path, help="the pinned builds from this file")
    parser.add_argument("--page", type=Path, help="serve this built page in desktop mode")
    own = parser.parse_args(given[:split])

    releases.API_URL = own.releases_url
    releases.ALLOWED_HOSTS = frozenset({str(urllib.parse.urlsplit(own.releases_url).hostname)})
    if own.manifest is not None:
        fetch.DEFAULT_MANIFEST = own.manifest
    if own.page is not None:
        _serve_page(own.page)
    _loopback_only()
    return server_main(given[split + 1 :])


if __name__ == "__main__":
    raise SystemExit(main())
