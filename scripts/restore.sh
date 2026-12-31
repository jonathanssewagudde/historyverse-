#!/usr/bin/env bash
# Restores a copy made by backup.sh into an EMPTY database, and its files into an empty folder.
#
#   DATABASE_URL=postgresql://…/historyverse_restored STORAGE_LOCAL_DIR=/new/folder \
#     scripts/restore.sh /backups/historyverse-20260101T000000Z.dump
#
# It refuses a database that already has tables, so it can never overwrite a live site. Check the
# restored copy, then point the app at it.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to an empty database}"
dump="${1:?Give the .dump file to restore}"
base="${dump%.dump}"

(cd "$(dirname "$dump")" && sha256sum --check --quiet "$(basename "$base").sha256")

tables="$(psql "$DATABASE_URL" -XAtc "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
if [ "$tables" != "0" ]; then
  echo "This database already has $tables tables. Create an empty one and restore into that." >&2
  exit 1
fi
if [ -f "$base-files.tar.gz" ]; then
  : "${STORAGE_LOCAL_DIR:?Set STORAGE_LOCAL_DIR to an empty folder for the files}"
  mkdir -p "$STORAGE_LOCAL_DIR"
  if [ -n "$(ls -A "$STORAGE_LOCAL_DIR")" ]; then
    echo "$STORAGE_LOCAL_DIR is not empty." >&2
    exit 1
  fi
fi

pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname="$DATABASE_URL" "$dump"
[ -f "$base-files.tar.gz" ] && tar -xzf "$base-files.tar.gz" -C "$STORAGE_LOCAL_DIR"

psql "$DATABASE_URL" -XAt -F ': ' -c "
  SELECT 'articles', count(*) FROM articles UNION ALL
  SELECT 'entities', count(*) FROM entities UNION ALL
  SELECT 'claims', count(*) FROM historical_claims UNION ALL
  SELECT 'users', count(*) FROM users UNION ALL
  SELECT 'migrations', count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL"
echo "Restore complete."
