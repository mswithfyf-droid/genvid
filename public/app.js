// genvid · interfaz
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (name, cls = 'i') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const STATUS = {
  pendiente: 'Pendiente',
  en_proceso: 'En proceso',
  revision: 'En revisión',
  aprobado: 'Aprobado',
  error: 'Error',
};
// Motivos rápidos: una lista corta y estable facilita aprender de las decisiones después.
const REASONS = ['Cara distinta a la referencia', 'Deformaciones', 'Fondo cambiado', 'Movimiento poco natural', 'Baja calidad', 'Muy bien'];
const STATUS_ORDER = ['aprobado', 'revision', 'en_proceso', 'error', 'pendiente'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

const ui = {
  status: null,
  models: [],
  model: null,
  days: [],
  date: null,
  account: 'all',
  day: null,
  readiness: {},
  sheetId: null,
  pollTimer: null,
  selected: new Set(),
};

// ---------- Utilidades ----------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) {
    location.href = '/login.html';
    throw new Error('Sesión caducada');
  }
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw Object.assign(new Error(body?.error || res.statusText), { status: res.status, body });
  return body;
}

function todayKey() {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
function parts(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return { y, m, d, wd: WEEKDAYS[dt.getUTCDay()], mo: MONTHS[m - 1] };
}
function longDate(dateKey) {
  const p = parts(dateKey);
  const rel = dateKey === todayKey() ? 'hoy, ' : '';
  return `${rel}${p.wd} ${p.d} de ${p.mo}`;
}
const fmtDur = (ms) => {
  if (!ms) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const fmtSize = (b) => (b ? (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(1)} MB`) : '—');
const fmtTime = (iso) => {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? hm : `${d.getDate()} ${MONTHS[d.getMonth()]} · ${hm}`;
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function toast(text, kind = 'aprobado', ic = 'circle-check') {
  const el = document.createElement('div');
  el.className = 'toast';
  el.dataset.c = kind;
  el.innerHTML = `${icon(ic)}<span>${esc(text)}</span>`;
  $('#toasts').append(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 320);
  }, 3200);
}

/** Cambia el contenido con una transición si el navegador la soporta. */
function transition(fn) {
  if (document.startViewTransition && !reduceMotion) return document.startViewTransition(fn).finished.catch(() => {});
  fn();
  return Promise.resolve();
}

// ---------- Rutas ----------
// #/v/<modelo>/<fecha>[/<vídeo>] · #/actividad · #/config
function readRoute() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (p[0] === 'actividad' || p[0] === 'config') return { view: p[0] };
  if (p[0] === 'v') return { view: 'videos', model: p[1], date: p[2], video: p[3] };
  return { view: 'videos' };
}
function go(route, replace = false) {
  const h = route.view === 'videos'
    ? `#/v/${[route.model, route.date, route.video].filter(Boolean).join('/')}`
    : `#/${route.view}`;
  if (replace) history.replaceState(null, '', h);
  else location.hash = h;
  if (replace) onRoute();
}

function showView(name) {
  for (const v of $$('.view')) v.hidden = v.id !== `view-${name}`;
  for (const a of $$('.rail-list a')) {
    a.classList.toggle('active', a.dataset.view === name || (name === 'videos' && a.dataset.model === ui.model));
  }
}

async function onRoute() {
  const r = readRoute();
  if (!ui.status.driveConnected) return showView('connect');
  if (r.view === 'actividad') { closeSheet(true); showView('actividad'); return loadActivity(); }
  if (r.view === 'config') { closeSheet(true); showView('config'); return loadSetup(); }

  const model = ui.models.find((m) => m.id === r.model) ? r.model : ui.models[0]?.id;
  if (!model) return;
  if (model !== r.model) return go({ view: 'videos', model }, true);

  const modelChanged = model !== ui.model;
  if (modelChanged) {
    ui.model = model;
    ui.account = 'all';
    renderModelHead();
    await loadDays();
  }
  showView('videos');

  if (!r.date || !ui.days.some((d) => d.date === r.date)) {
    const t = todayKey();
    const pick = ui.days.find((d) => d.date <= t)?.date || ui.days.at(-1)?.date;
    if (pick) return go({ view: 'videos', model, date: pick, video: r.video }, true);
    renderNoDays();
    return;
  }
  if (r.date !== ui.date || modelChanged) {
    if (ui.selected.size) clearSelection();
    ui.date = r.date;
    markDay();
    await loadDay();
  }
  if (r.video) openSheet(r.video);
  else closeSheet(true);
}

// ---------- Barra lateral ----------
function renderRail() {
  $('#model-nav').innerHTML = ui.models
    .map((m) => `<a href="#/v/${esc(m.id)}" data-model="${esc(m.id)}" data-m="${esc(m.id)}" ${m.found ? '' : 'title="No se encuentra su carpeta en Drive"'}>
        <span class="swatch"></span>${esc(m.name)}<span class="count">${m.found ? plural(m.accounts.length, 'cuenta', 'cuentas') : 'sin carpeta'}</span></a>`)
    .join('');
  const pill = $('#drive-pill');
  const s = ui.status;
  pill.dataset.state = s.driveMode === 'mock' ? 'demo' : s.driveConnected ? 'ok' : 'off';
  $('.conn-text', pill).textContent = s.driveMode === 'mock' ? 'Demo · datos simulados' : s.driveConnected ? 'Drive conectado' : 'Drive sin conectar';
  if (s.driveMode === 'mock') $('#logout-form').hidden = true;
}

function renderModelHead() {
  const m = ui.models.find((x) => x.id === ui.model);
  $('#model-title').textContent = m.name;
  $('#model-swatch').dataset.m = m.id;
  $('#model-sub').textContent = m.found ? plural(m.accounts.length, 'cuenta', 'cuentas') : 'No se encuentra la carpeta del modelo en Drive';
  const seg = $('#account-filter');
  const opts = [{ id: 'all', name: 'Todas' }, ...m.accounts.map((a) => ({ id: a.name, name: a.name }))];
  seg.innerHTML = `<span class="seg-thumb"></span>${opts
    .map((o) => `<button role="tab" data-acc="${esc(o.id)}" aria-selected="${o.id === ui.account}">${esc(o.name)}</button>`)
    .join('')}`;
  seg.hidden = m.accounts.length < 2;
  requestAnimationFrame(() => moveThumb(seg));
}

function moveThumb(seg) {
  const on = $('[aria-selected="true"]', seg);
  const thumb = $('.seg-thumb', seg);
  if (!on || !thumb) return;
  thumb.style.width = `${on.offsetWidth}px`;
  thumb.style.transform = `translateX(${on.offsetLeft}px)`;
}

// ---------- Tira de días ----------
async function loadDays() {
  const strip = $('#day-strip');
  strip.innerHTML = '<span class="strip-indicator" id="strip-indicator"></span>' +
    Array.from({ length: 7 }, () => '<div class="day skeleton" style="height:118px;background:var(--surface);opacity:.5"></div>').join('');
  const [{ days, undated }, readiness] = await Promise.all([
    api(`/api/models/${ui.model}/days`),
    api(`/api/models/${ui.model}/generation-readiness`).catch(() => null),
  ]);
  ui.days = days;
  ui.readiness[ui.model] = readiness;
  renderStrip();
  $('#undated').textContent = undated.length
    ? `Carpetas que no parecen una fecha y no se muestran: ${undated.map((u) => `${u.account} / ${u.folder}`).join(', ')}`
    : '';
}

function renderStrip() {
  const strip = $('#day-strip');
  const t = todayKey();
  // Orden cronológico de izquierda a derecha, como un calendario.
  const ordered = [...ui.days].reverse();
  strip.innerHTML = '<span class="strip-indicator" id="strip-indicator"></span>' + ordered
    .map((d) => {
      const p = parts(d.date);
      const segs = d.total
        ? STATUS_ORDER.filter((s) => d.statusCounts[s]).map((s) => `<span data-c="${s}" style="flex-grow:${d.statusCounts[s]}"></span>`).join('')
        : '';
      return `<button class="day" role="tab" data-date="${d.date}" aria-selected="false" title="${esc(d.accounts.map((a) => `${a.name}: ${a.count}`).join(' · '))}">
          ${d.date === t ? '<span class="today" title="Hoy"></span>' : ''}
          <span class="wd">${p.wd}</span><span class="dn">${p.d}</span><span class="mo">${p.mo}</span>
          <span class="bar">${segs}</span>
          <span class="tot">${d.total ? plural(d.total, 'vídeo', 'vídeos') : 'vacío'}</span>
        </button>`;
    })
    .join('');
  markDay(true);
}

function markDay(instant = false) {
  const strip = $('#day-strip');
  let on = null;
  for (const b of $$('.day', strip)) {
    const sel = b.dataset.date === ui.date;
    b.setAttribute('aria-selected', String(sel));
    if (sel) on = b;
  }
  const ind = $('#strip-indicator');
  if (!on || !ind) return;
  if (instant) ind.style.transition = 'none';
  ind.style.opacity = '1';
  ind.style.width = `${on.offsetWidth}px`;
  ind.style.transform = `translateX(${on.offsetLeft}px)`;
  if (instant) requestAnimationFrame(() => (ind.style.transition = ''));
  const target = on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2;
  strip.scrollTo({ left: target, behavior: instant || reduceMotion ? 'auto' : 'smooth' });
}

// ---------- Día ----------
function skeletonBoard() {
  const card = '<div class="card skeleton"><div class="frame"></div><div class="card-name"></div></div>';
  return `<div class="group"><h3>&nbsp;</h3><div class="grid">${card.repeat(5)}</div></div>`;
}

async function loadDay() {
  const board = $('#board');
  const { model, date } = ui;
  $('#day-title').textContent = longDate(date);
  board.innerHTML = skeletonBoard();
  const day = await api(`/api/models/${model}/days/${date}`);
  if (ui.model !== model || ui.date !== date) return;
  ui.day = day;
  renderBanner();
  await transition(renderBoard);
  watchRunning();
}

function renderBanner() {
  const r = ui.readiness[ui.model];
  const b = $('#gen-banner');
  if (ui.status.driveNeedsWrite) {
    b.hidden = false;
    b.innerHTML = `${icon('circle-alert')}<div>Drive está conectado solo con permiso de lectura. Para guardar los vídeos aprobados, <a href="/auth/google">vuelve a conectar Google Drive</a>.</div>`;
    return;
  }
  if (!r || r.ready) {
    b.hidden = !r?.simulated;
    if (r?.simulated) b.innerHTML = `${icon('sparkles')}<div>Modo demo: la generación está <b>simulada</b> y devuelve el mismo vídeo. Sirve para probar el flujo de revisión.</div>`;
    return;
  }
  b.hidden = false;
  b.innerHTML = `${icon('circle-alert')}<div>La generación aún no está disponible: ${esc(r.missing.map((m) => m.split(':')[0].toLowerCase()).join(', '))}. <a href="#/config">Ver qué falta</a></div>`;
}

function renderBoard() {
  const board = $('#board');
  const day = ui.day;
  const accounts = day.accounts.filter((a) => ui.account === 'all' || a.account === ui.account);
  const all = accounts.flatMap((a) => a.videos);
  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, all.filter((v) => v.status === s).length]));
  $('#day-summary').innerHTML =
    `<span><b>${all.length}</b> ${all.length === 1 ? 'vídeo' : 'vídeos'}</span>` +
    STATUS_ORDER.filter((s) => counts[s] && s !== 'pendiente').map((s) => `<span class="legend" data-c="${s}"><b>${counts[s]}</b> ${STATUS[s].toLowerCase()}</span>`).join('');

  const m = ui.models.find((x) => x.id === ui.model);
  if (accounts.length === 0 || all.length === 0) {
    const where = accounts[0] ? `${m.name} / ${accounts[0].account} / ${parts(day.date).d}/${String(parts(day.date).m).padStart(2, '0')}` : m.name;
    board.innerHTML = `<div class="empty">${icon('folder-open', 'i i-xl')}<h3>No hay vídeos este día</h3>
      <p>Sube los Reels a la carpeta del día en Drive, por ejemplo <code>${esc(where)}</code>, y pulsa Actualizar.</p></div>`;
    return;
  }
  let n = 0;
  board.innerHTML = accounts
    .map((a) => `<section class="group"><h3>${esc(a.account)}<span class="muted">${plural(a.videos.length, 'vídeo', 'vídeos')}</span></h3>
        <div class="grid">${a.videos.length ? a.videos.map((v) => cardHtml(v, n++)).join('') : '<p class="muted">Carpeta vacía</p>'}</div></section>`)
    .join('');
}

