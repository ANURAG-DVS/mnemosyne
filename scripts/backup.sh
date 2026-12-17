#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
: "${MNEMOSYNE_BACKUP_FILE:?Set the absolute destination for a private PostgreSQL dump}"
case "$MNEMOSYNE_BACKUP_FILE" in /*) ;; *) echo "Use an absolute backup destination" >&2; exit 2;; esac
umask 077
docker compose -p "${MNEMOSYNE_COMPOSE_PROJECT:-mnemosyne}" exec -T db pg_dump -U postgres -d mnemo -Fc > "$MNEMOSYNE_BACKUP_FILE.tmp"
mv "$MNEMOSYNE_BACKUP_FILE.tmp" "$MNEMOSYNE_BACKUP_FILE"
echo "Backup written"

