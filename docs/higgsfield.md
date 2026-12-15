# Integración con Higgsfield (preparada, no conectada)

## Qué hay ya

- `server/higgsfield/provider.js` define el contrato que debe cumplir el cliente real:
  `submit(GenerationRequest) → GenerationJob` y `status(jobId) → GenerationJob`.
- `server/pipeline.js` comprueba los requisitos antes de permitir generar y deja
  marcados los pasos del ciclo (enviar, esperar, revisar, reintentar, guardar).
- `server/state.js` registra cada cambio de estado con fecha, para auditar intentos.
- El prompt único se lee de `config/prompt.txt` (no se sube al repo) y se versiona por hash.
- `GENERATION_MAX_ATTEMPTS` limita los reintentos.

## Qué falta comprobar antes de implementar

No se ha inventado ningún nombre de herramienta ni parámetro. Antes de escribir el cliente:

1. Leer la documentación del MCP de Higgsfield guardada en la cuenta compartida.
2. Confirmar cómo se autentica un servidor propio contra ese MCP (token, OAuth, etc.)
   y dónde se guardará la credencial (solo en `.env`).
3. Confirmar las herramientas reales para: subir el vídeo y la foto de referencia,
   lanzar la generación vídeo→vídeo, consultar el estado y descargar el resultado.
   En una sesión de Claude conectada al MCP aparecen herramientas con nombres como
   `media_upload`, `generate_video` y `jobs_wait`, pero hay que validar sus esquemas
   y si están pensadas para uso desde un servidor.
4. Confirmar límites, coste en créditos por generación y tiempos de respuesta.

## Para activarlo

1. Implementar `server/higgsfield/mcp-client.js` cumpliendo el contrato.
2. Devolverlo desde `createGenerationProvider` cuando `HIGGSFIELD_ENABLED=true`.
3. Completar `pipeline.start` siguiendo los pasos comentados.
