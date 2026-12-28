"""One Web Push message: the encryption for a phone's keys (RFC 8291), the VAPID signature
(RFC 8292) and the request to the push service. Import it only when push is used: its libraries
are slow to load, and the desktop app ships neither ``cryptography`` nor this module."""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import os
import re
import socket
import ssl
import struct
import threading
import time
from dataclasses import dataclass

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

__all__ = [
    "MAX_TEXT",
    "Answer",
    "Unreachable",
    "VapidKey",
    "encrypt",
    "phone_keys_valid",
    "send",
]

CONTACT = "https://github.com/PeterKelemen2/reframe"
"""The VAPID ``sub``: where the operator of a push service can ask about this software."""
SIGNATURE_LIFE = 12 * 3600
"""Seconds. RFC 8292 allows a day; half of it leaves room for a wrong clock."""
MAX_BODY = 4096
"""The largest body that a push service has to take."""
_RECORD_SIZE = 4096
_POINT = 65
"""Bytes of an uncompressed P-256 point."""
MAX_TEXT = MAX_BODY - (16 + 4 + 1 + _POINT) - 1 - 16
"""Bytes of text in one message: the body without its header (salt, record size, key length,
key), the padding delimiter and the AEAD tag."""
LIFETIME = 24 * 3600
"""Seconds a push service keeps a message for a phone that is off."""
_BASE64URL = re.compile(r"[A-Za-z0-9_-]*={0,2}")


