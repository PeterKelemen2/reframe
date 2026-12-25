"""TLS in front of a plain HTTP server: ``tls-proxy.py LISTEN_PORT CERT KEY TARGET_PORT``.

The bytes pass unchanged but for one added header line per connection's first request, so the
server knows of HTTPS (``X-Forwarded-Proto``). Every connection carries one request.
"""

from __future__ import annotations

import asyncio
import contextlib
import ssl
import sys


async def pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    with contextlib.suppress(ConnectionError, ssl.SSLError):
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
    with contextlib.suppress(Exception):
        writer.close()


async def main() -> None:
    port, cert, key, target = int(sys.argv[1]), sys.argv[2], sys.argv[3], int(sys.argv[4])

    async def serve(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            head = await reader.readuntil(b"\r\n\r\n")
            up_reader, up_writer = await asyncio.open_connection("127.0.0.1", target)
        except OSError, asyncio.IncompleteReadError:
            writer.close()
            return
        lines = head[:-4].split(b"\r\n")
        upgrade = any(line.lower().startswith(b"upgrade:") for line in lines)
        if not upgrade:
            lines = [line for line in lines if not line.lower().startswith(b"connection:")]
            lines.append(b"Connection: close")
        lines.append(b"X-Forwarded-Proto: https")
        print(lines[0].decode(errors="replace").split("?")[0], flush=True)
        up_writer.write(b"\r\n".join(lines) + b"\r\n\r\n")
        await asyncio.gather(pipe(reader, up_writer), pipe(up_reader, writer))

    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)
    server = await asyncio.start_server(serve, "127.0.0.1", port, ssl=context)
    async with server:
        await server.serve_forever()


asyncio.run(main())
