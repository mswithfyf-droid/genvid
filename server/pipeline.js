// Flujo de generación: enviar → esperar → revisar → reintentar (con límite).
//
// Revisión: mientras no haya criterios automáticos (config/quality.json),
// cada resultado queda en estado "revision" y una persona lo aprueba o lo
// rechaza desde la web. Un rechazo lanza otro intento si quedan.
//
// Al aprobar, el resultado sustituye al original en Drive y el original se
// archiva renombrado (ver replace.js). Cada decisión se guarda con su motivo
// para poder entrenar más adelante un revisor automático.
import { loadPrompt, loadQualityCriteria } from './config.js';
import { replaceOriginal, archiveRejected } from './replace.js';

const POLL_MS = 2000;

export function createPipeline({ config, catalog, state, provider, drive }) {
  const running = new Map(); // fileId -> { cancelled }

  async function requirements(modelId) {
    const prompt = loadPrompt();
    const refs = modelId ? await catalog.referenceImages(modelId).catch(() => []) : [];
    const quality = loadQualityCriteria();
    return [
      {
        id: 'higgsfield',
        label: 'Conexión con Higgsfield',
        ok: provider.ready,
        detail: provider.ready
          ? provider.simulated ? 'Simulada: no se gasta saldo' : `API oficial · modelo ${provider.model}`
          : provider.reason,
        blocking: true,
      },
      {
        id: 'prompt',
        label: 'Prompt único',
        ok: Boolean(prompt) || provider.simulated,
        detail: prompt ? `Versión ${prompt.version}` : 'Pendiente de Richard. Va en config/prompt.txt.',
        blocking: !provider.simulated,
      },
      {
        id: 'reference',
        label: 'Foto de referencia del modelo',
        ok: refs.length > 0,
        detail: refs.length ? refs.map((r) => r.name).join(', ') : 'No hay imagen en la carpeta de referencia de Drive.',
        blocking: true,
      },
      {
        id: 'quality',
        label: 'Criterios de revisión automática',
        ok: Boolean(quality),
        detail: quality ? `Versión ${quality.version}` : 'Sin definir (Richard y Álex). Mientras tanto, revisas tú cada resultado.',
        blocking: false,
      },
    ];
  }

  async function runAttempt(fileId, video, n) {
    const ctl = running.get(fileId);
    const prompt = loadPrompt() || { text: '', version: 'demo' };
    const refs = await catalog.referenceImages(video.modelId);
    const job = await provider.submit({
      modelId: video.modelId,
      sourceVideo: { id: fileId, name: video.file.name },
      referenceImage: { id: refs[0].id, name: refs[0].name },
      prompt,
      attempt: n,
    });
    const cur = state.get(fileId);
    state.update(
      fileId,
      'en_proceso',
      { event: 'enviado', attempt: n, jobId: job.jobId, promptVersion: prompt.version },
      { attempts: [...cur.attempts, { n, jobId: job.jobId, startedAt: new Date().toISOString(), state: job.state, promptVersion: prompt.version }] },
    );

    for (;;) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      if (ctl.cancelled) {
        await provider.cancel?.(job.jobId);
        state.update(fileId, 'error', { event: 'detenido', attempt: n, reason: 'Detenido manualmente' });
        return;
      }
      const st = await provider.status(job.jobId);
      state.patchAttempt(fileId, n, { state: st.state, progress: st.progress ?? null });
      if (st.state === 'completed') {
        state.patchAttempt(fileId, n, { resultUrl: st.resultUrl, resultExpiresAt: st.expiresAt ?? null, cost: st.cost ?? null, finishedAt: new Date().toISOString() });
        state.update(fileId, 'revision', { event: 'resultado listo', attempt: n });
        return;
      }
      if (st.state === 'failed') {
        state.patchAttempt(fileId, n, { error: st.error || 'Fallo sin detalle' });
        if (n < config.higgsfield.maxAttempts) return runAttempt(fileId, video, n + 1);
        state.update(fileId, 'error', { event: 'intentos agotados', attempt: n, reason: st.error });
        return;
      }
    }
  }

  function launch(fileId, video, n) {
    running.set(fileId, { cancelled: false });
    runAttempt(fileId, video, n)
      .catch((e) => state.update(fileId, 'error', { event: 'fallo', attempt: n, reason: e.message }))
      .finally(() => running.delete(fileId));
  }

  async function describeOr404(fileId) {
    const video = await catalog.describeVideo(fileId);
    if (!video) throw Object.assign(new Error('Vídeo no encontrado'), { status: 404 });
    return video;
  }

  return {
    requirements,

    async readiness(modelId) {
      const reqs = await requirements(modelId);
      const ready = reqs.every((r) => r.ok || !r.blocking);
      return {
        ready,
        simulated: Boolean(provider.simulated),
        requirements: reqs,
        missing: reqs.filter((r) => !r.ok && r.blocking).map((r) => `${r.label}: ${r.detail}`),
        maxAttempts: config.higgsfield.maxAttempts,
      };
    },

    async start(fileId) {
      const video = await describeOr404(fileId);
      if (running.has(fileId)) throw Object.assign(new Error('Ya hay una generación en curso para este vídeo.'), { status: 409 });
      const r = await this.readiness(video.modelId);
      if (!r.ready) {
        throw Object.assign(new Error('La generación todavía no está disponible.'), { status: 409, missing: r.missing });
      }
      const meta = { name: video.file.name, modelId: video.modelId, account: video.account, date: video.date };
      state.update(fileId, 'en_proceso', { event: 'iniciado' }, { meta, attempts: [] });
      launch(fileId, video, 1);
      return state.get(fileId);
    },

    async stop(fileId) {
      const ctl = running.get(fileId);
      if (!ctl) throw Object.assign(new Error('No hay ninguna generación en curso.'), { status: 409 });
      ctl.cancelled = true;
      return { ok: true };
    },

    /** Revisión humana del último intento. */
    async review(fileId, { decision, reason }) {
      const video = await describeOr404(fileId);
      const cur = state.get(fileId);
      if (cur.status !== 'revision') throw Object.assign(new Error('Este vídeo no está pendiente de revisión.'), { status: 409 });
      const last = cur.attempts.at(-1);
      if (decision === 'aprobar') {
        if (video.archived) throw Object.assign(new Error('Este vídeo ya fue sustituido.'), { status: 409 });
        const note = String(reason || '').trim().slice(0, 500) || null;
        state.patchAttempt(fileId, last.n, { review: { decision, reason: note, by: 'humano', at: new Date().toISOString() } });
        state.update(fileId, 'revision', { event: 'aprobado, guardando en Drive', attempt: last.n });
        let replacement;
        try {
          replacement = await replaceOriginal({ drive, video, attempt: last });
        } catch (e) {
          state.update(fileId, 'error', { event: 'fallo al guardar en Drive', attempt: last.n, reason: e.message });
          throw Object.assign(new Error(`Aprobado, pero no se pudo guardar en Drive: ${e.message}`), { status: 502 });
        }
        if (video.dayFolderId) catalog.invalidateFolder(video.dayFolderId);
        const done = state.update(
          fileId,
          'aprobado',
          { event: 'sustituido en Drive', attempt: last.n, reason: `Original archivado como «${replacement.archivedName}»` },
          { replacement },
        );
        // El archivo nuevo hereda el historial para que se vea de dónde viene.
        state.update(
          replacement.newFileId,
          'aprobado',
          { event: 'sustituye al original', attempt: last.n },
          { meta: done.meta, attempts: done.attempts, replaces: { originalId: fileId, archivedName: replacement.archivedName }, inherited: done.history },
        );
        return { id: replacement.newFileId, ...state.get(replacement.newFileId) };
      }
      if (decision !== 'rechazar') throw Object.assign(new Error('Decisión no válida'), { status: 400 });
      const why = String(reason || '').trim().slice(0, 500) || 'Sin motivo';
      state.patchAttempt(fileId, last.n, { review: { decision, reason: why, by: 'humano', at: new Date().toISOString() } });
      // El resultado descartado también se guarda: sirve de ejemplo negativo para el futuro revisor automático.
      archiveRejected({ drive, video, attempt: last })
        .then((saved) => saved && state.patchAttempt(fileId, last.n, { rejectedCopy: saved }))
        .catch((e) => state.patchAttempt(fileId, last.n, { rejectedCopyError: e.message }));
      if (last.n >= config.higgsfield.maxAttempts) {
        return state.update(fileId, 'error', { event: 'intentos agotados', attempt: last.n, reason: why });
      }
      state.update(fileId, 'en_proceso', { event: 'rechazado, reintentando', attempt: last.n, reason: why });
      launch(fileId, video, last.n + 1);
      return state.get(fileId);
    },

    /** Lanza varios a la vez. Devuelve el resultado de cada uno. */
    async startMany(ids) {
      const unique = [...new Set(ids)].slice(0, 50);
      const results = [];
      for (const id of unique) {
        try {
          await this.start(id);
          results.push({ id, ok: true });
        } catch (e) {
          results.push({ id, ok: false, error: e.message });
        }
      }
      return results;
    },

    isRunning: (fileId) => running.has(fileId),
  };
}
