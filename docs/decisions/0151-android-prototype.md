# 0151 — What the Android prototype showed

- Status: accepted; push to the phone while it sleeps at night is tested later and does not hold up the release; the last bullet of §7 is replaced by [0157](0157-android-page-window.md)
- Date: 2026-12-25
- Steps: A-0; decides parts of A-1 to A-5, S-11 and F-26

## Context

A-0 asks how push, certificates, cookies, safe areas, *Back* and files behave before the app is built.
A small Kotlin app (`android/spike/`, Android views, `minSdk` 29, `targetSdk` 36; A-1 removed it, commit
`eec107ae` still has it) opened the real web UI
of two real servers through TLS proxies with self-signed certificates.

| Device | Android | WebView | Play services |
|---|---|---|---|
| Emulator, newest (`google_apis`) | 17 (SDK 37) | 149.0.7827.5 | 26.32.37 |
| Emulator, oldest (`google_apis`) | 10 (SDK 29) | 74.0.3729.185, then 162.0.8239.0 | 20.24.14 |
| The owner's Redmi 12, HyperOS 2 | 15 (SDK 35) | 159.0.8154.107 | 26.49.34 |

The phone refused an install over USB (`INSTALL_FAILED_USER_RESTRICTED`) until its owner turned on *Install via
USB*. It reached the servers through `adb reverse`. An emulator's result does not count for it.

### What was seen

| Question | Emulator | Phone |
|---|---|---|
| Push through Google, no Firebase project, no relay | **Works** on 17 and 10: 201, the app decrypts it and shows a notification | **Works**: 201, decrypted within a second, and shown |
| … app swiped away (its process gone) | Works (17) | Works. The card was swiped away in the recent apps (over adb), the process ended and the app was not "stopped"; a message sent 8 s later was shown within 2 s |
| … after a restart, app not opened | Works (17) | Works. A message sent 60 s after the first unlock was shown within a second; the app had no process before |
| … forced deep doze (17) | `Urgency: high` at once; `normal` only at the wake-up | Not tried |
| … after *Force stop* | Lost, although Google says 201. After the app is opened, new ones arrive at the same address | Not tried |
| … app not opened for 2 days 17 hours | Not tried | **Works, the first one late**: shown two minutes after Google took it, a second one 2 s after. Android had put the app in its "rare" group. The phone was awake and on USB |
| … phone asleep for a night | Not tried | Not tried |
| Push through ntfy, same script | **Works** (17, ntfy 1.26.0), also with the app's process gone | **Works** (ntfy 1.25.2) while ntfy runs, also with the app's process gone. **Not when ntfy is closed**: HyperOS does not start it for the registration, and the app hears nothing |
| Accepted self-signed certificate | **Page, image, video frame, H.264 clip in a `<video>`, `fetch` and `wss://` work** (17). The same without the clip on 10 | **All of it works**, also the frame and the H.264 clip |
| Another server's certificate, same host, other port | Refused for page (17, 10), image, `fetch` and `wss://` (17) | Refused for page, image, `fetch` and `wss://`; no request reached that server |
| Login cookie after the process ends | Kept after `flush()`, or when the process ended 40 s after the login. Lost when the process ended 10 s after the login | Kept after `flush()`. Lost when the process ended right after the login |
| … after a restart | Kept (17, 10) | Not tried |
| Two ports, one profile | **The cookie is shared**: server B gets A's session | **Shared** |
| Two ports, a WebView profile each | **Kept apart**: cookie, WebSocket, frames (17, 10) | **Kept apart**: cookie, certificate, WebSocket |
| Safe areas behind the bars | Right on 17: gestures, three buttons, a cutout, both orientations. **On 10 the bottom is 0** | Right with three buttons and the cutout, upright and in the turned preview. Gestures: not tried |
| Large preview | Whole screen. `screen.orientation.lock` fails; the app must turn the screen | Whole screen, turned by the app, clear of the cutout |
| *Back* | With a message from the page: sheet, then history (17, 10), then leave (10; on 17 not pressed). Not without | Large preview, sheet, history, leave: right with the page's messages |
| Subtitle upload | Android's picker opens and the file arrives at the server (17) | Works: the same bytes arrive |
| Preset export | A `blob:` download reaches the app without its bytes. Text through the bridge is saved (17) | The same. Saved with Android's *Save* screen and with `MediaStore` |
| Release APK | 415 KB | – |

## Details and decisions

### 1. Push (S-11, A-5)

