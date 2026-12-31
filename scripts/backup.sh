#!/usr/bin/env bash
# Copies the database and the locally stored files to BACKUP_DIR.
#
#   DATABASE_URL=… BACKUP_DIR=/backups scripts/backup.sh
#
# A copy counts only once it is complete and readable, so a failed run never replaces a good one.
# With STORAGE_DRIVER=s3 the files live at that provider; switch on versioning there instead.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL}"
: "${BACKUP_DIR:?Set BACKUP_DIR}"
keep_days="${BACKUP_KEEP_DAYS:-14}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="historyverse-${stamp}"
umask 077
mkdir -p "$BACKUP_DIR"
work="$(mktemp -d "${BACKUP_DIR}/.partial-XXXXXX")"
trap 'rm -rf "$work"' EXIT

pg_dump --format=custom --no-owner --no-privileges --file="$work/$name.dump" "$DATABASE_URL"
pg_restore --list "$work/$name.dump" >/dev/null

if [ "${STORAGE_DRIVER:-local}" = "local" ] && [ -d "${STORAGE_LOCAL_DIR:-}" ]; then
  tar -czf "$work/$name-files.tar.gz" -C "$STORAGE_LOCAL_DIR" .
fi
(cd "$work" && sha256sum -- * >"$name.sha256")
mv "$work"/* "$BACKUP_DIR/"

# Old copies go only after a new one has succeeded.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'historyverse-*' -mtime "+$keep_days" -delete
echo "Backup complete: $BACKUP_DIR/$name.dump"
