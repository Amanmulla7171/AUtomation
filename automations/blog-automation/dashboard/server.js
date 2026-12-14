const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { Pool } = require('pg');

const app = express();
const PORT = Number(process.env.PORT || 3080);
const ACCESS_KEY = String(process.env.DASHBOARD_ACCESS_KEY || '').trim();
const N8N_BASE_URL = String(process.env.N8N_BASE_URL || 'http://localhost:5678').replace(/\/+$/, '');
const N8N_PUBLIC_URL = String(process.env.N8N_PUBLIC_URL || N8N_BASE_URL).replace(/\/+$/, '');
const N8N_HEADER_NAME = String(process.env.N8N_WEBHOOK_HEADER_NAME || '').trim();
const N8N_HEADER_VALUE = String(process.env.N8N_WEBHOOK_HEADER_VALUE || '').trim();

const pool = new Pool({
  host: process.env.PGHOST || '127.0.0.1',
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'n8n_user',
  password: process.env.PGPASSWORD || '',
  database: process.env.PGDATABASE || 'blog_automation',
  max: 10,
  idleTimeoutMillis: 30000,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function safeKeyEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireAuth(req, res, next) {
  if (!ACCESS_KEY) return next();
  const provided = String(req.get('X-Dashboard-Key') || '').trim();
  if (!provided || !safeKeyEqual(provided, ACCESS_KEY)) {
    return res.status(401).json({ status: 'error', error: 'unauthorized', message: 'Valid dashboard passcode required.' });
  }
  return next();
}

function buildN8nHeaders(extra = {}) {
  const headers = { ...extra };
  if (N8N_HEADER_NAME && N8N_HEADER_VALUE) {
    headers[N8N_HEADER_NAME] = N8N_HEADER_VALUE;
  }
  return headers;
}

function isValidHttpUrl(u) {
  return /^https?:\/\/(?:localhost(?::\d+)?|[^\s\/]+(?:\.[^\s\/]+|:\d+))(\/[^\s]*)?$/i.test(String(u || '').trim());
}

function parseOptionalBool(val, fieldName, errors) {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'boolean') return val;
  const norm = String(val).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(norm)) return true;
  if (['false', '0', 'no', 'off'].includes(norm)) return false;
  errors.push(`${fieldName} must be a boolean.`);
  return null;
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected', authRequired: Boolean(ACCESS_KEY) });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'disconnected', message: err.message });
  }
});

app.get('/api/auth/status', (req, res) => {
  if (!ACCESS_KEY) {
    return res.json({ authRequired: false, authenticated: true });
  }
  const provided = String(req.get('X-Dashboard-Key') || '').trim();
  return res.json({
    authRequired: true,
    authenticated: Boolean(provided && safeKeyEqual(provided, ACCESS_KEY)),
  });
});

app.use('/api', requireAuth);