The address is `https://fcm.googleapis.com/fcm/send/<token>` (188 characters), ntfy's is
`https://ntfy.sh/up…?up=1`: the query is part of it. Messages are RFC 8291 `aes128gcm` with a VAPID signature.

| Sent to Google | Answer |
|---|---|
| Valid | 201, empty body, `Location` |
| No `TTL` | 400. Above four weeks it is cut to 2419200 |
| `Urgency` `low`, `normal`, `high` | 201. Anything else, also RFC 8030's `very-low`: 400 |
| `Topic` | 201 |
| Body of 4096 bytes (3993 of text) | 201. One byte more: 400 |
| VAPID `sub`: a web address, `mailto:`, none, or no address at all | 201 |
| VAPID `exp` more than 24 h ahead, or past; another key than at the registration | 403 |
| No VAPID | 401 |
| Unregistered, changed or invented address | 410 at once. After an uninstall: one more 201, then 410 |

ntfy.sh answers 200 to all of this. It never says 410, cuts a body over 4096 bytes so that the phone cannot
decrypt it, and names a limit of 250 messages a day.

One message with normal urgency to the open app came only after the emulator's restart, two minutes later. The
cause is not known; about 25 others took one to three seconds. The first message to the phone after 2 days 17 hours
also took two minutes, with high urgency and the phone awake. The phone's log has no try to start the app before
that, so the wait was before the app. The cause is not known either. The owner accepts such a delay.

- The server sends `TTL`, `Urgency: high`, a body of at most 4096 bytes and a signature of 12 hours with
  `https://github.com/PeterKelemen2/reframe` as `sub`. A 410 removes the phone. A phone with ntfy has to be
  removed by the user.
- The app **drops a message with `decrypted == false`**: the library hands over such bytes as they came.
- The library has one UnifiedPush app for all servers. A change of it ends every address (410), so the app
  registers every server again.
