#!/bin/sh
set -eu

ready_marker=/tmp/migrations-ready
rm -f "$ready_marker"

echo "[startup] Applying database migrations..."
sh /migrations/migrate.sh

# Healthchecks read this marker. The API, ingestion, and writer wait for
# db_backup to become healthy, which means migrations have finished.
touch "$ready_marker"
echo "[startup] Migrations complete. Starting backup loop."
exec sh /scripts/backup.sh
