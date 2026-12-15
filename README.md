# genvid

Web mínima para ver los Reels guardados en Google Drive, organizados por **modelo → día → cuenta**, y que más adelante lanzará su transformación con Higgsfield.

Versión 0.1 (primera fase):

- Conexión segura con Google Drive (OAuth, solo lectura; el token se queda en el servidor).
- Modelos IBI y Coco como secciones separadas, con sus cuentas.
- Navegación por días y reproducción de los vídeos originales (con avance/retroceso).
- Estado de cada vídeo (pendiente, en proceso, revisión, aprobado, error) con historial.
- Integración con Higgsfield **preparada pero no conectada**: la web muestra qué falta para activarla.

## Estructura de Drive que espera

Es la que hay hoy en el Drive del proyecto:

```text
Mi unidad/
├── IVY 🏳️‍⚧️/              ← modelo IBI
│   ├── ALI 1/              ← cuenta
│   │   ├── 14/12/          ← día (DD/MM)
│   │   │   └── *.mp4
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
- La carpeta "IVY" corresponde al modelo IBI.
- Las cuentas se descubren solas: crear una carpeta nueva de cuenta dentro del modelo basta para que aparezca.

Los modelos se definen en `config/models.json` (copia de `config/models.example.json`). Añadir un modelo nuevo es añadir una entrada; no hay nada fijo en el código.

## Probar sin credenciales

```bash
npm install
npm run demo        # http://localhost:3000 con datos simulados
```

Opcional: pon cualquier `data/sample.mp4` para que la demo lo reproduzca sin conexión.

## Puesta en marcha con Drive real

1. En [Google Cloud Console](https://console.cloud.google.com/): crea un proyecto, activa **Google Drive API** y crea credenciales **OAuth → Aplicación web**. Redirect URI autorizada: `http://localhost:3000/auth/google/callback` (o la URL pública + `/auth/google/callback`).
2. `cp .env.example .env` y rellena `APP_PASSWORD`, `SESSION_SECRET` (p. ej. `openssl rand -hex 32`), `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.
3. `cp config/models.example.json config/models.json` (opcional: pon los `folderId` para no depender de los nombres).
4. `npm start`, entra con la contraseña y pulsa **Conectar Google Drive** con la cuenta propietaria de las carpetas.

## Seguridad

- El repositorio es público: `.env`, `config/models.json`, `config/prompt.txt` y todo `data/` están en `.gitignore`.
- Los tokens de Google nunca llegan al navegador; los vídeos se sirven a través del servidor.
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
  state.js            estado e historial por vídeo (data/state.json)
  pipeline.js         flujo de generación (esqueleto)
  higgsfield/provider.js  contrato de la integración con Higgsfield
public/               interfaz (HTML + JS sin framework)
```

## Siguientes fases

1. Conectar Higgsfield (ver [docs/higgsfield.md](docs/higgsfield.md)).
2. Revisor de calidad y reintentos con límite (`GENERATION_MAX_ATTEMPTS`).
3. Tratamiento de metadatos.
4. Subida del resultado a Drive conservando el original (requiere ampliar el permiso de Drive a escritura).

Pendientes de decisión: prompt único (Richard), criterios de calidad (Richard y Álex), estrategia de calendario «dot the up vista» (Álex), si la sustitución del original es literal o con versiones.
