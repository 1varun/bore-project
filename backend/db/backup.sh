#!/bin/sh
set -eu

backup_dir=/backups
retention_days=${BACKUP_RETENTION_DAYS:-14}

case "$retention_days" in
    ''|*[!0-9]*)
        echo "BACKUP_RETENTION_DAYS must be a non-negative integer." >&2
        exit 1
        ;;
esac

mkdir -p "$backup_dir"
umask 077

while :; do
    timestamp=$(date -u +%Y%m%dT%H%M%SZ)
    backup_file="$backup_dir/boredb-$timestamp.dump"
    temporary_file="$backup_file.part"

    echo "[backup] Creating $backup_file"
    if ! pg_dump --format=custom --no-owner --file="$temporary_file"; then
        rm -f -- "$temporary_file"
        echo "[backup] pg_dump failed." >&2
        exit 1
    fi
    mv -- "$temporary_file" "$backup_file"

    # Uploaded GTO PDFs live only in the backend_gto volume; archive them too.
    # Non-fatal: a GTO archive failure must not stop the database backups.
    if [ -d /gto ] && [ -n "$(ls -A /gto 2>/dev/null)" ]; then
        gto_file="$backup_dir/gto-$timestamp.tar.gz"
        if tar -czf "$gto_file.part" -C /gto .; then
            mv -- "$gto_file.part" "$gto_file"
            echo "[backup] Created $gto_file"
        else
            rm -f -- "$gto_file.part"
            echo "[backup] GTO archive failed (check /gto read permissions)." >&2
        fi
    fi

    find "$backup_dir" -maxdepth 1 -type f \( -name 'boredb-*.dump' -o -name 'gto-*.tar.gz' \) \
        -mtime "+$retention_days" -delete
    sleep 86400
done
