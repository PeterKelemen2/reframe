# The prototype of the Android app

Throwaway code for the questions of step A-0. The answers are in
[decision 0151](../../docs/decisions/0151-android-prototype.md). A-1 removes this folder.

Commands run in this folder, after `. ~/Android/env.sh`. `WORK` is a folder outside the repository
for the keys and push addresses. Name the device with `export ANDROID_SERIAL=...`: with more than one
connected, a command without it fails.

```sh
gradle --no-daemon assembleDebug assembleRelease     # Gradle 9.6 or newer; the key: -PspikeKey=FILE
adb install -r app/build/outputs/apk/debug/app-debug.apk

# A real server for the emulator (10.0.2.2) or a phone (adb reverse tcp:8801 tcp:8801, 127.0.0.1)
uv run python serve.py --port 8701 --auth password --password spike-pass-1
uv run python tls-proxy.py 8801 CERT KEY 8701

# The app takes commands as intents and writes what it saw to events.log on the device
./spike.sh open url https://10.0.2.2:8801/ profile one cert "https://10.0.2.2:8801=SHA256" \
    back state ime pad turn yes flush stop
./spike.sh request url https://10.0.2.2:8801/api/health sha SHA256
./spike.sh cookies profile one url https://10.0.2.2:8801/api      # names and a hash, no value
./spike.sh log 20

# JavaScript in the page (debug build)
uv run --no-project --with websockets python cdp.py @js/login1.js @js/checks.js @js/view.js

# Push
VAPID=$(uv run --no-project --with cryptography python push.py key WORK/vapid.pem)
./spike.sh permission                                             # Android's question
./spike.sh push instance one vapid "$VAPID"                       # Google
./spike.sh push instance one vapid "$VAPID" distributor io.heckel.ntfy
adb pull /sdcard/Android/data/hu.petidev.reframe.spike/files/push-one.json WORK/
uv run --no-project --with cryptography python push.py send WORK/vapid.pem WORK/push-one.json \
    "Reframe test 1" --urgency high
```

`push-one.json` has the push address and keys of one test: it stays out of the repository.
