const state = {
  dashboard: null,
  articles: [],
  queue: [],
  interlinks: [],
  logs: null,
  accessKey: localStorage.getItem('blog_dashboard_key') || '',
};

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function sanitizePreviewHtml(html) {
  return String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, '')
    .replace(/javascript:/gi, '#');
}

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast${isError ? ' error' : ''}`;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 3600);
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.accessKey) headers['X-Dashboard-Key'] = state.accessKey;
  const resp = await fetch(url, { ...options, headers });
  const data = await resp.json().catch(() => ({}));
  if (resp.status === 401) {
    document.getElementById('authGate').classList.remove('hidden');
    throw new Error(data.message || 'Passcode required');
  }
  if (!resp.ok) {
    throw new Error(data.message || `Request failed (${resp.status})`);
  }
  return data;
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
}

function renderStatusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (['published', 'completed', 'active', 'true'].includes(s)) return `<span class="pill pill-green">${esc(status)}</span>`;
  if (['ready_to_publish', 'pending', 'processing', 'review'].includes(s)) return `<span class="pill pill-amber">${esc(status)}</span>`;
  if (['failed', 'error', 'false'].includes(s)) return `<span class="pill pill-red">${esc(status)}</span>`;
  return `<span class="pill pill-blue">${esc(status)}</span>`;
}

function renderDashboard() {
  const d = state.dashboard;
  if (!d) return;
  const cfg = d.settings || {};
  const qc = d.queue_counts || {};

  document.getElementById('brandSiteName').textContent = cfg.site_name || 'Blog Automation Studio';
  document.getElementById('n8nFormLink').href = d.form_upload_url || '#';

  const paused = Boolean(cfg.is_publishing_paused);
  const badge = document.getElementById('statusBadge');
  badge.textContent = paused ? 'Publishing Paused' : 'Publishing Active';
  badge.className = `pill ${paused ? 'pill-amber' : 'pill-green'}`;
  document.getElementById('btnPauseToggle').textContent = paused ? 'Resume Publishing' : 'Pause Publishing';

  document.getElementById('kpiToday').textContent = `${d.published_today || 0} / ${cfg.daily_publish_limit || 5}`;
  document.getElementById('kpiRemaining').textContent = `${d.remaining_today || 0} slots remaining today`;
  document.getElementById('kpiPublishedTotal').textContent = d.published_total || 0;
  document.getElementById('kpiStaged').textContent = `${d.staged_ready_articles || 0} staged ready`;
  document.getElementById('kpiQueuePending').textContent = qc.pending || 0;
  document.getElementById('kpiQueueFailed').textContent = `${qc.failed || 0} failed · ${qc.processing || 0} processing`;
  document.getElementById('kpiSeoScore').textContent = `${d.avg_seo_score_7d || 0} / 100`;
  document.getElementById('kpiWordsLinks').textContent = `${d.avg_word_count_7d || 0} avg words · ${d.avg_mid_interlinks_7d || 0} mid-links`;

  document.getElementById('quickFaqToggle').checked = cfg.include_faqs !== false;
  document.getElementById('quickTocToggle').checked = Boolean(cfg.include_inline_toc);
  document.getElementById('quickPauseToggle').checked = paused;

  const summaryItems = [
    ['Daily Post Limit', `${cfg.daily_publish_limit || 5} / day`],
    ['Word Range', `${cfg.min_words || 1200} – ${cfg.max_words || 3000} (target ${cfg.target_words || 2000})`],
    ['Mid-Blog Links', `${cfg.mid_interlink_count || 3} keyword links`],
    ['FAQs Enabled', cfg.include_faqs !== false ? 'Yes (ON)' : 'No (OFF)'],
    ['CMS Mode', cfg.cms_format_mode || 'single_html'],
    ['Target Endpoint', cfg.publish_endpoint_url || 'Not set'],
  ];
  document.getElementById('overviewConfigSummary').innerHTML = summaryItems
    .map(([k, v]) => `<div class="config-item"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`)
    .join('');

  const form = document.getElementById('settingsForm');
  for (const el of form.elements) {
    if (!el.name || cfg[el.name] === undefined) continue;
    el.value = cfg[el.name] === null ? '' : String(cfg[el.name]);
  }
}

function renderArticles() {
  const makeRow = (a, compact = false) => `
    <tr>
      <td>
        <strong>${esc(a.title)}</strong>
        <div class="muted small">/${esc(a.slug)}</div>
      </td>
      <td>${esc(a.category || 'general')}</td>
      <td>${esc(a.word_count)}</td>
      <td><strong>${esc(a.seo_score)}</strong>/100</td>
      <td>${compact ? `${esc(a.mid_interlinks_count)} links · ${esc(a.faq_count)} FAQs` : esc(a.mid_interlinks_count)}</td>
      ${compact ? '' : `<td>${esc(a.faq_count)}</td>`}
      <td>${renderStatusBadge(a.status)}</td>
      <td>
        <button class="btn btn-secondary btn-sm" onclick="openArticlePreview(${Number(a.id)})">Preview</button>
        ${a.blog_url ? `<a class="btn btn-link btn-sm" href="${esc(a.blog_url)}" target="_blank" rel="noopener">Open &nearr;</a>` : ''}
      </td>
    </tr>
  `;
  document.getElementById('overviewArticlesBody').innerHTML =
    state.articles.slice(0, 6).map((a) => makeRow(a, true)).join('') ||
    '<tr><td colspan="7" class="muted">No articles yet. Upload topics in Queue &amp; Upload to generate your first post.</td></tr>';

  document.getElementById('articlesTableBody').innerHTML =
    state.articles.map((a) => makeRow(a, false)).join('') ||
    '<tr><td colspan="8" class="muted">No articles found.</td></tr>';
}

function renderQueue() {
  document.getElementById('queueTableBody').innerHTML = state.queue.map((q) => `
    <tr>
      <td>#${esc(q.id)}</td>
      <td>
        <strong>${esc(q.title)}</strong>
        <div class="muted small">${esc(q.keywords)}</div>
      </td>
      <td>${esc(q.category)}</td>
      <td>${esc(q.publish_mode)}</td>
      <td>${esc(q.attempt_count)}</td>
      <td>${renderStatusBadge(q.status)}</td>
      <td class="small muted">${esc(q.last_error || '')}</td>
      <td>
        ${['failed', 'processing'].includes(q.status) ? `<button class="btn btn-secondary btn-sm" onclick="retryJob(${Number(q.id)})">Retry</button>` : ''}
        ${['pending', 'failed'].includes(q.status) ? `<button class="btn btn-danger btn-sm" onclick="deleteJob(${Number(q.id)})">Delete</button>` : ''}
      </td>
    </tr>
  `).join('') || '<tr><td colspan="8" class="muted">Queue is empty.</td></tr>';
}

function renderInterlinksAndLogs() {
  document.getElementById('interlinksTableBody').innerHTML = state.interlinks.map((l) => `
    <tr>
      <td>${esc(l.category)}</td>
      <td>
        <strong>${esc(l.service_name)}</strong>
        <div class="muted small">${esc(l.target_url)}</div>
      </td>
      <td class="small">${esc(l.target_keywords || '')}</td>
      <td>${renderStatusBadge(l.is_active ? 'active' : 'false')}</td>
      <td>
        <button class="btn btn-secondary btn-sm" onclick="toggleInterlink(${Number(l.id)})">${l.is_active ? 'Disable' : 'Enable'}</button>
        <button class="btn btn-danger btn-sm" onclick="deleteInterlink(${Number(l.id)})">Delete</button>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="5" class="muted">No service interlinks configured yet.</td></tr>';

  const batches = state.logs?.batches || [];
  document.getElementById('batchesTableBody').innerHTML = batches.map((b) => `
    <tr>
      <td>${esc(b.file_name)}</td>
      <td>${esc(b.total_rows)}</td>
      <td>${esc(b.accepted_count)}</td>
      <td>${esc(b.duplicate_count)}</td>
      <td>${esc(b.invalid_count)}</td>
      <td class="small muted">${esc(String(b.created_at || '').slice(0, 16).replace('T', ' '))}</td>
    </tr>
  `).join('') || '<tr><td colspan="6" class="muted">No upload batches logged.</td></tr>';

  const errs = state.logs?.workflow_errors || [];
  document.getElementById('errorsTableBody').innerHTML = errs.map((e) => `
    <tr>
      <td>${esc(e.node_name)}</td>
      <td>${esc(e.provider)}</td>
      <td class="small">${esc(e.error_message)}</td>
      <td class="small muted">${esc(String(e.created_at || '').slice(0, 16).replace('T', ' '))}</td>
    </tr>
  `).join('') || '<tr><td colspan="4" class="muted">No workflow errors recorded.</td></tr>';
}

