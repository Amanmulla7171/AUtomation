# Core VPS Platform — Shared PostgreSQL + n8n Engine

This is **Layer 1 (Core Platform)** for your agency VPS. It runs:
1. **`agency-postgres`** (`postgres:16-alpine`) — ONE persistent PostgreSQL server holding isolated databases (`n8n`, `blog_automation`, plus any future automation DBs).
2. **`agency-n8n`** (`n8n:2.33.7`) — Your central n8n workflow engine connected to `agency-postgres`.
3. **`automation-net`** — A shared Docker bridge network so any future **client dashboard container** (Blog Dashboard, Real Estate Dashboard, etc.) simply plugs into `automation-net` and talks directly to `agency-postgres:5432` and `http://agency-n8n:5678`.

```text
  [ Internet / Client Browsers ]
          |                 |
     (Nginx/HTTPS)     (Nginx/HTTPS)
          v                 v
   +-------------+   +----------------------+
   |  agency-n8n |   | Future Dashboards    |  <-- Plug in 1 container per automation
   |  (port 5678)|   | (blog, crm, realty)  |      using `networks: automation-net`
   +------+------+   +----------+-----------+
          |                     |
          +---------+-----------+
                    | (automation-net)
                    v
         +---------------------+
         |   agency-postgres   |  <-- 127.0.0.1:5432 (private on host)
         |  - DB: n8n          |      Containers connect at agency-postgres:5432
         |  - DB: blog_automation
         |  - DB: <any_new_db> |
         +---------------------+
```

---

## Step 1: Prepare Your Ubuntu / Debian VPS

1. Install Docker + Compose plugin (if not already installed):
   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER
   # Log out and log back in, then verify:
   docker --version
   docker compose version
   ```
2. Configure basic firewall (do **NOT** open port `5432` to the public internet):
   ```bash
   sudo ufw allow OpenSSH
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   # Optional while testing before setting up Nginx/SSL:
   sudo ufw allow 5678/tcp
   sudo ufw enable
   ```

---

## Step 2: Upload & Configure `vps-core-platform`

1. Copy `vps-core-platform/` to `/opt/vps-core-platform` on your VPS.
2. Make scripts executable and create `.env`:
   ```bash
   cd /opt/vps-core-platform
   chmod +x init/*.sh scripts/*.sh
   cp .env.example .env
   ```
3. Generate secrets and update `.env`:
   ```bash
   openssl rand -hex 24   # Use this for N8N_ENCRYPTION_KEY
   openssl rand -hex 16   # Use this for POSTGRES_PASSWORD
   nano .env
   ```
   - Initial IP testing values in `.env`:
     ```env
     N8N_HOST=<YOUR_VPS_IP>
     N8N_PROTOCOL=http
     WEBHOOK_URL=http://<YOUR_VPS_IP>:5678/
     N8N_SECURE_COOKIE=false
     ```
   - Domain + HTTPS values (once Nginx/Caddy SSL is configured):
     ```env
     N8N_HOST=n8n.yourdomain.com
     N8N_PROTOCOL=https
     WEBHOOK_URL=https://n8n.yourdomain.com/
     N8N_SECURE_COOKIE=true
     ```

---

## Step 3: Start n8n & PostgreSQL

```bash
cd /opt/vps-core-platform
docker compose up -d
docker compose ps
```

Verify both containers are healthy and that `n8n` + `blog_automation` databases exist:
```bash
docker exec -it agency-postgres psql -U postgres -l
```

Open n8n in your browser at `http://<YOUR_VPS_IP>:5678` (or `https://n8n.yourdomain.com`) and create your n8n Owner account.

---

## Step 4: How to Plug Any New Automation + Dashboard Into This Core Setup

Whenever you want to deploy an automation (Blog Automation, Real Estate, CRM, etc.):

1. **Create its isolated database inside `agency-postgres`:**
   ```bash
   cd /opt/vps-core-platform
   ./scripts/add-automation-db.sh <db_name> <db_user> <db_password>
   ```
   *(Note: `blog_automation` is already created on initial boot via `POSTGRES_EXTRA_DATABASES` in `.env`.)*

2. **Connect n8n workflows to that automation's database:**
   In n8n UI → **Credentials → New Postgres**:
   - **Host:** `agency-postgres`
   - **Port:** `5432`
   - **Database:** `<db_name>` (e.g. `blog_automation`)
   - **User / Password:** `<db_user>` / `<db_password>` (or `postgres`)

3. **Run that automation's dashboard container on `automation-net`:**
   In the dashboard's own `docker-compose.yml`:
   - Attach to external network `automation-net`
   - Point Postgres env vars to `PGHOST=agency-postgres`, `PGPORT=5432`, `PGDATABASE=<db_name>`
   - Point n8n env vars to `N8N_BASE_URL=http://agency-n8n:5678`

---

## Step 5: Backups (Recommended Daily Cron)

Run manually anytime:
```bash
cd /opt/vps-core-platform
./scripts/backup-vps.sh /opt/backups
```

*(Note: Once you verify everything is running and want to move to Step 2, we can wire your **Blog Dashboard container** directly onto this `automation-net` + `agency-postgres` setup.)*
