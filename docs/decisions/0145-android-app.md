# 0145 — An Android app as a client of a Reframe server

- Status: accepted; supersedes [0132](0132-small-screens-in-m11.md) item 4 ("There is no separate
  mobile app or build") and [0046](0046-s1-login-sessions-jail-and-request-checks.md) item 3 where it
  ends every session at a restart
- Date: 2026-12-23
- Steps: A-0 to A-5, S-10, S-11, F-26, Q-11, Q-12 (new); milestone M13

## Context

M11 made the web app work on a phone. In the browser, the address bar takes room, and each browser
needs its own fixes. The owner wants an Android app that shows a server's web UI on the whole screen,
connects to a server that the user names, and stays small (2026-12-23).

What the code has today:

- The web UI has its own origin, a login cookie of 30 days and a WebSocket. A page that a server
  sends needs no CORS and always has that server's version.
- Sessions are kept in memory: a restart of the server ends every login.
- The server already publishes a `notification` event for a finished or failed job and for "Queue
  finished" (`reframe.queue.whendone`). Only an open page hears it.
- A host name that is not in `REFRAME_ALLOWED_HOSTS` gets a 400 `request.host`.

### What we checked (2026-12-23)

| Topic | Found | Source |
|---|---|---|
| A PWA | Chrome installs one only over HTTPS. Most servers are at `http://<address>:8765` | [web.dev](https://web.dev/articles/install-criteria) |
| Safe areas | WebView gives `env(safe-area-inset-*)` in every layout from version 144 | [Chromium](https://chromium.googlesource.com/chromium/src.git/+show/HEAD/android_webview/docs/insets.md) |
| Local network | An app that targets Android 17 (SDK 37) must ask for `ACCESS_LOCAL_NETWORK`. One that targets less does not | [Android](https://developer.android.com/privacy-and-security/local-network-permission) |
| App ID | Letters, digits and `_` only, so no hyphen. Another ID is another app | [Android](https://developer.android.com/build/configure-app-module) |
| Push without a relay | UnifiedPush's `embedded-fcm-distributor` (3.1.0, Apache-2.0) registers with Google Play services. Google then takes Web Push with a VAPID signature from any server, without a gateway | [UnifiedPush](https://unifiedpush.org/kdoc/embedded_fcm_distributor/) |
| Push without a Firebase project | Reported by [another project](https://github.com/evilnet/seance/pull/94). UnifiedPush's pages do not say it. **Not tried** | |
| Apps from outside Google Play | Google's developer verification is due worldwide from January 2027. Without it, the user must first allow such apps: developer mode, a restart and a wait of 24 hours | Press and Wikipedia only: [heise](https://www.heise.de/en/news/Starting-January-2027-Google-expands-Android-developer-verification-worldwide-11534186.html), [Keep Android Open](https://en.wikipedia.org/wiki/Keep_Android_Open) |

### Options

| Option | Verdict |
|---|---|
| **Kotlin and the system's WebView** | **Chosen.** Small, works with any address and with HTTP |
| PWA | Needs HTTPS. Can be added later for iPhones |
| Trusted Web Activity | The domains are fixed when the app is built, and it needs HTTPS |
| Tauri for Android, Capacitor | Larger, for little: the Rust code of the desktop app is about the sidecar, the tray and the updater |
| GeckoView | Brings a whole browser engine |

## Decision

1. **A small Kotlin app in `android/`** shows the web UI of a server in the system's WebView. The UI
   is not in the app, so the server's version and the UI's always agree. The browser's bars are gone.
   The clock and the navigation bar stay, and the page draws behind them. The large preview hides
   them too.
2. **A list of servers.** The app starts with the last one. *Switch server* is in the web UI's *More*
   sheet, and only the app shows it.
3. **HTTP and HTTPS.** An address without `http://` or `https://` is tried with HTTPS, then HTTP. A
   saved HTTPS server never falls back to HTTP. For a certificate that Android does not trust, the
   app shows the fingerprint and asks once. It then trusts only that certificate for that server, and
   warns when it changes.
4. **Push, not a background connection.** The phone gives the server a push address, and the server
   sends the text of its `notification` events there with Web Push (RFC 8291, VAPID). This is how a
   bank's app gets its messages: no permanent notification and no connection of our own. Google sees
   when and to which phone, not the text. The server needs a way out to the internet; nothing needs
   a way in.
   - A phone without Google services uses a UnifiedPush app such as ntfy. The server's side is the
     same.
   - If push without a Firebase project does not work in A-0, every phone uses such an app.
   - A relay of our own is not built: it would be a service to run for every user.
5. **A phone gets notifications until** the user logs out on it, removes it in Settings, or changes
   the server's password. The end of a login after 30 days does not stop them. Each phone has its own
   switch for each server.
6. **The server sends push messages only to known hosts**: `fcm.googleapis.com` and `ntfy.sh`, and the
   ones that the administrator adds. Without this, any logged-in client could make the server send
   requests into its own network.
7. **Logins survive a restart of the server.** The 30 days stay. This also helps browsers.
8. **ID `hu.petidev.reframe.android`**, from the owner's domain. The desktop app gets
   `hu.petidev.reframe.desktop` ([0146](0146-desktop-identifier.md)).
9. **Android 10 or newer** (SDK 29), phones and tablets with one APK, no Android TV. The app targets
   SDK 36, which needs no permission for the local network.
10. **Only as an APK on the GitHub release**, with Reframe's version number, unverified at Google.
    The help has the steps to install it. The owner can verify later with the same signing key.
11. **M13, released as 0.14.0**, after M12. v1.0.0 waits for it.

## Consequences

- **The signing key must never be lost.** An APK with another key cannot replace the installed one:
  every user would have to uninstall. A copy is kept outside GitHub.
- The app does not update itself. It rarely has to, because the UI comes from the server.
- A new page can meet an old app, and an old server a new app. The page asks the app what it can do,
  and each works without the other's new parts.
- The fixes for Firefox and Safari are still needed: for browsers, and for iPhones.
- Reframe has a third toolchain (JDK, Gradle, the Android SDK), and the server a library for
  cryptography.
- Tapping a notification opens Reframe only if the phone can reach the server at that moment.
- Real devices: a Redmi 12 with Android 15. Android 10, Android 16 and newer, and tablets are tested
  in the emulator only.

To revisit: SDK 37 and its permission; what Google's verification asks when it reaches Europe.

## Plan changes

New `10-android-app.md` (A-0 to A-5). `08-roadmap.md` (M13, the graph, the release checklist),
`06-web-app.md` (S-10, S-11, F-26), `09-quality-and-release.md` (Q-11, Q-12), `01-scope.md`
(platforms), `README.md` (the file and the prefix `A`). `CLAUDE.md` has the prefix too.
`docs/status.md` and `docs/progress.md` list the new steps. The other plan files describe what is
built today; each step updates them when it lands.

## Follow-up (2026-12-25): the login on the phone

The plan was read again for how the login is handled. The server's part needs no change. Four points
were missing:

1. **A lost phone.** Today a restart of the server ends every login. With item 7 it does not: the
   password must be changed and the server restarted. *Remove* in the list of phones stops the messages
   only, so it says that. A button that ends every login is not built: these two steps do the same.
2. **A new phone.** On phones of some makers, `android:allowBackup="false"` stops the cloud backup but
   not a transfer from phone to phone
   ([Android](https://developer.android.com/identity/data/autobackup)). The app excludes its data from
   both.
3. **Log and inspection.** The release app logs no secret, and its page cannot be inspected.
4. **Telling the user.** The help says what the phone stores and who sees what. The licence of the
   Android SDK asks for this when an app handles logins (4.3).

Plan changes: A-2 and A-4 in `10-android-app.md`, S-10 and F-26 in `06-web-app.md`, Q-12 in
`09-quality-and-release.md`.
