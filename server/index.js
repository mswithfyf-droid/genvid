import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import cookieSession from 'cookie-session';
import { config, assertSafeConfig, loadPrompt, loadQualityCriteria } from './config.js';
import { createGoogleDrive } from './drive/google.js';
import { createMockDrive } from './drive/mock.js';
import { createCatalog } from './catalog.js';
import { createStateStore } from './state.js';
import { createGenerationProvider } from './higgsfield/provider.js';
import { createPipeline } from './pipeline.js';
import { createMediaLinks } from './media-links.js';

assertSafeConfig();

const drive = config.driveMode === 'mock' ? createMockDrive(config.dataDir) : createGoogleDrive(config);
const catalog = createCatalog(drive, config.models);
const state = drive.mode === 'mock'
  ? createStateStore(config.dataDir, 'state.demo.json', { fresh: true }) // la demo empieza limpia en cada arranque
  : createStateStore(config.dataDir);
const mediaLinks = createMediaLinks(config.sessionSecret || crypto.randomBytes(32).toString('hex'), config.baseUrl);
const provider = createGenerationProvider(config, { mediaUrl: (id) => mediaLinks.url(id) });
const pipeline = createPipeline({ config, catalog, state, provider, drive });

// Una generación no sobrevive a un reinicio del servidor: se marca para revisarla.
for (const e of state.activity(10_000)) {
  const v = state.get(e.fileId);
  if (v.status === 'en_proceso' && !pipeline.isRunning(e.fileId)) {
    state.update(e.fileId, 'error', { event: 'interrumpido', reason: 'El servidor se reinició durante la generación' });
  }
}

const app = express();
app.disable('x-powered-by');
app.use(express.json());
app.use(
  cookieSession({
    name: 'genvid',
    secret: config.sessionSecret || crypto.randomBytes(32).toString('hex'),
    httpOnly: true,
    sameSite: 'lax',
    secure: config.baseUrl.startsWith('https://'),
    maxAge: 7 * 24 * 3600 * 1000,
  }),
);

// ---------- Acceso a la web ----------
const needsLogin = config.driveMode !== 'mock';
const isLogged = (req) => !needsLogin || req.session?.ok === true;

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

app.post('/login', express.urlencoded({ extended: false }), (req, res) => {
  if (needsLogin && safeEqual(String(req.body.password || ''), config.appPassword)) {
    req.session.ok = true;
    return res.redirect('/');
  }
  res.redirect('/login.html?error=1');
});
app.post('/logout', (req, res) => {
  req.session = null;
  res.redirect('/login.html');
});

// Enlace firmado y temporal para que Higgsfield descargue los archivos de entrada.
app.get('/media/:fileId', async (req, res, next) => {
  try {
    if (!mediaLinks.verify(req.params.fileId, req.query.exp, req.query.sig)) return res.status(403).end();
    const upstream = await drive.streamFile(req.params.fileId, req.headers.range);
    res.status(upstream.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      if (upstream.headers[h]) res.setHeader(h, upstream.headers[h]);
    }
    upstream.stream.pipe(res);
  } catch (e) {
    next(e);
  }
});

app.use((req, res, next) => {
  if (isLogged(req) || ['/login.html', '/styles.css', '/icons.svg'].includes(req.path) || req.path.startsWith('/fonts/')) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Sesión no iniciada' });
  res.redirect('/login.html');
});

// ---------- Conexión con Google Drive ----------
app.get('/auth/google', (req, res) => {
  const stateToken = crypto.randomBytes(16).toString('hex');
  req.session.oauthState = stateToken;
  res.redirect(drive.authUrl(stateToken));
});
app.get('/auth/google/callback', async (req, res, next) => {
  try {
    if (!req.query.state || req.query.state !== req.session.oauthState) {
      return res.status(400).send('Estado OAuth no válido. Vuelve a intentarlo.');
    }
    req.session.oauthState = null;
    await drive.handleCallback(String(req.query.code));
    catalog.clearCache();
    res.redirect('/');
  } catch (e) {
    next(e);
  }
});
app.post('/auth/google/disconnect', (req, res) => {
  drive.disconnect();
  catalog.clearCache();
  res.json({ ok: true });
});

// ---------- API ----------
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

const requireDrive = (req, res, next) =>
  drive.isConnected() ? next() : res.status(428).json({ error: 'Google Drive no está conectado', connect: '/auth/google' });

app.get('/api/status', wrap(async (req, res) => {
  res.json({
    driveMode: drive.mode,
    driveConnected: drive.isConnected(),
    driveNeedsWrite: drive.isConnected() && drive.needsWriteScope(),
    higgsfield: { ready: provider.ready, reason: provider.ready ? null : provider.reason },
  });
}));

app.get('/api/models', requireDrive, wrap(async (req, res) => {
  res.json(await catalog.listModels());
}));

app.get('/api/models/:modelId/days', requireDrive, wrap(async (req, res) => {
  const { days, undated } = await catalog.listDays(req.params.modelId);
  res.json({
    undated,
    days: days.map(({ videoIds, ...d }) => ({ ...d, total: videoIds.length, statusCounts: state.counts(videoIds) })),
  });
}));

app.get('/api/models/:modelId/days/:date', requireDrive, wrap(async (req, res) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.date)) return res.status(400).json({ error: 'Fecha no válida' });
  const day = await catalog.getDay(req.params.modelId, req.params.date);
  const ids = day.accounts.flatMap((a) => a.videos.map((v) => v.id));
  const statuses = state.getMany(ids);
  for (const a of day.accounts) for (const v of a.videos) v.status = statuses[v.id];
  res.json(day);
}));

