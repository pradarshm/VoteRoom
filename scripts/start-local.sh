#!/usr/bin/env bash
set -euo pipefail

echo "[voteroom] Starting PostgreSQL 17 and Redis via Homebrew..."
if command -v brew >/dev/null 2>&1; then
  brew services start postgresql@17 || true
  brew services start redis || true
fi

bash scripts/init-local-db.sh

echo "[voteroom] Starting development server on http://localhost:3000 ..."
exec npm run dev
