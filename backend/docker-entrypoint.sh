#!/bin/sh
# Container start-up: apply migrations, optionally register a client, then start the API.
set -e

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "→ applying database migrations"
  node dist/scripts/migrate.js
fi

# Development only: fictional sample ERP data (the script refuses NODE_ENV=production).
if [ "${SEED_SAMPLE_DATA:-false}" = "true" ]; then
  node dist/scripts/seed.js || echo "! sample data not loaded (refused or failed)"
fi

# Register/update a client from a JSON config (no API key is printed; create keys explicitly).
if [ -n "${BOOTSTRAP_CLIENT_FILE:-}" ] && [ -f "${BOOTSTRAP_CLIENT_FILE}" ]; then
  node dist/scripts/create-client.js --file "${BOOTSTRAP_CLIENT_FILE}" --no-key
fi

exec "$@"
