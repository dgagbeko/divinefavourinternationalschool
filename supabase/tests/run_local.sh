#!/usr/bin/env bash
# Rebuild the local test database from scratch and run the permission tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL="psql -h ${PGHOST:-/tmp} -U postgres -q -v ON_ERROR_STOP=1"
$PSQL -c "drop database if exists sms with (force)" -c "create database sms"
$PSQL -d sms -f supabase/tests/supabase_stub.sql
for f in supabase/migrations/*.sql; do $PSQL -d sms -f "$f"; done
$PSQL -d sms -f supabase/tests/demo_data.sql
python3 supabase/tests/rls_tests.py "postgresql://postgres@/sms?host=${PGHOST:-/tmp}"
