# M13 task breakdown: the Android app (A-0 to A-5, S-10, S-11, F-26, Q-11, Q-12, Q-14)

Working notes of the lead for the branch `m13-android-app` (from `main` 51f4c87f). The spec is
[10-android-app.md](plan/10-android-app.md), [06-web-app.md](plan/06-web-app.md) §S-10, §S-11 and §F-26,
[09-quality-and-release.md](plan/09-quality-and-release.md) §Q-11 and §Q-12, and
[08-roadmap.md](plan/08-roadmap.md) §M13. The owner's decisions are
[0145](decisions/0145-android-app.md) with its follow-up; they are not reopened. New decision records
start at 0151. If the lead's context is summarised, this file and [status.md](status.md) are the source
of truth.

**Not in this run**: a merge into `main`, a push (but for two CI runs that the owner allows), a version
change, a release; Q-13 (ARM), Google Play, F-Droid, Android TV, an iPhone app, a PWA, a relay or
Firebase project of ours, self-update of the app, a background connection, Compose, a button that ends
every login, a screen in the app for something the web UI can do, the real signing key.

## Tasks and waves

At most three agents at once, each in its own worktree.

| Wave | Task | Model, effort | Starts after |
|------|------|---------------|--------------|
| 0 | Lead: branch, Android tools, this file | – | |
| 1 | A-0 prototype and push script | opus, high | 0 |
| 1 | S-10 logins survive a restart | sonnet, high | 0 |
| – | **The gate**: a record has A-0's answers | lead | A-0 |
| 2 | S-11 push messages on the server | opus, xhigh | gate, S-10 |
| 2 | A-1 project scaffold, CI job, Dependabot | sonnet, medium | gate |
| 3 | A-2 server list | sonnet, high | A-1 |
| 3 | F-26 the web UI's part, against a fake bridge | sonnet, high | S-11 |
| 4 | A-3 certificates | opus, xhigh | A-2 |
| 4 | Q-12a Traefik and nginx examples, run for real | sonnet, medium | – |
| 5 | A-4 the web UI in the app | opus, high | A-3, F-26 |
| 5 | Q-11 release workflow, signing, notices | sonnet, high | A-1 |
| 6 | A-5 notifications | opus, high | A-4, S-11 |
| 7 | Q-12b android.md and the other help pages | sonnet, medium | A-5 |
| 7 | R1 review: app, bridge, certificates, push, sessions, signing, login | opus, xhigh | A-5 |
| 7 | R2 review: web UI, docs, CI, each "Done when" | opus, high | A-5 |
| 8 | Fixes | sonnet, medium (texts, layout) or high (logic); opus, high (security, concurrency, design) | 7 |
| 9 | Q-14 screenshots of every screen, asked for by the owner on 2026-12-30 | opus, high | 8 |

**The gate**: wave 2 starts when a decision record answers push, certificates (page, images and
`wss://`), cookies of two ports, safe areas, *Back*, files and APK size, each with what was run and
seen. Only the push after a night without use may be open then. The two fallbacks: no push without a
Firebase project → UnifiedPush apps only (0145 item 4); logins of two ports cannot be kept apart →
ask the owner before A-2.

Merge with `--no-ff` in dependency order. The lead regenerates `frontend/src/api/schema.d.ts`
(`scripts/gen-api.sh`) after each merge that changes a model or a route. After wave 5 the lead tries
the app with the real server and the real page.

## Done when (the plan's lines, word for word)

**A-0**: each answer is in a decision record with what was run and seen, and the plan is changed
where an answer is no.

**S-10**: tests restart a server and find a session valid, an ended and an expired one invalid, and
none after a changed password.

**S-11**: tests check the encryption with the example of RFC 8291, send to a local push server, and
cover a refused host, a redirect, a 410, a 429, a server that does not answer, and a changed
password; the queue goes on in each case.

**A-1**: CI makes a debug APK that starts in the emulator with Android 10 and with the newest one.

**A-2**: tests cover the parsing of addresses such as `10.0.0.2:8765`, `[::1]:8765`,
`http://reframe.example.home` and `https://reframe.example.home/`, the order of the tries, each
failure text against a test server, and that the backup and transfer rules exclude all of the app's
data.

**F-26**: a Playwright test at phone size with a fake bridge switches the server, exports a preset,
turns the notifications on and off and logs out; without the bridge, none of it is in the page but
the list of phones.

**A-3**: tests with two self-signed certificates show the question, the silent second start and the
warning after a change; a certificate that was accepted for one server is refused for another.

