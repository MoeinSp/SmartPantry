#!/bin/sh
# Nightly SmartPantry database backup, run by cron on the server.
#
# Dumps the database in pg_dump's compressed custom format, checks that the
# dump can be read back, keeps the newest $KEEP_DAYS days and logs one line per
# run. It only reads from the database; the app keeps running.
#
# Install (as root, once):   sh ops/install-backup.sh
# Restore one dump:          see the "Restore" section in ops/README.md
set -eu

APP_DIR=${APP_DIR:-/opt/smartpantry}
DEST=${DEST:-/opt/smartpantry-backups/nightly}
KEEP_DAYS=${KEEP_DAYS:-14}
LOG=${LOG:-/var/log/smartpantry-backup.log}

stamp=$(date +%Y%m%d-%H%M%S)
file="$DEST/smartpantry-$stamp.dump"
partial="$file.partial"

log() { echo "$(date '+%F %T') $*" >> "$LOG"; }
fail() { log "FAILED: $*"; rm -f "$partial"; exit 1; }

mkdir -p "$DEST"
chmod 700 "$DEST"
cd "$APP_DIR" || fail "no $APP_DIR"

docker compose -f compose.deploy.yml exec -T postgres \
  pg_dump -U smartpantry -Fc smartpantry > "$partial" || fail "pg_dump"

# A dump that pg_restore cannot list is not a backup.
docker compose -f compose.deploy.yml exec -T postgres pg_restore --list < "$partial" > /dev/null \
  || fail "dump does not read back"
[ "$(wc -c < "$partial")" -gt 10000 ] || fail "dump is suspiciously small"

mv "$partial" "$file"
chmod 600 "$file"
find "$DEST" -name 'smartpantry-*.dump' -mtime +"$KEEP_DAYS" -delete
log "ok $(basename "$file") $(du -h "$file" | cut -f1), $(ls "$DEST"/smartpantry-*.dump | wc -l) kept"