app.get('/api/dashboard', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      WITH cfg AS (SELECT * FROM blog_client_settings WHERE id = 1),
      today AS (
        SELECT COUNT(*)::int AS published_today
        FROM blog_articles, cfg
        WHERE status = 'published'
          AND (published_at AT TIME ZONE COALESCE(cfg.timezone, 'Asia/Kolkata'))::date
            = (NOW() AT TIME ZONE COALESCE(cfg.timezone, 'Asia/Kolkata'))::date
      )
      SELECT
        (SELECT row_to_json(cfg) FROM cfg) AS settings,
        (SELECT published_today FROM today) AS published_today,
        GREATEST(COALESCE((SELECT daily_publish_limit FROM cfg), 5) - COALESCE((SELECT published_today FROM today), 0), 0)::int AS remaining_today,
        (SELECT COUNT(*)::int FROM blog_articles WHERE status = 'ready_to_publish') AS staged_ready_articles,
        (SELECT COUNT(*)::int FROM blog_articles WHERE status = 'published') AS published_total,
        (SELECT COALESCE(json_object_agg(status, cnt), '{}'::json) FROM (SELECT status, COUNT(*)::int AS cnt FROM blog_queue GROUP BY status) q) AS queue_counts,
        (SELECT COALESCE(ROUND(AVG(word_count)), 0)::int FROM blog_articles WHERE status = 'published' AND published_at >= NOW() - INTERVAL '7 days') AS avg_word_count_7d,
        (SELECT COALESCE(ROUND(AVG(seo_score)), 0)::int FROM blog_articles WHERE status = 'published' AND published_at >= NOW() - INTERVAL '7 days') AS avg_seo_score_7d,
        (SELECT COALESCE(ROUND(AVG(mid_interlinks_count), 1), 0) FROM blog_articles WHERE status = 'published' AND published_at >= NOW() - INTERVAL '7 days') AS avg_mid_interlinks_7d;
    `);
    res.json({
      status: 'ok',
      ...(rows[0] || {}),
      n8n_public_url: N8N_PUBLIC_URL,
      form_upload_url: `${N8N_PUBLIC_URL}/form/blog-excel-upload`,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.put('/api/settings', async (req, res) => {
  try {
    const body = req.body || {};
    const errors = [];
    const has = (k) => body[k] !== undefined && body[k] !== null && String(body[k]).trim() !== '';

    const dailyLimit = has('daily_publish_limit') ? Number(body.daily_publish_limit) : null;
    if (dailyLimit !== null && (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 10)) {
      errors.push('daily_publish_limit must be an integer between 1 and 10.');
    }

    const minWords = has('min_words') ? Number(body.min_words) : null;
    if (minWords !== null && (!Number.isInteger(minWords) || minWords < 1200 || minWords > 4000)) {
      errors.push('min_words must be an integer between 1200 and 4000.');
    }

    const maxWords = has('max_words') ? Number(body.max_words) : null;
    if (maxWords !== null && (!Number.isInteger(maxWords) || maxWords < 1600 || maxWords > 5000)) {
      errors.push('max_words must be an integer between 1600 and 5000.');
    }

    const targetWords = has('target_words') ? Number(body.target_words) : null;
    if (targetWords !== null && (!Number.isInteger(targetWords) || targetWords < 1200 || targetWords > 5000)) {
      errors.push('target_words must be an integer between 1200 and 5000.');
    }

    if (minWords !== null && maxWords !== null && maxWords < minWords + 400) {
      errors.push('max_words must be at least min_words + 400.');
    }

    const midLinks = has('mid_interlink_count') ? Number(body.mid_interlink_count) : null;
    if (midLinks !== null && (!Number.isInteger(midLinks) || midLinks < 1 || midLinks > 5)) {
      errors.push('mid_interlink_count must be an integer between 1 and 5.');
    }

    const isPaused = parseOptionalBool(body.is_publishing_paused, 'is_publishing_paused', errors);
    const includeToc = parseOptionalBool(body.include_inline_toc, 'include_inline_toc', errors);
    const includeFaqs = parseOptionalBool(body.include_faqs, 'include_faqs', errors);

    const defaultImageUrl = body.default_image_url === '' ? '' : (has('default_image_url') ? String(body.default_image_url).trim() : null);
    if (defaultImageUrl && !isValidHttpUrl(defaultImageUrl)) {
      errors.push('default_image_url must be a valid http/https URL.');
    }

    const publishEndpointUrl = has('publish_endpoint_url') ? String(body.publish_endpoint_url).trim() : null;
    if (publishEndpointUrl && !isValidHttpUrl(publishEndpointUrl)) {
      errors.push('publish_endpoint_url must be a valid http/https URL.');
    }

    const adminAlertEmail = has('admin_alert_email') ? String(body.admin_alert_email).trim() : null;
    if (adminAlertEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminAlertEmail)) {
      errors.push('admin_alert_email must be a valid email address.');
    }

    const cmsFormatMode = has('cms_format_mode') ? String(body.cms_format_mode).trim().toLowerCase() : null;
    if (cmsFormatMode !== null && !['single_html', 'universityvidya_split'].includes(cmsFormatMode)) {
      errors.push("cms_format_mode must be 'single_html' or 'universityvidya_split'.");
    }

    const siteName = has('site_name') ? String(body.site_name).trim() : null;
    const siteBaseUrl = has('site_base_url') ? String(body.site_base_url).trim().replace(/\/+$/, '') : null;
    if (siteBaseUrl && !isValidHttpUrl(siteBaseUrl)) {
      errors.push('site_base_url must be a valid http/https URL.');
    }

    const authorName = has('author_name') ? String(body.author_name).trim() : null;
    const timezone = has('timezone') ? String(body.timezone).trim() : null;

    if (errors.length > 0) {
      return res.status(400).json({ status: 'error', message: errors.join(' '), details: errors });
    }

    const { rows } = await pool.query(
      `UPDATE blog_client_settings
       SET
         daily_publish_limit = COALESCE($1::int, daily_publish_limit),
         min_words = COALESCE($2::int, min_words),
         max_words = COALESCE($3::int, max_words),
         target_words = COALESCE($4::int, target_words),
         mid_interlink_count = COALESCE($5::int, mid_interlink_count),
         is_publishing_paused = COALESCE($6::boolean, is_publishing_paused),
         default_image_url = CASE WHEN $7::text = '' THEN NULL ELSE COALESCE($7::text, default_image_url) END,
         publish_endpoint_url = COALESCE($8::text, publish_endpoint_url),
         admin_alert_email = COALESCE($9::text, admin_alert_email),
         timezone = COALESCE($10::text, timezone),
         cms_format_mode = COALESCE($11::text, cms_format_mode),
         site_name = COALESCE($12::text, site_name),
         site_base_url = COALESCE($13::text, site_base_url),
         author_name = COALESCE($14::text, author_name),
         include_inline_toc = COALESCE($15::boolean, include_inline_toc),
         include_faqs = COALESCE($16::boolean, include_faqs),
         updated_by = 'client_dashboard',
         updated_at = NOW()
       WHERE id = 1
       RETURNING *;`,
      [
        dailyLimit, minWords, maxWords, targetWords, midLinks, isPaused,
        defaultImageUrl, publishEndpointUrl, adminAlertEmail, timezone,
        cmsFormatMode, siteName, siteBaseUrl, authorName, includeToc, includeFaqs,
      ]
    );

    res.json({ status: 'ok', settings: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.get('/api/articles', async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 40)));
    const { rows } = await pool.query(
      `SELECT id, queue_id, title, seo_title, slug, category, word_count, seo_score,
              mid_interlinks_count, cms_format_mode, status, blog_url, image_source,
              jsonb_array_length(COALESCE(faqs_json, '[]'::jsonb))::int AS faq_count,
              published_at, updated_at, created_at
       FROM blog_articles
       ORDER BY COALESCE(published_at, updated_at, created_at) DESC
       LIMIT $1;`,
      [limit]
    );
    res.json({ status: 'ok', articles: rows });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.get('/api/articles/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.*, cfg.site_name, cfg.author_name, cfg.site_base_url
       FROM blog_articles a
       LEFT JOIN blog_client_settings cfg ON cfg.id = 1
       WHERE a.id = $1::bigint;`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ status: 'error', message: 'Article not found.' });
    res.json({ status: 'ok', article: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.get('/api/queue', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, keywords, category, image_source, priority, publish_mode,
              min_words, max_words, status, attempt_count, last_error, created_at, updated_at, completed_at
       FROM blog_queue
       ORDER BY CASE status WHEN 'processing' THEN 1 WHEN 'pending' THEN 2 WHEN 'failed' THEN 3 ELSE 4 END,
                priority ASC, id DESC
       LIMIT 100;`
    );
    res.json({ status: 'ok', queue: rows });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.post('/api/queue', async (req, res) => {
  try {
    const b = req.body || {};
    const title = String(b.title || '').trim();
    const keywords = String(b.keywords || '').trim();
    const prompt = String(b.prompt || '').trim();
    const category = String(b.category || 'general').trim().toLowerCase() || 'general';
    const imageSource = String(b.image_source || '').trim() || null;
    const priority = Number.isFinite(Number(b.priority)) ? Number(b.priority) : 10;
    const publishMode = String(b.publish_mode || 'auto').trim().toLowerCase() === 'review' ? 'review' : 'auto';
    const minWords = b.min_words ? Number(b.min_words) : null;
    const maxWords = b.max_words ? Number(b.max_words) : null;
    const targetKeywords = String(b.target_keywords || '').trim() || null;

    if (!title || !keywords || !prompt) {
      return res.status(400).json({ status: 'error', message: 'title, keywords, and prompt are required.' });
    }
    if (imageSource && !isValidHttpUrl(imageSource)) {
      return res.status(400).json({ status: 'error', message: 'image_source must be a valid http/https URL.' });
    }
    if (minWords !== null && (!Number.isInteger(minWords) || minWords < 1200 || minWords > 4000)) {
      return res.status(400).json({ status: 'error', message: 'min_words must be between 1200 and 4000.' });
    }
    if (maxWords !== null && (!Number.isInteger(maxWords) || maxWords < 1600 || maxWords > 5000)) {
      return res.status(400).json({ status: 'error', message: 'max_words must be between 1600 and 5000.' });
    }
    if (minWords !== null && maxWords !== null && maxWords < minWords + 400) {
      return res.status(400).json({ status: 'error', message: 'max_words must be >= min_words + 400.' });
    }

    const { rows } = await pool.query(
      `WITH input_data AS (
         SELECT
           TRIM($1::text) AS title,
           TRIM($2::text) AS keywords,
           TRIM($3::text) AS prompt,
           $4::text AS category,
           $5::text AS image_source,
           $6::integer AS priority,
           $7::text AS publish_mode,
           $8::integer AS min_words,
           $9::integer AS max_words,
           $10::text AS target_keywords,
           MD5(
             LOWER(REGEXP_REPLACE(TRIM($1::text), '\\s+', ' ', 'g')) || '|' ||
             LOWER(REGEXP_REPLACE(TRIM($2::text), '\\s+', ' ', 'g')) || '|' ||
             LOWER(REGEXP_REPLACE(TRIM($3::text), '\\s+', ' ', 'g'))
           ) AS dedupe_key
       ),
       inserted AS (
         INSERT INTO blog_queue (title, keywords, prompt, dedupe_key, status, category, image_source, priority, publish_mode, min_words, max_words, target_keywords)
         SELECT title, keywords, prompt, dedupe_key, 'pending', category, image_source, priority, publish_mode, min_words, max_words, target_keywords
         FROM input_data
         ON CONFLICT (dedupe_key) DO NOTHING
         RETURNING *
       )
       SELECT 'inserted' AS result, ins.id, ins.title, ins.status FROM inserted ins
       UNION ALL
       SELECT 'duplicate' AS result, NULL::bigint AS id, inp.title, NULL::varchar AS status
       FROM input_data inp WHERE NOT EXISTS (SELECT 1 FROM inserted);`,
      [title, keywords, prompt, category, imageSource, priority, publishMode, minWords, maxWords, targetKeywords]
    );

    if (rows[0]?.result === 'duplicate') {
      return res.status(409).json({ status: 'duplicate', message: 'This blog topic already exists in the queue.' });
    }
    res.status(201).json({ status: 'ok', item: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.post('/api/queue/:id/retry', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE blog_queue
       SET status = 'pending', attempt_count = 0, last_error = NULL, claimed_at = NULL, updated_at = NOW()
       WHERE id = $1::bigint AND status IN ('failed', 'processing')
       RETURNING id, title, status;`,
      [req.params.id]
    );
    if (!rows.length) {
      return res.status(404).json({ status: 'error', message: 'Job not found or not in failed/processing state.' });
    }
    res.json({ status: 'ok', item: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.delete('/api/queue/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query(
      `DELETE FROM blog_queue WHERE id = $1::bigint AND status IN ('pending', 'failed');`,
      [req.params.id]
    );
    if (!rowCount) {
      return res.status(404).json({ status: 'error', message: 'Only pending or failed queue rows can be deleted.' });
    }
    res.json({ status: 'ok' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: 'error', message: 'Select an .xlsx, .xls, or .csv file first.' });
    }
    const form = new FormData();
    const blob = new Blob([req.file.buffer], { type: req.file.mimetype || 'application/octet-stream' });
    form.append('data', blob, req.file.originalname);

    const targetUrl = `${N8N_BASE_URL}/webhook/blog-drive-upload-v8`;
    const resp = await fetch(targetUrl, {
      method: 'POST',
      headers: buildN8nHeaders(),
      body: form,
    });
    const text = await resp.text();
    let payload;
    try { payload = JSON.parse(text); } catch { payload = { raw: text }; }
    if (!resp.ok) {
      return res.status(resp.status).json({ status: 'error', message: payload.message || `n8n webhook returned HTTP ${resp.status}`, details: payload });
    }
    res.json({ status: 'ok', n8n_response: payload });
  } catch (err) {
    res.status(502).json({ status: 'error', message: `Could not reach n8n upload webhook (${N8N_BASE_URL}): ${err.message}` });
  }
});