async function loadAll() {
  const [dash, arts, q, links, logs] = await Promise.all([
    apiFetch('/api/dashboard'),
    apiFetch('/api/articles?limit=40'),
    apiFetch('/api/queue'),
    apiFetch('/api/interlinks'),
    apiFetch('/api/logs'),
  ]);
  state.dashboard = dash;
  state.articles = arts.articles || [];
  state.queue = q.queue || [];
  state.interlinks = links.interlinks || [];
  state.logs = logs;
  renderDashboard();
  renderArticles();
  renderQueue();
  renderInterlinksAndLogs();
}

async function updateSettingsPatch(patch, successMsg = 'Settings saved.') {
  const res = await apiFetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  state.dashboard.settings = res.settings;
  renderDashboard();
  showToast(successMsg);
}

window.openArticlePreview = async (id) => {
  try {
    const { article: a } = await apiFetch(`/api/articles/${id}`);
    document.getElementById('modalTitle').textContent = a.title;
    document.getElementById('modalMeta').textContent = `${a.word_count} words · SEO ${a.seo_score}/100 · ${a.mid_interlinks_count} mid-links · ${a.cms_format_mode}`;

    const faqs = Array.isArray(a.faqs_json) ? a.faqs_json : [];
    let bodyHtml = sanitizePreviewHtml(a.content || '');
    const ovHtml = sanitizePreviewHtml(a.overview || '');
    if (ovHtml && bodyHtml.trim().startsWith(ovHtml.trim())) {
      bodyHtml = bodyHtml.trim().slice(ovHtml.trim().length).trim();
    }
    if (faqs.length > 0) {
      bodyHtml = bodyHtml.replace(/<h2\b[^>]*>\s*(?:<strong\b[^>]*>)?\s*Frequently Asked Questions\s*(?:<\/strong>)?\s*<\/h2>[\s\S]*$/i, '').trim();
    }

    const faqMarkup = faqs.length > 0
      ? `<h3>Frequently Asked Questions (${faqs.length})</h3>` +
        faqs.map((f) => `<div class="faq-card"><strong>${esc(f.question)}</strong><p>${esc(f.answer)}</p></div>`).join('')
      : `<p class="muted small"><em>FAQs disabled or empty for this article (0 FAQ items).</em></p>`;

    const canonical = `${String(a.site_base_url || 'https://www.example.com').replace(/\/+$/, '')}/blog/${esc(a.slug)}`;
    document.getElementById('modalBody').innerHTML = `
      ${a.image_source ? `<img class="hero" src="${esc(a.image_source)}" alt="${esc(a.og_img_alt || a.title)}" />` : ''}
      <div class="serp-box">
        <div class="serp-title">${esc(a.seo_title || a.title)}</div>
        <div class="serp-url">${canonical}</div>
        <div class="small muted">${esc(a.meta_description || '')}</div>
      </div>
      <div class="article-preview">
        <div><strong>Overview:</strong> ${ovHtml}</div>
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0;" />
        ${bodyHtml}
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:22px 0;" />
        ${faqMarkup}
      </div>
    `;
    document.getElementById('articleModal').classList.remove('hidden');
  } catch (err) {
    showToast(err.message, true);
  }
};

