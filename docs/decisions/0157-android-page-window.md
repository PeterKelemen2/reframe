# 0157 — What the app's web screen shows when the page is not Reframe's

- Status: accepted; replaces the last sentence of item 3 of [0155](0155-android-certificate-memory.md) and
  the last bullet of §7 of [0151](0151-android-prototype.md)
- Date: 2026-12-28
- Steps: A-4

## Context

The contract in `m13-breakdown.md` keeps the window on the server's origin and opens every other address
in the phone's browser. It wants a screen of the app for a page that is not Reframe, but does not say how
the app tells. A server before 0.14.0 never says `hello`, so silence alone proves nothing.

[0155](0155-android-certificate-memory.md) sends the user to the list of servers after a refused
certificate. A-4 has a screen for it.

### What was seen (emulator, Android 17, WebView 149)

| Question | Answer |
|---|---|
| Are links, `target=_blank` and `window.open` with `noopener` reported with a tap? | Yes. `window.open` comes through `onCreateWindow` only |
| Does WebView keep a page that came with an accepted certificate in its cache (`max-age=3600`)? | No. The next start asks the server again, so the certificate is seen |
| Does the page's `hello` come before `onPageFinished`? | Mostly. It was also seen 5 ms after it |
| JavaScript, `fetch` and the bridge after `WebView.onPause()` | They go on |

## Decision

1. **Another address opens in another app only after a tap**: `http`, `https`, `mailto` and `tel`, also from
   a new window. Every other scheme opens nothing.
2. **A redirect of the server to another origin opens nothing.** The app's screen names the target, as the
   form does ([0153](0153-android-server-list.md)). A browser that opens by itself at each start of the app
   would hide that the saved address is wrong.
3. **A page that has not said `hello` a second after it loaded is checked** with `GET /api/health`, as when
   the server was saved. An answer that is not Reframe's replaces the page. No answer changes nothing: an
   open page shows its lost connection itself.
4. **After a refused certificate the app's screen says so**, with *Try again* and *Servers*. An open page
   stays.
5. **Each start loads the address again, never WebView's saved state**. Only the path of the view is kept
   when Android ends the app.
6. **Safe Browsing is off** (`EnableSafeBrowsing`), and WebView's metrics too (`MetricsOptOut`). Safe Browsing
   sends the first bytes of a hash of each address to Google, in newer versions as pages load
   ([Chromium](https://chromium.googlesource.com/chromium/src/+/HEAD/android_webview/browser/safe_browsing/README.md)).
   Android recommends to keep it on, for apps that open pages of others. This window shows only the server
   that the user named.
7. ***Back* from the first view puts the app aside**, as the Home button does. The page stays, with its
   unsaved edits. A browser asks before it closes such a page (`beforeunload`); an app that ends its screen
   does not. Only a page that does not answer *Back* ends. The price: Android's own animation for leaving
   needs an app that takes no part in *Back*, so there is none.
8. **A page that is not in front opens nothing**: no list of servers, no settings, no *Save* screen, no file
   picker, no link and no question. It goes on out of sight, and Android lets an app that was just left start
   screens for some seconds.
9. **Every address but the server's own is foreign**, also one that the app cannot read, such as one with a user
   name. WebView does not ask about a form that is sent with POST, so the app looks again when the page starts.

## Consequences

- A login page of a proxy on another host (single sign-on) does not work in the app.
- A page of a stranger's Wi-Fi can be seen for about a second.
- `api_version` of an old server is checked at each start, not only when it is saved.

## Plan changes

`10-android-app.md` A-4: the redirect, the name of the button, *Back* from the first view.
