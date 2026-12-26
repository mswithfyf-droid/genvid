# Crear la credencial de Google Drive

Hazlo con **la misma cuenta de Google que es dueña de las carpetas de Drive**. El secreto que obtengas va solo al archivo `.env` de tu ordenador; no lo pegues en ningún chat.

1. Entra en <https://console.cloud.google.com> con esa cuenta.
2. Arriba, en el selector de proyectos, pulsa **Proyecto nuevo**, ponle de nombre `genvid` y pulsa **Crear**. Comprueba que queda seleccionado.
3. Menú ☰ → **APIs y servicios** → **Biblioteca**. Busca **Google Drive API** y pulsa **Habilitar**.
4. Menú ☰ → **Google Auth Platform** → **Comenzar**.
   - Nombre de la aplicación: `genvid`. Correo de asistencia: tu correo.
   - **Público / audiencia:** si aparece la opción **Personal**, elígela. Solo podrá entrar tu cuenta, no pide verificación de Google y el acceso no caduca. Esta elección no se puede cambiar después.
   - Si no aparece Personal, elige **Externo** y, en **Público → Usuarios de prueba**, añade tu cuenta. En ese modo Google corta el acceso cada 7 días y hay que pulsar otra vez «Conectar Google Drive» en la web.
   - Acepta y pulsa **Crear**.
5. En **Google Auth Platform → Acceso a datos** → **Añadir o quitar permisos**, marca `https://www.googleapis.com/auth/drive` (ver, editar, crear y eliminar archivos de Drive) y guarda. Hace falta porque la web sube el vídeo nuevo y mueve el original a `ANTIGUOS`.
6. En **Google Auth Platform → Clientes** → **Crear cliente**:
   - Tipo de aplicación: **Aplicación web**. Nombre: `genvid web`.
   - **URIs de redirección autorizados** → Añadir URI: `http://localhost:3000/auth/google/callback`
     (cuando la web esté publicada en internet, añade también `https://TU-DOMINIO/auth/google/callback`).
   - Pulsa **Crear**.
7. Copia el **ID de cliente** y el **Secreto del cliente** en el archivo `.env`:
   ```
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   ```
8. Arranca la web (`npm start`), entra con tu contraseña y pulsa **Conectar Google Drive**.

Si la web ya estaba conectada antes con permiso de solo lectura, mostrará un aviso para volver a conectar.
