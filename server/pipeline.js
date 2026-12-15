// Flujo de generación: enviar → esperar → revisar → reintentar (con límite).
// Esta primera versión solo valida los requisitos previos y deja el esqueleto;
// el bucle real se activa cuando existan el proveedor, el prompt y el revisor.
import { loadPrompt } from './config.js';

export function createPipeline({ config, catalog, state, provider }) {
  return {
    /** Qué falta para poder generar. La web lo muestra en lugar del botón activo. */
    async readiness(modelId) {
      const missing = [];
      if (!provider.ready) missing.push(provider.reason);
      if (!loadPrompt()) missing.push('Falta el prompt único (config/prompt.txt), pendiente de Richard.');
      const refs = modelId ? await catalog.referenceImages(modelId).catch(() => []) : [];
      if (modelId && refs.length === 0) missing.push('No hay foto de referencia para este modelo en Drive.');
      missing.push('Faltan los criterios de revisión de calidad (Richard y Álex).');
      return { ready: missing.length === 0, missing, maxAttempts: config.higgsfield.maxAttempts };
    },

    async start(fileId) {
      const video = await catalog.describeVideo(fileId);
      if (!video) throw Object.assign(new Error('Vídeo no encontrado'), { status: 404 });
      const r = await this.readiness(video.modelId);
      if (!r.ready) {
        throw Object.assign(new Error('La generación todavía no está disponible.'), { status: 409, missing: r.missing });
      }
      // Cuando todo esté listo:
      // 1. state.update(fileId, 'en_proceso', { attempt, promptVersion })
      // 2. provider.submit({...}) y sondear provider.status(jobId)
      // 3. revisar calidad → 'aprobado' o reintento hasta config.higgsfield.maxAttempts
      // 4. si se agotan los intentos → 'error' y revisión humana
      // 5. subir resultado a Drive conservando el original (decisión pendiente)
      throw Object.assign(new Error('No implementado'), { status: 501 });
    },
  };
}
