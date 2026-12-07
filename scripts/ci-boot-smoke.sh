#!/usr/bin/env bash
# Run boot-smoke.sh while the emulator from CI is already up, and keep a small
# failure bundle (log tail + screenshot) for the workflow to upload.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/boot-smoke-artifacts"
mkdir -p "$OUT"

# Compile the JS bundle before boot-smoke.sh starts its 45s clock. A cold
# Metro transform on this runner eats that window, so the app is still in
# its first seconds when the gate decides it is stuck on Loading.
if ! curl -sf -o /dev/null http://127.0.0.1:8081/status; then
  echo "Starting Metro to warm the bundle…"
  (cd "$ROOT" && nohup npx expo start --no-dev --minify --port 8081 >/tmp/boot-smoke-metro.log 2>&1 &)
  for _ in $(seq 1 40); do
    curl -sf -o /dev/null http://127.0.0.1:8081/status && break
    sleep 2
  done
fi
curl -sf -o /dev/null --max-time 120 \
  "http://127.0.0.1:8081/index.bundle?platform=android&dev=false&minify=true" \
  || echo "Bundle warm-up did not finish; boot-smoke.sh will keep going."

set +e
BOOT_TIMEOUT=90 "$ROOT/scripts/boot-smoke.sh" boot_smoke
code=$?
set -e

timeout 10 adb shell getprop ro.build.version.sdk 2>/dev/null | tr -d '\r' > "$OUT/api.txt" || true
timeout 15 adb logcat -d 2>/dev/null | tail -c 120000 > "$OUT/logcat.txt" || true
if [[ -f /tmp/boot-smoke-metro.log ]]; then
  tail -c 80000 /tmp/boot-smoke-metro.log > "$OUT/metro.log" || true
fi
if [[ -f /tmp/boot-smoke-emu.log ]]; then
  tail -c 80000 /tmp/boot-smoke-emu.log > "$OUT/emulator.log" || true
fi
timeout 15 adb exec-out screencap -p > "$OUT/screen.png" 2>/dev/null || true
# Drop a screenshot that did not come out as a small PNG.
if [[ -f "$OUT/screen.png" ]]; then
  size=$(wc -c < "$OUT/screen.png" | tr -d ' ')
  if [[ "$size" -lt 32 || "$size" -gt 800000 ]]; then
    rm -f "$OUT/screen.png"
  fi
fi

# The runner waits for every process started in this step. Metro (started
# with nohup) and a live emulator keep the job open until the 30 minute
# timeout, even after the smoke test has already passed.
pkill -9 -f 'start --no-dev --minify --port 8081' >/dev/null 2>&1 || true
pkill -9 -f 'qemu-system' >/dev/null 2>&1 || true
pkill -9 -f '/emulator/emulator' >/dev/null 2>&1 || true
adb kill-server >/dev/null 2>&1 || true

exit "$code"
