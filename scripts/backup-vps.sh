#!/usr/bin/env bash
set -euo pipefail

BACKUP_ROOT="${1:-./backups}"
STAMP="$(date +%Y%m%d_%H%M%S)"
TARGET_DIR="${BACKUP_ROOT}/${STAMP}"
PG_USER="${POSTGRES_USER:-postgres}"

mkdir -p "${TARGET_DIR}/workflows" "${TARGET_DIR}/credentials"

echo "[1/3] Checking n8n health..."
curl -fsS http://127.0.0.1:5678/healthz >/dev/null
echo "      n8n healthy."

echo "[2/3] Dumping all PostgreSQL databases from agency-postgres..."
docker exec agency-postgres pg_dumpall -U "${PG_USER}" | gzip > "${TARGET_DIR}/all_databases.sql.gz"

echo "[3/3] Exporting n8n workflows and encrypted credentials..."
docker exec agency-n8n sh -c "rm -rf /tmp/n8n_bak && mkdir -p /tmp/n8n_bak/wf /tmp/n8n_bak/cred && n8n export:workflow --backup --output=/tmp/n8n_bak/wf && n8n export:credentials --backup --output=/tmp/n8n_bak/cred"
docker cp agency-n8n:/tmp/n8n_bak/wf/. "${TARGET_DIR}/workflows/"
docker cp agency-n8n:/tmp/n8n_bak/cred/. "${TARGET_DIR}/credentials/"

echo "Backup saved to: ${TARGET_DIR}"
