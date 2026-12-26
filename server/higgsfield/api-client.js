// Cliente de la API oficial de Higgsfield (https://docs.higgsfield.ai).
//
// - Autenticación: cabecera "Authorization: Key <ID>:<SECRET>" (solo en el servidor).
// - Envío: POST https://api.higgsfield.ai/<ruta del modelo> → { request_id, status, status_url, cancel_url }
// - Estado: GET /requests/<id>/status → queued | in_progress | completed | failed | nsfw | canceled
// - Resultado de vídeo: video.url (se borra a los 7 días: por eso se copia a Drive).
// - Los archivos de entrada se pasan como URLs públicas (image_urls / video_urls).
//
// El modelo NO viene fijado: se elige con HIGGSFIELD_MODEL_PATH (p. ej. un
// modelo "reference-to-video") tras confirmar con el equipo cuál usar y su precio.

const BASE = 'https://api.higgsfield.ai';

const STATE = {
  queued: 'queued',
  in_progress: 'running',
  completed: 'completed',
  failed: 'failed',
  nsfw: 'failed',
  canceled: 'failed',
};

export function createHiggsfieldApi({ keyId, keySecret, modelPath, extraParams = {}, mediaUrl }) {
  const auth = { Authorization: `Key ${keyId}:${keySecret}` };
  const jobs = new Map(); // request_id -> { cancelUrl }

  async function call(url, opts = {}) {
    const res = await fetch(url, {
      ...opts,
      headers: { ...auth, ...(opts.body ? { 'content-type': 'application/json' } : {}), ...opts.headers },
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 300) }; }
    if (!res.ok) {
      const detail = body?.detail || body?.error || body?.message || res.statusText;
      const msg = res.status === 401 ? 'Credenciales de Higgsfield no válidas' : `Higgsfield respondió ${res.status}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
      throw Object.assign(new Error(msg), { status: 502 });
    }
    return body;
  }

  return {
    name: 'higgsfield',
    ready: true,
    reason: null,
    model: modelPath,

    /** @param {import('./provider.js').GenerationRequest} req */
    async submit(req) {
      const body = {
        ...extraParams,
        prompt: req.prompt.text,
        video_urls: [mediaUrl(req.sourceVideo.id)],
        image_urls: [mediaUrl(req.referenceImage.id)],
      };
      const data = await call(`${BASE}/${modelPath.replace(/^\//, '')}`, {
        method: 'POST',
        // Mismo vídeo + intento + versión de prompt = misma clave: un reintento por
        // corte de red no genera (ni cobra) dos veces.
        headers: { 'Idempotency-Key': `genvid-${req.sourceVideo.id}-${req.attempt}-${req.prompt.version}` },
        body: JSON.stringify(body),
      });
      jobs.set(data.request_id, { cancelUrl: data.cancel_url, statusUrl: data.status_url });
      return { jobId: data.request_id, state: STATE[data.status] || 'queued' };
    },

    async status(jobId) {
      const url = jobs.get(jobId)?.statusUrl || `${BASE}/requests/${encodeURIComponent(jobId)}/status`;
      const data = await call(url);
      const state = STATE[data.status] || 'running';
      const out = { jobId, state };
      if (state === 'completed') {
        out.resultUrl = data.video?.url || data.payload?.video?.url || null;
        if (!out.resultUrl) return { jobId, state: 'failed', error: 'Higgsfield terminó sin devolver un vídeo' };
        out.expiresAt = data.expires_at || null;
      }
      if (state === 'failed') {
        out.error = data.status === 'nsfw'
          ? 'Rechazado por la moderación de Higgsfield'
          : data.status === 'canceled' ? 'Cancelado' : data.error || 'Falló en Higgsfield';
      }
      return out;
    },

    /** Solo se puede cancelar mientras está en cola. */
    async cancel(jobId) {
      const url = jobs.get(jobId)?.cancelUrl || `${BASE}/requests/${encodeURIComponent(jobId)}/cancel`;
      await call(url, { method: 'POST' }).catch(() => {});
    },
  };
}
