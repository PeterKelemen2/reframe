"""The encryption and the signature of a push message, against the example of RFC 8291 and
against the phone of :mod:`reframe_testing.push_service`."""

from __future__ import annotations

import time

import pytest
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric import ec

from reframe_server import webpush
from reframe_testing.push_service import Phone, b64, read_vapid, unb64


class RfcExample:
    """RFC 8291, section 5."""

    text = b"When I grow up, I want to be a watermelon"
    auth = "BTBZMqHH6r4Tts7J_aSIgg"
    phone_public = (
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
    )
    phone_private = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
    server_private = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
    body = (
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml"
        "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT"
        "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    )


def private_key(text: str) -> ec.EllipticCurvePrivateKey:
    return ec.derive_private_key(int.from_bytes(unb64(text)), ec.SECP256R1())


def test_the_example_of_rfc_8291() -> None:
    body = webpush._seal(
        RfcExample.text,
        webpush._phone_key(RfcExample.phone_public),
        webpush._phone_secret(RfcExample.auth),
        private_key(RfcExample.server_private),
        salt=unb64(RfcExample.body)[:16],
    )
    assert body == unb64(RfcExample.body)


def test_the_phone_of_the_tests_reads_the_example_of_rfc_8291() -> None:
    phone = Phone(key=private_key(RfcExample.phone_private), auth=unb64(RfcExample.auth))
    assert phone.registration["p256dh"] == RfcExample.phone_public
    assert phone.decrypt(unb64(RfcExample.body)) == RfcExample.text


@pytest.mark.parametrize("text", [b"", "Ünnep 🎬.mkv".encode(), bytes(3993)])
def test_the_phone_reads_what_was_encrypted(text: bytes) -> None:
    phone = Phone()
    body = webpush.encrypt(text, phone.registration["p256dh"], phone.registration["auth"])
    assert phone.decrypt(body) == text
    assert len(body) == len(text) + 103


def test_the_longest_text_fills_the_body_that_a_push_service_has_to_take() -> None:
    body = webpush.encrypt(bytes(webpush.MAX_TEXT), RfcExample.phone_public, RfcExample.auth)
    assert len(body) == 4096


def test_each_message_has_its_own_key_and_salt() -> None:
    first, second = (
        webpush.encrypt(b"same", RfcExample.phone_public, RfcExample.auth) for _ in range(2)
    )
    assert first[:16] != second[:16]
    assert first[21:86] != second[21:86]


@pytest.mark.parametrize(
    ("p256dh", "auth", "valid"),
    [
        (RfcExample.phone_public, RfcExample.auth, True),
        (RfcExample.phone_public + "=", RfcExample.auth + "==", True),
        ("AiVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcx", RfcExample.auth, False),
        (RfcExample.phone_public[:-2] + "AA", RfcExample.auth, False),
        ("", RfcExample.auth, False),
        (RfcExample.phone_public[:-4], RfcExample.auth, False),
        (RfcExample.phone_public.replace("_", "/").replace("-", "+"), RfcExample.auth, False),
        ("Bi" + RfcExample.phone_public[2:], RfcExample.auth, False),
        (RfcExample.phone_public, "", False),
        (RfcExample.phone_public, RfcExample.auth[:-2], False),
        (RfcExample.phone_public, RfcExample.auth + "AA", False),
        (RfcExample.phone_public, RfcExample.auth + "\n", False),
        (RfcExample.phone_public, "é" * 22, False),
    ],
    ids=[
        "valid",
        "padded",
        "compressed-point",
        "off-the-curve",
        "no-key",
        "short-key",
        "plain-base64",
        "another-point-type",
        "no-secret",
        "short-secret",
        "long-secret",
        "line-break",
        "not-ascii",
    ],
)
def test_only_the_keys_of_a_phone_are_valid(p256dh: str, auth: str, valid: bool) -> None:
    assert webpush.phone_keys_valid(p256dh, auth) is valid


def test_the_signature_names_the_push_service_and_ends_within_12_hours() -> None:
    key = webpush.VapidKey.generate()
    # Many, because a number of the signature starts with a zero byte only now and then.
    for _ in range(600):
        claims, public = read_vapid(key.authorization("https://push.example.net"))
    assert public == key.public
    assert len(unb64(public)) == 65
    assert 11.9 * 3600 < claims.pop("exp") - time.time() <= 12 * 3600
    assert claims == {
        "aud": "https://push.example.net",
        "sub": "https://github.com/PeterKelemen2/reframe",
    }


def test_the_phone_of_the_tests_refuses_the_signature_of_another_key() -> None:
    header = webpush.VapidKey.generate().authorization("https://push.example.net")
    with pytest.raises(InvalidSignature):
        read_vapid(f"{header.partition(' k=')[0]} k={webpush.VapidKey.generate().public}")


def test_a_saved_key_is_the_same_key_again() -> None:
    key = webpush.VapidKey.generate()
    assert len(unb64(key.secret)) == 32
    assert webpush.VapidKey.load(key.secret).public == key.public
    assert key.secret not in repr(key)


@pytest.mark.parametrize(
    "secret",
    ["", "AQID", b64(bytes(32)), b64(b"\xff" * 32), "not a key"],
    ids=["empty", "short", "zero", "above-the-order", "no-base64"],
)
def test_a_text_that_is_no_key_is_refused(secret: str) -> None:
    with pytest.raises(ValueError, match=r"\w"):
        webpush.VapidKey.load(secret)
