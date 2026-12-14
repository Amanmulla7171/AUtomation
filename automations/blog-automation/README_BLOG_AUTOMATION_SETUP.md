# Blog Automation v9.1 — VPS Dashboard + Workflow Setup

Plugs directly into your running Core VPS Stack (`postgres`, `n8n`, `traefik`) on `automation-net` + `root_default`.

---

## Step 1: Configure `.env` & Launch `blog-dashboard`

```bash
cd /opt/vps-core-platform
git pull origin main
cd automations/blog-automation
cp .env.example .env
nano .env
```

Set in `.env`:
- `DASHBOARD_HOST=blog-dashboard.srv2267531.hstgr.cloud` *(change `blog-dashboard` if you want another subdomain)*
- `DASHBOARD_PORT=3090` *(avoids port `3080` used by `propbot-v2-gateway`)*
- `DASHBOARD_ACCESS_KEY=<your-client-passcode>`
- `POSTGRES_USER=n8n_user`
- `POSTGRES_PASSWORD=<exact POSTGRES_PASSWORD from /opt/vps-core-platform/.env>`
- `BLOG_PG_DB=blog_automation`
- `N8N_PUBLIC_DOMAIN=n8n-9npp.srv2267531.hstgr.cloud`
- `N8N_WEBHOOK_HEADER_NAME=X-API-Key`
- `N8N_WEBHOOK_HEADER_VALUE=<secret you set on n8n Header Auth credential>`

Build & start the dashboard container (auto-creates all 8 tables inside `blog_automation` on first start):
```bash
docker compose up -d --build
docker compose logs -f --tail=30 blog-dashboard
```

Open **`https://blog-dashboard.srv2267531.hstgr.cloud`** in your browser!

---

## Step 2: Import Workflows Into n8n (`https://n8n-9npp.srv2267531.hstgr.cloud`)

1. Import all JSON files from `workflows/` (`00` through `06`) via **n8n → Workflows → Import from File**.
2. Create / link your n8n credentials:
   - **Postgres:** Host = `postgres`, Port = `5432`, Database = `blog_automation`, User = `n8n_user`, Password = `<POSTGRES_PASSWORD>`
   - **Google Gemini** (+ optional **OpenAI** / **Ollama**)
   - **HTTP Header Auth** (for `01A`, `04`, `05` webhooks — matching `N8N_WEBHOOK_HEADER_NAME` / `N8N_WEBHOOK_HEADER_VALUE` in Dashboard `.env`, plus a separate Header Auth credential for your client's CMS publish endpoint in `02`)
   - **Google Sheets OAuth2** (`02` and `04`, using the CSV templates in `google-sheets-templates/`)
   - **Gmail** (`02` and `03`)
3. Open **`02 - Daily Autonomous Publisher (v9.1 Production)` → Settings → Error Workflow** and select **`03 - Global Error Handler & Weekly Digest (v9.1)`**.
4. Run **`00 - Init Blog Automation v9.1 Schema`** once manually (safe/idempotent verify check).
5. Activate workflows: **`01`, `01A`, `02`, `03`, `04`, `05`** (keep `00` inactive; activate `06` only during client demos).

---

## Step 3: Customize Any Setting From the Client Dashboard

Open **`https://blog-dashboard.srv2267531.hstgr.cloud`** → **Client Settings** (or Quick Switches on Overview):
- Toggle **Include FAQs (`include_faqs`)** ON/OFF
- Adjust **Daily Publish Limit**, **Min/Target/Max Words**, **Mid-Blog Interlinks**
- Set **Website Publish API Endpoint (`publish_endpoint_url`)** to your client website URL when going live
- Upload `.xlsx`/`.csv` topic batches, preview generated SEO articles, retry failed jobs, and manage service interlinks directly.