function cardHtml(v, n) {
  return `<div class="card${ui.sheetId === v.id ? ' selected' : ''}${ui.selected.has(v.id) ? ' picked' : ''}" role="button" tabindex="0" data-id="${esc(v.id)}" data-status="${v.status}" style="--n:${Math.min(n, 12)}">
      <div class="frame">
        <div class="ph">${icon('film')}</div>
        <img alt="" loading="lazy" src="/api/videos/${esc(v.id)}/thumbnail" onerror="this.remove()" onload="if(!this.naturalWidth)this.remove()">
        <span class="status" data-s="${v.status}">${STATUS[v.status]}</span>
        <span class="pick" role="checkbox" tabindex="0" aria-label="Seleccionar ${esc(v.name)}" aria-checked="${ui.selected.has(v.id)}">${icon('check')}</span>
        <svg class="play" aria-hidden="true"><use href="#i-play"/></svg>
        ${v.durationMs ? `<span class="dur mono">${fmtDur(v.durationMs)}</span>` : ''}
      </div>
      <span class="card-name">${esc(v.name)}</span>
    </div>`;
}

function renderNoDays() {
  const m = ui.models.find((x) => x.id === ui.model);
  $('#day-title').textContent = '';
  $('#day-summary').innerHTML = '';
  $('#gen-banner').hidden = true;
  $('#board').innerHTML = `<div class="empty">${icon('folder-open', 'i i-xl')}<h3>${m.found ? 'Todavía no hay días' : 'No se encuentra la carpeta del modelo'}</h3>
    <p>${m.found
      ? `Crea dentro de cada cuenta una carpeta por día con el formato <code>DD/MM</code> (por ejemplo <code>15/12</code>) y sube ahí los Reels.`
      : `Revisa <code>config/models.json</code>: la carpeta debe empezar por el nombre indicado.`}</p></div>`;
}

