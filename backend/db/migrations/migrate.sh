#!/bin/sh
set -eu

psql -v ON_ERROR_STOP=1 \
    -c "CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"

for migration in /migrations/[0-9][0-9][0-9]_*.sql; do
    version=$(basename "$migration" .sql)
    applied=$(psql -v ON_ERROR_STOP=1 -At \
        -c "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = '$version')")

    if [ "$applied" = "t" ]; then
        echo "[migrations] $version already applied"
        continue
    fi

    echo "[migrations] Applying $version"
    psql -v ON_ERROR_STOP=1 \
        -c "BEGIN" \
        -f "$migration" \
        -c "INSERT INTO schema_migrations (version) VALUES ('$version')" \
        -c "COMMIT"
done