app.post('/api/actions/publish-now', async (_req, res) => {
  try {
    const resp = await fetch(`${N8N_BASE_URL}/webhook/blog-publish-now`, {
      method: 'POST',
      headers: buildN8nHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ trigger: 'client_dashboard' }),
    });
    const text = await resp.text();
    if (!resp.ok) {
      return res.status(resp.status).json({ status: 'error', message: `n8n returned HTTP ${resp.status}: ${text}` });
    }
    res.json({ status: 'ok', message: 'Publisher run triggered on n8n.' });
  } catch (err) {
    res.status(502).json({ status: 'error', message: `Could not reach n8n publish webhook: ${err.message}` });
  }
});

app.post('/api/actions/sync-interlinks', async (_req, res) => {
  try {
    const resp = await fetch(`${N8N_BASE_URL}/webhook/sync-service-interlinks`, {
      method: 'POST',
      headers: buildN8nHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ trigger: 'client_dashboard' }),
    });
    const text = await resp.text();
    let payload;
    try { payload = JSON.parse(text); } catch { payload = { raw: text }; }
    if (!resp.ok) {
      return res.status(resp.status).json({ status: 'error', message: payload.message || `n8n returned HTTP ${resp.status}` });
    }
    res.json({ status: 'ok', result: payload });
  } catch (err) {
    res.status(502).json({ status: 'error', message: `Could not reach n8n sync webhook: ${err.message}` });
  }
});

