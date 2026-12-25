#!/bin/bash
# spike.sh CMD [NAME VALUE]...: gives the spike a command (MainActivity.run), prints its new events
app=hu.petidev.reframe.spike log=/sdcard/Android/data/hu.petidev.reframe.spike/files/events.log
if [ "$1" = log ]; then adb shell "tail -n ${2:-30} $log"; exit; fi
before=$(adb shell "wc -l < $log 2>/dev/null" | tr -d '\r'); extras=(--es cmd "$1"); shift
while [ $# -gt 1 ]; do extras+=(--es "$1" "$2"); shift 2; done
adb shell am start -W -n $app/.MainActivity "${extras[@]}" > /dev/null
sleep "${SPIKE_WAIT:-2}"; adb shell "tail -n +$((${before:-0} + 1)) $log"
