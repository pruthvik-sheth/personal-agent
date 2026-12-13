#!/usr/bin/env bash
# Start the fake-world server and one Cloudflare quick tunnel. Leave it running.
#   bash bench/up.sh
# The tunnel address is written to .data/bench/tunnel.log and read by lib/kin/world.ts.
cd "$(dirname "$0")/.."
mkdir -p .data/bench
PORT="${BENCH_PORT:-8788}"
PY="${BENCH_DIR:-D:/Projects/Hackathons/bench}/personal-agent-bench/.venv/Scripts/python.exe"
trap 'kill $(jobs -p) 2>/dev/null' EXIT
"$PY" -X utf8 bench/serve.py "$PORT" > .data/bench/world.log 2>&1 &
for attempt in 1 2 3 4 5 6 7 8; do
  cloudflared tunnel --no-autoupdate --url "http://localhost:$PORT" > .data/bench/tunnel.log 2>&1
  echo "tunnel stopped (attempt $attempt), retrying"
  sleep 15
done
