#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${PROJECT_DIR}"

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <db_name> [db_user] [db_password]"
  echo "Example: $0 blog_automation"
  echo "Example: $0 client_crm_db crm_user StrongPassword123"
  exit 1
fi

DB_NAME="$1"
DB_USER="${2:-}"
DB_PASS="${3:-}"
ADMIN_USER="${POSTGRES_USER:-n8n_user}"
ADMIN_DB="${POSTGRES_DB:-n8n}"

if ! [[ "$DB_NAME" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]]; then
  echo "ERROR: Invalid db_name '$DB_NAME'. Use letters, digits, and underscores only." >&2
  exit 1
fi

echo "[1/2] Ensuring database '$DB_NAME' exists inside 'postgres' service..."
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U "$ADMIN_USER" -d "$ADMIN_DB" <<EOSQL
SELECT 'CREATE DATABASE "$DB_NAME"'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$DB_NAME')\gexec
EOSQL

if [ -n "$DB_USER" ]; then
  if ! [[ "$DB_USER" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]]; then
    echo "ERROR: Invalid db_user '$DB_USER'." >&2
    exit 1
  fi
  if [ -z "$DB_PASS" ]; then
    echo "ERROR: Provide db_password as the 3rd argument when specifying db_user." >&2
    exit 1
  fi
  ESCAPED_PASS="${DB_PASS//\'/\'\'}"
  echo "[2/2] Ensuring role '$DB_USER' exists and owns privileges on '$DB_NAME'..."
  docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U "$ADMIN_USER" -d "$DB_NAME" <<EOSQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DB_USER') THEN
    EXECUTE format('CREATE ROLE %I WITH LOGIN PASSWORD %L', '$DB_USER', '$ESCAPED_PASS');
  END IF;
END
\$\$;
GRANT ALL PRIVILEGES ON DATABASE "$DB_NAME" TO "$DB_USER";
GRANT ALL ON SCHEMA public TO "$DB_USER";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO "$DB_USER";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO "$DB_USER";
EOSQL
fi

echo "Done. Connect n8n / dashboard containers on 'automation-net' with Host=postgres, Port=5432, Database=$DB_NAME"
