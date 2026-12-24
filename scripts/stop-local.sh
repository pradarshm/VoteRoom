#!/usr/bin/env bash
set -euo pipefail

echo "[voteroom] Stopping VoteRoom server processes on port 3000 (if any)..."
PIDS="$(lsof -ti tcp:3000 2>/dev/null || true)"
if [ -n "$PIDS" ]; then
  echo "$PIDS" | xargs kill -TERM 2>/dev/null || true
  echo "[voteroom] Stopped server PID(s): $PIDS"
else
  echo "[voteroom] No app server running on port 3000."
fi

if [ "${1:-}" = "--with-services" ] && command -v brew >/dev/null 2>&1; then
  echo "[voteroom] Stopping Homebrew PostgreSQL 17 and Redis services..."
  brew services stop redis || true
  brew services stop postgresql@17 || true
  echo "[voteroom] Note: Your database data and uploaded photos in ./data/uploads are preserved."
fi
