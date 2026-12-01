#!/usr/bin/env bash
# Runs the database tests against a throwaway local Postgres database.
# Needs psql access to a Postgres 15+ server: set PGHOST/PGPORT/PGUSER as usual.
set -euo pipefail
cd "$(dirname "$0")/.."
DB=courtmatch_test_$$
psql -q -c "create database $DB" >/dev/null
trap 'psql -q -c "drop database if exists $DB" >/dev/null' EXIT
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/local_auth_stub.sql >/dev/null
for f in migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f" >/dev/null 2>&1 || { psql -v ON_ERROR_STOP=1 -d "$DB" -f "$f"; exit 1; }; done
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/rpc_test.sql | grep -E "PASSED|ERROR"
