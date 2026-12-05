#!/bin/bash
set -e
pnpm install --frozen-lockfile
# History search's trigram indexes need pg_trgm before the schema push.
psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm'
pnpm --filter db push
