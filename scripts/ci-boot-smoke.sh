#!/usr/bin/env bash
# Only run on the disposable emulator created for this job.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "${GITHUB_ACTIONS:-}" == true && "$(adb get-serialno)" == emulator-* ]]
OUT="$PWD/boot-smoke-artifacts"
mkdir -p "$OUT"
COPY="$(mktemp -d)/gymos-qa"
mkdir "$COPY"
git archive HEAD | tar -x -C "$COPY"
python scripts/qa/isolate.py "$COPY"
cp -al node_modules "$COPY/" || cp -R node_modules "$COPY/"

cleanup() {
  if [[ "$1" != 0 ]]; then
    timeout 15 adb logcat -d -s ReactNativeJS AndroidRuntime | tail -c 120000 > "$OUT/logcat.txt" || true
    timeout 15 adb exec-out screencap -p > "$OUT/screen.png" || true
    tail -c 8000 "$COPY/metro.log" || true
  fi
  kill "$receiver" "$metro" 2>/dev/null || true
  # Background emulator processes can keep the runner alive after the tests.
  timeout 10 adb emu kill || true
}
for port in 8081 18512; do
  if curl -s -o /dev/null "http://127.0.0.1:$port/"; then
    echo "Unexpected server on port $port"
    exit 1
  fi
done
python scripts/qa/receiver.py "$OUT" >"$COPY/receiver.log" 2>&1 &
receiver=$!
(cd "$COPY" && exec env CI=1 EXPO_OFFLINE=1 node_modules/.bin/expo start --no-dev --minify --localhost --port 8081) >"$COPY/metro.log" 2>&1 &
metro=$!
trap 'cleanup $?' EXIT
curl -fsS --retry 20 --retry-connrefused --retry-delay 2 http://127.0.0.1:18512/
curl -fsS --retry 30 --retry-connrefused --retry-delay 2 http://127.0.0.1:8081/status
kill -0 "$receiver" "$metro"
curl -fsS -o /dev/null --max-time 150 \
  "http://127.0.0.1:8081/index.bundle?platform=android&dev=false&minify=true"

adb reverse tcp:18512 tcp:18512
adb shell wm size 1080x1920
adb shell wm density 400
GYMOS_QA=1 BOOT_TIMEOUT=90 bash ./scripts/boot-smoke.sh boot_smoke
python scripts/qa/journeys.py "$OUT"
