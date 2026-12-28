"""A push service on 127.0.0.1 that answers as a test tells it, and a phone that reads the
messages. The phone is written from RFC 8188, 8291 and 8292 and uses nothing of
``reframe_server.webpush``, so that both do not share a mistake."""

from __future__ import annotations

import asyncio
import base64
import contextlib
import hashlib
import hmac
import json
import os
import re
import ssl
import struct
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

__all__ = [
    "Phone",
    "PushServer",
    "Received",
    "Script",
    "answer",
    "b64",
    "byte_by_byte",
    "endless_body",
    "endless_header",
    "hang_up",
    "read_vapid",
    "silent",
    "unb64",
]

Script = Callable[[asyncio.StreamWriter], Awaitable[None]]
"""Writes the answer to one request."""


def answer(status: int, *headers: str) -> Script:
    async def send(writer: asyncio.StreamWriter) -> None:
        lines = [f"HTTP/1.1 {status} Test", "Content-Length: 0", *headers, "", ""]
        writer.write("\r\n".join(lines).encode("ascii"))
        await writer.drain()

    return send


async def silent(writer: asyncio.StreamWriter) -> None:
    await asyncio.sleep(3600)


async def byte_by_byte(writer: asyncio.StreamWriter) -> None:
    """Never quiet for long, and never at the end of the headers."""
    writer.write(b"HTTP/1.1 201 Created\r\nX-Slow: ")
    while True:
        writer.write(b"x")
        await writer.drain()
        await asyncio.sleep(0.01)


async def endless_header(writer: asyncio.StreamWriter) -> None:
    writer.write(b"HTTP/1.1 201 Created\r\nX-Long: ")
    while True:
        writer.write(b"x" * 65536)
        await writer.drain()


async def endless_body(writer: asyncio.StreamWriter) -> None:
    writer.write(b"HTTP/1.1 201 Created\r\nTransfer-Encoding: chunked\r\n\r\n")
    while True:
        writer.write(b"8\r\nxxxxxxxx\r\n")
        await writer.drain()


async def hang_up(writer: asyncio.StreamWriter) -> None:
    writer.close()


@dataclass
class Received:
    path: str
    headers: dict[str, str]
    """With names in lower case."""
    body: bytes


@dataclass
class PushServer:
    """Answers the n-th request with the n-th of ``answers``, and further ones with the last."""

    answers: list[Script] = field(default_factory=lambda: [answer(201)])
    requests: list[Received] = field(default_factory=list)
    url: str = ""

    @contextlib.asynccontextmanager
    async def serve(self, tls: ssl.SSLContext | None = None) -> AsyncIterator[PushServer]:
        running: set[asyncio.Task[None]] = set()

        def connected(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
            task = asyncio.create_task(self._handle(reader, writer))
            running.add(task)
            task.add_done_callback(running.discard)

        listener = await asyncio.start_server(connected, "127.0.0.1", 0, ssl=tls)
        port = listener.sockets[0].getsockname()[1]
        self.url = f"{'http' if tls is None else 'https'}://127.0.0.1:{port}"
        try:
            yield self
        finally:
            listener.close()
            for task in running:
                task.cancel()
            if running:
                await asyncio.wait(tuple(running))

    async def _handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            with contextlib.suppress(ConnectionError, asyncio.IncompleteReadError):
                head = (await reader.readuntil(b"\r\n\r\n")).decode("ascii").split("\r\n")
                pairs = (line.partition(": ") for line in head[1:] if line)
                headers = {name.lower(): value for name, _, value in pairs}
                body = await reader.readexactly(int(headers["content-length"]))
                method, path, _ = head[0].split(" ")
                assert method == "POST"
                self.requests.append(Received(path, headers, body))
                await self.answers[min(len(self.requests), len(self.answers)) - 1](writer)
        finally:
            writer.close()


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def unb64(text: str) -> bytes:
    return base64.b64decode(text + "=" * (-len(text) % 4), altchars=b"-_", validate=True)


def _point(key: ec.EllipticCurvePrivateKey) -> bytes:
    return key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )


def _derive(salt: bytes, secret: bytes, info: bytes, length: int) -> bytes:
    """HKDF of RFC 5869 for at most 32 bytes."""
    extracted = hmac.digest(salt, secret, hashlib.sha256)
    return hmac.digest(extracted, info + b"\x01", hashlib.sha256)[:length]


@dataclass
class Phone:
    """The keys and the push address that the app holds."""

    endpoint: str = ""
    name: str = "Redmi 12"
    key: ec.EllipticCurvePrivateKey = field(
        default_factory=lambda: ec.generate_private_key(ec.SECP256R1())
    )
    auth: bytes = field(default_factory=lambda: os.urandom(16))

    @property
    def registration(self) -> dict[str, Any]:
        """The body of ``POST /api/push/devices``."""
        return {
            "name": self.name,
            "endpoint": self.endpoint,
            "p256dh": b64(_point(self.key)),
            "auth": b64(self.auth),
        }

    def decrypt(self, body: bytes) -> bytes:
        """Fails for more than one record and for a wrong end of the text."""
        salt, size, length = struct.unpack("!16sIB", body[:21])
        assert (size, length) == (4096, 65)
        sender, sealed = body[21:86], body[86:]
        assert len(sealed) < size
        shared = self.key.exchange(
            ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), sender)
        )
        info = b"WebPush: info\x00" + _point(self.key) + sender
        secret = _derive(self.auth, shared, info, 32)
        key = _derive(salt, secret, b"Content-Encoding: aes128gcm\x00", 16)
        nonce = _derive(salt, secret, b"Content-Encoding: nonce\x00", 12)
        opened = Cipher(algorithms.AES(key), modes.GCM(nonce, sealed[-16:])).decryptor()
        text = opened.update(sealed[:-16]) + opened.finalize()
        assert text[-1:] == b"\x02"
        return text[:-1]

    def read(self, received: Received) -> dict[str, Any]:
        message: dict[str, Any] = json.loads(self.decrypt(received.body).decode("utf-8"))
        return message


def read_vapid(header: str) -> tuple[dict[str, Any], str]:
    """The claims and the public key of an ``Authorization`` header. Raises
    ``InvalidSignature`` when the key did not sign them."""
    parts = re.fullmatch(r"vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)", header)
    assert parts is not None
    head, claims, signature, key = parts.groups()
    assert json.loads(unb64(head)) == {"typ": "JWT", "alg": "ES256"}
    raw = unb64(signature)
    assert len(raw) == 64
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(key)).verify(
        encode_dss_signature(int.from_bytes(raw[:32]), int.from_bytes(raw[32:])),
        f"{head}.{claims}".encode("ascii"),
        ec.ECDSA(hashes.SHA256()),
    )
    found: dict[str, Any] = json.loads(unb64(claims))
    return found, key