// Vista previa al pasar el ratón: carga el vídeo solo entonces y lo reproduce sin sonido.
let hoverTimer = null;
document.addEventListener('pointerover', (e) => {
  const frame = e.target.closest?.('.card:not(.skeleton) .frame');
  if (!frame || frame.dataset.hover) return;
  frame.dataset.hover = '1';
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => {
    if (!frame.dataset.hover) return;
    let v = $('video', frame);
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.src = `/api/videos/${frame.closest('.card').dataset.id}/stream`;
      frame.prepend(v);
    }
    v.play().then(() => frame.classList.add('previewing')).catch(() => {});
  }, 180);
});
document.addEventListener('pointerout', (e) => {
  const frame = e.target.closest?.('.card .frame');
  if (!frame || frame.contains(e.relatedTarget)) return;
  delete frame.dataset.hover;
  frame.classList.remove('previewing');
  $('video', frame)?.pause();
});

// ---------- Panel de detalle ----------
function openSheet(id) {
  const sheet = $('#sheet');
  const already = ui.sheetId === id && sheet.classList.contains('open');
  ui.sheetId = id;
  for (const c of $$('.card')) c.classList.toggle('selected', c.dataset.id === id);
  if (!already) {
    $('#sheet-body').innerHTML = '<div class="stage" style="opacity:.4"></div>';
    $('#scrim').hidden = false;
    requestAnimationFrame(() => {
      $('#scrim').classList.add('open');
      sheet.classList.add('open');
      sheet.setAttribute('aria-hidden', 'false');
    });
    renderSheet(id, true).then(() => $('#sheet-close').focus({ preventScroll: true }));
  }
}

function closeSheet(silent = false) {
  const sheet = $('#sheet');
  if (!sheet.classList.contains('open')) return;
  clearTimeout(ui.pollTimer);
  sheet.classList.remove('open');
  sheet.setAttribute('aria-hidden', 'true');
  $('#scrim').classList.remove('open');
  setTimeout(() => {
    if (!sheet.classList.contains('open')) {
      $('#scrim').hidden = true;
      for (const v of $$('video', sheet)) v.pause();
    }
  }, 420);
  const prev = ui.sheetId;
  ui.sheetId = null;
  for (const c of $$('.card.selected')) c.classList.remove('selected');
  if (!silent) {
    const r = readRoute();
    go({ view: 'videos', model: r.model, date: r.date }, true);
    $(`.card[data-id="${CSS.escape(prev)}"]`)?.focus({ preventScroll: true });
  }
}

