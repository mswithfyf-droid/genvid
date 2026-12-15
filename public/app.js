const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STATUS_LABEL = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  revision: 'Revisión',
  aprobado: 'Aprobado',
  error: 'Error',
};

const ui = { model: null, date: null, models: [], readiness: {} };

async function api(path, opts) {
  const res = await fetch(path, opts);
  if (res.status === 401) location.href = '/login.html';
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw Object.assign(new Error(body?.error || res.statusText), { status: res.status, body });
  return body;
}

function readHash() {
  const [model, date] = location.hash.replace(/^#\/?/, '').split('/');
  return { model: model || null, date: date || null };
}
function go(model, date) {
  location.hash = date ? `/${model}/${date}` : `/${model}`;
}

async function boot() {
  const status = await api('/api/status');
  $('#drive-status').textContent = status.driveMode === 'mock' ? 'Demo (datos simulados)' : status.driveConnected ? 'Drive conectado' : 'Drive sin conectar';
  if (!status.driveConnected) {
    $('#connect').hidden = false;
    return;
  }
  $('#app').hidden = false;
  ui.models = await api('/api/models');
  window.addEventListener('hashchange', route);
  route();
}

async function route() {
  let { model, date } = readHash();
  if (!model || !ui.models.some((m) => m.id === model)) return go(ui.models[0].id);
  renderTabs(model);
  if (model !== ui.model) {
    ui.model = model;
    ui.date = null;
    await loadDays(model);
  }
  if (!date) {
    // Por defecto: hoy si existe; si no, el día más reciente que no sea futuro.
    const dates = [...document.querySelectorAll('#day-list li[data-date]')].map((li) => li.dataset.date);
    const t = new Date();
    const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    const pick = dates.find((d) => d <= today) || dates[dates.length - 1];
    if (pick) return go(model, pick);
    renderEmptyDay('No hay carpetas de día para este modelo.');
    return;
  }
  ui.date = date;
  for (const li of document.querySelectorAll('#day-list li')) li.classList.toggle('active', li.dataset.date === date);
  await loadDay(model, date);
}

function renderTabs(active) {
  const nav = $('#models');
  nav.innerHTML = '';
  for (const m of ui.models) {
    const a = document.createElement('a');
    a.href = `#/${m.id}`;
    a.textContent = m.name;
    a.className = m.id === active ? 'active' : '';
    if (!m.found) {
      a.title = 'No se ha encontrado la carpeta de este modelo en Drive';
      a.classList.add('missing');
    }
    nav.append(a);
  }
}

async function loadDays(model) {
  const list = $('#day-list');
  list.innerHTML = '<li class="muted">Cargando…</li>';
  const [{ days, undated }, readiness] = await Promise.all([
    api(`/api/models/${model}/days`),
    api(`/api/models/${model}/generation-readiness`).catch(() => null),
  ]);
  ui.readiness[model] = readiness;
  list.innerHTML = '';
  if (days.length === 0) list.innerHTML = '<li class="muted">Sin días</li>';
  for (const d of days) {
    const li = document.createElement('li');
    li.dataset.date = d.date;
    li.innerHTML = `<a href="#/${model}/${d.date}">${d.label}</a><span class="muted small">${d.accounts.length} cuenta${d.accounts.length === 1 ? '' : 's'}</span>`;
    list.append(li);
  }
  $('#undated').textContent = undated.length
    ? `Carpetas sin fecha reconocible: ${undated.map((u) => `${u.account}/${u.folder}`).join(', ')}`
    : '';
}

function renderEmptyDay(msg) {
  $('#day-title').textContent = '';
  $('#day-count').textContent = '';
  $('#accounts').innerHTML = `<p class="muted">${esc(msg)}</p>`;
}

function fmtDuration(ms) {
  if (!ms) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

async function loadDay(model, date) {
  const box = $('#accounts');
  box.innerHTML = '<p class="muted">Cargando vídeos…</p>';
  const day = await api(`/api/models/${model}/days/${date}`);
  if (ui.model !== model || ui.date !== date) return;
  const total = day.accounts.reduce((n, a) => n + a.videos.length, 0);
  $('#day-title').textContent = day.label;
  $('#day-count').textContent = `${total} vídeo${total === 1 ? '' : 's'}`;

  const r = ui.readiness[model];
  const notice = $('#gen-notice');
  if (r && !r.ready) {
    notice.hidden = false;
    notice.innerHTML = `<strong>Generación aún no disponible.</strong> Falta:<ul>${r.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`;
  } else notice.hidden = true;

  box.innerHTML = '';
  const tpl = $('#video-card');
  for (const acc of day.accounts) {
    const section = document.createElement('section');
    section.className = 'account';
    section.innerHTML = `<h3>${esc(acc.account)} <span class="muted small">${acc.videos.length}</span></h3>`;
    const grid = document.createElement('div');
    grid.className = 'grid';
    if (acc.videos.length === 0) grid.innerHTML = '<p class="muted small">Carpeta vacía</p>';
    for (const v of acc.videos) {
      const card = tpl.content.cloneNode(true);
      const video = card.querySelector('video');
      video.src = `/api/videos/${v.id}/stream`;
      video.poster = `/api/videos/${v.id}/thumbnail`;
      card.querySelector('.card-title').textContent = v.name;
      const badge = card.querySelector('.badge');
      badge.textContent = STATUS_LABEL[v.status] || v.status;
      badge.dataset.status = v.status;
      card.querySelector('.duration').textContent = fmtDuration(v.durationMs);
      const btn = card.querySelector('.generate');
      btn.disabled = !(r && r.ready);
      btn.title = btn.disabled ? 'Pendiente de configurar Higgsfield' : '';
      btn.addEventListener('click', () => generate(v.id, btn));
      grid.append(card);
    }
    section.append(grid);
    box.append(section);
  }
  if (day.accounts.length === 0) box.innerHTML = '<p class="muted">Sin vídeos este día.</p>';
}

async function generate(fileId, btn) {
  btn.disabled = true;
  try {
    await api(`/api/videos/${fileId}/generate`, { method: 'POST' });
  } catch (e) {
    alert(e.message);
  } finally {
    btn.disabled = false;
  }
}

$('#refresh').addEventListener('click', async () => {
  await api('/api/refresh', { method: 'POST' });
  ui.model = null;
  ui.models = await api('/api/models');
  route();
});

boot().catch((e) => {
  document.body.insertAdjacentHTML('beforeend', `<p class="error pad">Error: ${esc(e.message)}</p>`);
});