- HyperOS starts another app for a broadcast only when its *Autostart* is on, which is off as it comes. So a
  registration through a closed UnifiedPush app gets no answer at all (the system's log: "Unable to launch app").
  The app waits for a limited time and then says: open that app and try again. The help names *Autostart*.
- Right after the first start of a new device, Google refused (`AUTHENTICATION_FAILED`) until its check-in
  a minute later. The app says that it did not work and can be tried again.

### 2. Certificates (A-3)

- `onReceivedSslError` comes for the page, each image, each `fetch` and each `wss://`, before any request is
  sent. For a WebSocket its URL starts with `wss://`: the app compares it as `https://`.
- After `proceed()` WebView remembers host, certificate and error **without the port**, until the process
  ends or `clearSslPreferences()`. Another certificate on the host asks again, also under an open page (each
  retry of the live progress calls again: one question at a time). The same certificate on another port
  does not ask. A profile for each server keeps even that apart.
- `SslError.getCertificate().getX509Certificate()` (SDK 29) gives the SHA-256 on Android 10 too. The app's own
  `HttpsURLConnection` makes the same decision with its own trust manager and host name check.
- A CA that the user installed counts for both, with `<certificates src="user"/>` in the network security
  configuration (17).

### 3. Cookies (A-2, A-4)

- **Each server gets its own WebView profile** (`ProfileStore`). It needs WebView 119: Chromium's source has
  the feature in 119, not in 118.
- The app flushes the profile's cookies in `onStop`.
- A profile that was loaded in this process cannot be deleted (`IllegalStateException`). Removing a server
  clears its data at once and deletes the profile at the next start.

### 4. The oldest WebView (A-4)

The web UI was driven in old Chromium builds at phone size: in 109 the file list stays empty
(`toSorted`), 110 works with colours missing, 111 is complete. WebView 74 shows an empty page.
**The app names a WebView below 119 as too old**, so it needs no second way for the cookies.

### 5. Safe areas and the keyboard (A-4)

- From WebView 144 the page gets `env(safe-area-inset-*)`
  ([Chromium](https://chromium.googlesource.com/chromium/src.git/+show/HEAD/android_webview/docs/insets.md)).
  Below it, the app pads all sides itself (not tried).
- **On Android 10 only the top arrives**, even in WebView 162: the navigation bar covered the web UI's tabs. The
  app pads the other sides there.
- Without help the keyboard covers the buttons of a dialog. The app pads the WebView by the keyboard's height
  and gives it zero for that inset: the page gets smaller and the buttons stay. It clears only the bottom of
  the navigation bar's inset: in landscape the three buttons stay at the side, also in full screen. (Seen
  wrong on the phone; the spike's correction was not tried there.)
- **In the turned preview the phone's keyboard hides the field that is typed in** (*Go to a time*), with the
  app's padding and without: 180 px of the page are left. The page has to scroll the field into view when its
  window gets smaller.

### 6. Large preview (A-4)

`requestFullscreen` calls `onShowCustomView`: the app shows the view, hides the bars and asks for
`SENSOR_LANDSCAPE`. The page then sees a wide window and draws upright. On a tablet Android ignores the
request, and the page draws itself sideways, as in a browser that cannot turn. In the emulator, Android's own
hint about full screen took the first *Back* until *Got it* was tapped; the phone showed no hint.

### 7. *Back* (F-26, A-4)

WebView does not connect *Back* with `CloseWatcher`: without help *Back* left the app with a sheet open. The
Escape key did not close it either.

- The page tells the app when its topmost overlay opens and when the last one closes. On *Back* the app asks
  the page to close it; else it goes back in the page; else Android leaves the app.
- The app registers its *Back* callback only while one of the first two applies. Android's own animation for
  leaving works then.
- `canGoBack()` skips an entry that the page made without a tap.

### 8. Files and the bridge (F-26, A-4)

- The bridge (`addWebMessageListener`, WebView 83) is there before the page's first script and under the
  server's CSP. Its rule includes the port. A frame of the same origin gets it too: the app checks
  `isMainFrame`.
- A string takes 0.4 s for each MB, on the phone too, and blocks the page's answers for so long; 50 MB had no
  answer in 15 s there. An `ArrayBuffer` (WebView 116) of 20 MB took 0.13 s. **Text in small pieces is enough**: an
  export has a few KB.
- `ACTION_CREATE_DOCUMENT` saves without a permission and lets the user choose the place. `MediaStore` works
  too (17).

### 9. Size (A-1)

415 KB signed, with R8. Of the code the largest part is `kotlinx.coroutines`, which only the embedded
distributor needs; then the UnifiedPush connector and WebKit. 40 KB are `.proto` files of a library that the
app does not read and can leave out. AGP 9.5.3 compiles Kotlin itself; Kotlin 2.5.0 is set as a
`buildscript` dependency.

### 10. Log and inspection (A-4, A-5)

- The log of a release build's own process had no cookie, password, push address, key or message text: a login
  and a registration in the emulator, and on the phone also an arriving message. On a failed registration the
  library writes Google's answer to the log; the one seen had the error only.
- **The emulator cannot show that inspection is off.** On a debuggable Android, as in the `google_apis`
  images, WebView ignores `setWebContentsDebuggingEnabled(false)`. On the phone the release
  build's process has no inspection socket. A `google_apis_playstore` image should show the same (not tried).

### 11. Android 10 in the emulator (A-1, A-4)

Its WebView 74 has no profiles and no bridge. A newer one for x86_64 comes from Chromium's own snapshots
([Linux builds of Android](https://commondatastorage.googleapis.com/chromium-browser-snapshots/index.html?prefix=AndroidDesktop_x64/1782310/),
`SystemWebView.apk` in `chrome-android-desktop.zip`, BSD licence, `minSdk` 29). After `adb install`,
`cmd webviewupdate set-webview-implementation com.android.webview` selects it. SHA-256 of the one used:
`674911e50fe60d60b4a2cd8b641e3522355b71e02813e7c8ec3da95bb1bc31bd`. It is a development build of WebView, not
the one that phones have. The WebView of the newest image needs Android 12.

## Consequences

- Push needs no Firebase project, on the phone either, so the plan's main way stays.
- *Back* needs a message in the contract of the bridge: a server older than 0.14.0 does not send it, and there
  *Back* goes to the page's history with a dialog open.
- A phone whose WebView was never updated cannot use the app, and is told why.

Not checked: on the phone, push while the phone sleeps for a night, ntfy after a restart,
and gesture navigation; anywhere, WebView 119 to 143, a certificate with a wrong name, push through ntfy in doze, and
`MediaStore` and the upload on Android 10. On the phone the app is not exempt from Android's battery
optimizations (`isIgnoringBatteryOptimizations` is false); Xiaomi's own settings cannot be read by an app and
were left as they came.

## Plan changes

`10-android-app.md`: A-2 (profiles), A-4 (the oldest WebView, *Back*, turning, the insets, the keyboard, where
inspection is checked), A-5 (undecrypted messages, a changed UnifiedPush app), the size.
