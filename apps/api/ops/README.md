# Server operations

## Nightly backup

`backup.sh` dumps the database every night at 03:30 (server time) into
`/opt/smartpantry-backups/nightly/smartpantry-YYYYMMDD-HHMMSS.dump`, checks
that the dump reads back with `pg_restore --list`, keeps 14 days, and writes
one line per run to `/var/log/smartpantry-backup.log` (`ok …` or `FAILED: …`).

Install once on the server, from a copy of this folder:

```sh
sh ops/install-backup.sh
/usr/local/bin/smartpantry-backup      # one run now, to check it
tail -1 /var/log/smartpantry-backup.log
```

Settings, as environment variables: `APP_DIR` (default `/opt/smartpantry`),
`DEST`, `KEEP_DAYS` (14) and `LOG`.

The dumps stay on the same server. Copy them somewhere else from time to time
(another server, or download one): a backup on the machine it protects does
not survive losing that machine.

## Restore

Into a fresh, empty database (never over the live one without a dump of it
first):

```sh
cd /opt/smartpantry
docker compose -f compose.deploy.yml exec -T postgres createdb -U smartpantry smartpantry_restore
docker compose -f compose.deploy.yml exec -T postgres \
  pg_restore -U smartpantry -d smartpantry_restore --no-owner < /opt/smartpantry-backups/nightly/<file>.dump
```

Check it, then swap it in during a quiet moment by pointing `DATABASE_URL` at
it or renaming the databases.
