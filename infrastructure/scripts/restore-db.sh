#!/usr/bin/env sh
set -eu

if [ "${1:-}" = "" ]; then
  echo "Usage: $0 <path-to-backup.sql.gz>"
  exit 1
fi

BACKUP_FILE="$1"
echo "Restoring StreamSphere database from $BACKUP_FILE ..."
gunzip -c "$BACKUP_FILE" | psql "${DATABASE_URL}"
echo "Restore completed."
