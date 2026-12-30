// Punto de enganche para Higgsfield.
//
// Define el contrato de un proveedor de generación y elige cuál usar:
//   - SimulatedProvider: demo o GENERATION_MODE=simulado (no gasta nada).
//   - API oficial de Higgsfield (api-client.js), elegida por el equipo el 26-12-2026.
// Ver docs/higgsfield.md.

/**
 * @typedef {Object} GenerationRequest
 * @property {string} modelId          "ibi" | "coco" | ...
 * @property {{id:string,name:string}} sourceVideo     vídeo original en Drive
 * @property {{id:string,name:string}} referenceImage  foto de referencia del modelo
 * @property {{text:string,version:string}} prompt      prompt único (config/prompt.txt)
 * @property {number} attempt          número de intento (1..maxAttempts)
 *
 * @typedef {Object} GenerationJob
 * @property {string} jobId
 * @property {'queued'|'running'|'completed'|'failed'} state
 * @property {string=} resultUrl       URL del vídeo generado cuando state === 'completed'
 * @property {string=} error
 * @property {number=} cost            créditos consumidos, si la API lo informa
 *
 * @typedef {Object} GenerationProvider
 * @property {string} name
 * @property {boolean} ready
 * @property {(req: GenerationRequest) => Promise<GenerationJob>} submit
 * @property {(jobId: string) => Promise<GenerationJob>} status
 */

import { createHiggsfieldApi } from './api-client.js';

class NotConfiguredProvider {
  name = 'higgsfield';
  ready = false;
  reason = 'La integración con Higgsfield aún no está conectada.';
  async submit() {
    throw Object.assign(new Error(this.reason), { status: 501 });
  }
  async status() {
    throw Object.assign(new Error(this.reason), { status: 501 });
  }
}

/**
 * Solo para el modo demo: finge una generación de unos segundos y devuelve el
 * propio vídeo original como "resultado". Nunca se usa con Drive real.
 */
class SimulatedProvider {
  name = 'simulación';
  ready = true;
  simulated = true;
  reason = null;
  jobs = new Map();
  async submit(req) {
    const jobId = `sim_${Date.now().toString(36)}_${req.attempt}`;
    this.jobs.set(jobId, { startedAt: Date.now(), req });
    return { jobId, state: 'queued' };
  }
  async status(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return { jobId, state: 'failed', error: 'Trabajo desconocido' };
    const elapsed = Date.now() - job.startedAt;
    if (elapsed < 1500) return { jobId, state: 'queued' };
    if (elapsed < 5000) return { jobId, state: 'running', progress: Math.min(0.95, (elapsed - 1500) / 3500) };
    return { jobId, state: 'completed', resultUrl: `/api/videos/${job.req.sourceVideo.id}/stream`, cost: 0 };
  }
}

/** @returns {GenerationProvider} */
export function createGenerationProvider(config, { mediaUrl } = {}) {
  if (config.higgsfield.simulate) return new SimulatedProvider();
  const h = config.higgsfield;
  const p = new NotConfiguredProvider();
  if (!h.enabled) {
    p.reason = h.keyId
      ? 'Hay clave de Higgsfield, pero HIGGSFIELD_ENABLED no está activado.'
      : 'Falta la clave de la API de Higgsfield (HF_API_KEY_ID y HF_API_KEY_SECRET).';
    return p;
  }
  const missing = [];
  if (!h.keyId || !h.keySecret) missing.push('HF_API_KEY_ID / HF_API_KEY_SECRET');
  if (!h.modelPath) missing.push('HIGGSFIELD_MODEL_PATH (modelo elegido)');
  if (!config.baseUrl.startsWith('https://')) missing.push('BASE_URL pública con https (Higgsfield descarga los vídeos desde la app)');
  if (missing.length) {
    p.reason = `Falta configurar: ${missing.join(', ')}.`;
    return p;
  }
  return createHiggsfieldApi({ keyId: h.keyId, keySecret: h.keySecret, modelPath: h.modelPath, extraParams: h.params, mediaUrl });
}
