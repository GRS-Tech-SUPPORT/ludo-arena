#!/usr/bin/env bash
# Applique les migrations sur une base PostgreSQL locale jetable et exécute le scénario d'intégration.
set -euo pipefail
DB=${DB:-ludo_arena_test}
PSQL=${PSQL:-psql}
cd "$(dirname "$0")/.."
$PSQL -q -c "drop database if exists $DB" -c "create database $DB"
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f tests/sql/supabase_shim.sql
for f in supabase/migrations/*.sql; do case "$f" in *_cron.sql) echo "(ignoré en local : $f)"; continue;; esac; echo "→ $f"; $PSQL -q -v ON_ERROR_STOP=1 -d $DB -f "$f"; done
npx tsx tests/sql/gen-integration.ts > /tmp/ludo_integration.sql
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f /tmp/ludo_integration.sql
