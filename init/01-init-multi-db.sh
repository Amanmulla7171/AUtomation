#!/bin/sh
set -e

create_db() {
  db="$1"
  echo "Checking/creating extra database: $db"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    SELECT 'CREATE DATABASE "$db"'
    WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$db')\gexec
EOSQL
}

if [ -n "${POSTGRES_EXTRA_DATABASES:-}" ]; then
  echo "Extra databases requested: $POSTGRES_EXTRA_DATABASES"
  OLD_IFS="$IFS"
  IFS=','
  for raw_db in $POSTGRES_EXTRA_DATABASES; do
    db=$(echo "$raw_db" | tr -d '[:space:]')
    if [ -n "$db" ]; then
      case "$db" in
        *[!a-zA-Z0-9_]*|[0-9]*)
          echo "ERROR: Invalid database identifier '$db' (use letters, digits, underscores only)." >&2
          exit 1
          ;;
      esac
      create_db "$db"
    fi
  done
  IFS="$OLD_IFS"
fi
