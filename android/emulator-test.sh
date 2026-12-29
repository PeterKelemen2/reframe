#!/usr/bin/env bash
# Usage: emulator-test.sh API, such as 29 or 37.2: the SDK has system-images;android-API;google_apis;x86_64
# Boots a new headless emulator, starts the debug APK and runs the instrumented tests. Build first:
# ./gradlew assembleDebug assembleDebugAndroidTest
# The page of a real server in the app: app/src/androidTest/real-page-test.sh, which CI does not run.
# Every adb command names the emulator: a phone on USB is never touched.
set -euo pipefail

api=$1
port=5580
serial=emulator-$port
app=hu.petidev.reframe.android
apks=$(cd "$(dirname "$0")" && pwd)/app/build/outputs/apk
adb=$ANDROID_HOME/platform-tools/adb

on_emulator() { "$adb" -s "$serial" "$@"; }
is_listed() { "$adb" devices | grep -q "^$serial[[:space:]]"; }

if is_listed; then
    echo "$serial is running already" >&2
    exit 1
fi
# A new AVD for each run, written by hand: avdmanager knows only images that sdkmanager installed.
# Not in /tmp: the disk of the AVD grows to gigabytes.
work=$(mktemp -d "${TMPDIR:-/var/tmp}/reframe-avd.XXXXXX")
export ANDROID_AVD_HOME=$work
log=$work/emulator.log
mkdir "$work/test.avd"
printf 'path=%s\n' "$work/test.avd" >"$work/test.ini"
cat >"$work/test.avd/config.ini" <<INI
abi.type=x86_64
disk.dataPartition.size=4G
hw.cpu.arch=x86_64
hw.cpu.ncore=4
hw.lcd.density=420
hw.lcd.height=2400
hw.lcd.width=1080
hw.mainKeys=no
image.sysdir.1=system-images/android-$api/google_apis/x86_64/
tag.id=google_apis
INI
"$ANDROID_HOME/emulator/emulator" -avd test -port "$port" -no-window -no-audio -no-boot-anim \
    -no-metrics -no-snapshot -memory 2048 -gpu swiftshader_indirect >"$log" 2>&1 &
emulator=$!

stop() {
    on_emulator emu kill >/dev/null 2>&1 || kill "$emulator" 2>/dev/null || true
    wait "$emulator" || true
    rm -rf "$work"
    # The adb server lists a killed emulator as offline for a moment: the next run would refuse.
    for _ in {1..30}; do
        is_listed || break
        sleep 1
    done
}
trap stop EXIT

deadline=$((SECONDS + 600))
until [ "$(on_emulator shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; do
    if ! kill -0 "$emulator" 2>/dev/null || [ "$SECONDS" -ge "$deadline" ]; then
        tail -n 40 "$log" >&2
        echo "Android $api did not boot" >&2
        exit 1
    fi
    sleep 5
done
echo "Android $(on_emulator shell getprop ro.build.version.release) (API $(on_emulator shell getprop ro.build.version.sdk))"

# Waits until the activity on top matches.
on_top() {
    for _ in {1..60}; do
        if on_emulator shell dumpsys activity activities | grep 'ResumedActivity' | grep -q "$1"; then
            return 0
        fi
        sleep 2
    done
    return 1
}

on_emulator install -r "$apks/debug/app-debug.apk"
# The launcher can come up after sys.boot_completed, and then it covers an app started before it.
on_top Launcher || echo "no launcher on top: starting the app anyway" >&2
# Without -W, which never returns when the app crashes at its start.
on_emulator shell am start -n "$app/.MainActivity"
on_top " $app/.MainActivity" || true
# A crash just after the first frame: look again a little later.
sleep 5
on_top " $app/.MainActivity" && on_emulator shell pidof "$app" >/dev/null || {
    on_emulator logcat -d -b crash >&2
    echo "$app is not on the screen" >&2
    exit 1
}

on_emulator install -r "$apks/androidTest/debug/app-debug-androidTest.apk"
# am exits with 0 also when a test fails.
result=$(timeout 1200 "$adb" -s "$serial" shell am instrument -r -w "$app.test/androidx.test.runner.AndroidJUnitRunner")
echo "$result"
# "OK (61 tests)" counts the skipped ones: with the WebView of the Android 10 image, most of them.
skipped=$(awk '/STATUS: test=/ { sub(/.*test=/, ""); test = $0 } /STATUS_CODE: -[34]/ { print "  " test }' <<<"$result")
[ -z "$skipped" ] || printf 'Skipped: %s\n%s\n' "$(wc -l <<<"$skipped")" "$skipped"
grep -q '^OK (' <<<"$result"
