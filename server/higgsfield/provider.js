// Punto de enganche para Higgsfield.
//
// La web no habla con Higgsfield todavía. Este archivo define el contrato que
// tendrá que cumplir la integración real (vía el MCP de Higgsfield documentado
// en la cuenta compartida) para que el resto de la app no cambie al conectarla.
//
// NO se inventan aquí nombres de herramientas ni parámetros del MCP: hay que
// comprobarlos en la documentación real antes de implementar. Ver docs/higgsfield.md.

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

/** @returns {GenerationProvider} */
export function createGenerationProvider(config) {
  if (!config.higgsfield.enabled) return new NotConfiguredProvider();
  // Aquí se devolverá el cliente real cuando exista (p. ej. ./mcp-client.js).
  const p = new NotConfiguredProvider();
  p.reason = 'HIGGSFIELD_ENABLED=true pero el cliente todavía no está implementado.';
  return p;
}
