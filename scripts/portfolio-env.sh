#!/usr/bin/env sh
set -eu

domain=${1:-}
target=${2:-deploy/.env.portfolio}
if ! printf '%s\n' "$domain" | awk '
    NR != 1 || length($0) > 253 || $0 ~ /^[0-9.]+$/ { exit 1 }
    { count = split($0, labels, "."); if (count < 2) exit 1
      for (i=1; i<=count; i++) if (length(labels[i]) > 63 ||
          labels[i] !~ /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/) exit 1 }
'; then
    echo 'Provide the lowercase public hostname without a scheme, path or port.' >&2
    exit 2
fi

if [ -e "$target" ]; then
    echo 'Configuration already exists. It can be edited in place.' >&2
    exit 2
fi

umask 077
database=$(openssl rand -hex 24)
broker=$(openssl rand -hex 24)
(
    set -C
    printf 'XIANGLI_PUBLIC_DOMAIN=%s\nXIANGLI_DB_PASSWORD=%s\nXIANGLI_RABBIT_PASSWORD=%s\n' \
        "$domain" "$database" "$broker" > "$target"
)
printf 'Created %s\n' "$target"
