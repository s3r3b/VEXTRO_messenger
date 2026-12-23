#!/usr/bin/env bash
# Nightly PostgreSQL backup for the relay. The database holds public keys
# and undelivered ciphertext only, but losing it loses accounts and the
# offline queue, so back it up like production data.
# Usage: DATABASE_URL=postgres://... ./backup.sh [output-dir]
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
OUTPUT_DIR="${1:-./backups}"
mkdir -p "$OUTPUT_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$OUTPUT_DIR/vextro-$STAMP.sql.gz"

pg_dump "$DATABASE_URL" | gzip > "$FILE"
echo "backup written: $FILE"

# Keep the last 14 backups.
ls -1t "$OUTPUT_DIR"/vextro-*.sql.gz | tail -n +15 | xargs -r rm --