app.get('/api/interlinks', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, category, service_name, target_url, anchor_text, target_keywords, short_description, priority, is_active, updated_at
       FROM service_interlinks
       ORDER BY priority ASC, id ASC;`
    );
    res.json({ status: 'ok', interlinks: rows });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.post('/api/interlinks', async (req, res) => {
  try {
    const b = req.body || {};
    const category = String(b.category || 'general').trim().toLowerCase() || 'general';
    const serviceName = String(b.service_name || '').trim();
    const targetUrl = String(b.target_url || '').trim();
    const targetKeywords = String(b.target_keywords || '').trim() || null;
    const priority = Number.isFinite(Number(b.priority)) ? Number(b.priority) : 10;

    if (!serviceName || !isValidHttpUrl(targetUrl)) {
      return res.status(400).json({ status: 'error', message: 'Valid service_name and http/https target_url are required.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO service_interlinks (category, service_name, target_url, anchor_text, target_keywords, priority, is_active, updated_at)
       VALUES ($1, $2, $3, $2, $4, $5, TRUE, NOW())
       ON CONFLICT (LOWER(category), target_url) DO UPDATE SET
         service_name = EXCLUDED.service_name,
         anchor_text = EXCLUDED.anchor_text,
         target_keywords = COALESCE(EXCLUDED.target_keywords, service_interlinks.target_keywords),
         priority = EXCLUDED.priority,
         is_active = TRUE,
         updated_at = NOW()
       RETURNING *;`,
      [category, serviceName, targetUrl, targetKeywords, priority]
    );
    res.status(201).json({ status: 'ok', interlink: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.patch('/api/interlinks/:id/toggle', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE service_interlinks SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1::bigint RETURNING *;`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ status: 'error', message: 'Interlink not found.' });
    res.json({ status: 'ok', interlink: rows[0] });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.delete('/api/interlinks/:id', async (req, res) => {
  try {
    const { rowCount } = await pool.query(`DELETE FROM service_interlinks WHERE id = $1::bigint;`, [req.params.id]);
    if (!rowCount) return res.status(404).json({ status: 'error', message: 'Interlink not found.' });
    res.json({ status: 'ok' });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

app.get('/api/logs', async (_req, res) => {
  try {
    const [batches, validationErrors, workflowErrors] = await Promise.all([
      pool.query(`SELECT * FROM blog_upload_batches ORDER BY created_at DESC LIMIT 20;`),
      pool.query(`SELECT * FROM blog_validation_errors ORDER BY created_at DESC LIMIT 25;`),
      pool.query(`SELECT * FROM workflow_error_logs ORDER BY created_at DESC LIMIT 25;`),
    ]);
    res.json({
      status: 'ok',
      batches: batches.rows,
      validation_errors: validationErrors.rows,
      workflow_errors: workflowErrors.rows,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

async function ensureSchema() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      await pool.query(sql);
      console.log('Verified blog_automation database schema.');
      return;
    } catch (err) {
      console.error(`Waiting for PostgreSQL schema init (attempt ${attempt}/10):`, err.message);
      if (attempt === 10) throw err;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

ensureSchema()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Blog Automation Client Dashboard running on http://0.0.0.0:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize dashboard:', err);
    process.exit(1);
  });