async function renderSheet(id, full = false) {
  clearTimeout(ui.pollTimer);
  let v;
  try {
    v = await api(`/api/videos/${id}`);
  } catch (e) {
    $('#sheet-body').innerHTML = `<div class="empty"><h3>No se puede abrir este vídeo</h3><p>${esc(e.message)}</p></div>`;
    return;
  }
  if (ui.sheetId !== id) return;
  const m = ui.models.find((x) => x.id === v.modelId);
  $('#sheet-title').textContent = v.name;
  $('#sheet-where').innerHTML = `<span class="swatch" data-m="${esc(v.modelId)}"></span>${esc(m?.name)} · ${esc(v.account)} · ${esc(longDate(v.date))}`;

  const last = v.attempts.at(-1);
  let result = [...v.attempts].reverse().find((a) => a.resultUrl);
  // Archivo nuevo ya guardado en Drive: se compara con el original archivado.
  if (v.replaces) result = { n: last?.n ?? 1, resultUrl: `/api/videos/${v.id}/stream`, originalSrc: `/api/videos/${v.replaces.originalId}/stream` };
  else if (v.replacement) result = { n: last?.n ?? 1, resultUrl: `/api/videos/${v.replacement.newFileId}/stream` };
  const body = $('#sheet-body');

  if (full || !$('.player', body) || (result && !$('.result', body))) {
    body.innerHTML = playerHtml(v, result) + `<div id="meta-area"></div>` + `<div id="gen-area"></div>` + `<div id="hist-area"></div>`;
    wirePlayer(body);
  }
  $('#meta-area').innerHTML = metaHtml(v);
  $('#gen-area').innerHTML = await generationHtml(v, last);
  $('#hist-area').innerHTML = historyHtml(v);
  wireGeneration(v);
  syncCardStatus(v.id, v.status);

  if (v.status === 'en_proceso') ui.pollTimer = setTimeout(() => renderSheet(id), 1500);
}

function playerHtml(v, result) {
  const src = result?.originalSrc || `/api/videos/${v.id}/stream`;
  return `<div class="player">
      <div class="stage" data-mode="${result ? 'compare' : 'original'}" style="--split:50%">
        <video class="original" src="${src}" controls playsinline preload="metadata"></video>
        ${result ? `<video class="result" src="${esc(result.resultUrl)}" playsinline preload="metadata" muted></video>
          <input class="split-range" type="range" min="0" max="100" value="50" aria-label="Deslizar para comparar">
          <span class="split-handle"></span><span class="tag l">Original</span><span class="tag r">Resultado · intento ${result.n}</span>` : ''}
      </div>
      ${result ? `<div class="seg" id="view-mode" role="tablist"><span class="seg-thumb"></span>
        <button data-mode="original" aria-selected="false">Original</button>
        <button data-mode="compare" aria-selected="true">Comparar</button>
        <button data-mode="result" aria-selected="false">Resultado</button></div>` : ''}
    </div>`;
}

function wirePlayer(body) {
  const stage = $('.stage', body);
  const orig = $('video.original', body);
  const res = $('video.result', body);
  const range = $('.split-range', body);
  if (range) range.addEventListener('input', () => stage.style.setProperty('--split', `${range.value}%`));
  if (res) {
    // Mantiene el resultado sincronizado con el original al comparar.
    const sync = () => { if (Math.abs(res.currentTime - orig.currentTime) > 0.15) res.currentTime = orig.currentTime; };
    orig.addEventListener('play', () => { sync(); res.play().catch(() => {}); });
    orig.addEventListener('pause', () => res.pause());
    orig.addEventListener('seeked', sync);
    orig.addEventListener('timeupdate', sync);
  }
  const seg = $('#view-mode', body);
  if (seg) {
    requestAnimationFrame(() => moveThumb(seg));
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      for (const x of $$('button', seg)) x.setAttribute('aria-selected', String(x === b));
      moveThumb(seg);
      stage.dataset.mode = b.dataset.mode;
      // En "Resultado" el original sigue mandando el tiempo pero no se ve.
      if (b.dataset.mode === 'result') res.controls = false;
    });
  }
}

function metaHtml(v) {
  const res = v.width && v.height ? `${v.width}×${v.height}` : '—';
  return `<dl class="meta">
      <div><dt>Estado</dt><dd><span class="status inline" data-s="${v.status}">${STATUS[v.status]}</span></dd></div>
      <div><dt>Duración</dt><dd class="mono">${fmtDur(v.durationMs) || '—'}</dd></div>
      <div><dt>Resolución</dt><dd class="mono">${res}</dd></div>
      <div><dt>Tamaño</dt><dd class="mono">${fmtSize(v.size)}</dd></div>
      <div><dt>Intentos</dt><dd class="mono">${v.attempts.length} / ${v.maxAttempts}</dd></div>
      <div><dt>Modificado</dt><dd>${v.modifiedTime ? fmtTime(v.modifiedTime) : '—'}</dd></div>
    </dl>`;
}