def encode_key(data: bytes) -> str:
    """base64url without padding."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def decode_key(text: str) -> bytes:
    """Raises ``ValueError`` for a text that is not base64url."""
    if _BASE64URL.fullmatch(text) is None:
        raise ValueError("not base64url")
    text = text.rstrip("=")
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _public_bytes(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )


def _phone_key(p256dh: str) -> ec.EllipticCurvePublicKey:
    point = decode_key(p256dh)
    # from_encoded_point also reads the compressed form, which is no key of a push message.
    if len(point) != _POINT or point[0] != 4:
        raise ValueError("not an uncompressed point")
    return ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)


def _phone_secret(auth: str) -> bytes:
    secret = decode_key(auth)
    if len(secret) != 16:
        raise ValueError("not 16 bytes")
    return secret


def phone_keys_valid(p256dh: str, auth: str) -> bool:
    """``p256dh`` is a point of P-256 and ``auth`` has 16 bytes."""
    try:
        _phone_key(p256dh)
        _phone_secret(auth)
    except ValueError:
        return False
    return True


def _hkdf(salt: bytes, secret: bytes, info: bytes, length: int) -> bytes:
    return HKDF(hashes.SHA256(), length, salt, info).derive(secret)


def _seal(
    text: bytes,
    phone: ec.EllipticCurvePublicKey,
    auth: bytes,
    own: ec.EllipticCurvePrivateKey,
    salt: bytes,
) -> bytes:
    public = _public_bytes(own.public_key())
    info = b"WebPush: info\0" + _public_bytes(phone) + public
    secret = _hkdf(auth, own.exchange(ec.ECDH(), phone), info, 32)
    key = _hkdf(salt, secret, b"Content-Encoding: aes128gcm\0", 16)
    nonce = _hkdf(salt, secret, b"Content-Encoding: nonce\0", 12)
    header = salt + struct.pack("!IB", _RECORD_SIZE, len(public)) + public
    return header + AESGCM(key).encrypt(nonce, text + b"\x02", None)


def encrypt(text: bytes, p256dh: str, auth: str) -> bytes:
    """``text`` (at most :data:`MAX_TEXT` bytes) as one ``aes128gcm`` record that only the
    phone can read. Raises ``ValueError`` for keys that :func:`phone_keys_valid` refuses."""
    own = ec.generate_private_key(ec.SECP256R1())
    return _seal(text, _phone_key(p256dh), _phone_secret(auth), own, os.urandom(16))


class VapidKey:
    """The key that names this server to the push services. Its ``repr`` does not show it."""

    def __init__(self, key: ec.EllipticCurvePrivateKey) -> None:
        self._key = key
        self.public = encode_key(_public_bytes(key.public_key()))
        """What a phone registers with: the uncompressed point as base64url."""

    @classmethod
    def generate(cls) -> VapidKey:
        return cls(ec.generate_private_key(ec.SECP256R1()))

    @classmethod
    def load(cls, secret: str) -> VapidKey:
        """Raises ``ValueError`` when ``secret`` is not a text of :attr:`secret`."""
        data = decode_key(secret)
        if len(data) != 32:
            raise ValueError("not 32 bytes")
        return cls(ec.derive_private_key(int.from_bytes(data), ec.SECP256R1()))

    @property
    def secret(self) -> str:
        return encode_key(self._key.private_numbers().private_value.to_bytes(32))

    def authorization(self, audience: str) -> str:
        """The ``Authorization`` header for a request to the origin ``audience``."""
        claims = {"aud": audience, "exp": int(time.time()) + SIGNATURE_LIFE, "sub": CONTACT}
        signed = ".".join(
            encode_key(json.dumps(part, separators=(",", ":")).encode("ascii"))
            for part in ({"typ": "JWT", "alg": "ES256"}, claims)
        )
        r, s = decode_dss_signature(
            self._key.sign(signed.encode("ascii"), ec.ECDSA(hashes.SHA256()))
        )
        return f"vapid t={signed}.{encode_key(r.to_bytes(32) + s.to_bytes(32))}, k={self.public}"


class Unreachable(Exception):
    """No HTTP answer came. The text names the kind of the failure only."""


@dataclass(frozen=True)
class Answer:
    status: int
    retry_after: str | None = None


# The system's certificates, as for the FFmpeg download: a CA of a home network counts. Loaded
# here, because the importing thread may wait for the disk and the event loop may not.
_TLS = ssl.create_default_context()


class _Lookups:
    """Checks that a name resolves, in daemon threads. A DNS server that is down holds a thread
    for up to half a minute. asyncio's own few threads also do the work of the queue, and the
    end of the process waits for them."""

    def __init__(self) -> None:
        self._running: dict[tuple[str, int], asyncio.Future[None]] = {}

    async def check(self, host: str, port: int) -> None:
        """Raises ``OSError`` when ``host`` does not resolve. Callers share one lookup."""
        key = (host, port)
        future = self._running.get(key)
        if future is None or future.get_loop() is not asyncio.get_running_loop():
            future = asyncio.get_running_loop().create_future()
            # Read once, or a failure that no caller waits for any more is logged.
            future.add_done_callback(lambda done: done.exception())
            threading.Thread(target=self._look_up, args=(key, future), daemon=True).start()
            self._running[key] = future
        await asyncio.shield(future)

    def _look_up(self, key: tuple[str, int], future: asyncio.Future[None]) -> None:
        error: OSError | None = None
        try:
            socket.getaddrinfo(*key, type=socket.SOCK_STREAM)
        except OSError as exc:
            error = exc
        except UnicodeError:  # a name with an empty or a too long part
            error = socket.gaierror(socket.EAI_NONAME, "not a host name")

        def finish() -> None:
            if self._running.get(key) is future:
                del self._running[key]
            if error is None:
                future.set_result(None)
            else:
                future.set_exception(error)

        with contextlib.suppress(RuntimeError):  # the loop is closed
            future.get_loop().call_soon_threadsafe(finish)


_lookups = _Lookups()
_PORTS = {"https": 443, "http": 80}


def _kind(exc: BaseException) -> str:
    """The class name of what caused ``exc``. Never its text, which may quote the request."""
    while (cause := exc.__cause__ or exc.__context__) is not None:
        exc = cause
    return type(exc).__name__


async def send(url: str, text: bytes, p256dh: str, auth: str, key: VapidKey) -> Answer:
    """Send ``text`` (at most :data:`MAX_TEXT` bytes) to the push address ``url`` over a
    connection of its own. Follows no redirect, uses no proxy of the environment and reads
    nothing of the answer after its headers. The caller limits the time. Raises
    :class:`Unreachable`."""
    address = httpx.URL(url)
    headers = {
        "Authorization": key.authorization(f"{address.scheme}://{address.netloc.decode()}"),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": str(LIFETIME),
        "Urgency": "high",
        "User-Agent": "Reframe",
    }
    request = httpx.Request("POST", address, headers=headers, content=encrypt(text, p256dh, auth))
    try:
        await _lookups.check(address.host, address.port or _PORTS[address.scheme])
        # Not a client: it writes each URL to its log and keeps the cookies of an answer.
        async with httpx.AsyncHTTPTransport(verify=_TLS) as transport:
            response = await transport.handle_async_request(request)
            await response.aclose()
    except (httpx.TransportError, OSError) as exc:
        raise Unreachable(_kind(exc)) from None
    return Answer(response.status_code, response.headers.get("Retry-After"))