app.get('/api/models/:modelId/generation-readiness', requireDrive, wrap(async (req, res) => {
  res.json(await pipeline.readiness(req.params.modelId));
}));

app.get('/api/models/:modelId/reference/:fileId/thumbnail', requireDrive, wrap(async (req, res) => {
  if (!(await catalog.isReferenceImage(req.params.modelId, req.params.fileId))) return res.status(404).end();
  const thumb = await drive.fetchThumbnail(req.params.fileId);
  if (!thumb) return res.status(204).end();
  res.setHeader('content-type', thumb.contentType);
  res.setHeader('cache-control', 'private, max-age=3600');
  thumb.stream.pipe(res);
}));

app.get('/api/videos/:fileId', requireDrive, wrap(async (req, res) => {
  const v = await catalog.describeVideo(req.params.fileId);
  if (!v) return res.status(404).json({ error: 'Vídeo no encontrado' });
  const f = v.file;
  res.json({
    id: f.id,
    name: f.name,
    size: f.size ? Number(f.size) : null,
    modifiedTime: f.modifiedTime,
    durationMs: f.videoMediaMetadata?.durationMillis ? Number(f.videoMediaMetadata.durationMillis) : null,
    width: f.videoMediaMetadata?.width ?? null,
    height: f.videoMediaMetadata?.height ?? null,
    modelId: v.modelId,
    account: v.account,
    date: v.date,
    running: pipeline.isRunning(f.id),
    archived: v.archived,
    maxAttempts: config.higgsfield.maxAttempts,
    ...state.get(f.id),
  });
}));

app.post('/api/videos/:fileId/generate', requireDrive, wrap(async (req, res) => {
  res.json(await pipeline.start(req.params.fileId));
}));
app.post('/api/videos/generate-batch', requireDrive, wrap(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  if (!ids.length) return res.status(400).json({ error: 'No hay vídeos seleccionados' });
  res.json({ results: await pipeline.startMany(ids) });
}));
app.post('/api/videos/:fileId/stop', requireDrive, wrap(async (req, res) => {
  res.json(await pipeline.stop(req.params.fileId));
}));
app.post('/api/videos/:fileId/review', requireDrive, wrap(async (req, res) => {
  res.json(await pipeline.review(req.params.fileId, req.body || {}));
}));

app.get('/api/activity', requireDrive, wrap(async (req, res) => {
  res.json(state.activity(200));
}));

app.get('/api/setup', wrap(async (req, res) => {
  const connected = drive.isConnected();
  const models = connected ? await catalog.listModels().catch(() => []) : [];
  const perModel = await Promise.all(
    models.map(async (m) => ({
      ...m,
      references: (await catalog.referenceImages(m.id).catch(() => [])).map((r) => ({ id: r.id, name: r.name })),
      readiness: await pipeline.readiness(m.id),
    })),
  );
  const prompt = loadPrompt();
  const quality = loadQualityCriteria();
  res.json({
    drive: { mode: drive.mode, connected },
    higgsfield: { ready: provider.ready, simulated: Boolean(provider.simulated), reason: provider.reason || null },
    prompt: prompt ? { version: prompt.version, length: prompt.text.length } : null,
    quality: quality ? { version: quality.version, count: quality.criteria.length } : null,
    maxAttempts: config.higgsfield.maxAttempts,
    models: perModel,
  });
}));

app.get('/api/videos/:fileId/stream', requireDrive, wrap(async (req, res) => {
  const v = await catalog.describeVideo(req.params.fileId);
  if (!v) return res.status(404).end();
  const upstream = await drive.streamFile(req.params.fileId, req.headers.range);
  res.status(upstream.status);
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    if (upstream.headers[h]) res.setHeader(h, upstream.headers[h]);
  }
  if (!upstream.headers['accept-ranges']) res.setHeader('accept-ranges', 'bytes');
  res.setHeader('cache-control', 'private, max-age=300');
  upstream.stream.on('error', () => res.destroy());
  req.on('close', () => upstream.stream.destroy());
  upstream.stream.pipe(res);
}));

app.get('/api/videos/:fileId/thumbnail', requireDrive, wrap(async (req, res) => {
  const v = await catalog.describeVideo(req.params.fileId);
  if (!v) return res.status(404).end();
  const thumb = await drive.fetchThumbnail(req.params.fileId);
  if (!thumb) return res.status(204).end();
  res.setHeader('content-type', thumb.contentType);
  res.setHeader('cache-control', 'private, max-age=3600');
  thumb.stream.pipe(res);
}));

app.post('/api/refresh', (req, res) => {
  catalog.clearCache();
  res.json({ ok: true });
});

app.use('/fonts/instrument-sans', express.static(path.join(config.root, 'node_modules/@fontsource-variable/instrument-sans/files'), { maxAge: '30d' }));
app.use('/fonts/geist-mono', express.static(path.join(config.root, 'node_modules/@fontsource-variable/geist-mono/files'), { maxAge: '30d' }));
app.use(express.static(path.join(config.root, 'public')));

// Errores: mensaje claro sin filtrar detalles internos ni tokens.
app.use((err, req, res, _next) => {
  const status = err.status || (err.code === 404 ? 404 : err.code === 401 ? 428 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || 'Error interno', missing: err.missing });
});

app.listen(config.port, () => {
  console.log(`genvid escuchando en ${config.baseUrl} (Drive: ${drive.mode})`);
});