async function generationHtml(v, last) {
  let r = ui.readiness[v.modelId];
  if (!r) r = ui.readiness[v.modelId] = await api(`/api/models/${v.modelId}/generation-readiness`).catch(() => null);

  if (v.status === 'en_proceso' && last) {
    const p = last.progress != null ? Math.round(last.progress * 100) : null;
    const label = last.state === 'queued' ? 'En cola en Higgsfield' : last.state === 'running' ? 'Generando' : 'Enviando';
    return `<section class="block"><h3>${icon('loader-circle', 'i spin')} ${label}<span class="muted">Intento ${last.n} de ${v.maxAttempts}</span></h3>
        <div class="progress ${p == null ? 'indeterminate' : ''}" style="--p:${p ?? 0}%"><span></span></div>
        <button class="btn" data-act="stop">${icon('square')}Detener</button></section>`;
  }

  if (v.status === 'revision' && last) {
    return `<section class="block review"><h3>${icon('git-compare-arrows')} Revisa el resultado<span class="muted">Intento ${last.n} de ${v.maxAttempts}</span></h3>
        <p class="muted" style="margin:0">Si lo apruebas, el nuevo sustituye al original en Drive y el original pasa a <span class="path">ANTIGUOS</span>. Si lo rechazas, se lanza otro intento${last.n >= v.maxAttempts ? ' (este era el último)' : ''}.</p>
        <div class="chips" id="reason-chips">${REASONS.map((r) => `<button type="button" class="chip" data-reason="${esc(r)}">${esc(r)}</button>`).join('')}</div>
        <textarea id="review-note" rows="2" placeholder="¿Por qué? Ej.: cara deformada, fondo cambiado, perfecto… Se guarda para enseñar al revisor automático."></textarea>
        <div class="review-row">
          <button class="btn reject" data-act="reject">${icon('x')}Rechazar</button>
          <button class="btn approve" data-act="approve">${icon('check')}Aprobar</button>
        </div></section>`;
  }

  if (v.replaces) {
    return `<section class="block"><h3>${icon('circle-check')} Vídeo nuevo en Drive</h3>
        <p class="muted" style="margin:0">Sustituye al original, que está en la carpeta <span class="path">ANTIGUOS</span> del mismo día como «${esc(v.replaces.archivedName)}».</p></section>`;
  }
  if (v.archived || v.replacement) {
    const nf = v.replacement;
    return `<section class="block"><h3>${icon('circle-check')} Sustituido</h3>
        <p class="muted" style="margin:0">Este es el original. Se guardó en <span class="path">ANTIGUOS</span>${nf ? ` y su lugar lo ocupa el vídeo nuevo` : ''}.</p>
        ${nf ? `<a class="btn" href="#/v/${esc(v.modelId)}/${esc(v.date)}/${esc(nf.newFileId)}">${icon('play')}Abrir el vídeo nuevo</a>` : ''}</section>`;
  }
  const checks = r?.requirements?.length
    ? `<ul class="checks">${r.requirements
        .map((q) => `<li>${icon(q.ok ? 'circle-check' : q.blocking ? 'circle-alert' : 'circle-dashed', `i ${q.ok ? 'ok' : q.blocking ? 'no' : 'opt'}`)}
          <div><b>${esc(q.label)}</b><span>${esc(q.detail)}</span></div></li>`)
        .join('')}</ul>`
    : '';
  const label = v.status === 'aprobado' ? 'Generar otra versión' : v.status === 'error' ? 'Volver a intentar' : 'Generar con Higgsfield';
  const head = v.status === 'aprobado'
    ? `${icon('circle-check')} Aprobado`
    : v.status === 'error'
      ? `${icon('circle-alert')} No se completó`
      : `${icon('sparkles')} Generación`;
  const lastErr = v.status === 'error' ? v.history.at(-1)?.reason : null;
  return `<section class="block"><h3>${head}<span class="muted">Máx. ${plural(v.maxAttempts, 'intento', 'intentos')}</span></h3>
      ${lastErr ? `<p class="muted" style="margin:0">${esc(lastErr)}</p>` : ''}
      ${v.status === 'aprobado' ? '<p class="muted" style="margin:0">Guardar el resultado en Drive y sustituir el original llegará en la siguiente fase.</p>' : ''}
      ${r && !r.ready ? checks : ''}
      <button class="btn primary wide" data-act="generate" ${r?.ready ? '' : 'disabled'}>${icon('sparkles')}${label}</button>
    </section>`;
}

function historyHtml(v) {
  const attempts = v.attempts.length
    ? `<section class="block"><h3>${icon('layers')} Intentos</h3><div class="attempts">${[...v.attempts].reverse()
        .map((a) => {
          const st = a.review?.decision === 'aprobar' ? 'aprobado' : a.review?.decision === 'rechazar' || a.error ? 'error' : a.resultUrl ? 'revision' : 'en_proceso';
          const txt = a.review?.decision === 'aprobar' ? 'Aprobado' : a.review?.decision === 'rechazar' ? 'Rechazado' : a.error ? 'Falló' : a.resultUrl ? 'Pendiente de revisión' : 'En curso';
          return `<div class="attempt"><div class="attempt-head"><b>Intento ${a.n}</b><span class="status inline" data-s="${st}">${txt}</span></div>
            <div class="note">${fmtTime(a.startedAt)} · prompt <span class="mono">${esc(a.promptVersion || '—')}</span>${a.cost != null ? ` · ${a.cost} créditos` : ''}</div>
            ${a.review?.reason ? `<div class="note">Motivo: ${esc(a.review.reason)}</div>` : ''}${a.rejectedCopy ? `<div class="note">Guardado en DESCARTADOS como «${esc(a.rejectedCopy.name)}»</div>` : ''}${a.error ? `<div class="note">${esc(a.error)}</div>` : ''}</div>`;
        })
        .join('')}</div></section>`
    : '';
  const events = [...(v.inherited || []), ...v.history];
  const hist = events.length
    ? `<section class="block"><h3>${icon('history')} Historial</h3><ol class="timeline">${[...events].reverse()
        .map((h) => `<li><span class="dot" data-c="${h.status}"></span><div>${esc(cap(h.event || STATUS[h.status]))}${h.attempt ? ` · intento ${h.attempt}` : ''}${h.reason ? `<span class="why">${esc(h.reason)}</span>` : ''}</div><time>${fmtTime(h.at)}</time></li>`)
        .join('')}</ol></section>`
    : '';
  return attempts + hist;
}
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

