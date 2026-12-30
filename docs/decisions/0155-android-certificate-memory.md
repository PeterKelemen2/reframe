# 0155 — The app, not WebView, remembers an accepted certificate

- Status: accepted; the last sentence of item 3 is replaced by [0157](0157-android-page-window.md)
- Date: 2026-12-28
- Steps: A-3

## Context

A certificate that the user accepted counts for one server: scheme, host and port. WebView does not know
that rule. After `proceed()` it takes the certificate for the host, on every port, until the process ends
([0151](0151-android-prototype.md)). Chromium's `AwSSLHostStateDelegate` shows why: its key is the host.
So a page of the server could load an image, a frame or a WebSocket from another port that has the same
certificate, and the app was not asked.

The plan also says that a server whose certificate Android trusts again loses the accepted one. WebView
does not report a trusted certificate.

### What was seen (emulator, Android 17, WebView 149)

| Question | Answer |
|---|---|
| Other port, same certificate, after `proceed()` | Image, `fetch`, frame and `wss://` all go through, without a call to the app |
| The same with `clearSslPreferences()` right after `proceed()` | Each is reported and refused. The page itself, its images, `fetch`, frames and `wss://` go on working |
| `clearSslPreferences()` and connections that are open | They stay open and are used further |
| A service worker, `<link rel=prefetch>`, a prerendered page | Refused by WebView itself when it needs a new connection, in part without a call. A service worker never starts under an accepted certificate |
| The page itself is refused | No `onReceivedError` and no `onPageStarted`; `onPageFinished` comes, with the certificate of the page before |

## Decision

1. **WebView remembers nothing.** The app calls `clearSslPreferences()` right after each `proceed()`, so it
   decides about every new connection, with the port.
2. **A question never holds a request.** Every certificate but the accepted one is refused at once. A yes
   changes what is stored, and then the page is loaded again.
3. **A no counts for the screen.** An open page tries its live connection again and again; the app does not
   ask about the same certificate each time. The page stays open: after a stranger's Wi-Fi, the right
   certificate comes back. Without a page, the app goes to the list of servers.
   Changed on 2026-12-30, after the owner's test: the no lasts until the user opens the server again, from
   the list, a shortcut or a notification. The page then makes one request, so the question is about the
   certificate that the server has at that moment, and the page stays as it is until a yes.
4. **Trusted again**: a page of the server is shown, and WebView has not reported its certificate since the
   app's process began. Then the accepted one is dropped. The form does the same when it checks the address.

## Consequences

- After a yes to another certificate, a connection that was opened with the one before can live on until the
  server or WebView closes it. WebView has no call that closes it. A new connection needs the new certificate.
- A certificate that the user installs as a CA while the app runs is noticed at the next start of the app.

## Plan changes

None: the step's text stays. `m13-breakdown.md` has the contract, which this follows.
