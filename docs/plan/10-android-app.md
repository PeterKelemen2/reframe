# 10 — Android App

A small Android app that shows the web UI of a Reframe server
([decision 0145](../decisions/0145-android-app.md)). Milestone
[M13](08-roadmap.md#m13--android-app-0140).

## Shape

```
Android app (Kotlin)                                 reframe-server (web mode)
 ├─ server list, certificate question
 ├─ WebView ───────────── HTTP(S) + WebSocket ─────► the web UI and the API
 │    └─ bridge: switch server, downloads, push
 └─ push receiver ◄── Google or ntfy ◄── Web Push ── notification events
```

- **The app has no UI of Reframe's own features.** What the web UI can do belongs in the web UI.
- **The page talks to the app through one bridge** (a `WebMessageListener`, only for the saved
  server's origin). The page asks for its version and features first. In a browser there is no
  bridge, and the page behaves as today.
- **The page does the API calls**, also the one that registers the phone for push. The app never
  reads the login cookie.
- **Android views, no Compose.** Few libraries: AndroidX WebKit and UnifiedPush. The target for the
  APK is under 5 MB.

| | |
|---|---|
| ID | `hu.petidev.reframe.android` |
| Android | 10 or newer (`minSdk` 29), `targetSdk` 36 |
| Devices | Phones and tablets |
| Folder | `android/` |
| Distribution | The APK on the GitHub release (Q-11) |

Not planned: Google Play, F-Droid, Android TV, an iPhone app, automatic updates of the app, a
connection that stays open in the background.

## Steps

### A-0 Prototype
Before any other step of M13, and at any time before it. Throwaway code in `android/spike/` (removed by A-1;
commit `eec107ae` has it). It runs
on a real phone (the owner's Redmi 12 with Android 15) and answers:

- [ ] **Push**: a script sends a Web Push message straight to Google, and the phone shows it. Without
      a Firebase project, `google-services.json` or a relay. With the app closed, after a restart of
      the phone, after a night without use, and with Xiaomi's battery settings as they come.
- [x] Push through the ntfy app, with the same script.
- [x] A self-signed certificate that the user accepted: the page, its images, previews and the live
      progress (`wss://`) all work.
- [x] The login cookie is kept after the app is closed. Two servers at one address with different
      ports do not share it (cookies ignore the port; WebView profiles may solve it).
- [x] The page draws behind the bars with the right safe areas. The large preview takes the whole
      screen and turns it.
- [x] *Back* closes the topmost dialog, then goes back in the page, then leaves the app.
- [x] The subtitle upload opens Android's file picker, and a preset export is saved.
- [x] The size of a release APK: 0.4 MB.

The answers are in [0151](../decisions/0151-android-prototype.md). On the phone, push through Google works
with the app's process gone. It also came after days without use, the first
message two minutes late. The open box waits for a night in which the phone sleeps, off the cable: the owner
tests it later, and it does not hold up the release.

Done when: each answer is in a decision record with what was run and seen, and the plan is changed
where an answer is no.

### A-1 Project scaffold
- [x] A Gradle project with pinned versions and checksums, Kotlin, R8, Reframe's icon and name.
- [x] The version comes from the core's `__version__`, like the desktop app's. `versionCode` is
      `major × 1000000 + minor × 1000 + patch`.
- [x] CI builds it and runs its unit tests and Android's lint on pull requests that touch `android/`.
- [x] `CLAUDE.md` has the commands.

Done when: CI makes a debug APK that starts in the emulator with Android 10 and with the newest one.

### A-2 Server list
- [x] Add, rename, change and remove a server. The first start opens the form.
- [x] The app checks an address with `GET /api/health` before it saves it. Without a scheme it tries
      HTTPS, then HTTP. It shows that an HTTP connection is not encrypted.
- [x] Each failure has its own text: no answer (with a hint about the Wi-Fi, a VPN, and Android's
      *Private DNS*, which can skip a home DNS server), a server that is not Reframe, a name that
      the server does not accept (400 `request.host`, with the `REFRAME_ALLOWED_HOSTS` to set), and an
      `api_version` that the app does not know.
- [x] The app starts with the last server. A long press on the icon lists the servers, and *Manage servers*
      opens the list ([0153](../decisions/0153-android-server-list.md)).
- [x] The app's own screens look like the web UI, in light and dark: its colours, Red Hat Text, its
      fields and buttons. Not Android's DeviceDefault theme, which phone makers change.
- [x] When the server of the open page was removed, *Back* in the list opens the only server that is
      left. With several left it asks for a choice, and the next *Back* leaves the app.
- [x] Each server has a WebView profile of its own: servers at one address share cookies otherwise.
- [x] Removing a server removes its login, its certificate and its push registration. A profile in use
      can be deleted only at the next start, so its data is cleared first.
- [x] Nothing of it is in Android's cloud backup or in a transfer to a new phone. Turning the backup
      off is not enough: on some phones the transfer still copies the data. Both are excluded by rules.

Done when: tests cover the parsing of addresses such as `10.0.0.2:8765`, `[::1]:8765`,
`http://reframe.example.home` and `https://reframe.example.home/`, the order of the tries, each
failure text against a test server, and that the backup and transfer rules exclude all of the app's data.

### A-3 Certificates
- [x] For a certificate that Android does not trust, the app shows the name, the validity and the
      SHA-256 fingerprint, and asks. The answer is kept for that server only.
- [x] Another certificate later is a warning with both fingerprints. Nothing is sent before the user
      accepts it.
- [x] A certificate that Android trusts needs no question. A CA that the user installed on the phone
      counts.

Done when: tests with two self-signed certificates show the question, the silent second start and
the warning after a change; a certificate that was accepted for one server is refused for another.

### A-4 The web UI in the app
- [x] The WebView fills the window behind the status and navigation bars. Their icons follow the
      page's theme.
- [x] On Android 10, and with a WebView below 144, the page gets no full safe areas: the app keeps
      those sides free. It also makes the page smaller while the keyboard is open, and the field that
      is typed in stays in sight, also in the turned large preview.
- [x] The full screen of the large preview, *Back*, the file picker, downloads through the bridge,
      and links to other hosts in the browser. The app turns the screen for the large preview: a page
      in a WebView cannot. For *Back* the page says through the bridge when a dialog is open. *Back* from
      the first view keeps the page, as the Home button does.
- [x] Only the saved server's origin loads in the WebView, and only it gets the bridge. A redirect to
      another one is named and opens nothing ([0157](../decisions/0157-android-page-window.md)).
- [ ] The release app writes no cookie, push address or key to Android's log, and its page cannot be
      inspected over USB.
- [x] A turn of the phone, a split screen and the keyboard lose no edit. When Android has ended the
      app in the background, it opens the same view again.
- [x] When the server cannot be reached, the app shows its own screen with *Try again* and
      *Servers*. A WebView below 119 is too old (no profiles) and is named with its version.

Done when: the demo of [M11](08-roadmap.md#m11--small-screens-0120) works in the app on the real
phone, and in the emulator with Android 10, the newest Android and a tablet. With a release build, the
log of a login has no secret, and Chrome's `chrome://inspect` does not list the page (on the phone: the
emulator's debuggable Android always lists it). The Android 10 image needs a newer WebView
([0151](../decisions/0151-android-prototype.md)). A-5 checks the log again for the push address and keys.

### A-5 Notifications
Needs S-11 and F-26.

- [x] The app registers with Google Play services, or with the UnifiedPush app that the user has
      chosen, and gives the page the address and keys. A new address is registered again. Another
      UnifiedPush app changes the address of every server, so the app asks first when others have one.
- [x] A message that cannot be decrypted is dropped.
- [x] Android's permission for notifications is asked when the user turns the switch on, not at the
      start.
- [x] A message shows the server's name when there is more than one. A tap opens that server's queue.
- [x] No system notification while the app shows that server: the page has its own message. A test is shown
      all the same: the page does not hear of it ([0158](../decisions/0158-android-notifications.md)).
- [x] Without Google services and without a UnifiedPush app, the switch says what is missing. A
      UnifiedPush app that does not answer (some phones do not start it when it is closed) gets a text of
      its own.

Done when: on the real phone, with the app closed, a finished job, a failed job and "Queue finished"
each give one notification; each way of [0145](../decisions/0145-android-app.md) item 5 to stop them
does.

## Risks

| Risk | Mitigation |
|------|-----------|
| Google does not take Web Push without a Firebase project, or stops doing so | A-0 tries it first. The ntfy way uses the same server code |
| A phone maker's battery settings hold messages back | A-0 on a Xiaomi phone. The help names the setting |
| Google's verification makes the install too hard | The help has the steps. The owner can verify with the same key |
| The signing key is lost | A copy outside GitHub before the first release (Q-11) |
| WebView differs from Chrome | It is the same engine. The owner's phone and the emulator run the M11 demo in the app |
