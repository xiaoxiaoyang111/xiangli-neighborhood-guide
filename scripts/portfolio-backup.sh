#!/usr/bin/env sh
set -eu

config=${1:-deploy/.env.portfolio}
timestamp=$(date -u +%Y%m%dT%H%M%SZ)
target=${2:-"backups/xiangli-$timestamp.sql"}
project=${3:-xiangli-portfolio}
[ ! -e "$target" ] || { echo 'Backup destination already exists.' >&2; exit 2; }

umask 077
mkdir -p "$(dirname "$target")"
staged=$(mktemp "$target.partial.XXXXXX")
trap 'rm -f -- "$staged"' EXIT HUP INT TERM
docker compose --env-file "$config" -f deploy/compose.yml -f deploy/app.yml -f deploy/portfolio.yml \
    -p "$project" exec -T mysql sh -ec '
    MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump -u "$MYSQL_USER" --single-transaction \
        --no-tablespaces --set-gtid-purged=OFF --databases "$MYSQL_DATABASE"
' > "$staged"
test -s "$staged"
# Link creation does not replace an older backup if another process creates it first.
ln "$staged" "$target"
printf 'Backup ready: %s\n' "$target"
