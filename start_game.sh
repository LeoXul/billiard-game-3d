#!/usr/bin/env bash
set -euo pipefail

PORT="${1:-8766}"
WS_PORT="${WS_PORT:-8767}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
URL="http://127.0.0.1:${PORT}/"

cd "$DIR"

PIDS=""
cleanup() {
  for pid in $PIDS; do kill "$pid" 2>/dev/null || true; done
  PIDS=""
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "正在启动 3D 美式八球台球游戏：$URL"
echo "按 Ctrl+C 停止服务。"

python3 -m http.server "$PORT" --bind 127.0.0.1 &
PIDS="$PIDS $!"

if command -v node >/dev/null 2>&1 && [[ -f server/local_ws_server.mjs ]]; then
  WS_PORT="$WS_PORT" node server/local_ws_server.mjs &
  PIDS="$PIDS $!"
  echo "联机服务：ws://127.0.0.1:${WS_PORT}/ws"
else
  echo "未找到 node 或 server/local_ws_server.mjs，联机服务未启动（单人模式仍可游玩）。"
fi

sleep 0.6
if command -v open >/dev/null 2>&1; then
  open "$URL"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 || true
fi

for pid in $PIDS; do wait "$pid" || true; done
