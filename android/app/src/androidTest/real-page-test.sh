#!/usr/bin/env bash
# Usage: real-page-test.sh SERIAL, such as emulator-5580
# Runs RealPageTest on a running emulator: this branch's page from a real server, in the app. Build first:
# npm run build:web (in frontend/) and ./gradlew assembleDebug assembleDebugAndroidTest (in android/).
# Every adb command names the device, and a real phone is refused.
set -euo pipefail

serial=$1
[[ $serial == emulator-* ]] || { echo "$serial is not an emulator" >&2; exit 2; }
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)
apks=$root/android/app/build/outputs/apk
app=hu.petidev.reframe.android
port=${PORT:-8751}
password=real-page-password
adb=$ANDROID_HOME/platform-tools/adb
on_emulator() { "$adb" -s "$serial" "$@"; }

log=$(mktemp)
subtitle=reframe-$$.srt
# One processor: the demo pauses a job of a few seconds.
taskset -c 0 uv run --project "$root" python "$root/scripts/dev-server.py" --port "$port" --auth password --password "$password" \
    --fixtures multitrack,hdr10-4k --push-host push.test ${TOOLS_DIR:+--tools-dir "$TOOLS_DIR"} >"$log" 2>&1 &
server=$!
stop() {
    kill "$server" 2>/dev/null || true
    wait "$server" || true
    on_emulator reverse --remove "tcp:$port" || true
    on_emulator shell rm -f "/sdcard/Download/$subtitle" || true
    rm -f "$log"
}
trap stop EXIT
until grep -q '"event": "ready"' "$log"; do
    kill -0 "$server" || { cat "$log" >&2; exit 1; }
    sleep 1
done

# The server accepts its own loopback name only, so the emulator reaches it by that name.
on_emulator reverse "tcp:$port" "tcp:$port"
on_emulator install -r "$apks/debug/app-debug.apk"
on_emulator install -r "$apks/androidTest/debug/app-debug-androidTest.apk"
# The file picker lists what the media scanner has seen.
printf '1\n00:00:01,000 --> 00:00:02,000\nHello\n' | on_emulator shell "cat > /sdcard/Download/$subtitle"
on_emulator shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/$subtitle" >/dev/null
result=$(on_emulator shell am instrument -r -w -e class "$app.web.RealPageTest" \
    -e server "http://127.0.0.1:$port" -e password "$password" -e subtitle "$subtitle" "$app.test/androidx.test.runner.AndroidJUnitRunner")
echo "$result"
grep -q '^OK (' <<<"$result"