function wireGeneration(v) {
  const area = $('#gen-area');
  area.onclick = async (e) => {
    const chip = e.target.closest('.chip[data-reason]');
    if (chip) {
      const on = chip.getAttribute('aria-pressed') !== 'true';
      chip.setAttribute('aria-pressed', String(on));
      const picked = $$('.chip[aria-pressed="true"]', area).map((c) => c.dataset.reason);
      const ta = $('#review-note');
      const free = ta.value.split(' · ').filter((t) => t && !REASONS.includes(t));
      ta.value = [...picked, ...free].join(' · ');
      return;
    }
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    b.disabled = true;
    try {
      if (act === 'generate') {
        await api(`/api/videos/${v.id}/generate`, { method: 'POST' });
        toast('Generación lanzada', 'en_proceso', 'sparkles');
      } else if (act === 'stop') {
        await api(`/api/videos/${v.id}/stop`, { method: 'POST' });
        toast('Se detendrá en unos segundos', 'error', 'square');
      } else if (act === 'approve') {
        b.innerHTML = `${icon('loader-circle', 'i spin')}Guardando en Drive`;
        const saved = await api(`/api/videos/${v.id}/review`, { method: 'POST', body: { decision: 'aprobar', reason: $('#review-note')?.value || '' } });
        toast('Aprobado y guardado en Drive');
        await reloadDay();
        if (saved?.replaces) return go({ view: 'videos', model: ui.model, date: ui.date, video: saved.id }, true);
      } else if (act === 'reject') {
        const reason = $('#review-note')?.value || '';
        await api(`/api/videos/${v.id}/review`, { method: 'POST', body: { decision: 'rechazar', reason } });
        toast('Rechazado. Se lanza otro intento si quedan.', 'revision', 'refresh-cw');
      }
      await renderSheet(v.id);
      refreshDayCounts();
    } catch (err) {
      toast(err.message, 'error', 'circle-alert');
      b.disabled = false;
    }
  };
}

function syncCardStatus(id, status) {
  const badge = $(`.card[data-id="${CSS.escape(id)}"] .status`);
  if (badge && badge.dataset.s !== status) {
    badge.dataset.s = status;
    badge.textContent = STATUS[status];
  }
  const v = ui.day?.accounts.flatMap((a) => a.videos).find((x) => x.id === id);
  if (v && v.status !== status) {
    v.status = status;
    refreshDayCounts();
  }
}

let countsTimer = null;
function refreshDayCounts() {
  clearTimeout(countsTimer);
  countsTimer = setTimeout(async () => {
    const { days } = await api(`/api/models/${ui.model}/days`).catch(() => ({ days: null }));
    if (!days) return;
    ui.days = days;
    for (const d of days) {
      const btn = $(`.day[data-date="${d.date}"] .bar`);
      if (btn) btn.innerHTML = STATUS_ORDER.filter((s) => d.statusCounts[s]).map((s) => `<span data-c="${s}" style="flex-grow:${d.statusCounts[s]}"></span>`).join('');
    }
    if (ui.day) {
      const all = ui.day.accounts.filter((a) => ui.account === 'all' || a.account === ui.account).flatMap((a) => a.videos);
      const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, all.filter((v) => v.status === s).length]));
      $('#day-summary').innerHTML = `<span><b>${all.length}</b> ${all.length === 1 ? 'vídeo' : 'vídeos'}</span>` +
        STATUS_ORDER.filter((s) => counts[s] && s !== 'pendiente').map((s) => `<span class="legend" data-c="${s}"><b>${counts[s]}</b> ${STATUS[s].toLowerCase()}</span>`).join('');
    }
  }, 300);
}

// ---------- Actividad ----------
async function loadActivity() {
  const box = $('#activity');
  box.innerHTML = '<div class="act-row"><span class="muted">Cargando…</span></div>';
  const events = await api('/api/activity');
  if (!events.length) {
    box.outerHTML = `<div id="activity" class="empty">${icon('history', 'i i-xl')}<h3>Todavía no hay actividad</h3>
      <p>Cuando lances una generación, aquí verás cada envío, resultado, revisión y reintento, con fecha y motivo.</p></div>`;
    return;
  }
  box.className = 'activity';
  box.innerHTML = events
    .map((e, i) => {
      const mm = e.meta ? ui.models.find((m) => m.id === e.meta.modelId) : null;
      const href = e.meta ? `#/v/${e.meta.modelId}/${e.meta.date}/${e.fileId}` : '#/actividad';
      return `<a class="act-row" href="${esc(href)}" style="--n:${Math.min(i, 15)}">
          <time>${fmtTime(e.at)}</time>
          <span class="status inline hide-sm" data-s="${e.status}">${STATUS[e.status]}</span>
          <span class="what">${esc(cap(e.event || STATUS[e.status]))}${e.attempt ? ` · intento ${e.attempt}` : ''}${e.reason ? ` · <span class="muted">${esc(e.reason)}</span>` : ''}</span>
          <span class="muted hide-sm">${e.meta ? `${esc(mm?.name || e.meta.modelId)} · ${esc(e.meta.account)} · ${esc(e.meta.name)}` : ''}</span>
        </a>`;
    })
    .join('');
}

