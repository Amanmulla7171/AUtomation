-- Auto-initialized on first boot of blog-postgres container
-- Matches Blog Automation v9.1 PostgreSQL schema (8 tables + default client settings)

CREATE TABLE IF NOT EXISTS blog_upload_batches (
  batch_id UUID PRIMARY KEY,
  file_name TEXT,
  total_rows INTEGER NOT NULL DEFAULT 0,
  accepted_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  invalid_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(40) NOT NULL DEFAULT 'processing',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS blog_queue (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  keywords TEXT NOT NULL,
  prompt TEXT NOT NULL,
  dedupe_key VARCHAR(64) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'pending',
  batch_id UUID,
  category VARCHAR(100) NOT NULL DEFAULT 'general',
  image_source TEXT,
  priority INTEGER NOT NULL DEFAULT 10,
  publish_mode VARCHAR(30) NOT NULL DEFAULT 'auto',
  min_words INTEGER,
  max_words INTEGER,
  target_words INTEGER,
  target_keywords TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  recovery_count INTEGER NOT NULL DEFAULT 0,
  claimed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  execution_id VARCHAR(100),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_blog_queue_dedupe_key ON blog_queue (dedupe_key);

CREATE TABLE IF NOT EXISTS blog_duplicate_logs (
  id BIGSERIAL PRIMARY KEY,
  title TEXT,
  dedupe_key VARCHAR(64),
  source_row_number INTEGER,
  reason TEXT,
  batch_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blog_validation_errors (
  id BIGSERIAL PRIMARY KEY,
  title TEXT,
  row_number INTEGER,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  batch_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blog_articles (
  id BIGSERIAL PRIMARY KEY,
  queue_id BIGINT,
  title TEXT NOT NULL,
  slug VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  excerpt TEXT,
  meta_description TEXT,
  keywords_used JSONB NOT NULL DEFAULT '[]'::jsonb,
  quality_notes JSONB NOT NULL DEFAULT '[]'::jsonb,
  word_count INTEGER NOT NULL DEFAULT 0,
  category VARCHAR(100) NOT NULL DEFAULT 'general',
  image_source TEXT,
  mid_interlinks_count INTEGER NOT NULL DEFAULT 0,
  seo_score INTEGER NOT NULL DEFAULT 0,
  seo_checks JSONB NOT NULL DEFAULT '{}'::jsonb,
  overview TEXT,
  seo_title VARCHAR(160),
  og_img_alt VARCHAR(255),
  faqs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  schema_jsonld JSONB,
  cms_format_mode VARCHAR(40) NOT NULL DEFAULT 'single_html',
  status VARCHAR(40) NOT NULL DEFAULT 'ready_to_publish',
  blog_url TEXT,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_blog_articles_queue_id ON blog_articles (queue_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_blog_articles_slug ON blog_articles (slug);

CREATE TABLE IF NOT EXISTS service_interlinks (
  id BIGSERIAL PRIMARY KEY,
  category VARCHAR(100) NOT NULL,
  service_name VARCHAR(200) NOT NULL,
  target_url TEXT NOT NULL,
  anchor_text VARCHAR(255),
  target_keywords TEXT,
  short_description TEXT,
  priority INTEGER NOT NULL DEFAULT 10,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_service_interlinks_cat_url ON service_interlinks (LOWER(category), target_url);

CREATE TABLE IF NOT EXISTS blog_client_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  daily_publish_limit INTEGER NOT NULL DEFAULT 5,
  min_words INTEGER NOT NULL DEFAULT 1200,
  max_words INTEGER NOT NULL DEFAULT 3000,
  target_words INTEGER NOT NULL DEFAULT 2000,
  mid_interlink_count INTEGER NOT NULL DEFAULT 3,
  is_publishing_paused BOOLEAN NOT NULL DEFAULT FALSE,
  default_image_url TEXT,
  publish_endpoint_url TEXT NOT NULL DEFAULT 'https://api.growmedia.digital/api/REPLACE_PUBLISH_ENDPOINT',
  admin_alert_email VARCHAR(255) NOT NULL DEFAULT 'amanmulla4020@gmail.com',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  cms_format_mode VARCHAR(40) NOT NULL DEFAULT 'single_html',
  site_name VARCHAR(200) NOT NULL DEFAULT 'GrowMedia Digital',
  site_base_url TEXT NOT NULL DEFAULT 'https://www.growmedia.digital',
  author_name VARCHAR(150) NOT NULL DEFAULT 'Editorial Team',
  include_inline_toc BOOLEAN NOT NULL DEFAULT FALSE,
  include_faqs BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by VARCHAR(100) NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO blog_client_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS workflow_error_logs (
  id BIGSERIAL PRIMARY KEY,
  queue_id BIGINT,
  node_name VARCHAR(200),
  provider VARCHAR(100),
  error_type VARCHAR(100),
  error_message TEXT,
  attempt_count INTEGER,
  execution_id VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
