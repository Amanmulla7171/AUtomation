# RAG Platform — Dedicated Container Stack + One-JSON n8n Bridge

Self-hosted RAG API (`rag-api`) + private Qdrant vector database (`rag-qdrant`), completely **separate from `blog-automation`**, wired cleanly into your Core VPS `n8n` and `traefik` containers over `automation-net` and `root_default`.

```text
  [ Internet / Apps ]
          |
     (Traefik SSL)
          +---> https://rag.srv2267531.hstgr.cloud   --> rag-api:8000 (FastAPI)
          |
          +---> https://n8n-9npp.srv2267531.hstgr.cloud
                      |
               (automation-net: http://rag-api:8000)
                      |
                      v
                 [ rag-api ] <=== (rag-internal, private) ===> [ rag-qdrant:6333 ]
```

---

## Step 1: Start the RAG Containers on Your VPS

```bash
cd /opt/vps-core-platform
git pull origin main
cd automations/rag-platform
cp .env.example .env
```

Generate two random secrets for `RAG_API_KEY` and `ADMIN_API_KEY`, set your OpenAI-compatible provider details (`LLM_BASE_URL`, `LLM_API_KEY`, `CHAT_MODEL`, `EMBEDDING_MODEL`, `EMBEDDING_DIM`), and edit `.env`:
```bash
openssl rand -hex 32   # RAG_API_KEY
openssl rand -hex 32   # ADMIN_API_KEY
nano .env
```

Build and launch `rag-api` + `rag-qdrant`:
```bash
docker compose up -d --build
docker compose ps
docker compose logs -f --tail=30 rag-api
```

Verify both local container health and Traefik HTTPS:
```bash
curl -fsS http://127.0.0.1:8000/health
curl -fsS https://rag.srv2267531.hstgr.cloud/health
```

---

## Step 2: Connect the One-JSON Workflow in Core n8n

A single all-in-one workflow JSON is included at:
- **`workflows/rag-platform-all-in-one.json`** (and already created as draft **`RAG Platform — All-in-One API & Container Bridge`** inside folder **`RAG Automation`** on your VPS n8n).

1. Open **`RAG Platform — All-in-One API & Container Bridge`** in n8n (`https://n8n-9npp.srv2267531.hstgr.cloud/workflow/xgxgS5icezpZhJwH`) — or import `workflows/rag-platform-all-in-one.json` if deploying to another n8n server.
2. Create a **Templated Custom Auth** credential named **`RAG API Key`**:
   - JSON template: `{"headers":{"Authorization":"Bearer {{api_key}}"}}`
   - Set `api_key` to the exact `RAG_API_KEY` from `automations/rag-platform/.env`.
3. Attach **`RAG API Key`** to these 3 HTTP Request nodes:
   - `RAG API Ingest Document`
   - `RAG API Query`
   - `RAG API Delete Document`
4. Verify the **Header Auth** credential on the 3 secured webhook triggers (`Webhook Upload Document`, `Webhook Ask RAG`, `Webhook Delete Document`).
5. Click **Save & Publish** in n8n.

---

## Step 3: End-to-End Test Commands

### 1. Health Check (tests `n8n` -> `http://rag-api:8000/health` -> `qdrant`)
```bash
curl -fsS https://n8n-9npp.srv2267531.hstgr.cloud/webhook/rag-health
```

### 2. Upload Document via n8n
```bash
curl -X POST "https://n8n-9npp.srv2267531.hstgr.cloud/webhook/rag-upload?tenant_id=demo&collection_id=knowledge" \
  -H "X-API-Key: YOUR_N8N_WEBHOOK_SECRET" \
  -F "file=@./sample.pdf"
```

### 3. Ask RAG via n8n
```bash
curl -X POST "https://n8n-9npp.srv2267531.hstgr.cloud/webhook/rag-ask" \
  -H "X-API-Key: YOUR_N8N_WEBHOOK_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"tenant_id":"demo","question":"Summarize the uploaded document.","top_k":5}'
```

### 4. Delete Document via n8n
```bash
curl -X POST "https://n8n-9npp.srv2267531.hstgr.cloud/webhook/rag-delete" \
  -H "X-API-Key: YOUR_N8N_WEBHOOK_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"tenant_id":"demo","document_id":"REPLACE_WITH_DOCUMENT_ID"}'
```
