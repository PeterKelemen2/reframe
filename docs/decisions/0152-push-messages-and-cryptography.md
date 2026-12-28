# 0152 — The library for push messages, and what the plan left open

- Status: accepted
- Date: 2026-12-28
- Steps: S-11

## Context

S-11 sends Web Push messages: ECDH and ECDSA on P-256, HKDF and AES-128-GCM (RFC 8291, 8292). Python's
standard library has none of these but HMAC. The plan asks for a library, with its size in the Docker image,
and wants it kept out of the desktop sidecar.

### Libraries (PyPI, 2026-12-28)

| Library | Verdict |
|---|---|
| **`cryptography` 51.0.1** (Apache-2.0 or BSD-3-Clause) | **Chosen.** OpenSSL 4.1.1 inside the wheel, wheels for Linux x64 and arm64 and for Windows x64. Brings `cffi` and `pycparser` |
| `pycryptodome` 4.8.1 | Its own C code for the curve. 13.6 MB installed, so it saves 3 MB |
| `pywebpush` 2.5.0 | Needs `cryptography` too, and `aiohttp`, `requests`, `http-ece` and `py-vapid`. What it does is about 80 lines here, checked against the example of RFC 8291 |

### Sizes

Both images were built from this branch with `docker/Dockerfile` and the notices, before and after the step
(linux/amd64, Docker with the containerd image store).

| | Before | After | |
|---|---|---|---|
| Download (compressed layers) | 182.5 MB | 188.4 MB | +5.8 MB |
| The layer of the Python packages | 58.3 MB | 77.3 MB | +19.0 MB |
| What `docker images` shows (both added up) | 747 MB | 772 MB | +25 MB |

| Sidecar (Linux) | Before | After |
|---|---|---|
| Size | 68,345,334 bytes | 68,370,438 bytes |
| Files | 112 | the same 112 |
| Modules in `reframe-server` | 1714 | `reframe_server.push` and `reframe_server.routers.push` more |
| `cryptography`, `cffi`, `pycparser` | None | None |

`cryptography` takes 0.13 s to import on the laptop and `httpx` 0.5 s.

## Decision

1. **`cryptography`**, a dependency of `reframe-server`. `httpx` is one too: until now it came with the
   command line only.
2. **`reframe_server/webpush.py`** has the encryption, the signature and the request, and is the only module
   that imports the two. It is loaded at the first use, in a thread. The sidecar excludes `cryptography` and
   this module: the module would bring `httpx` into the frozen server a second time (0.4 MB).
3. **The request goes through httpx's transport, not its client.** The client writes every URL to its log and
   keeps cookies. So a proxy from `HTTPS_PROXY` is not used. The certificates are the system's, as for the
   FFmpeg download, so a CA of a home network counts.
4. **The body of an answer is not read at all.** Nothing in it is needed, and it may repeat the address.
5. **A name is looked up in a daemon thread first.** With a DNS server that is down, `getaddrinfo` holds a
   thread for up to half a minute. asyncio has only a few threads (processors + 4, at most 32), the queue uses
   them too, and the end of the process waits for them.
6. **In password mode without a usable password**, the push routes answer `503 auth.no_password`, as the
   login does. Nothing is sent and no phone is removed: a file that cannot be read says nothing about the
   login.
7. A phone's queue holds 100 messages, and a further one drops the oldest. A name is cut after 100
   characters. A phone that registers again has no last result until the next message.

## Consequences

- Another place with a native library to update: Dependabot sees it in `uv.lock`.
- A server that reaches the internet only through a proxy sends no push messages.
- A name that resolves once and hangs in the second lookup, which `httpx` makes, still holds one of asyncio's
  threads.
- The licence notices name `cryptography`, `cffi` and `pycparser`. Like `pydantic-core`'s Rust crates, the
  OpenSSL inside the wheel has no entry of its own; its licence (Apache-2.0) is among `cryptography`'s.

Not checked: the arm64 image; a message from the finished server to Google, ntfy.sh or a real phone (A-5).

## Plan changes

`06-web-app.md`: S-2's table (the four routes) and S-11.
