#!/usr/bin/env bash
# Consistent online backup of the Onespace database (records, users and uploaded images).
# Runs daily from /etc/cron.d/onespace-backup; keeps 14 days. Restore: see deploy/DEPLOY.md.
set -euo pipefail
DEST=/var/backups/onespace; DB=/var/lib/onespace/onespace.sqlite3
mkdir -p "$DEST"
[[ -f "$DB" ]] || { echo "No database at $DB"; exit 0; }
OUT="$DEST/onespace-$(date +%Y%m%d-%H%M%S).sqlite3"
python3 - "$DB" "$OUT" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1]); dst = sqlite3.connect(sys.argv[2])
with dst: src.backup(dst)
dst.close(); src.close()
PY
gzip "$OUT"
cp /etc/onespace/onespace.env "$DEST/onespace.env.backup"
chmod 600 "$DEST"/*
find "$DEST" -name 'onespace-*.sqlite3.gz' -mtime +14 -delete
echo "Backup written: $OUT.gz"
