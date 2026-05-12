#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const os = require('os');

const PORT = 3456;
const HOME = os.homedir();

const SOURCES = {
  local: {
    label: 'Local',
    root: path.join(HOME, '.claude', 'skills'),
    nested: false,
  },
  presales: {
    label: 'Presales',
    root: path.join(HOME, 'Downloads', 'presales-interns', 'skills'),
    nested: true,
  },
};

// ── Parsing ──────────────────────────────────────────────────────────────────

function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const block = m[1];
  const name = (block.match(/^name:\s*["']?(.+?)["']?\s*$/m) || [])[1] || '';
  const desc = (block.match(/^description:\s*["']?([\s\S]*?)["']?\s*$/m) || [])[1] || '';
  return { name: name.trim(), description: desc.trim() };
}

function readSkillMd(dir) {
  const skillPath = path.join(dir, 'SKILL.md');
  try {
    return fs.readFileSync(skillPath, 'utf8');
  } catch {
    return null;
  }
}

// ── Discovery ─────────────────────────────────────────────────────────────────

function scanLocalSkills(root) {
  const skills = [];
  let entries;
  try { entries = fs.readdirSync(root); } catch { return skills; }

  for (const entry of entries) {
    if (entry === '_archived' || entry.startsWith('.')) continue;
    const dir = path.join(root, entry);
    try {
      if (!fs.statSync(dir).isDirectory()) continue;
    } catch { continue; }
    const text = readSkillMd(dir);
    if (!text) continue;
    const fm = parseFrontmatter(text);
    skills.push({
      name: fm.name || entry,
      description: fm.description,
      source: 'local',
      category: '',
      path: dir,
      archived: false,
    });
  }
  return skills;
}

function scanArchivedLocalSkills(root) {
  const archivedDir = path.join(root, '_archived');
  const skills = [];
  let entries;
  try { entries = fs.readdirSync(archivedDir); } catch { return skills; }

  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    const dir = path.join(archivedDir, entry);
    try {
      if (!fs.statSync(dir).isDirectory()) continue;
    } catch { continue; }
    const text = readSkillMd(dir);
    const fm = text ? parseFrontmatter(text) : {};
    skills.push({
      name: fm.name || entry,
      description: fm.description || '',
      source: 'local',
      category: '',
      path: dir,
      archived: true,
    });
  }
  return skills;
}

function scanPresalesSkills(root) {
  const skills = [];
  let categories;
  try { categories = fs.readdirSync(root); } catch { return skills; }

  for (const cat of categories) {
    if (cat === '_archived' || cat.startsWith('.')) continue;
    const catDir = path.join(root, cat);
    try {
      if (!fs.statSync(catDir).isDirectory()) continue;
    } catch { continue; }

    let entries;
    try { entries = fs.readdirSync(catDir); } catch { continue; }

    for (const entry of entries) {
      if (entry === '_archived' || entry.startsWith('.')) continue;
      const dir = path.join(catDir, entry);
      try {
        if (!fs.statSync(dir).isDirectory()) continue;
      } catch { continue; }
      const text = readSkillMd(dir);
      if (!text) continue;
      const fm = parseFrontmatter(text);
      skills.push({
        name: fm.name || entry,
        description: fm.description || '',
        source: 'presales',
        category: cat,
        path: dir,
        archived: false,
      });
    }
  }
  return skills;
}

function scanArchivedPresalesSkills(root) {
  const skills = [];
  let categories;
  try { categories = fs.readdirSync(root); } catch { return skills; }

  for (const cat of categories) {
    if (cat === '_archived' || cat.startsWith('.')) continue;
    const catDir = path.join(root, cat);
    try {
      if (!fs.statSync(catDir).isDirectory()) continue;
    } catch { continue; }

    const archivedDir = path.join(catDir, '_archived');
    let entries;
    try { entries = fs.readdirSync(archivedDir); } catch { continue; }

    for (const entry of entries) {
      if (entry.startsWith('.')) continue;
      const dir = path.join(archivedDir, entry);
      try {
        if (!fs.statSync(dir).isDirectory()) continue;
      } catch { continue; }
      const text = readSkillMd(dir);
      const fm = text ? parseFrontmatter(text) : {};
      skills.push({
        name: fm.name || entry,
        description: fm.description || '',
        source: 'presales',
        category: cat,
        path: dir,
        archived: true,
      });
    }
  }
  return skills;
}

function getAllSkills() {
  const active = [
    ...scanLocalSkills(SOURCES.local.root),
    ...scanPresalesSkills(SOURCES.presales.root),
  ];
  const archived = [
    ...scanArchivedLocalSkills(SOURCES.local.root),
    ...scanArchivedPresalesSkills(SOURCES.presales.root),
  ];
  return { active, archived };
}

// ── Archive / Restore ─────────────────────────────────────────────────────────

function getArchiveDir(skillPath) {
  // Walk up until we find the skill root
  const localRoot = SOURCES.local.root;
  const presalesRoot = SOURCES.presales.root;

  if (skillPath.startsWith(localRoot)) {
    return path.join(localRoot, '_archived');
  }
  if (skillPath.startsWith(presalesRoot)) {
    const rel = path.relative(presalesRoot, skillPath);
    const parts = rel.split(path.sep);
    const category = parts[0];
    return path.join(presalesRoot, category, '_archived');
  }
  return null;
}

function moveDir(src, dest) {
  try {
    fs.renameSync(src, dest);
  } catch (e) {
    if (e.code === 'EXDEV') {
      copyDirSync(src, dest);
      rmDirSync(src);
    } else {
      throw e;
    }
  }
}

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src)) {
    const s = path.join(src, entry);
    const d = path.join(dest, entry);
    if (fs.statSync(s).isDirectory()) {
      copyDirSync(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function rmDirSync(dir) {
  for (const entry of fs.readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (fs.statSync(p).isDirectory()) rmDirSync(p);
    else fs.unlinkSync(p);
  }
  fs.rmdirSync(dir);
}

function archiveSkill(skillPath) {
  if (!fs.existsSync(skillPath)) return { error: 'Skill path not found', code: 404 };
  const archiveDir = getArchiveDir(skillPath);
  if (!archiveDir) return { error: 'Could not determine archive dir', code: 400 };
  fs.mkdirSync(archiveDir, { recursive: true });
  const dest = path.join(archiveDir, path.basename(skillPath));
  if (fs.existsSync(dest)) return { error: 'Already archived', code: 409 };
  moveDir(skillPath, dest);
  return { ok: true };
}

function restoreSkill(skillPath) {
  if (!fs.existsSync(skillPath)) return { error: 'Skill path not found', code: 404 };

  // skillPath is inside an _archived dir — parent is the _archived dir, grandparent is where it should go
  const archiveDir = path.dirname(skillPath);
  const targetDir = path.dirname(archiveDir);
  const dest = path.join(targetDir, path.basename(skillPath));
  if (fs.existsSync(dest)) return { error: 'Skill already exists at target', code: 409 };
  moveDir(skillPath, dest);
  return { ok: true };
}

// ── HTML ──────────────────────────────────────────────────────────────────────

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(s, n) {
  return s && s.length > n ? s.slice(0, n) + '…' : s || '';
}

function buildHtml({ active, archived }) {
  const localActive = active.filter(s => s.source === 'local');
  const presalesActive = active.filter(s => s.source === 'presales');

  const presalesCategories = [...new Set(presalesActive.map(s => s.category))].sort();

  const skillCard = (skill) => {
    const full = skill.description || '';
    const short = truncate(full, 120);
    const badge = skill.source === 'local'
      ? '<span class="badge badge-local">local</span>'
      : `<span class="badge badge-presales">presales · ${escHtml(skill.category)}</span>`;
    const btn = skill.archived
      ? `<button class="btn-restore" onclick="doRestore('${escHtml(skill.path)}', this)">Restore</button>`
      : `<button class="btn-archive" onclick="doArchive('${escHtml(skill.path)}', this)">Archive</button>`;

    return `
<div class="skill-card" data-name="${escHtml(skill.name)}" data-desc="${escHtml(skill.description)}" data-source="${skill.source}">
  <div class="skill-header">
    <span class="skill-name">${escHtml(skill.name)}</span>
    ${badge}
    ${btn}
  </div>
  <div class="skill-desc" data-short="${escHtml(short)}" data-full="${escHtml(full)}">
    <span class="desc-text">${escHtml(short)}</span>
    ${full.length > 120 ? '<button class="btn-expand" onclick="toggleDesc(this)">more</button>' : ''}
  </div>
</div>`;
  };

  const localSection = `
<section id="section-local" class="source-section">
  <h2 class="section-title">Local <span class="count">${localActive.length}</span></h2>
  <div class="skill-list" id="local-list">
    ${localActive.sort((a,b)=>a.name.localeCompare(b.name)).map(skillCard).join('')}
  </div>
</section>`;

  const presalesSections = presalesCategories.map(cat => {
    const skills = presalesActive.filter(s => s.category === cat).sort((a,b)=>a.name.localeCompare(b.name));
    return `
<details class="category-group" open>
  <summary class="category-title">Presales: ${escHtml(cat)} <span class="count">${skills.length}</span></summary>
  <div class="skill-list" data-category="${escHtml(cat)}">
    ${skills.map(skillCard).join('')}
  </div>
</details>`;
  }).join('');

  const presalesSection = `
<section id="section-presales" class="source-section">
  <h2 class="section-title">Presales <span class="count">${presalesActive.length}</span></h2>
  ${presalesSections}
</section>`;

  const archivedSection = archived.length > 0 ? `
<details class="archived-group" id="archived-section">
  <summary class="archived-title">Archived <span class="count" id="archived-count">${archived.length}</span></summary>
  <div class="skill-list" id="archived-list">
    ${archived.sort((a,b)=>a.name.localeCompare(b.name)).map(skillCard).join('')}
  </div>
</details>` : `
<details class="archived-group" id="archived-section">
  <summary class="archived-title">Archived <span class="count" id="archived-count">0</span></summary>
  <div class="skill-list" id="archived-list"></div>
</details>`;

  const totalActive = active.length;
  const totalArchived = archived.length;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Skill Manager</title>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #fff; color: #1a1a1a; }

  header { position: sticky; top: 0; background: #fff; border-bottom: 1px solid #e5e7eb; padding: 14px 20px; z-index: 10; }
  .header-row { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
  h1 { font-size: 1.1rem; font-weight: 700; white-space: nowrap; }
  .meta { font-size: 0.8rem; color: #6b7280; white-space: nowrap; }
  #search { flex: 1; min-width: 160px; max-width: 320px; padding: 6px 10px; border: 1px solid #d1d5db; border-radius: 6px; font-size: 0.85rem; outline: none; }
  #search:focus { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,.15); }

  .tabs { display: flex; gap: 6px; padding: 0 20px 0; margin-top: 10px; }
  .tab { padding: 5px 14px; border-radius: 20px; border: 1px solid #d1d5db; font-size: 0.8rem; cursor: pointer; background: #fff; color: #374151; }
  .tab.active { background: #6366f1; border-color: #6366f1; color: #fff; }
  .tab:hover:not(.active) { background: #f3f4f6; }

  main { max-width: 860px; margin: 0 auto; padding: 20px; }

  .source-section { margin-bottom: 28px; }
  .section-title { font-size: 0.9rem; font-weight: 600; color: #374151; margin-bottom: 10px; display: flex; align-items: center; gap: 6px; }

  .category-group { margin-bottom: 12px; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; }
  .category-title { padding: 10px 14px; font-size: 0.85rem; font-weight: 600; color: #374151; cursor: pointer; display: flex; align-items: center; gap: 6px; user-select: none; list-style: none; background: #f9fafb; }
  .category-title::-webkit-details-marker { display: none; }
  .category-title::before { content: "▶"; font-size: 0.6rem; transition: transform 0.15s; }
  details[open] .category-title::before { transform: rotate(90deg); }
  .category-group .skill-list { border-top: 1px solid #e5e7eb; }

  .archived-group { margin-top: 32px; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; }
  .archived-title { padding: 10px 14px; font-size: 0.85rem; font-weight: 600; color: #6b7280; cursor: pointer; display: flex; align-items: center; gap: 6px; user-select: none; list-style: none; background: #f9fafb; }
  .archived-title::-webkit-details-marker { display: none; }
  .archived-title::before { content: "▶"; font-size: 0.6rem; transition: transform 0.15s; }
  details[open] .archived-title::before { transform: rotate(90deg); }
  .archived-group .skill-list { border-top: 1px solid #e5e7eb; }

  .skill-list { border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; }
  .category-group .skill-list, .archived-group .skill-list { border: none; border-radius: 0; }
  .skill-card { padding: 12px 16px; border-bottom: 1px solid #f3f4f6; }
  .skill-card:last-child { border-bottom: none; }
  .skill-card.hidden { display: none; }

  .skill-header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .skill-name { font-weight: 600; font-size: 0.9rem; font-family: ui-monospace, monospace; }
  .badge { font-size: 0.7rem; padding: 2px 7px; border-radius: 10px; font-weight: 500; }
  .badge-local { background: #dbeafe; color: #1d4ed8; }
  .badge-presales { background: #dcfce7; color: #15803d; }

  .btn-archive, .btn-restore { margin-left: auto; padding: 4px 12px; border-radius: 6px; font-size: 0.78rem; cursor: pointer; transition: background 0.15s, color 0.15s; }
  .btn-archive { border: 1px solid #d1d5db; background: #fff; color: #374151; }
  .btn-archive:hover { border-color: #ef4444; color: #ef4444; background: #fef2f2; }
  .btn-archive:disabled { opacity: 0.5; cursor: default; }
  .btn-restore { border: 1px solid #16a34a; background: #fff; color: #16a34a; }
  .btn-restore:hover { background: #f0fdf4; }
  .btn-restore:disabled { opacity: 0.5; cursor: default; }

  .skill-desc { margin-top: 4px; font-size: 0.82rem; color: #6b7280; line-height: 1.4; }
  .btn-expand { background: none; border: none; color: #6366f1; cursor: pointer; font-size: 0.78rem; margin-left: 4px; padding: 0; text-decoration: underline; }

  .count { font-weight: 400; color: #9ca3af; font-size: 0.8em; }

  .no-results { text-align: center; padding: 40px; color: #9ca3af; font-size: 0.9rem; display: none; }

  @media (max-width: 600px) {
    .skill-header { gap: 6px; }
    .btn-archive, .btn-restore { margin-left: 0; margin-top: 6px; }
  }
</style>
</head>
<body>
<header>
  <div class="header-row">
    <h1>Skill Manager</h1>
    <span class="meta" id="meta-summary">${totalActive} active &middot; ${totalArchived} archived</span>
    <input type="search" id="search" placeholder="&#128269; Search skills…" oninput="filterSkills(this.value)" autocomplete="off">
  </div>
  <div class="tabs">
    <button class="tab active" onclick="setTab('all', this)">All</button>
    <button class="tab" onclick="setTab('local', this)">Local (${localActive.length})</button>
    <button class="tab" onclick="setTab('presales', this)">Presales (${presalesActive.length})</button>
  </div>
</header>
<main>
  ${localSection}
  ${presalesSection}
  <div class="no-results" id="no-results">No skills match your search.</div>
  ${archivedSection}
</main>
<script>
let currentTab = 'all';
let currentQuery = '';

function setTab(tab, el) {
  currentTab = tab;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  applyFilters();
}

function filterSkills(q) {
  currentQuery = q.toLowerCase().trim();
  applyFilters();
}

function applyFilters() {
  const q = currentQuery;
  const tab = currentTab;
  let visibleCount = 0;

  document.querySelectorAll('.skill-card:not(.archived-card)').forEach(card => {
    const name = (card.dataset.name || '').toLowerCase();
    const desc = (card.dataset.desc || '').toLowerCase();
    const source = card.dataset.source;

    const matchesQuery = !q || name.includes(q) || desc.includes(q);
    const matchesTab = tab === 'all' || source === tab;

    const show = matchesQuery && matchesTab;
    card.classList.toggle('hidden', !show);
    if (show) visibleCount++;
  });

  document.getElementById('no-results').style.display = visibleCount === 0 ? 'block' : 'none';

  // Show/hide source sections based on tab
  const localSection = document.getElementById('section-local');
  const presalesSection = document.getElementById('section-presales');
  if (localSection) localSection.style.display = (tab === 'presales') ? 'none' : '';
  if (presalesSection) presalesSection.style.display = (tab === 'local') ? 'none' : '';
}

function toggleDesc(btn) {
  const descEl = btn.parentElement;
  const textEl = descEl.querySelector('.desc-text');
  const isExpanded = btn.textContent === 'less';
  textEl.textContent = isExpanded ? descEl.dataset.short : descEl.dataset.full;
  btn.textContent = isExpanded ? 'more' : 'less';
}

async function doArchive(skillPath, btn) {
  btn.disabled = true;
  btn.textContent = '…';
  try {
    const r = await fetch('/archive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: skillPath }),
    });
    const data = await r.json();
    if (!r.ok || data.error) { alert('Archive failed: ' + (data.error || r.status)); btn.disabled = false; btn.textContent = 'Archive'; return; }

    const card = btn.closest('.skill-card');
    // Move card to archived section
    btn.textContent = 'Restore';
    btn.className = 'btn-restore';
    btn.onclick = (e) => doRestore(skillPath, e.target);
    card.classList.add('archived-card');

    const archivedList = document.getElementById('archived-list');
    archivedList.appendChild(card);

    // Update counts
    const archivedCount = document.getElementById('archived-count');
    archivedCount.textContent = parseInt(archivedCount.textContent || 0) + 1;
    updateMetaSummary(-1, 1);
    btn.disabled = false;
  } catch (e) {
    alert('Error: ' + e.message);
    btn.disabled = false;
    btn.textContent = 'Archive';
  }
}

async function doRestore(skillPath, btn) {
  btn.disabled = true;
  btn.textContent = '…';
  try {
    const r = await fetch('/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: skillPath }),
    });
    const data = await r.json();
    if (!r.ok || data.error) { alert('Restore failed: ' + (data.error || r.status)); btn.disabled = false; btn.textContent = 'Restore'; return; }

    // Reload page to restore skill to correct section
    window.location.reload();
  } catch (e) {
    alert('Error: ' + e.message);
    btn.disabled = false;
    btn.textContent = 'Restore';
  }
}

function updateMetaSummary(activeDelta, archivedDelta) {
  const el = document.getElementById('meta-summary');
  const m = el.textContent.match(/(\\d+) active.*?(\\d+) archived/);
  if (!m) return;
  const a = parseInt(m[1]) + activeDelta;
  const ar = parseInt(m[2]) + archivedDelta;
  el.innerHTML = a + ' active &middot; ' + ar + ' archived';
}
<\/script>
</body>
</html>`;
}

// ── Server ────────────────────────────────────────────────────────────────────

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => data += chunk);
    req.on('end', () => {
      try { resolve(JSON.parse(data)); }
      catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function sendHtml(res, html) {
  const body = Buffer.from(html, 'utf8');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url);
  const pathname = parsed.pathname;

  if (req.method === 'GET' && pathname === '/') {
    const skills = getAllSkills();
    const html = buildHtml(skills);
    return sendHtml(res, html);
  }

  if (req.method === 'POST' && pathname === '/archive') {
    const body = await readBody(req);
    if (!body.path) return sendJson(res, 400, { error: 'Missing path' });
    const result = archiveSkill(body.path);
    return sendJson(res, result.ok ? 200 : (result.code || 500), result);
  }

  if (req.method === 'POST' && pathname === '/restore') {
    const body = await readBody(req);
    if (!body.path) return sendJson(res, 400, { error: 'Missing path' });
    const result = restoreSkill(body.path);
    return sendJson(res, result.ok ? 200 : (result.code || 500), result);
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  const localCount = scanLocalSkills(SOURCES.local.root).length;
  const presalesCount = scanPresalesSkills(SOURCES.presales.root).length;
  console.log(`Skill Manager running at http://localhost:${PORT}`);
  console.log(`  Local skills:    ${SOURCES.local.root} (${localCount} skills)`);
  console.log(`  Presales skills: ${SOURCES.presales.root} (${presalesCount} skills)`);
  console.log('Press Ctrl+C to stop.');
});
