# 0153 — How the app checks an address, and how the list is reached

- Status: accepted
- Date: 2026-12-28
- Steps: A-2

## Context

A-2 says to try HTTPS and then HTTP, and lists the failures. It does not say when a failed HTTPS try
may lead to HTTP, or what a redirect does.

The app starts with the last server, and the plan reaches the list from the web UI's *Switch server*
(F-26). A server older than 0.14.0 has no such control, and the long press on the icon only listed the
saved servers: with one such server, another could not be added, and no server changed or removed.

## Decision

1. **HTTP is tried only when nothing speaks TLS**: the connection fails or times out, or the answer to the
   TLS handshake is not TLS. A certificate that Android does not trust, a wrong name in it, and a TLS
   alert (only a TLS server sends one) end the check, each with its own text.
2. **HTTP that the user did not ask for is saved after a second tap.** The form names the address it found
   and says that it is not encrypted. An address typed with `http://` needs no second tap.
3. **The check follows no redirect.** One to another origin is named in the failure text (scheme, host
   and port only), and the user can enter it. One within the origin means another server.
4. **The long press has one more entry, *Manage servers***, which opens the list. It is a manifest
   shortcut, so it is there with any server and stays first. The menu holds at most 4 entries in most
   launchers, so it shows the first 3 or fewer servers.
5. **The shortcut starts a screen without a look, in a task of its own, which opens the list.** Android starts a
   manifest shortcut with `FLAG_ACTIVITY_CLEAR_TASK`, which no attribute changes. Started directly, the list
   ended the open page and its unsaved edits. The shortcuts of the servers are made by the app and do not have
   that flag.

## Consequences

- A reverse proxy that sends `http://` on to `https://` needs the `https://` address, or one without a
  scheme.
- A server without HTTPS, typed without a scheme, takes two taps of *Save*.

## Plan changes

`10-android-app.md` A-2: the entry for the list.
