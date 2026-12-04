#!/bin/sh
# Dump the shop database. Run on the VPS from the compose directory, or pass DATABASE_URL.
set -eu
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT_DIR=${BACKUP_DIR:-/var/backups/cardanomix}
mkdir -p "$OUT_DIR"
FILE="$OUT_DIR/cardanomix-$STAMP.dump"
if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump --format=custom --file="$FILE" "$DATABASE_URL"
else
  docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-cardanomix}" -Fc "${POSTGRES_DB:-cardanomix}" > "$FILE"
fi
find "$OUT_DIR" -name 'cardanomix-*.dump' -mtime +"${BACKUP_KEEP_DAYS:-14}" -delete
echo "wrote $FILE"