window.retryJob = async (id) => {
  try {
    await apiFetch(`/api/queue/${id}/retry`, { method: 'POST' });
    showToast(`Job #${id} re-queued.`);
    await loadAll();
  } catch (err) {
    showToast(err.message, true);
  }
};

window.deleteJob = async (id) => {
  try {
    await apiFetch(`/api/queue/${id}`, { method: 'DELETE' });
    showToast(`Job #${id} removed.`);
    await loadAll();
  } catch (err) {
    showToast(err.message, true);
  }
};

window.toggleInterlink = async (id) => {
  try {
    await apiFetch(`/api/interlinks/${id}/toggle`, { method: 'PATCH' });
    showToast('Interlink updated.');
    await loadAll();
  } catch (err) {
    showToast(err.message, true);
  }
};

window.deleteInterlink = async (id) => {
  try {
    await apiFetch(`/api/interlinks/${id}`, { method: 'DELETE' });
    showToast('Interlink deleted.');
    await loadAll();
  } catch (err) {
    showToast(err.message, true);
  }
};

document.addEventListener('DOMContentLoaded', async () => {
  document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  document.querySelectorAll('[data-jump]').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.jump)));
  document.getElementById('btnCloseModal').addEventListener('click', () => document.getElementById('articleModal').classList.add('hidden'));
  document.getElementById('modalCloseBg').addEventListener('click', () => document.getElementById('articleModal').classList.add('hidden'));

  document.getElementById('authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.accessKey = document.getElementById('authKeyInput').value.trim();
    localStorage.setItem('blog_dashboard_key', state.accessKey);
    try {
      await loadAll();
      document.getElementById('authGate').classList.add('hidden');
    } catch (err) {
      const errEl = document.getElementById('authError');
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('quickFaqToggle').addEventListener('change', (e) => {
    updateSettingsPatch({ include_faqs: e.target.checked }, `FAQs ${e.target.checked ? 'enabled' : 'disabled'}.`).catch((err) => showToast(err.message, true));
  });
  document.getElementById('quickTocToggle').addEventListener('change', (e) => {
    updateSettingsPatch({ include_inline_toc: e.target.checked }, `Inline TOC ${e.target.checked ? 'enabled' : 'disabled'}.`).catch((err) => showToast(err.message, true));
  });
  document.getElementById('quickPauseToggle').addEventListener('change', (e) => {
    updateSettingsPatch({ is_publishing_paused: e.target.checked }, e.target.checked ? 'Publishing paused.' : 'Publishing resumed.').catch((err) => showToast(err.message, true));
  });
  document.getElementById('btnPauseToggle').addEventListener('click', () => {
    const nextPaused = !Boolean(state.dashboard?.settings?.is_publishing_paused);
    updateSettingsPatch({ is_publishing_paused: nextPaused }, nextPaused ? 'Publishing paused.' : 'Publishing resumed.').catch((err) => showToast(err.message, true));
  });

  document.getElementById('btnPublishNow').addEventListener('click', async () => {
    try {
      await apiFetch('/api/actions/publish-now', { method: 'POST' });
      showToast('Publisher triggered on n8n.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('btnSyncSheet').addEventListener('click', async () => {
    try {
      await apiFetch('/api/actions/sync-interlinks', { method: 'POST' });
      showToast('Google Sheet sync triggered on n8n.');
      await loadAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    try {
      await updateSettingsPatch(payload, 'All client settings saved.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = document.getElementById('uploadFileInput').files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiFetch('/api/upload', { method: 'POST', body: fd });
      const box = document.getElementById('uploadResult');
      box.textContent = JSON.stringify(res.n8n_response, null, 2);
      box.classList.remove('hidden');
      showToast('Batch uploaded to n8n successfully.');
      await loadAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('quickQueueForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await apiFetch('/api/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      e.target.reset();
      showToast('Topic added to queue.');
      await loadAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('interlinkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await apiFetch('/api/interlinks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      e.target.reset();
      showToast('Service interlink saved.');
      await loadAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('btnRefreshArticles').addEventListener('click', () => loadAll().catch((e) => showToast(e.message, true)));
  document.getElementById('btnRefreshQueue').addEventListener('click', () => loadAll().catch((e) => showToast(e.message, true)));

  try {
    const auth = await fetch('/api/auth/status', {
      headers: state.accessKey ? { 'X-Dashboard-Key': state.accessKey } : {},
    }).then((r) => r.json());
    if (auth.authRequired && !auth.authenticated) {
      document.getElementById('authGate').classList.remove('hidden');
    } else {
      await loadAll();
    }
  } catch (err) {
    showToast(err.message, true);
  }
});
