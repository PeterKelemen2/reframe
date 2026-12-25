"""Run JavaScript in the spike's page (debug build) through DevTools over adb.

    uv run --no-project --with websockets python cdp.py [-g] 'EXPRESSION' ...

Each expression may use ``await``; its value is printed as JSON. ``-g`` counts as a tap (a user
gesture). ``@FILE`` runs a file. The serial of the device is adb's own ``ANDROID_SERIAL``.
"""

from __future__ import annotations

import asyncio
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

import websockets

PORT = 9333
PACKAGE = "hu.petidev.reframe.spike"


def adb(*args: str) -> str:
    return subprocess.run(["adb", *args], capture_output=True, text=True, check=True).stdout.strip()


def page() -> str:
    """The DevTools address of the page that is open."""
    pid = adb("shell", "pidof", PACKAGE)
    adb("forward", f"tcp:{PORT}", f"localabstract:webview_devtools_remote_{pid}")
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=10) as answer:
        pages = [page for page in json.load(answer) if page["type"] == "page"]
    if not pages:
        sys.exit("no page is open")
    return pages[0]["webSocketDebuggerUrl"]


async def main(address: str, sources: list[str], gesture: bool) -> None:
    async with websockets.connect(address, max_size=None, compression=None) as socket:
        for number, source in enumerate(sources, 1):
            call = {
                "expression": f"(async () => {{ {source} }})()" if "return" in source else source,
                "awaitPromise": True,
                "returnByValue": True,
                "userGesture": gesture,
            }
            await socket.send(
                json.dumps({"id": number, "method": "Runtime.evaluate", "params": call})
            )
            while (reply := json.loads(await socket.recv())).get("id") != number:
                pass
            result = reply.get("result", reply)
            if "exceptionDetails" in result:
                print("ERROR", json.dumps(result["exceptionDetails"].get("exception", result)))
            else:
                print(json.dumps(result.get("result", {}).get("value"), ensure_ascii=False))


args = sys.argv[1:]
tap = args[:1] == ["-g"]
texts = [Path(arg[1:]).read_text() if arg.startswith("@") else arg for arg in args[tap:]]
asyncio.run(main(page(), texts, tap))
