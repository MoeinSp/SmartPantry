#!/bin/sh
# Installs the nightly backup: copies backup.sh and adds a cron entry for 03:30
# server time. Running it again replaces the entry instead of adding another.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
install -m 700 "$here/backup.sh" /usr/local/bin/smartpantry-backup
cat > /etc/cron.d/smartpantry-backup <<'CRON'
# SmartPantry: nightly database backup (see apps/api/ops/README.md)
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 3 * * * root /usr/local/bin/smartpantry-backup
CRON
chmod 644 /etc/cron.d/smartpantry-backup
echo "installed; run /usr/local/bin/smartpantry-backup once now to check it"