// ---------- Configuración ----------
async function loadSetup() {
  const box = $('#setup');
  box.innerHTML = '<p class="muted">Comprobando…</p>';
  const s = await api('/api/setup');
  const pill = (ok, yes, no, warn = false) => `<span class="pill" data-c="${ok ? 'aprobado' : warn ? 'revision' : 'error'}">${ok ? yes : no}</span>`;
  let n = 0;
  const panels = [
    `<div class="panel" style="--n:${n++}"><div class="panel-head">${icon('hard-drive')}<h3>Google Drive</h3>${pill(s.drive.connected, s.drive.mode === 'mock' ? 'Demo' : 'Conectado', 'Sin conectar')}</div>
      <p>${s.drive.mode === 'mock' ? 'Estás viendo datos simulados. Con Drive real, aquí se conecta la cuenta propietaria de las carpetas.' : 'Lee los Reels y, al aprobar, sube el nuevo y mueve el original a ANTIGUOS.'}</p></div>`,
    `<div class="panel" style="--n:${n++}"><div class="panel-head">${icon('sparkles')}<h3>Higgsfield</h3>${pill(s.higgsfield.ready && !s.higgsfield.simulated, 'Conectado', s.higgsfield.simulated ? 'Simulado' : 'Pendiente', true)}</div>
      <p>${s.higgsfield.simulated ? 'En modo demo la generación se simula.' : esc(s.higgsfield.reason || 'Listo')} Hay que confirmar con su documentación cómo se conecta un servidor propio.</p></div>`,
    `<div class="panel" style="--n:${n++}"><div class="panel-head">${icon('file-text')}<h3>Prompt único</h3>${pill(Boolean(s.prompt), `Versión ${s.prompt?.version}`, 'Pendiente', true)}</div>
      <p>${s.prompt ? `${s.prompt.length} caracteres. Cada generación guarda qué versión usó.` : 'Lo facilita Richard. Se guarda en <span class="path">config/prompt.txt</span>, fuera del repositorio.'}</p></div>`,
    `<div class="panel" style="--n:${n++}"><div class="panel-head">${icon('list-checks')}<h3>Revisión de calidad</h3>${pill(Boolean(s.quality), 'Automática', 'Manual', true)}</div>
      <p>${s.quality ? `${plural(s.quality.count, 'criterio', 'criterios')} (versión ${esc(s.quality.version)}).` : 'Sin criterios definidos: cada resultado lo apruebas o rechazas tú.'} Máximo ${plural(s.maxAttempts, 'intento', 'intentos')} por vídeo.</p></div>`,
  ];
  const models = s.models
    .map((m) => `<div class="panel" style="--n:${n++}"><div class="panel-head"><span class="model-swatch" data-m="${esc(m.id)}"></span><h3>${esc(m.name)}</h3>${pill(m.found, plural(m.accounts.length, 'cuenta', 'cuentas'), 'Sin carpeta')}</div>
        <p>${m.accounts.map((a) => esc(a.name)).join(' · ') || 'Sin cuentas'}</p>
        <div class="refs">${m.references.length
          ? m.references.map((r) => `<div class="ref" title="${esc(r.name)}">${icon('image')}<img alt="${esc(r.name)}" src="/api/models/${esc(m.id)}/reference/${esc(r.id)}/thumbnail" onerror="this.remove()" onload="if(!this.naturalWidth)this.remove()"></div>`).join('')
          : '<p>Sin foto de referencia en Drive.</p>'}</div></div>`)
    .join('');
  const todo = [
    ['Richard', 'Prompt único de la operación', 'Sin él no se puede lanzar ninguna generación real.'],
    ['Richard y Álex', 'Criterios de calidad', 'Qué hace que un resultado sea válido. Hasta entonces, revisión manual.'],
    ['Tú', 'Cliente OAuth de Google Cloud', 'Para conectar el Drive real. Los pasos están en el README.'],
    ['Tú', 'Acceso al MCP de Higgsfield desde un servidor', 'Token o método de conexión, y coste en créditos por vídeo.'],
    ['Álex', 'Estrategia de calendario «dot the up vista»', 'Qué vídeos se generan cada día y para qué fechas.'],
  ];
  box.innerHTML = `
    <div><h2 class="section-title">Integraciones</h2><div class="setup-grid">${panels.join('')}</div></div>
    <div><h2 class="section-title">Modelos</h2><div class="setup-grid">${models}</div></div>
    <div><h2 class="section-title">Lo que falta por decidir</h2><ul class="todo">${todo.map(([who, what, why]) => `<li><span class="who">${who}</span><div>${what}<span>${why}</span></div></li>`).join('')}</ul></div>`;
}

// ---------- Eventos ----------
// ---------- Selección múltiple ----------
function togglePick(card, force) {
  const id = card.dataset.id;
  const on = force ?? !ui.selected.has(id);
  if (on) ui.selected.add(id);
  else ui.selected.delete(id);
  card.classList.toggle('picked', on);
  $('.pick', card)?.setAttribute('aria-checked', String(on));
  renderSelectionBar();
}

function renderSelectionBar() {
  const bar = $('#selbar');
  const n = ui.selected.size;
  document.body.classList.toggle('selecting', n > 0);
  bar.classList.toggle('open', n > 0);
  bar.setAttribute('aria-hidden', String(n === 0));
  if (!n) return;
  const r = ui.readiness[ui.model];
  $('#selbar-count').textContent = `${plural(n, 'vídeo seleccionado', 'vídeos seleccionados')}`;
  const goBtn = $('#selbar-go');
  goBtn.disabled = !r?.ready;
  goBtn.title = r?.ready ? '' : 'La generación aún no está disponible. Mira Configuración.';
}

function clearSelection() {
  ui.selected.clear();
  for (const c of $$('.card.picked')) {
    c.classList.remove('picked');
    $('.pick', c)?.setAttribute('aria-checked', 'false');
  }
  renderSelectionBar();
}

