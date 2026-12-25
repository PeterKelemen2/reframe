"""Send a Web Push message (RFC 8291, VAPID of RFC 8292) to the address in push-INSTANCE.json.

    uv run --no-project --with cryptography python push.py key KEYFILE
    uv run --no-project --with cryptography python push.py send KEYFILE PUSHFILE "Reframe test 1"

Prints the answer without the push address.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import struct
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

CONTACT = "https://github.com/PeterKelemen2/reframe"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def raw_public(key: ec.EllipticCurvePrivateKey) -> bytes:
    return key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )


def hkdf(salt: bytes, secret: bytes, info: bytes, length: int) -> bytes:
    return HKDF(hashes.SHA256(), length, salt, info).derive(secret)


def encrypt(text: bytes, p256dh: str, auth: str) -> bytes:
    """One ``aes128gcm`` record for the phone's keys."""
    theirs = unb64(p256dh)
    own = ec.generate_private_key(ec.SECP256R1())
    shared = own.exchange(
        ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), theirs)
    )
    mine = raw_public(own)
    secret = hkdf(unb64(auth), shared, b"WebPush: info\0" + theirs + mine, 32)
    salt = os.urandom(16)
    key = hkdf(salt, secret, b"Content-Encoding: aes128gcm\0", 16)
    nonce = hkdf(salt, secret, b"Content-Encoding: nonce\0", 12)
    sealed = AESGCM(key).encrypt(nonce, text + b"\x02", None)
    return salt + struct.pack("!IB", 4096, len(mine)) + mine + sealed


def vapid(key: ec.EllipticCurvePrivateKey, endpoint: str, contact: str, hours: float) -> str:
    parts = urlsplit(endpoint)
    claims: dict[str, object] = {
        "aud": f"{parts.scheme}://{parts.netloc}",
        "exp": int(time.time() + hours * 3600),
    }
    if contact:
        claims["sub"] = contact
    head = b64(json.dumps({"typ": "JWT", "alg": "ES256"}).encode())
    signed = f"{head}.{b64(json.dumps(claims).encode())}"
    r, s = decode_dss_signature(key.sign(signed.encode(), ec.ECDSA(hashes.SHA256())))
    token = f"{signed}.{b64(r.to_bytes(32) + s.to_bytes(32))}"
    return f"vapid t={token}, k={b64(raw_public(key))}"


def load(path: Path) -> ec.EllipticCurvePrivateKey:
    key = serialization.load_pem_private_key(path.read_bytes(), None)
    assert isinstance(key, ec.EllipticCurvePrivateKey)
    return key


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: object) -> None:
        return None


def main() -> None:
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    make = sub.add_parser("key", help="make the key if it is missing, print the public part")
    make.add_argument("key", type=Path)
    send = sub.add_parser("send")
    send.add_argument("key", type=Path)
    send.add_argument("push", type=Path)
    send.add_argument("text")
    send.add_argument("--size", type=int, help="fill the text up to this many bytes")
    send.add_argument("--ttl", default="86400", help="empty: no TTL header")
    send.add_argument("--urgency")
    send.add_argument("--topic")
    send.add_argument("--contact", default=CONTACT, help="VAPID sub; empty: none")
    send.add_argument("--hours", type=float, default=12, help="life of the VAPID signature")
    send.add_argument("--no-vapid", action="store_true")
    args = parser.parse_args()

    if args.command == "key":
        if not args.key.exists():
            pem = ec.generate_private_key(ec.SECP256R1()).private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption(),
            )
            args.key.touch(0o600)
            args.key.write_bytes(pem)
        print(b64(raw_public(load(args.key))))
        return

    push = json.loads(args.push.read_text())
    endpoint = push["endpoint"]
    text = args.text.encode()
    if args.size:
        text = text.ljust(args.size, b".")
    body = encrypt(text, push["p256dh"], push["auth"])
    headers = {"Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream"}
    if args.ttl:
        headers["TTL"] = args.ttl
    if args.urgency:
        headers["Urgency"] = args.urgency
    if args.topic:
        headers["Topic"] = args.topic
    if not args.no_vapid:
        headers["Authorization"] = vapid(load(args.key), endpoint, args.contact, args.hours)
    request = urllib.request.Request(endpoint, body, headers, method="POST")
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=20) as answer:
            status, got, reply = answer.status, answer.headers, answer.read()
    except urllib.error.HTTPError as error:
        status, got, reply = error.code, error.headers, error.read()
    token = endpoint.rsplit("/", 1)[-1]

    def clean(value: str) -> str:
        return value.replace(token, "…").replace(token.split(":")[0], "…")

    parts = urlsplit(endpoint)
    path = clean(parts.path)
    print(f"POST {parts.scheme}://{parts.netloc}{path} text {len(text)} B, body {len(body)} B")
    print(status, {name: clean(value) for name, value in got.items()})
    print(clean(reply.decode(errors="replace"))[:600])


if __name__ == "__main__":
    main()
