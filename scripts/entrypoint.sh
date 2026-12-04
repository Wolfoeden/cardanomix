#!/bin/sh
set -eu
node scripts/migrate.mjs
if [ "${SEED_DEMO:-0}" = "1" ]; then
  node scripts/seed-demo.mjs
fi
exec node dist/server.js