$('#selbar-clear').addEventListener('click', clearSelection);
$('#selbar-all').addEventListener('click', () => {
  for (const c of $$('#board .card[data-id]')) {
    if (['pendiente', 'error'].includes(c.dataset.status)) togglePick(c, true);
  }
});
$('#selbar-go').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const { results } = await api('/api/videos/generate-batch', { method: 'POST', body: { ids: [...ui.selected] } });
    const ok = results.filter((x) => x.ok).length;
    const bad = results.filter((x) => !x.ok);
    if (ok) toast(`${plural(ok, 'generación lanzada', 'generaciones lanzadas')}`, 'en_proceso', 'sparkles');
    if (bad.length) toast(`${plural(bad.length, 'no se pudo lanzar', 'no se pudieron lanzar')}: ${bad[0].error}`, 'error', 'circle-alert');
    clearSelection();
    await reloadDay();
    watchRunning();
  } catch (err) {
    toast(err.message, 'error', 'circle-alert');
  } finally {
    btn.disabled = false;
  }
});

async function reloadDay() {
  if (!ui.model || !ui.date) return;
  const day = await api(`/api/models/${ui.model}/days/${ui.date}`).catch(() => null);
  if (!day) return;
  ui.day = day;
  renderBoard();
  refreshDayCounts();
}

// Mientras haya vídeos en proceso en el día visible, refresca sus estados.
let watchTimer = null;
function watchRunning() {
  clearTimeout(watchTimer);
  const running = ui.day?.accounts.some((a) => a.videos.some((v) => v.status === 'en_proceso'));
  if (!running || readRoute().view !== 'videos') return;
  watchTimer = setTimeout(async () => {
    const day = await api(`/api/models/${ui.model}/days/${ui.date}`).catch(() => null);
    if (day && day.date === ui.date) {
      ui.day = day;
      for (const v of day.accounts.flatMap((a) => a.videos)) {
        const card = $(`.card[data-id="${CSS.escape(v.id)}"]`);
        if (card) card.dataset.status = v.status;
        syncCardStatus(v.id, v.status);
      }
    }
    watchRunning();
  }, 2500);
}

$('#board').addEventListener('click', (e) => {
  const card = e.target.closest('.card[data-id]');
  if (!card) return;
  if (e.target.closest('.pick') || ui.selected.size > 0 || e.metaKey || e.ctrlKey || e.shiftKey) {
    e.preventDefault();
    return togglePick(card);
  }
  go({ view: 'videos', model: ui.model, date: ui.date, video: card.dataset.id });
});
$('#board').addEventListener('keydown', (e) => {
  const card = e.target.closest('.card[data-id]');
  if (!card || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault();
  if (e.target.closest('.pick') || e.key === ' ') return togglePick(card);
  go({ view: 'videos', model: ui.model, date: ui.date, video: card.dataset.id });
});
$('#day-strip').addEventListener('click', (e) => {
  const b = e.target.closest('.day[data-date]');
  if (b) go({ view: 'videos', model: ui.model, date: b.dataset.date });
});
for (const nav of $$('.strip-nav')) {
  nav.addEventListener('click', () => {
    const strip = $('#day-strip');
    strip.scrollBy({ left: Number(nav.dataset.dir) * strip.clientWidth * 0.7, behavior: reduceMotion ? 'auto' : 'smooth' });
  });
}
$('#account-filter').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-acc]');
  if (!b) return;
  ui.account = b.dataset.acc;
  for (const x of $$('button', e.currentTarget)) x.setAttribute('aria-selected', String(x === b));
  moveThumb(e.currentTarget);
  if (ui.day) transition(renderBoard);
});
$('#refresh').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  $('.i', btn).classList.add('spin');
  try {
    await api('/api/refresh', { method: 'POST' });
    ui.models = await api('/api/models');
    renderRail();
    const keep = { date: ui.date, video: readRoute().video };
    ui.model = null;
    ui.date = null;
    await onRoute();
    toast('Drive actualizado');
    void keep;
  } catch (err) {
    toast(err.message, 'error', 'circle-alert');
  } finally {
    btn.disabled = false;
    $('.i', btn).classList.remove('spin');
  }
});
$('#sheet-close').addEventListener('click', () => closeSheet());
$('#scrim').addEventListener('click', () => closeSheet());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.sheetId) closeSheet();
  if (e.target.matches('input, textarea')) return;
  if (!ui.sheetId && readRoute().view === 'videos' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const ordered = [...ui.days].reverse();
    const i = ordered.findIndex((d) => d.date === ui.date);
    const next = ordered[i + (e.key === 'ArrowRight' ? 1 : -1)];
    if (next) go({ view: 'videos', model: ui.model, date: next.date });
  }
});
window.addEventListener('resize', () => {
  markDay(true);
  for (const s of $$('.seg')) moveThumb(s);
});
window.addEventListener('hashchange', onRoute);

// ---------- Arranque ----------
async function boot() {
  const sprite = await fetch('/icons.svg').then((r) => r.text());
  $('#sprite').innerHTML = sprite;
  ui.status = await api('/api/status');
  if (ui.status.driveConnected) {
    ui.models = await api('/api/models');
    const setup = await api('/api/setup').catch(() => null);
    $('#config-dot').hidden = !setup || (setup.higgsfield.ready && setup.prompt);
  }
  renderRail();
  await onRoute();
}

boot().catch((e) => {
  $('#main').innerHTML = `<div class="connect">${icon('circle-alert', 'i i-xl')}<h1>No se pudo cargar</h1><p class="muted">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Reintentar</button></div>`;
});
