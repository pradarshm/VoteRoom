#!/usr/bin/env bash
set -euo pipefail

PG_BIN="/opt/homebrew/opt/postgresql@17/bin"
if [ ! -x "$PG_BIN/psql" ]; then
  if command -v psql >/dev/null 2>&1; then
    PG_BIN="$(dirname "$(command -v psql)")"
  else
    echo "Error: psql not found. Install PostgreSQL 17 first (brew install postgresql@17)."
    exit 1
  fi
fi

"$PG_BIN/pg_isready" -h 127.0.0.1 -p 5432 >/dev/null

echo "[init-db] Ensuring role 'voteroom' and databases 'voteroom' & 'voteroom_test'..."
"$PG_BIN/psql" -d postgres -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'voteroom') THEN
    CREATE ROLE voteroom WITH LOGIN CREATEDB PASSWORD 'voteroom_dev_password';
  END IF;
END
$$;
SQL

if ! "$PG_BIN/psql" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='voteroom'" | grep -q 1; then
  "$PG_BIN/createdb" -O voteroom voteroom
fi

if ! "$PG_BIN/psql" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='voteroom_test'" | grep -q 1; then
  "$PG_BIN/createdb" -O voteroom voteroom_test
fi

echo "[init-db] Running Prisma migrate & applying immutability triggers..."
node scripts/bootstrap-env.mjs
npx prisma generate
npx prisma db push --skip-generate

"$PG_BIN/psql" -d voteroom -v ON_ERROR_STOP=1 -f prisma/sql/triggers.sql
DATABASE_URL="postgresql://voteroom:voteroom_dev_password@127.0.0.1:5432/voteroom_test?schema=public" npx prisma db push --skip-generate
"$PG_BIN/psql" -d voteroom_test -v ON_ERROR_STOP=1 -f prisma/sql/triggers.sql

echo "[init-db] Done."