**A-4**: the demo of [M11](plan/08-roadmap.md#m11--small-screens-0120) works in the app on the real
phone, and in the emulator with Android 10, the newest Android and a tablet. With a release build,
the log of a login has no secret, and Chrome's `chrome://inspect` does not list the page. A-5 checks
the log again for the push address and keys.

**Q-11**: a release has the APK, and an installed older one is updated by it on the real phone.

**A-5**: on the real phone, with the app closed, a finished job, a failed job and "Queue finished"
each give one notification; each way of [0145](decisions/0145-android-app.md) item 5 to stop them
does.

**Q-12**: a login, a preview and the live progress work through both proxies with the examples as
they are written, and a person who has not seen the app installs it with the page.

**Q-14**: its last paragraph in [09](plan/09-quality-and-release.md#q-14-screenshots-of-every-screen).

## Who owns which files

A test file belongs to the owner of the code it tests. Anything else goes to the lead in the report.
Server paths are relative to `packages/reframe-server/src/reframe_server/`.

| Task | Owns | Must not touch |
|------|------|----------------|
| A-0 | `android/spike/**`, `docs/decisions/0151-*`, the affected lines of `10-android-app.md` | everything else |
| S-10 | `login.py`, `security.py` (sessions and the text of `--set-password`), `routers/auth.py`, §S-1 and §S-10 of `06-web-app.md`, `docs/user/deployment.md` ("The password" and the sentences on a restart) | `android/**`, `frontend/**` |
| S-11 | new `push.py` and `routers/push.py`, `config.py`, `app.py` (wiring), `login.py` (the hook for a changed password), the server's `pyproject.toml`, `uv.lock`, `docker/**`, the sidecar's exclude list, §S-2's table and §S-11, `REFRAME_PUSH_HOSTS` in `docs/user/deployment.md` | `android/**`, `frontend/src/**`, `.github/**` |
| A-1 | `android/**` (it removes `android/spike/`), `.github/workflows/ci.yml`, `.github/dependabot.yml`, `scripts/stamp-version.py`, `.gitignore`, the commands in `CLAUDE.md` | `packages/**`, `frontend/**` |
| A-2 | `android/app/src/**`: the server list, its storage, address check, backup rules | the Gradle files but for a library the lead has agreed |
| F-26 | `frontend/src/**`, `frontend/e2e/**`, `docs/user/{queue,settings}.md` | `android/**`, `packages/**` |
| A-3 | `android/app/src/**`: the certificate decision, its dialogs and storage | `docs/user/deployment.md` |
| Q-12a | `docs/user/deployment.md` | `android/**` |
| A-4 | `android/app/src/**`: the WebView screen, the bridge | `.github/**`, the signing part of the Gradle files |
| Q-11 | `.github/workflows/release.yml`, `scripts/{release-workflow,release-notes,third-party-notices}.py`, `docs/release.md`, the signing and notices part of `android/app/build.gradle.kts` | `android/app/src/**` |
| A-5 | `android/app/src/**`: push, notifications | `packages/**` |
| Q-12b | `docs/user/**` but `deployment.md`'s proxy part, `README.md`, `website/**` if the page list needs it | code |
| Q-14 | `scripts/screenshots.sh`, `scripts/README.md`, `frontend/playwright.screens.config.ts`, `frontend/e2e/**`, `frontend/tsconfig.{node,e2e-page}.json`, `frontend/.gitignore`, the commands and the rule in `CLAUDE.md` | `frontend/src/**` (a fault that a picture shows goes into the report), `.github/**`, `android/**`, `packages/**` |

**One owner at a time**

| File | Who may change it |
|------|-------------------|
| `strings.xml`, `AndroidManifest.xml` | the one app step that runs: A-1, A-2, A-3, A-4, A-5 follow each other |
| Gradle files, version catalogue, verification metadata | A-1; then the running app step for a library it needs; in wave 5 **Q-11 only** (A-4 asks the lead) |
| `ci.yml`, `dependabot.yml` | A-1 |
| `release.yml` | Q-11 |
| `docs/user/deployment.md` | wave 1 S-10, wave 2 S-11, wave 4 Q-12a |

**Shared** (the lead resolves conflicts): `docs/status.md` (the row of the task's step) and the check
boxes of the task's step in the plan.

## Contracts

Checked against the code of 51f4c87f. A section is written before the wave that needs it.

### The sessions file (S-10)

- `<data dir>/sessions.json` (the config's `data_dir`, else the core's), through `JsonDocumentFile`
  (atomic, `0600`).

  ```json
  {"schema_version": 1, "sessions": [{"token_sha256": "<hex>", "ends_at": 1800000000, "password": "<id>"}]}
  ```

- `password` is the **password id**: the SHA-256 (hex) of `salt` and `hash` of the password entry in
  `auth.json`. `login.py` has it as a function of a `PasswordHash`; S-11 uses the same one. It is
  kept for each session: a login after `--set-password` on a running server must not carry the older
  sessions over the next start.
- At the start, a session is kept when its `password` is the current id and its end is in the future.
  A missing, damaged, unreadable or newer file: no session, one log line, the server starts.
- The end is wall-clock time (`time.time`). The login rate limit stays monotonic and in memory.
- A write happens at a login, a logout and a password change, off the event loop and one at a time, in
  the order of the changes. A write that fails is a log line: the login still works until the restart.
- Token and `none` mode neither read nor write the file.
- **A lost phone**: `--set-password`, then a restart. `PUT /api/auth/password` ends every session at
  once, but no screen offers it (checked: only the API types name it).

### Push messages (S-11)

New `push.py` (store, sender) and `routers/push.py`. Web mode only.

**File** `<data dir>/push.json`, `0600`, through `JsonDocumentFile`; unknown top-level fields are kept:

```json
{"schema_version": 1, "vapid_private_key": "<base64url, 32 bytes>", "login": "<login id>",
 "devices": [{"id": "<16 hex>", "name": "Redmi 12", "created_at": "…Z",
              "endpoint": "https://…", "p256dh": "…", "auth": "…", "last_result": null}]}
```

- **Login id**: password mode: the password id of S-10. Token mode: the SHA-256 of `reframe push` and the
  token (a random token of a run ends with the run, and so do its logins). `none`: `none`. It is compared at
  the start, before each message and at each route: another one removes every device. So
  `--set-password` stops the messages without a restart. `PUT /api/auth/password` removes them at once.
- The VAPID key is made at the first `GET /api/push` and stays when the devices go. A damaged file: a log
  line, the file is kept as a backup, a new key, no devices; the server starts.
- Only the process that owns the queue reads, writes and sends.

**Routes** (behind `require_auth`, tag `push`)

| Route | Answer |
|-------|--------|
| `GET /api/push` | `PushInfo {public_key, devices: [PushDevice]}`; `public_key`: base64url of the 65-byte point, no padding |
| `POST /api/push/devices` `PushRegistration {name, endpoint, p256dh, auth, id?}` | 201 `PushDevice`. `id` or the same `endpoint`: that device gets the new values and keeps its id and date; an unknown `id` makes a new device |
| `DELETE /api/push/devices/{id}` | 204 |
| `POST /api/push/devices/{id}/test` | `PushDevice` with its new `last_result`, after one try of at most 10 s |

`PushDevice {id, name, created_at, last_result: PushResult | None}`, `PushResult {at, ok, problem: DisplayText | None}`.
No answer, error, log line or event has an endpoint, `p256dh`, `auth` or the private key.

| Code | Status | When |
|------|--------|------|
| `push.not_available` | 409 | desktop mode, no cryptography library, or another process owns the queue |
| `push.address_invalid` | 422 | no `https`/`http` URL, a user name in it, a fragment, over 2048 characters |
| `push.host_refused` | 422 | the host is not in the list; the message names it and `REFRAME_PUSH_HOSTS` |
| `push.keys_invalid` | 422 | `p256dh` is no point of P-256 (65 bytes), or `auth` is not 16 bytes |
| `push.too_many_devices` | 409 | 50 are registered |
| `push.unknown_device` | 404 | |
| `push.device_gone` | 409 | the test got a 404 or 410; the device is removed |
| `auth.invalid` | 401 | a registration by a login of an earlier password: `--set-password` ends the logins of a running server only at its restart |

**`REFRAME_PUSH_HOSTS`** (`ServerConfig.push_hosts`, a JSON list as the other lists): `host`, `host:port`,
`https://host[:port]` or `http://host[:port]`, added to `https://fcm.googleapis.com` and `https://ntfy.sh`.
No port: the scheme's own port only. An entry with a path, a wildcard or a user name is a configuration
error at the start. Compared after lower case, without a trailing dot. The list is checked again before
each message: a host that the administrator removed gets nothing.

**The message**: JSON in UTF-8, encrypted as one `aes128gcm` record (RFC 8188, 8291), with a VAPID header
(RFC 8292, `sub` `https://github.com/PeterKelemen2/reframe`, `exp` at most 12 h ahead), `TTL: 86400`,
`Urgency: high`. No redirect is followed, and at most 4 KB of an answer is read.

```json
{"v": 1, "title": "Job done", "message": "Movie.mkv", "level": "success", "job_id": "…", "at": 1800000000}
```

- The fields are those of `NotificationEvent`, and `at` is the time in seconds. The encrypted body stays
  within 4096 bytes: a long `message` is cut at a character with `…`.
- The app knows the server from its own registration, so the message does not name it. An app ignores fields
  it does not know. `v` rises only when an older app would show something wrong.
- A test is `{"v": 1, "title": "Test from Reframe", "message": "", "level": "info", "job_id": null, "at": …}`.

**The sender**: one subscription to the event bus (`types={"notification"}`), one bounded queue and one task
per device, so that a slow device holds up neither the queue nor another device. One try: 10 s in all, also
when the answer comes byte by byte. Network error, 408, 429 and 5xx: up to 4 tries, with `Retry-After`
(seconds or a date) or 5 s, 30 s and 2 min; a message older than 24 h is dropped. 404 and 410 remove the
device. Any other answer: no retry, a log line with the device's name, the host and the status. The end of
the server waits at most 2 s for messages under way.

**Library**: `cryptography`, imported only when push is used. The desktop sidecar excludes it (checked in
the built folder); the size of the Docker image before and after goes into the record. HTTP: `httpx` is in
the image and the sidecar already, for the command line.

`API_VERSION` stays 2: new routes break no client.

### The bridge (F-26, A-4, A-5)

`window.reframeAndroid`, made by `WebViewCompat.addWebMessageListener` with the saved server's origin
(scheme, host, port) as its only rule. The app takes a message only when `isMainFrame` is true and
`sourceOrigin` is that origin. The page sends with `postMessage(text)` and listens to `onmessage`. Every
message is one JSON object as a string.

- **A request** of the page has an `id` (a number, unique in the page) and gets exactly one answer:
  `{"id": 7, "ok": true, …}` or `{"id": 7, "ok": false, "error": "<code>"}`. The page has the texts for the codes.
- **A notice** has no `id` and gets no answer, in both directions.
- A `type` that the receiver does not know: a request gets `unknown_type`, a notice is ignored. Unknown fields
  are ignored. A message that is no JSON object is ignored and its content never logged.

**Versions.** The page's first message:

```json
{"id": 1, "type": "hello", "bridge": 1}
{"id": 1, "ok": true, "bridge": 1, "app": "0.14.0", "features": ["back", "push", "save", "servers", "theme"]}
```

The page uses a message only when its feature is in the list. A new message means a new feature name; `bridge`
rises only when an old message changes its meaning, and then the app answers the smaller of the two numbers.

| Case | What happens |
|------|--------------|
| No `reframeAndroid` (a browser) | The page is as today |
| New page, old app | A missing feature: its control is not in the page. No answer to `hello` within 2 s: as in a browser, but a late answer still counts |
| Old page (before 0.14.0), new app | No `hello`: *Back* goes to the page's history, no switch, no downloads. The long press on the icon and the app's own screens still switch the server. The app never waits for the page |
| The page is loaded again | It says `hello` again; the app forgets the overlay state of the page before |

**Messages of the page**

| Feature | Message | Answer, errors |
|---------|---------|----------------|
| `servers` | request `switchServer` | `ok` when the app's list is shown |
| `theme` | notice `theme {"dark": true}`, at the start and at each change | the app colours the icons of the bars for it |
| `back` | notice `overlay {"open": true}` when the first overlay opens, `false` when the last one closes | |
| `back` | notice `backDone {"handled": false}` after the app's `back` | not handled: the app goes on as without an overlay |
| `save` | request `saveStart {"name", "mime", "size"}` (bytes) | shows Android's *Save* screen; `{"file": 3}`, or `cancelled`, `busy` (one at a time), `failed` |
| `save` | request `saveChunk {"file": 3, "data"}`: base64 of at most 256 KB; the next one only after the answer | `failed` ends the file and removes it |
| `save` | request `saveEnd {"file": 3}` | `ok` when all `size` bytes are written and the file is closed, else `failed` |
| `push` | the requests below | |

A file of any size gets across this way: the app holds one chunk, never the file. `name` is cut to a file name
without a path by the app too.

**Notices of the app**: `back` (close your topmost overlay), `open {"path": "/queue"}` (a tapped notification
while the page is loaded: the page's router goes there, nothing is loaded again), `pushChanged` (ask `pushState`
again). A page of the same origin only gets paths from a fixed list in the app: `/queue`.

**Push** (feature `push`). The page does the API calls; the app has no login.

| Request | Answer |
|---------|--------|
| `pushState` | `{"on": bool, "device": "<id>" or null, "publicKey": "…" or null, "way": "google" or null, "ways": [{"id": "google"}, {"id": "io.heckel.ntfy", "name": "ntfy"}], "registration": {…} or null}`. `ways` is empty: neither Google Play services nor a UnifiedPush app. `registration` is there only when the address changed and the server does not have it yet |
| `pushOn {"publicKey", "way"}` | asks Android's permission, registers, then `{"registration": {"name": "Redmi 12", "endpoint", "p256dh", "auth"}, "device": "<id>" or null}`. Errors: `permission_denied` (can ask again), `permission_blocked` (only Android's settings help), `no_service`, `no_answer` (a UnifiedPush app that says nothing for 15 s: open it and try again), `failed` (try again; also after 60 s), `busy`, `cancelled` (the user said no to the app's own question about another way) |
| `pushRegistered {"device": "<id>"}` | the server has it: the switch is on from now on |
| `pushOff` | the app unregisters and forgets the device; `ok` also when it was off |
| `pushSettings` | opens Android's notification settings of the app |

- **On**: `GET /api/push` → `pushOn` → `POST /api/push/devices` (with `device` as `id` when there is one) →
  `pushRegistered`. The server refuses: `pushOff`, and the switch stays off with the server's text.
- **Off**: `DELETE /api/push/devices/{id}` (404 is fine) → `pushOff`.
- **At each start of the page, once signed in**: `pushState`. With a `registration`: `POST` it, then
  `pushRegistered`. On, but the server's list has no such `device` or has another `public_key` (removed in
  Settings, changed password): `pushOff`. So the switch always says what the server does.
- **Log out**: *Off* first, then `POST /api/auth/logout`. An ended login (401) turns nothing off.
- **Another way** is one for the whole app: it changes the address of every server. The app marks each one, and
  each server gets its new address when its page is opened next. The page says so before the change. When
  another server has notifications, the app asks the user itself, because a page can leave its warning out.
- **A page that is not in front** opens nothing: `switchServer`, `pushSettings`, `saveStart`, and a `pushOn`
  that has to ask something, answer `failed`.

The fake bridge of F-26 (`frontend/e2e/support/`) and the real one of A-4 and A-5 follow this section. A change
goes through the lead.

### The app (A-1 to A-5)

- **Minimum WebView: 119** (profiles, [0151](decisions/0151-android-prototype.md)). Below it the app shows its
  version, what is needed and a button to the app store's page of the WebView, and no server's page.
- **Packages** under `hu.petidev.reframe.android`: `servers` (addresses, check, storage, list, form), `certs`
  (the decision and its dialog), `web` (the screen, the bridge), `push`. Plain Android views, `strings.xml` in
  English, no secret in a log line, no log of an address with a user name or query.
- **Storage**: one JSON file `servers.json` in `noBackupFilesDir`, written to a temporary file and renamed,
  through one class. A damaged file starts empty and is kept beside it. Unknown fields are kept.

  ```json
  {"version": 1, "last": "<id>", "way": "google", "vanished": ["<id>"], "servers": [
    {"id": "<uuid>", "name": "NAS", "origin": "https://reframe.example.home",
     "certificate": "<sha256 hex>" or absent,
     "push": {"device": "<id>", "publicKey": "…", "sent": true, "endpoint": "…", "p256dh": "…", "auth": "…"} or absent}]}
  ```

- **The login** is the cookie in the server's own WebView profile, `server-<id>`. The app flushes it in
  `onStop` and never reads it.
- **Removing a server**: unregister its push, clear the profile's cookies and storage, remove the entry; the
  profile goes at the next start (`vanished`). **Another address** for a server does the same with login,
  certificate and push: they belong to the origin. Another name changes nothing.
- **Backup**: `allowBackup="false"`, and `fullBackupContent` and `dataExtractionRules` that exclude every domain
  for cloud backup and for device transfer.
- **`api_version`**: the app uses only `GET /api/health`, the page and the bridge, and all three get along with
  other versions. So it accepts every whole number from 1 (`MIN_API_VERSION`) on, also newer ones. A missing,
  other or smaller value has its own text. S-11 adds routes only, so the server's number stays 2.
- **One certificate decision** (A-3, `certs`), used by the app's own requests (its trust manager and host name
  check) and by `onReceivedSslError` of the WebView:

  ```
  decide(server origin, leaf certificate, trusted by Android and right for the host) →
      Trusted | Accepted | Ask | Changed(old fingerprint)
  ```

  Accepted means that the SHA-256 of the whole leaf certificate is the one stored for this server; nothing else
  about it counts then. The origin of the failing URL (`wss` as `https`) must be the server's, else it is
  refused without a question. No answer yet is a refusal. A server whose certificate Android trusts again loses
  its stored one. `Ask` and `Changed` are one dialog at a time.
- **Cleartext** is allowed for every host, because the user names it, and CAs of the user count
  (`network_security_config`). A saved `https` server is never opened with `http`.

## Going on with M13, also on another computer

State on 2026-12-29: all code is merged into `m13-android-app` and CI is green. Not merged into `main`.
What is left:

1. **The app on the real phone** (A-4), with a signed release build and a server with a password:
   - HTTP, and HTTPS with a self-signed certificate behind a proxy of
     [deployment.md](user/deployment.md): the fingerprint is the server's, *Accept*, sign in, close and
     open the app; *Switch server*.
   - The M11 demo; the large preview and *Back*; the *Save* screen; sending a file; a link to another site.
   - Turning the phone, a split screen and dark mode keep an edit; a dark start; Wi-Fi off, then on with
     *Try again*.
   - `chrome://inspect` on a computer does not list the page. The app's own log of a login has no
     password and no `reframe_session`.
2. **The notifications on the real phone** (A-5):
   - The switch and *Allow*; *Send a test*. With the app swiped away, "Job done", "Job failed" and
     "Queue finished" come once each, and a tap opens the queue. With the app open, only the page's
     message comes.
   - ntfy as the way, with Xiaomi's *Autostart*; a second server; each way to stop them: the switch,
     *Sign out*, another password, *Remove*. The log has no push address or key.
   - A night with the phone asleep: later, it does not hold up the release (the owner).
3. **An update on the phone** keeps the servers: a newer APK with the same key over an older one.
4. Then the rows A-4, A-5 and M13 of [status.md](status.md), and [progress.md](progress.md).
5. **The owner**: the signing key ([release.md](release.md)), the owner's own test, the merge, the
   release, and the help page tried by a person who has not seen the app.

Only on the laptop, and not needed to go on:
- The throwaway key (`/var/tmp/m13/test-key.p12` and `.pass`) and the APK signed with it. The phone has
  an older test version with this key. With another key, Android refuses the update: copy the key over
  a private way, never into the repository, or the owner removes the test version first, which also
  removes its servers.
- The Android tools. Elsewhere: a JDK 21 and an SDK with the packages of the next section, with
  `ANDROID_HOME` set, then `./gradlew assembleDebug assembleDebugAndroidTest` and `emulator-test.sh`
  in `android/`.
- The scripts and proxies of the demo. The proxies are the examples of deployment.md.

### Q-14, for its agent

The spec is [09 §Q-14](plan/09-quality-and-release.md#q-14-screenshots-of-every-screen), the reasons and
measurements are in [0160](decisions/0160-screenshots-of-every-screen.md). Read first:
`frontend/e2e/a11y/{types,gate,steps}.ts`, `a11y/gate.spec.ts`, `a11y/screens/`, `phone/widths.spec.ts`,
`support/{servers,test,queueStates,builds}.ts` and `playwright.config.ts`.

One agent, one commit for each part, in this order, because each can be checked without the next:

1. Part 1 for `desktop` and `phone`, with the script and its container. Two full runs, compared byte by byte:
   go on only when each difference has a reason.
2. Part 2, and the tests of the statuses.
3. Part 3. The owner looks at the page here, before more screens come.
4. Part 4, then Part 5, then the docs.

While working, use `-g` and `--projects`; a full run only at the end of a part. A run holds the laptop's
heavy lock. A picture shows only test files, never a file of the owner.

## Android tools on the laptop

- `. ~/Android/env.sh` sets `JAVA_HOME` (Temurin 21), `ANDROID_HOME`, `ANDROID_USER_HOME`,
  `GRADLE_USER_HOME` and `PATH`. Installed: platform-tools, build-tools 36.0.0, platform 36, the
  emulator, the images `android-29` and `android-37.2` (`google_apis`, x86_64).
- `sdkmanager` of these command-line tools is the new Android CLI, which sends usage statistics:
  **do not run `sdkmanager` or `android`** (at most with `--no-metrics`). A missing package is
  downloaded from `dl.google.com` with its checksum; ask the lead. Only the licence
  `android-sdk-license` is accepted. The emulator gets `-no-metrics`.
- Stable versions on 2026-12-25: AGP 9.5.3 (needs Gradle 9.6.0 or newer), Gradle 9.9.4, Kotlin 2.5.0,
  `androidx.webkit` 1.18.0, UnifiedPush `connector` 3.3.6 and `embedded-fcm-distributor` 3.1.0.
- Large files go to `/var/tmp/m13`: `/tmp` is in memory.

## Rules for the phone

- A Redmi 12 with Android 15, over USB, only through adb. Only Reframe's own packages and what the lead
  installs for a test. Nothing else on it is read, changed or removed, also no setting: the owner does
  that. No `adb shell settings put`, `pm grant` for other apps, `logcat` without a filter on our own
  process, or screenshot while anything but our app is in front.
- The battery test runs with Xiaomi's settings as they come.
- With more than one device, every adb command names its serial (`adb -s`).
- An emulator result never counts as a result for the phone. If the phone is not there, the item stays
  open.
- Push tests go through Google and ntfy.sh: neutral test texts only. The VAPID contact is
  `https://github.com/PeterKelemen2/reframe`.
- `adb reverse` before a port is opened. The firewall is the owner's.

## Rules for the emulator and Gradle

- One heavy command at a time on the laptop, under `flock /tmp/reframe-local.lock`: an emulator, a
  Gradle build, a frontend build, a test file that encodes. One lock covers the emulator from its start
  to its end, so it never runs beside a Gradle build.
- One emulator, headless (`-no-window -no-audio -no-boot-anim -no-metrics -no-snapshot`), at most 2 GB
  of memory. Wait for `sys.boot_completed`, not for a time. End it with `adb -s SERIAL emu kill`.
- Gradle with `--no-daemon` or `--stop` afterwards, `org.gradle.jvmargs=-Xmx1536m`, no build scan.
- Look at `free -h` first: under 2.5 GB available, wait.

## The test computers

Two, called HOST here. Their SSH names are in the brief and never in a committed file.

| | Threads | Lock |
|---|---|---|
| Server, a live home server | 20 | `/tmp/reframe-remote.lock` |
| PC (`REMOTE_TESTS_WSL=Debian` before the script) | 4 | `/tmp/reframe-remote-2.lock` |

The owner may take the PC back at any time; then its tests stop at once. Nothing goes on its C: drive.

1. Only `scripts/remote-tests.sh`, nothing outside `~/reframe-tests`, no installs, no restart, no other
   container stopped.
2. One test container at a time per computer, for all agents together. Hold the lock from `setup` to
   the end:
   `flock /tmp/reframe-remote.lock sh -c 'scripts/remote-tests.sh HOST setup && scripts/remote-tests.sh HOST run "COMMAND"'`
3. The script's limits stay. Python: 4 workers, 3 for the first half of the suite. Vitest: 8.
   Playwright: chromium or firefox, not both, in 2 parts. Never two suites at once on one computer.
4. A long suite is split over both computers at the same time
   ([remote-tests.md](remote-tests.md), "Two computers at once"). It counts only if both print the same
   commit and the counts add up.
5. Long commands run in the background. A killed command leaves its container running: take the lock
   again and run `scripts/remote-tests.sh HOST stop`.
6. `setup` copies the last commit. Commit first, and check the commit it prints.
7. Read pytest's skipped count: a test that skips because a tool is missing is not a pass.
8. Exit code 75 is the script's refusal: wait, then try again.
9. `packages/reframe/tests/remote/test_shared_queue_real.py` runs alone with `-n 1`
   ([remote-tests.md](remote-tests.md)): beside other tests the container runs out of memory. Leave it out
   of every other run.
10. **Android on the server**: `~/reframe-tests/home/Android` there has the JDK, platform 36 and the build
    tools (checksums checked, same licence). `/var/tmp/m13/remote/android.sh TASKS…`, run in the worktree's
    root, builds the last commit there under the lock: APKs, unit tests and lint in 2 minutes. No emulator:
    the container has no `/dev/kvm`. The checksum file of Gradle is still written on the laptop.

11. The frontend's tests are `npx vitest run` with both projects, `unit` and `server` (244 files): the unit
    tests alone miss what breaks outside a browser.

On the laptop: lint, format and type checks, single test files, the emulator and the builds for it. What
can run on the server runs there: the laptop's memory is the bottleneck.

## Rules for every agent

- First `git merge --ff-only m13-android-app`, then `uv sync`, `npm ci --prefer-offline` in `frontend/`
  if needed, and `cp -a <main checkout>/testdata/media testdata/`.
- CLAUDE.md applies. Load the `code-comments` skill before writing code (its rules hold for Kotlin too)
  and `user-docs` before changing `docs/user/` or `README.md`.
- Build what the step says and nothing more. Reuse what is there.
- While working, run only the tests of what you changed. Run the suite of your area once before you
  report. Run independent slow parts at the same time where the limits above allow it.
- Each new test must fail when the code it covers is broken; try it once.
- Never use the owner's real Reframe data folder, settings or queue: use temporary homes and
  `scripts/dev-server.py`. Stop only processes you started, by pid.
- An edit outside the owned files goes into the report, not into the diff.
- Update the step's row in `docs/status.md`, its boxes in the plan and the help pages it makes wrong, in
  the same commit as the step.
- Commit with the step ID as scope. Never merge into another branch, never push. Never a bare
  `git stash`: worktrees share it.
- Report: what was checked and how, what was not checked, and problems found outside the task.

## Progress

| Date | What |
|------|------|
| 2026-12-25 | **Wave 0**: the branch, the Android tools (checksums checked), this file |
| 2026-12-25 | **Wave 1 launched**: A-0, S-10 |
| 2026-12-25 | **S-10 merged**: 801 server tests passed, 8 skipped (7 need a sidecar, 1 user namespaces); two faults of the lead (no password check at the start, no shield around the write) were caught. The function for the password id is `login.password_id(record)`. The steps for a lost phone: `docs/user/deployment.md#a-lost-phone` |
| 2026-12-25 | **For R1**: two servers with password mode on one data folder overwrite each other's `sessions.json`; a logout on one can come back after a restart |
| 2026-12-25 | **A-0 merged, Partial**: every question is answered in the emulator ([0151](decisions/0151-android-prototype.md)). Google takes Web Push without a Firebase project, one accepted certificate covers images and `wss://`, a WebView profile per server keeps the logins of two ports apart (from WebView 119), the APK has 0.4 MB. **The gate is closed**: nothing has run on the phone yet |
| 2026-12-25 | The contracts of the bridge and the app, before the phone's answers; checked again at the gate |
| 2026-12-25 | **The phone answers**: Google without a Firebase project (0.6 s), one certificate for everything, two ports apart, safe areas, *Back*, files, a release build's log and inspection. ntfy works too, but HyperOS does not start a closed ntfy for a registration. Open: a swipe, a restart, the night |
| 2026-12-25 | **The gate is open**: on the phone, push through Google also came after a swipe and after a restart with the app not opened ([0151](decisions/0151-android-prototype.md)). Only the night is open. F-26 got one line: the field being typed in stays in view above the keyboard |
| 2026-12-25 | **Wave 2 launched**: S-11, A-1 |
| 2026-12-28 | **Push after 2 days 17 hours without use**: it comes, the first message two minutes late, the next in 2 s. The phone was awake and on USB, so a night asleep off the cable is still open |
| 2026-12-28 | **The owner**: the test with the phone asleep comes later and does not hold up the release; a delay of two minutes is acceptable |
| 2026-12-28 | **The owner**: ntfy stays as the way for phones without Google services; no connection of the app's own |
| 2026-12-28 | **A-1 merged, Partial** until CI has run. The wrapper has Gradle's published checksums; the APKs, 2 unit tests and lint pass on the merged branch; the release APK (unsigned, empty app) has 21 KB. The CI cache list lacked the Gradle files: fixed with a test. A library is added as `CLAUDE.md` says, with an empty Gradle home. For Q-11: the CI job does not build the release APK, so a fault of R8 shows only there |
| 2026-12-28 | **A-2 launched**, S-11 goes on |
| 2026-12-28 | **First push of the branch** (61745d68), allowed by the owner. The Android job passed on GitHub in 5 minutes, both emulators included. **A-1 is done** |
| 2026-12-28 | **S-11 merged**. Read line by line; three faults of the lead (no host check and no password check before a message, a 410 ignored) are caught. A message encrypted and signed by the server's own code went through Google to the phone and was decrypted there, about half a minute late. `cryptography` 51.0.1: the image's download grows by 5.8 MB, the sidecar has the same files. A server that reaches the internet only through a proxy sends no messages ([0152](decisions/0152-push-messages-and-cryptography.md)). `testing/reframe_testing/push_service.py` has a fake phone and push service for F-26 and A-5 |
| 2026-12-28 | **For F-26 and A-5**: every push route can answer `503 auth.no_password`; a new registration clears `last_result`; `REFRAME_*` variables do not get through `scripts/dev-server.py` |
| 2026-12-28 | **F-26 and Q-12a launched**, A-2 goes on. Q-12a depends on nothing, and `deployment.md` is free |
| 2026-12-28 | **S-11 merged, tests on the server** (58e2b63d): 2463 passed, 15 skipped (8 need a sidecar, 3 cargo, 2 Windows, 1 `desktop/node_modules`, 1 user namespaces). Two tests of `test_shared_queue_real.py` failed in that run, as on `main` in M12: the container's memory. Alone with one worker all 10 pass. The rest of the core suite has not run yet |
| 2026-12-28 | **Android builds, unit tests and lint run on the server too** (the owner asked for it): `BUILD SUCCESSFUL` in 2 minutes for 1dcc65ef |
| 2026-12-28 | **A-2 merged**. All of its Kotlin read. HTTP is tried only when nothing speaks TLS, never because of a certificate, and takes a second tap; no redirect is followed; *Manage servers* in the long press ([0153](decisions/0153-android-server-list.md)). `org.json` is a library of the unit tests only. The release APK (unsigned) has 162 KB |
| 2026-12-28 | **For A-3**: `ReframeApp.serverCheck()` and `ServerCheck(secure = …)` are the place; `Failure.Untrusted` has no certificate yet; `ServerStore` needs accessors |
| 2026-12-28 | **For A-4**: `WebActivity` is a stand-in. A change of light and dark or of the font size makes the screen again and loads the page again. An address changed and changed back under the open page: the login is cleared, the page is not loaded again. Links are not limited to the origin |
| 2026-12-28 | **For A-5**: `Phone.forget` in `ReframeApp.kt` runs before the list changes; a tapped notification uses `ACTION_OPEN` |
| 2026-12-28 | **A-3 launched**, F-26 and Q-12a go on |
| 2026-12-28 | **Q-12a merged**: nginx 1.30, Traefik 3.8, bare and in Docker, HTTP and HTTPS, each example copied out of the page and tried in Chromium: login, preview, a 42 MB upload, 90 s of live progress, the login limit for each client. The set-up for A-3 and the demo is in `/var/tmp/m13/q12a` (outside the repository). Not tried: a proxy on another computer, IPv6, Firefox |
| 2026-12-28 | The owner allowed an early version on the phone: A-2's release build with a throwaway key (`/var/tmp/m13/test-key.p12`; the next test versions use it too, so they can update it) |
| 2026-12-28 | **Q-11 launched** early: it needs only A-1. It may add `assembleRelease` to the Android job of `ci.yml` |
| 2026-12-28 | **F-26 merged**, read in full. On the server: 2914 unit tests, the browser tests in all five projects (763 passed, 41 skipped: screens or touch tests that a project does not have). No deviation from the contract. It has met only the fake bridge |
| 2026-12-28 | **For A-4**, from F-26: a new `hello` is a new page: no overlay is open, and an open file is dropped. There is no message that ends a file early, so a file that failed or was left is dropped by the app. A chunk has 192,000 bytes. `openExternal` uses `window.open`. `open` takes `/`, `/queue`, `/presets`, `/activity` and `/settings`. **For A-5**: `publicKey` goes back exactly as it came; the page waits 5 s for `pushState`, 5 min for `pushOn`, 10 s for the others; another way while on sends `pushOn` at once |
| 2026-12-28 | **The merged F-26**: 15 files of the frontend's tests against a real server could not load (`window` outside a browser); the agent had run the unit tests only. Fixed (76228985): all 3023 tests in 244 files pass on the server. Three faults of the lead (a logout that does not forget the phone, a registration after a logout, a failed chunk) are caught. The bridge is in the web bundle only |
| 2026-12-28 | **Q-11 merged, Partial**. Gradle builds without a secret, a second job signs with the build-tools alone, and the sources release waits for it, so a wrong key stops the run before anything is published. **From now on every release needs the owner's key**: the two secrets of the environment `release`, and the certificate's SHA-256 in `docs/release.md` (`not set` today). Missing: that key, a run on GitHub, the update on the phone |
| 2026-12-28 | **For A-4**: the APK has `assets/THIRD_PARTY_NOTICES`; the list of servers needs a line that shows it. **For A-5**: UnifiedPush's notices come by themselves; whether R8 misses classes of `tink` is not tried |
| 2026-12-28 | Two agents' emulators met on port 5580. A script that ends an emulator first checks that it is its own, and the laptop's lock covers the emulator from start to end |
| 2026-12-28 | **A-3 merged**, all of its certificate code read. One `decide` for the app's requests and the WebView: the SHA-256 of the whole certificate, for scheme, host and port. WebView itself takes an accepted certificate for every port of the host until the process ends, so the app clears that memory after each yes ([0155](decisions/0155-android-certificate-memory.md)). A connection that is open when the certificate changes can live on |
| 2026-12-28 | **For A-4**, from A-3: a refused main page has no `onReceivedError`; `refused` is the signal. "Trusted again" is inferred from WebView's silence since the start of the process, so the app must not restore a saved WebView state (a page from the cache opens no connection). *Accept* gets a short delay: the warning can come over a page in use, under a finger that is about to tap |
| 2026-12-28 | **For Q-12b**: the help shows how to read a certificate's fingerprint on the server, with the command of the app's dialog |
| 2026-12-28 | **A-4 launched**, alone |
| 2026-12-28 | **The merged A-3**: 71 unit tests, lint, the release build, and 23 instrumented tests with Android 17 and 10 (there 9 skip: WebView 74). Two faults of the lead are caught: an acceptance without its origin (2 unit tests), and WebView's memory not cleared (2 tests with a real WebView) |
| 2026-12-29 | **A-4 merged**, all of its app code read. From the lead, with tests: *Back* from the first view keeps the page and its edits ([0157](decisions/0157-android-page-window.md)); a save that never began does not delete the file that the user chose to replace; the wide layout and Help keep clear of a tablet's bars. The demo on the real phone is open |
| 2026-12-29 | **For A-5**, from A-4: `push` joins `FEATURES` and `request` in `web/Bridge.kt`; `notify` needs fields for `open`. `onNewIntent` keeps the page of the same server, so a tapped notification sends `open`. `ManifestTest` allows only INTERNET |
| 2026-12-29 | **For R1 and R2**: the *Manage servers* shortcut makes Android clear the task, and a page's unsaved edits with it. In landscape on a phone the label "Sources" touches its border |
| 2026-12-29 | **A-5 launched**, alone |
| 2026-12-29 | **The merged A-4** (7343d64c): 109 unit tests, lint and the release build; all 54 instrumented tests with Android 17 and with 10 (WebView 162), those that need a server skip; the Python suite (9292 passed, 36 skipped, and the 10 of `test_shared_queue_real.py` alone); 3023 frontend tests; the browser tests in `chromium`, `firefox` and `phone`. Two faults of the lead (*Back* ends the page, a save that never began always deletes the file) are caught. `webkit` was cut off |
| 2026-12-29 | **The owner stopped all agents.** A-5 is unfinished on its own branch; c9deeccf has its state and what was left |
| 2026-12-29 | **The work goes on**: the same A-5 agent, on its own branch. The lead repeats the checks of A-4 that were cut off (`webkit`, `phone-webkit`, the large view alone, "an empty file is kept") |
| 2026-12-29 | **A-4, the rest of the checks**: `webkit` (173 passed, 9 skipped) and `phone-webkit` (8 passed, 14 skipped) on the server; the large view alone on a new device; "an empty file is kept" is caught. Only the real phone is open |
| 2026-12-29 | **A-5 merged**, all of its app code read ([0158](decisions/0158-android-notifications.md); it has the additions to the contract). Found in the review: an empty notification of a server whose last message made room for others, on Android 10; its test then showed that a burst lost "Queue finished" there. The signed release APK has 445 KB. The page's text for another way that did not answer was wrong (the switch is still on): fixed with a test |
| 2026-12-29 | **For R1 and R2**: no test covers `WebPage.isClosed`. `RealPageTest.queueAFileFollowItAndSeeEveryView` failed once on Android 17: after *Pause* at 0.0 % the job stayed "running"; three runs after that passed. The lead looks into it |
| 2026-12-29 | **Wave 7 launched**: Q-12b, R1, R2 |
| 2026-12-29 | **The *Pause* failure**: the queue paused in 63 of 63 tries at random moments after the start, on one busy processor. The first figures of a job push the card's buttons down, so the tap missed; the test waits for them now |
| 2026-12-29 | **R2 reported**: no blocker. Major: in the desktop app's Settings every user sees a red error about phones (reproduced); most of M13 has not run on GitHub (the second push). Being fixed on a branch: that error, the lost keyboard focus in the phone settings, "Sources" at its border. Fixed by the lead: the Android job's filter, skipped tests are named, old statements in the status files. After R1: *Manage servers* drops edits, a server's old default name, *Next* on the keyboard |
| 2026-12-29 | **R1 reported**: no blocker. Major, seen in the code and in `PushTest`: the page of one server can change the way for all of them, and the others' notifications stop without a word. On a branch now: the app asks first; deeply nested JSON; a form sent to another address; screens opened out of sight; a test for `isClosed`; and R2's three points of the app. Fixed by the lead, each with a test that failed before: a login of the old password registers no phone; no third-party action in a job with the Android key ([0156](decisions/0156-android-release-signing.md)). Two password servers on one data folder: the help says not to |
| 2026-12-29 | **Q-12b merged**, read in full. Google's pages say "2027", not January; its steps for unverified developers are from its help pages and not tried on a phone. `RealPageTest` passes on Android 17 and 10 with the changed *Pause* step |
| 2026-12-29 | **Wave 8 launched**: the app's fixes (opus, high), the page's fixes (sonnet, high) |
| 2026-12-29 | **Wave 8 merged**. The page: no list of phones in the desktop app, the keyboard focus stays, the workspace's parts are not cut with large text, a no to the app's question is no error. The app, all code read: it asks before one server's page changes the way of all, and R1's and R2's other points of the app; each new test but one was seen to fail on the old behaviour. Not changed: a foreign page that a form opened stays loaded behind the app's notice, without the bridge |
| 2026-12-29 | **The final checks**, first round, found one fault: the desktop app passed `REFRAME_PUSH_HOSTS` on to its own server. Fixed; its own test had caught it |
| 2026-12-29 | **The final checks**, second round (0cf70207). On the server: Python (4636 + 4663 passed, and the 10 of `test_shared_queue_real.py` alone), 3036 frontend tests, the browser tests in all five projects (776 passed). The app: 140 unit tests, lint, the signed release build (449 KB; another certificate is refused), all 72 instrumented tests with Android 17 and 10, `RealPageTest` with both |
| 2026-12-29 | **Second push of the branch** (0cf70207), allowed by the owner. 21 of 24 jobs passed, also Android, the browser tests and the desktop smoke tests on Linux and Windows. Three Python jobs failed, each because of a test and not the app: 100,000 brackets are not deep enough for every Python build (954f7472); the test of cancelled probes took one of ffmpeg's background calls for a probe (86605f9e, older than M13); the end of a part lay inside a snapshot file, which M13's new tests moved there (8b823691, [0104](decisions/0104-faster-ci-test-runs.md)). They have not run on GitHub yet |
| 2026-12-29 | **The demo in the emulator**, with the signed release build (0cf70207) against real servers with a password: HTTP, and HTTPS with a self-signed certificate behind nginx and behind Traefik. *Android 17, a phone*: an older APK updated by this one kept its server; items 1 to 5 passed. The message of a finished job came through Google with the app's process gone, also after a restart of the server; after *Sign out* none came. *A tablet with Android 17*: one server behind Traefik, a job, its message with the process gone, the tap, *Sign out*. *Android 10 (WebView 162)*: the same, and the restart of the server. The logs of the phone and of Android 10 have no password, session, push address or key. Items 1 to 5 on the real phone are open |
| 2026-12-29 | Seen in the demo, and the same in `main`: *Save outputs in …* leaves the error of the open file (known from M11); `deployment.md` says that it corrects the job |
| 2026-12-29 | **Third push of the branch** (d0d53a82), allowed by the owner. The three fixes hold: Windows is green, 22 of 24 jobs passed. Two others failed, again because of a test: a try of 0.2 s ended before the test's push service had read it (e527af5b), and the accessibility gate took the shift by one line, when the list of phones arrives, for a smooth scroll. Both failures were provoked on the laptop and are fixed. They passed in the fourth run |
| 2026-12-29 | **Fourth push of the branch** (790f3f87), allowed by the owner. 23 of 24 jobs passed. The Windows job that failed showed a real fault, older than M13: on a busy Windows PC a killed x265 encode stayed for about 4 to 5 s, so a cancelled job ended late and the desktop app's server missed its limit of 5 s. Measured on a real Windows 10 PC: the stop failed in 10 of 10 tries under load, and in none of 7 with the fix (90025f14; `testdata/README.md`, "A killed FFmpeg on a busy Windows PC"). The tests of the tools and the queue pass there. One start of the whole test beside 8 busy processes failed after 135 s; the cause was not recorded, probably a time limit of the test's own start. The fix passed on GitHub in the fifth run |
| 2026-12-29 | **Fifth push of the branch** (fd9f52b4). The owner allowed the pushes until CI is green. 23 of 24 jobs passed, Windows too. The Android job failed: the tests' own TLS server closed a TLS socket from another thread at the end of its handshake, which crashes the process on Android 10. The app does not do that in a way that can end it: its request runs in a task that keeps the error. Provoked in the emulator with the old test server; 3000 tries passed with the new one, where only the thread of a connection closes it. After that all instrumented tests passed with Android 10 and 17 |
| 2026-12-29 | **CI is green** (cb726950, [run](https://github.com/PeterKelemen2/reframe/actions/runs/52615727700)): all 24 jobs passed on Ubuntu, Windows and Android. Open before the merge: the demo and the notifications on the real phone, and the owner's own test |
| 2026-12-30 | **Q-14 planned** (screenshots of every screen), asked for by the owner. No code yet |
| 2026-12-30 | **Q-14 built** by the lead. Found on the way: PrimeVue leaves its "enter" class on the mask of an open dialog; Playwright's own threshold misses a navy button that turns blue; 13 of 264 pictures were taken while the page still loaded. Open: a run on another day, the owner's look |
| 2026-12-30 | Seen by Q-14, a fault of the app: in *Check group* a popover can open in the window's corner when the table is drawn anew between the click and the popover. Also with it open: a wrong season number moved it there. Fixed: it follows its button, and a test in flow 2 covers it |
| 2026-12-30 | The user on the phone: the tint of a tap was abrupt, late and too long. It starts at the touch now and fades on time ([0161](decisions/0161-a-tint-that-does-not-wait.md)). The radii are smaller, 5 to 14 px ([0159](decisions/0159-smooth-corners.md)) |
| 2026-12-30 | The user on the phone: the main views open slowly. Workspace, Queue and Presets stay mounted now: back to Workspace takes about 250 ms instead of 800 at a phone's speed ([0162](decisions/0162-views-that-stay.md)) |
