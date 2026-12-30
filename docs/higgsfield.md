# Integración con Higgsfield

Decisión del equipo (26-12-2026): usar la **API oficial** de Higgsfield, que se paga con saldo propio en dólares, aparte del plan.

## Cómo funciona

`server/higgsfield/api-client.js` sigue la documentación oficial (<https://docs.higgsfield.ai>):

- Autenticación con `Authorization: Key <ID>:<SECRET>`, solo en el servidor. Claves en `console.higgsfield.ai`.
- Envío: `POST https://api.higgsfield.ai/<ruta del modelo>` con el prompt, el vídeo original en `video_urls` y la foto de referencia en `image_urls`. Se manda `Idempotency-Key` para no cobrar dos veces si se repite una petición por un corte de red.
- Estado: `GET /requests/<id>/status` (`queued`, `in_progress`, `completed`, `failed`, `nsfw`, `canceled`). El resultado llega en `video.url`.
- **Los resultados se borran a los 7 días** en Higgsfield. Por eso el aprobado se sube a Drive y los rechazados se copian a `DESCARTADOS`.
- Detener una generación solo cancela en Higgsfield si aún estaba en cola.

Higgsfield necesita descargar los archivos de entrada desde una URL pública. La app genera enlaces temporales firmados (`/media/...`, 3 horas) para que no haga falta hacer públicos los archivos de Drive. Por eso la web tiene que estar publicada con `https` (`BASE_URL`).

## Para activarlo

1. Elegir el modelo y confirmar su precio con el equipo **antes de la primera generación de pago**. Candidatos de tipo vídeo + foto de referencia: `bytedance/seedance-2.0/reference-to-video`, `alibaba/wan-3.0/reference-to-video`.
2. En `.env`: `HF_API_KEY_ID`, `HF_API_KEY_SECRET`, `HIGGSFIELD_MODEL_PATH`, `HIGGSFIELD_PARAMS` (p. ej. `{"aspect_ratio":"9:16"}`) y `HIGGSFIELD_ENABLED=true`.
3. El prompt único en `config/prompt.txt` (pendiente de Richard).

Mientras tanto, `GENERATION_MODE=simulado` permite probar con el Drive real todo el flujo (seleccionar, revisar, aprobar, sustituir y archivar) sin gastar saldo.

## Datos que se guardan para aprender después

Por cada intento, en `data/state.json`: vídeo original, modelo, cuenta, día, foto de referencia, versión del prompt, proveedor, coste si lo informa, decisión (aprobar/rechazar), motivo, quién y cuándo, y la copia del descartado en Drive.
