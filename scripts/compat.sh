#!/usr/bin/env bash
# Run the same probe in CPython and in headless Chromium (Pyodide), then compare.
# Usage: scripts/compat.sh [limit]   (no limit = whole corpus, ~4 min CPython + ~7 min browser)
# Exit code is non-zero when any fingerprint differs.
set -euo pipefail
cd "$(dirname "$0")/.."
LIMIT=${1:-}
PORT=${PORT:-8765}
mkdir -p out
python3 scripts/serve.py "$PORT" > out/serve.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 1
kill -0 $SERVER 2>/dev/null || { echo "server failed to start on port $PORT (in use?)"; cat out/serve.log; exit 1; }
echo "== CPython"
vendor/venv-cpython/bin/python probe/probe.py vendor/corpus out/cpython.json $LIMIT 2> out/cpython.stderr.log
echo "== Chromium + Pyodide"
BASE="http://127.0.0.1:$PORT" node scripts/run-browser.mjs out/pyodide.json $LIMIT
echo "== compare"
python3 probe/compare.py out/cpython.json out/pyodide.json
