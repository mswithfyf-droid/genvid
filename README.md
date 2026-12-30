# genvid

Centro de control de los Reels de IBI y Coco guardados en Google Drive: verlos por **modelo → día → cuenta**, transformarlos con Higgsfield, revisar el resultado y guardarlo en Drive.

Qué hace hoy:

- Conexión con Google Drive (OAuth; el token se queda en el servidor).
- Navegación por modelo, tira de días con el estado de cada día y filtro por cuenta. Vista previa al pasar el ratón.
- Selección de uno o varios vídeos y generación en lote.
- Panel de revisión: comparar original y resultado con un deslizador, aprobar o rechazar con motivos rápidos.
- Reintentos con límite (`GENERATION_MAX_ATTEMPTS`) y botón para detener.
- **Al aprobar:** el vídeo nuevo ocupa el lugar y el nombre del original, y el original se mueve a `<día>/ANTIGUOS` como `<nombre> (antiguo).mp4`. Se comprueban tamaño y md5 antes de tocar el original.
- **Al rechazar:** el resultado se copia a `<día>/DESCARTADOS` y se lanza otro intento si quedan.
- Historial y página de Actividad con cada decisión y su motivo, para entrenar más adelante un revisor automático.
- Higgsfield por su API oficial, apagada hasta elegir modelo y precio (ver [docs/higgsfield.md](docs/higgsfield.md)).

## Estructura de Drive que espera

Es la que hay hoy en el Drive del proyecto:

```text
Mi unidad/
├── IVY 🏳️‍⚧️/              ← modelo IBI
│   ├── ALI 1/              ← cuenta
│   │   ├── 14/12/          ← día (DD/MM)
│   │   │   ├── *.mp4
│   │   │   ├── ANTIGUOS/   ← originales sustituidos (la crea la web)
│   │   │   └── DESCARTADOS/← resultados rechazados (la crea la web)
│   │   └── 15/12/
│   └── ALI 2/
├── COCO 🥥/
│   ├── IPHONE 11 (FISICO)/
│   ├── ALI 4/
│   └── ALI 5/
├── REFERENCIA IVY/         ← foto de referencia del modelo
└── REFERENCIA COCO/
```

Suposiciones (a confirmar):

- El día de un Reel es el de la carpeta en la que está, no la fecha de subida.
- Las carpetas de día no llevan año: se toma el año más cercano a hoy (en diciembre, `02/01` es enero del año siguiente). También se aceptan `DD/MM/AAAA` y `AAAA-MM-DD`.
- La carpeta "IVY" corresponde al modelo IBI (confirmado).
- Las cuentas se descubren solas: crear una carpeta nueva de cuenta dentro del modelo basta para que aparezca.

Los modelos se definen en `config/models.json` (copia de `config/models.example.json`). Añadir un modelo nuevo es añadir una entrada; no hay nada fijo en el código.

## Probar sin credenciales

```bash
npm install
npm run demo        # http://localhost:3000 con datos simulados
```

Opcional: pon cualquier `data/sample.mp4` para que la demo lo reproduzca sin conexión. En la demo la generación se simula: puedes seleccionar, rechazar, aprobar y ver cómo quedaría Drive.

## Puesta en marcha con Drive real

1. Crea la credencial de Google siguiendo [docs/google-cloud.md](docs/google-cloud.md).
2. `cp .env.example .env` y rellena `APP_PASSWORD`, `SESSION_SECRET` (p. ej. `openssl rand -hex 32`), `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.
3. `cp config/models.example.json config/models.json` (opcional: pon los `folderId` para no depender de los nombres).
4. `npm start`, entra con la contraseña y pulsa **Conectar Google Drive** con la cuenta propietaria de las carpetas.

## Seguridad

- El repositorio es público: `.env`, `config/models.json`, `config/prompt.txt` y todo `data/` están en `.gitignore`.
- Los tokens de Google y las claves de Higgsfield nunca llegan al navegador; los vídeos se sirven a través del servidor.
- Higgsfield descarga los archivos mediante enlaces firmados que caducan en 3 horas.
- El servidor solo sirve vídeos que estén dentro de una carpeta de día de un modelo configurado.
- Fuera del modo demo, la web exige contraseña.

## Código

```text
server/
  index.js            rutas HTTP y acceso
  catalog.js          Drive → modelos / cuentas / días / vídeos
  dates.js            interpretación de nombres de carpeta de día
  drive/google.js     cliente de Google Drive (OAuth)
  drive/mock.js       Drive simulado para la demo
  state.js            estado, intentos e historial por vídeo (data/state.json)
  pipeline.js         generar → revisar → reintentar
  replace.js          sustituir el original en Drive y archivar
  media-links.js      enlaces firmados para que Higgsfield descargue los archivos
  higgsfield/provider.js   elige proveedor (simulado o API oficial)
  higgsfield/api-client.js cliente de la API oficial de Higgsfield
public/               interfaz (HTML + CSS + JS sin framework, fuente Geist, iconos Lucide)
```

## Siguientes fases

1. Activar Higgsfield: modelo, precio y prompt.
2. Publicar la web con https (Higgsfield necesita descargar los vídeos desde ella).
3. Revisor automático entrenado con las decisiones guardadas.
4. Tratamiento de metadatos.

Pendientes de decisión: prompt único (Richard), criterios de calidad (Richard y Álex), estrategia de calendario «dot the up vista» (Álex).
