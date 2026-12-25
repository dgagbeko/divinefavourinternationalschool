#!/usr/bin/env bash
# LOCAL TESTING ONLY. Runs the portal against a local copy of the database with fictional data.
# Needs: PostgreSQL 16 on localhost:5432 (trust auth), Node 20+, Deno, the PostgREST binary in this folder,
# and Python with psycopg + playwright. The keys used here are throwaway local test keys, not real ones.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE/../../.." && PGHOST=/tmp ./supabase/tests/run_local.sh | tail -1
psql -h /tmp -U postgres -d sms -q -c "update auth.users set encrypted_password='Demo-pass-2026' where email like '%@demo.test';"
cd "$HERE"
[ -d node_modules/pg ] || npm i --silent pg@8
pkill -f "local-stack/gateway.mjs" 2>/dev/null || true; pkill -f "postgrest postgrest.conf" 2>/dev/null || true; pkill -f "functions/admin-users/index.ts" 2>/dev/null || true
sleep 1
KEYS=$(node gateway.mjs keys)
ANON=$(echo "$KEYS" | python3 -c "import sys,json;print(json.load(sys.stdin)['ANON'])")
SERVICE=$(echo "$KEYS" | python3 -c "import sys,json;print(json.load(sys.stdin)['SERVICE'])")
nohup ./postgrest postgrest.conf > postgrest.log 2>&1 &
nohup node "$HERE/gateway.mjs" > gateway.log 2>&1 &
SUPABASE_URL=http://localhost:9000 SUPABASE_SERVICE_ROLE_KEY=$SERVICE PORTAL_URL=http://localhost:9000/portal/ ALLOWED_ORIGINS=http://localhost:9000 \
  nohup ${DENO:-deno} run --allow-net --allow-env --allow-read "$HERE/../../functions/admin-users/index.ts" > function.log 2>&1 &
sleep 8
python3 e2e.py
