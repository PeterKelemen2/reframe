#!/usr/bin/env bash
# Run the test suites of the committed code on another Linux computer, over SSH, in a container.
# See docs/remote-tests.md.
#   scripts/remote-tests.sh HOST setup                      copy HEAD, install what it needs
#   scripts/remote-tests.sh HOST run 'COMMAND'              run COMMAND in the repository's root
#   scripts/remote-tests.sh HOST e2e PROJECTS PARTS [ARG…]  the browser tests in PARTS at once
#   scripts/remote-tests.sh HOST stop                       stop the containers of these tests
#   scripts/remote-tests.sh HOST clean                      remove everything it made there
# REMOTE_TESTS_CPUS (default 16) and REMOTE_TESTS_MEMORY (default 4500m) limit the container.
# REMOTE_TESTS_GPU=1 gives it the NVIDIA card.
# REMOTE_TESTS_WSL=Debian: HOST is a Windows computer, and the tests run in that WSL distribution.
# setup, run and e2e exit with 75, before they change anything, when the computer is not free.
set -euo pipefail

usage() { sed -n '4,12s/^# *//p' "$0" >&2; exit 2; }
[ $# -ge 2 ] || usage
host=$1 action=$2
shift 2
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
playwright="$(sed -n 's/.*"@playwright\/test": "\([0-9.]*\)".*/\1/p' "$root/frontend/package.json")"
cpus=${REMOTE_TESTS_CPUS:-16} memory=${REMOTE_TESTS_MEMORY:-4500m} gpu=${REMOTE_TESTS_GPU:-}
wsl=${REMOTE_TESTS_WSL:-}
gpu_options=
[ -z "$gpu" ] || gpu_options='--gpus all -e NVIDIA_DRIVER_CAPABILITIES=compute,video,utility'
# The other programs on the host keep about 1 GB when the container uses all of its memory.
min_available_kb=5500000

# The keep-alive ends a lost connection within a minute; ssh alone waits for many.
on_host() {
  local command=$1
  # Base64: cmd.exe and wsl.exe would change the quotes, variables and pipes of the command.
  [ -z "$wsl" ] || command="wsl -d $wsl --exec bash -c \"source <(echo $(printf 'cd; %s' "$1" | base64 -w0) | base64 -d)\""
  ssh -o BatchMode=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 "$host" "$command"
}

require_free_host() {
  on_host "running=\$(docker ps --filter name=^reframe-tests- --format '{{.Names}} ({{.Status}})') || exit 1
    if [ -n \"\$running\" ]; then
      echo \"Another test container runs on $host: \$running\"
      echo 'Wait until it ends. If it is left over from a command of yours that was stopped, run: scripts/remote-tests.sh $host stop'
      exit 75
    fi
    available=\$(awk '/^MemAvailable:/ { print \$2 }' /proc/meminfo)
    if [ \"\$available\" -lt $min_available_kb ]; then
      echo \"$host has \$((available / 1000)) MB of memory available; the tests need $((min_available_kb / 1000)) MB so that its other programs keep enough.\"
      echo 'Try again later. Do not stop other programs on it.'
      exit 75
    fi
    [ -n '$gpu' ] || exit 0
    sessions=\$(nvidia-smi --query-gpu=encoder.stats.sessionCount --format=csv,noheader) || exit 1
    if [ \"\$sessions\" != 0 ]; then
      echo \"Another program encodes on the NVIDIA card of $host (\$sessions sessions). Try again when it has ended.\"
      exit 75
    fi" >&2
}

# The command comes on stdin, so no shell on the way reads its quotes.
in_container() {
  on_host "cmd=\$(cat); cpus=\$(nproc); [ \$cpus -le $cpus ] || cpus=$cpus; exec docker run --rm --init --name reframe-tests-run $gpu_options \
    --user \$(id -u):\$(id -g) --cpus \$cpus --cpu-shares 128 \
    --memory $memory --memory-swap $memory --shm-size 1g --pids-limit 4096 \
    -v \$HOME/reframe-tests:/w -v \$HOME/reframe-tests/tmp:/tmp -w /w/repo -e HOME=/w/home \
    reframe-tests bash -o pipefail -c \"\$cmd\"" <<EOF
export PATH=/w/home/.local/bin:\$PATH
for bin in /w/repo/.tools/ffmpeg/default-linux-x64/*/bin; do
  [ -d "\$bin" ] && export REFRAME_TEST_TOOLS_DIR="\$bin" PATH="\$bin:\$PATH"
done
$1
EOF
}

setup() {
  local uv
  uv="$(uv --version | cut -d' ' -f2)"
  on_host 'mkdir -p ~/reframe-tests/home ~/reframe-tests/tmp ~/reframe-tests/logs'
  git -C "$root" bundle create -q - HEAD | on_host 'set -e; cd ~/reframe-tests; cat > code.bundle
    [ -d repo ] || git init -q repo
    cd repo; git fetch -q ../code.bundle HEAD; git checkout -q --force --detach FETCH_HEAD
    git log -1 --oneline'
  # What the tests need besides the browsers: without MKVToolNix, zsh and fish some skip, and one needs xz.
  on_host 'docker build -q -t reframe-tests -' <<EOF
FROM mcr.microsoft.com/playwright:v$playwright-noble
RUN apt-get update -qq \
 && apt-get install -y -qq --no-install-recommends mkvtoolnix xz-utils zsh fish >/dev/null \
 && rm -rf /var/lib/apt/lists/*
EOF
  in_container "set -e
[ \"\$(uv --version 2>/dev/null | cut -d' ' -f2)\" = $uv ] \
  || curl -LsSf https://astral.sh/uv/$uv/install.sh | sh 2>&1 | tail -1
uv sync -q --frozen
bin=\$(uv run --no-project python scripts/fetch-tools.py --build default)
PATH=\"\$bin:\$PATH\" uv run python scripts/make-testdata.py | tail -1
cd frontend && npm ci --no-audit --no-fund --loglevel=error"
}

# Each part has its own checkout: a run builds frontend/dist, and would empty another run's.
e2e() {
  local projects=$1 parts=$2
  shift 2
  in_container "
head=\$(git rev-parse HEAD)
for k in \$(seq $parts); do
  part=/w/part\$k
  if [ -d \$part ]; then git -C \$part checkout -q --force --detach \$head
  else
    git worktree add -q --detach \$part \$head
    ln -s /w/repo/frontend/node_modules \$part/frontend/node_modules
    ln -s /w/repo/testdata/media \$part/testdata/media
    ln -s /w/repo/.tools \$part/.tools
  fi
  (cd \$part && uv sync -q --frozen)
done
run() {
  log=/w/logs/e2e-$projects-\$1.log start=\$SECONDS
  cd /w/part\$1/frontend
  E2E_PROJECTS=$projects E2E_SHARD=\$1/$parts REFRAME_E2E_PORT=\$((8840 + 10 * \$1)) \
    npx playwright test $(printf '%q ' "$@")> \$log 2>&1
  code=\$?
  echo \"part \$1: exit \$code, \$((SECONDS - start)) s\"
  grep -aE '✘|^ +[0-9]+ (passed|failed|skipped|flaky|did not run)' \$log
  return \$code
}
for k in \$(seq $parts); do run \$k & jobs=\"\$jobs \$!\"; done
failed=0
for job in \$jobs; do wait \$job || failed=1; done
exit \$failed"
}

case "$action" in
  setup) require_free_host; setup ;;
  run) [ $# -eq 1 ] || usage; require_free_host; in_container "$1" ;;
  e2e) [ $# -ge 2 ] || usage; require_free_host; e2e "$@" ;;
  stop) on_host 'docker ps -q --filter name=^reframe-tests- | xargs -r docker stop' ;;
  clean)
    on_host 'docker ps -q --filter name=^reframe-tests- | xargs -r docker stop
      rm -rf ~/reframe-tests; docker image rm reframe-tests'
    ;;
  *) usage ;;
esac
