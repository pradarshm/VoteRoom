#!/usr/bin/env bash
set -euo pipefail

echo "[voteroom] Starting labelled local demo (PostgreSQL + Redis + demo seed + app)..."
if command -v brew >/dev/null 2>&1; then
  brew services start postgresql@17 || true
  brew services start redis || true
fi

bash scripts/init-local-db.sh
npm run db:seed

echo ""
echo "Demo polls ready:"
echo "  Featured Live Poll: http://localhost:3000"
echo "  Closed Tie Demo:    http://localhost:3000/p/neighborhood-movie-night-2026"
echo "  Admin Panel:        http://localhost:3000/admin/login"
echo "  Create Owner Admin: npm run admin:create"
echo ""

exec npm run dev
