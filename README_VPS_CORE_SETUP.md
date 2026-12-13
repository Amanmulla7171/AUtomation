# Core VPS Platform — Shared PostgreSQL + n8n Engine (Hostinger Traefik Ready)

This is **Layer 1 (Core Platform)** for your agency VPS (`n8n-9npp.srv2267531.hstgr.cloud`). It runs:
1. **`postgres`** (`postgres:16-alpine`) — ONE persistent PostgreSQL server holding isolated databases (`n8n`, `blog_automation`, plus any future automation DBs).
2. **`n8n`** (`docker.n8n.io/n8nio/n8n:stable`) — Your central n8n workflow engine behind Traefik HTTPS, connected to `postgres`.
3. **`automation-net`** — A shared Docker bridge network so any future **client dashboard container** (Blog Dashboard, Real Estate Dashboard, etc.) plugs into `automation-net` and talks directly to `postgres:5432` and `http://n8n:5678` (and can also expose its own HTTPS subdomain via Traefik).

```text
  [ Internet / Client Browsers ]
          |                 |
     (Traefik SSL)     (Traefik SSL)
          v                 v
   +-------------+   +----------------------+
   |     n8n     |   | Future Dashboards    |  <-- Plug in 1 container per automation
   | (port 5678) |   | (blog, crm, realty)  |      using `networks: automation-net`
   +------+------+   +----------+-----------+
          |                     |
          +---------+-----------+
                    | (automation-net)
                    v
         +---------------------+
         |      postgres       |  <-- 127.0.0.1:5432 (private on host)
         |  - DB: n8n          |      Containers connect at postgres:5432
         |  - DB: blog_automation
         |  - DB: <any_new_db> |
         +---------------------+
```

---

## Step 1: Configure `.env` on Your VPS

```bash
cd /opt/vps-core-platform
chmod +x init/*.sh scripts/*.sh
cp .env.example .env
openssl rand -hex 32   # copy for N8N_ENCRYPTION_KEY
openssl rand -hex 16   # copy for POSTGRES_PASSWORD
nano .env
```

Key settings in `.env`:
- `COMPOSE_PROJECT_NAME=n8n-9npp`
- `TRAEFIK_HOST=srv2267531.hstgr.cloud` → n8n URL is `https://n8n-9npp.srv2267531.hstgr.cloud/`
- `POSTGRES_USER=n8n_user`, `POSTGRES_DB=n8n`, `POSTGRES_EXTRA_DATABASES=blog_automation`

---

## Step 2: Traefik Network Note (Important for Hostinger VPS)

- If **Traefik runs in a separate Compose stack** on your VPS (check with `docker network ls`), add that Traefik network (e.g., `traefik` or `root_default`) as an external network on the `n8n` service in `docker-compose.yml` so Traefik can route HTTPS traffic to `n8n`.
- If Traefik runs in the same directory/compose or attaches to the default network, keep it as configured.

---

## Step 3: Start or Add Extra Automation Databases

### Fresh VPS Boot
```bash
docker compose up -d
docker compose exec -T postgres psql -U n8n_user -d n8n -l
```
`./init/01-init-multi-db.sh` automatically creates `blog_automation` (and any other DBs in `POSTGRES_EXTRA_DATABASES`) on first boot.

### Already Running VPS (`postgres_data` Volume Already Exists)
Note that `/docker-entrypoint-initdb.d/` only runs on a brand-new empty `postgres_data` volume. If your VPS `postgres` already exists, create `blog_automation` or any new automation DB anytime without touching `n8n`:
```bash
./scripts/add-automation-db.sh blog_automation
# Or with a dedicated DB user for a new dashboard:
./scripts/add-automation-db.sh client_crm_db crm_user StrongPassword123
```

---

## Step 4: How to Plug Any New Automation + Dashboard Into This Core Setup

Whenever you deploy an automation (Blog Automation, Real Estate, CRM, etc.):
1. Run `./scripts/add-automation-db.sh <db_name> [<db_user> <db_password>]`.
2. In n8n (`https://n8n-9npp.srv2267531.hstgr.cloud/`), create a **Postgres** credential with Host = `postgres`, Port = `5432`, Database = `<db_name>`.
3. In that automation dashboard's `docker-compose.yml`, attach it to external network `automation-net`, set `PGHOST=postgres`, `PGPORT=5432`, `PGDATABASE=<db_name>`, and `N8N_BASE_URL=http://n8n:5678` (plus Traefik labels if you want `https://dashboard.<TRAEFIK_HOST>`).

---

## Step 5: Backups
```bash
./scripts/backup-vps.sh ./backups
```
