#!/bin/sh
set -eu

POT_SERVER="/home/appuser/bgutil-ytdlp-pot-provider/server/src/main.ts"
POT_URL="http://127.0.0.1:4416"

cd /home/appuser/bgutil-ytdlp-pot-provider/server/node_modules
deno run --allow-all ../src/main.ts --host 127.0.0.1 --port 4416 &
POT_PID=$!

ready=0
for attempt in $(seq 1 30); do
    if curl -fsS "$POT_URL/ping" >/dev/null 2>&1; then
        ready=1
        break
    fi
    if ! kill -0 "$POT_PID" 2>/dev/null; then
        wait "$POT_PID"
        exit 1
    fi
    sleep 1
done

if [ "$ready" -ne 1 ]; then
    echo "BgUtil PO-token HTTP server did not become ready." >&2
    kill "$POT_PID" 2>/dev/null || true
    exit 1
fi

cd /app
exec gunicorn --chdir /app --bind "0.0.0.0:${PORT:-8000}" --workers 1 --threads 8 --timeout 0 backend.app:APP
