#!/usr/bin/env bash
# Take a picture of every screen of the web UI and compare each with an earlier one.
# See frontend/e2e/screens/README.md.
#   scripts/screenshots.sh [OPTIONS] [-- ARG…]  take the pictures; ARG goes to `playwright test`, as -g "queue"
#   scripts/screenshots.sh --keep [ID…]         the last pictures, or those of the screens ID, are the ones to compare with
# --projects desktop,phone,tablet,compact,sandbox  only these sizes
# --host-browser                                   without Docker: the Chromium of `npx playwright install`
# REFRAME_SCREENS_PORT (default 8790) is the first of seven ports.
# Exit code: 0 nothing changed, 1 a picture changed or a screen failed, 2 it could not run.
set -euo pipefail

usage() { sed -n '4,9s/^# *//p' "$0" >&2; exit 2; }
fail() { echo "$1" >&2; exit 2; }

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root/frontend"
[ -d node_modules/@playwright/test ] || fail "Run npm ci in frontend/ first"
version="$(sed -n 's/.*"@playwright\/test": "\([0-9.]*\)".*/\1/p' package.json)"
image="mcr.microsoft.com/playwright:v$version-noble"
first_port=${REFRAME_SCREENS_PORT:-8790}
browser_port=$((first_port + 6))
container=
runner=

exec 9>/tmp/reframe-screens.lock
flock -n 9 || fail "Another run of scripts/screenshots.sh is going on"

host_browser=
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) shift; exec node e2e/screens/cli.ts keep "$@" ;;
    --projects) [ $# -ge 2 ] || usage; export REFRAME_SCREENS_PROJECTS=$2; shift 2 ;;
    --host-browser) host_browser=1; shift ;;
    --) shift; break ;;
    *) usage ;;
  esac
done

command -v uv >/dev/null || fail "uv is missing: the pictures need a reframe-server"
for media in multitrack.mkv letterbox.mkv Anime.Show.S01.BluRay.x264-GRP; do
  [ -e "../testdata/media/$media" ] || fail "No test media. Run: uv run python scripts/make-testdata.py"
done

export REFRAME_SCREENS_BROWSER="$image"
[ -z "$host_browser" ] || REFRAME_SCREENS_BROWSER="the host's Chromium, Playwright $version"
node e2e/screens/cli.ts check-browser "$REFRAME_SCREENS_BROWSER" || exit 2

# The lock is held, so these are left over from a run that was killed.
rm -rf /tmp/reframe-screens-{desktop,phone,tablet,compact,sandbox,builds-desktop,builds-web}

finish() {
  if [ -n "$container" ]; then docker stop -t 2 "$container" >/dev/null || true; fi
}
trap finish EXIT
trap '[ -z "$runner" ] || kill -INT "$runner" 2>/dev/null || true' INT TERM HUP

if [ -z "$host_browser" ]; then
  docker info >/dev/null 2>&1 || fail "Docker does not run. Without it: scripts/screenshots.sh --host-browser"
  docker rm -f reframe-screens-browser >/dev/null 2>&1 || true
  container="$(docker run -d --rm --init --ipc=host --network host --user pwuser --name reframe-screens-browser \
    -v "$PWD/node_modules:/pw/node_modules:ro" -w /pw "$image" \
    node node_modules/playwright/cli.js run-server --port "$browser_port" --host 127.0.0.1)"
  for _ in $(seq 100); do
    if (exec 3<>"/dev/tcp/127.0.0.1/$browser_port") 2>/dev/null; then ready=1; break; fi
    sleep 0.2
  done
  [ -n "${ready:-}" ] || fail "The browser's container does not answer on port $browser_port"
  export PW_TEST_CONNECT_WS_ENDPOINT="ws://127.0.0.1:$browser_port/"
fi

node node_modules/@playwright/test/cli.js test -c playwright.screens.config.ts "$@" 9>&- &
runner=$!
code=0
# A signal ends `wait` early, and the runner still has its servers to stop.
while :; do
  wait "$runner" && code=0 || code=$?
  kill -0 "$runner" 2>/dev/null || break
done
exit "$code"
