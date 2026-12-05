#!/usr/bin/env sh
set -eu

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"

FILE="$BACKUP_DIR/streamsphere_${TIMESTAMP}.sql.gz"
echo "Creating PostgreSQL backup at $FILE ..."
pg_dump "${DATABASE_URL}" | gzip > "$FILE"
echo "Backup completed: $FILE"
