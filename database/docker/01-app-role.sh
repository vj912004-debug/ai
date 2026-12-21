#!/bin/sh
# Runs once when the bundled PostgreSQL volume is first created.
# Creates the least-privilege runtime login used by the API (RLS is enforced for it).
set -e
if [ -z "${APP_DB_PASSWORD:-}" ]; then
  echo "APP_DB_PASSWORD is not set; skipping erp_ai_app login creation" >&2
  exit 0
fi
psql -v ON_ERROR_STOP=1 -v pw="$APP_DB_PASSWORD" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
SELECT format('CREATE ROLE erp_ai_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD %L', :'pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_ai_app') \gexec
SELECT format('ALTER ROLE erp_ai_app WITH LOGIN PASSWORD %L', :'pw') \gexec
SQL
