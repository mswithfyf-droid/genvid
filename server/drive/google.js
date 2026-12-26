// Cliente real de Google Drive.
// La conexión se hace con OAuth (una cuenta de Google autoriza la app) y el
// refresh token se guarda solo en el servidor, en data/google-tokens.json.
import fs from 'node:fs';
import path from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { drive as driveApi } from '@googleapis/drive';

// Lectura y escritura: hace falta para subir el vídeo aprobado, mover el
// original a la carpeta de antiguos y renombrarlo. drive.file no sirve porque
// solo da acceso a archivos creados por la propia app, y los Reels los sube el equipo.
export const SCOPES = ['https://www.googleapis.com/auth/drive'];

const FOLDER = 'application/vnd.google-apps.folder';
const FILE_FIELDS = 'id,name,mimeType,size,md5Checksum,createdTime,modifiedTime,videoMediaMetadata,thumbnailLink,parents';

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export function createGoogleDrive(config) {
  const tokenFile = path.join(config.dataDir, 'google-tokens.json');
  const oauth = new OAuth2Client(
    config.google.clientId,
    config.google.clientSecret,
    `${config.baseUrl}/auth/google/callback`,
  );

  const saveTokens = (tokens) => {
    const prev = fs.existsSync(tokenFile) ? JSON.parse(fs.readFileSync(tokenFile, 'utf8')) : {};
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(tokenFile, JSON.stringify({ ...prev, ...tokens }, null, 2), { mode: 0o600 });
  };
  if (fs.existsSync(tokenFile)) oauth.setCredentials(JSON.parse(fs.readFileSync(tokenFile, 'utf8')));
  oauth.on('tokens', saveTokens);

  const drive = driveApi({ version: 'v3', auth: oauth });

  async function listAll(q, fields = FILE_FIELDS) {
    const out = [];
    let pageToken;
    do {
      const { data } = await drive.files.list({
        q,
        fields: `nextPageToken, files(${fields})`,
        pageSize: 1000,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      out.push(...(data.files || []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return out;
  }

  return {
    mode: 'drive',
    isConnected: () => Boolean(oauth.credentials?.refresh_token || oauth.credentials?.access_token),
    /** true si el token guardado no incluye permiso de escritura (conexión antigua). */
    needsWriteScope: () => {
      const scope = oauth.credentials?.scope || '';
      return Boolean(scope) && !scope.split(' ').includes(SCOPES[0]);
    },
    authUrl: (state) =>
      oauth.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES, state }),
    async handleCallback(code) {
      const { tokens } = await oauth.getToken(code);
      oauth.setCredentials(tokens);
      saveTokens(tokens);
    },
    disconnect() {
      oauth.setCredentials({});
      if (fs.existsSync(tokenFile)) fs.unlinkSync(tokenFile);
    },

    async findFolderByPrefix(prefix, parentId = 'root') {
      const all = await listAll(
        `'${esc(parentId)}' in parents and mimeType='${FOLDER}' and trashed=false`,
        'id,name',
      );
      const p = prefix.trim().toLowerCase();
      return all.find((f) => f.name.trim().toLowerCase().startsWith(p)) || null;
    },
    listFolders: (parentId) =>
      listAll(`'${esc(parentId)}' in parents and mimeType='${FOLDER}' and trashed=false`, 'id,name,createdTime'),
    listVideos: (parentId) => listAll(`'${esc(parentId)}' in parents and mimeType contains 'video/' and trashed=false`),
    listImages: (parentId) => listAll(`'${esc(parentId)}' in parents and mimeType contains 'image/' and trashed=false`),
    async getFile(fileId) {
      const { data } = await drive.files.get({ fileId, fields: FILE_FIELDS, supportsAllDrives: true });
      return data;
    },
    /** Descarga con soporte de Range para que el <video> pueda avanzar/retroceder. */
    async streamFile(fileId, range) {
      const res = await drive.files.get(
        { fileId, alt: 'media', supportsAllDrives: true },
        { responseType: 'stream', headers: range ? { Range: range } : {} },
      );
      return { status: res.status, headers: res.headers, stream: res.data };
    },
    async findOrCreateFolder(name, parentId) {
      const found = await listAll(
        `'${esc(parentId)}' in parents and mimeType='${FOLDER}' and name='${esc(name)}' and trashed=false`,
        'id,name',
      );
      if (found[0]) return found[0];
      const { data } = await drive.files.create({
        requestBody: { name, mimeType: FOLDER, parents: [parentId] },
        fields: 'id,name',
        supportsAllDrives: true,
      });
      return data;
    },
    async uploadFile({ parentId, name, mimeType, stream, appProperties }) {
      const { data } = await drive.files.create({
        requestBody: { name, parents: [parentId], mimeType, appProperties },
        media: { mimeType, body: stream },
        fields: FILE_FIELDS,
        supportsAllDrives: true,
      });
      return data;
    },
    async updateFile(fileId, { name, addParents, removeParents, appProperties }) {
      const { data } = await drive.files.update({
        fileId,
        addParents,
        removeParents,
        requestBody: { ...(name ? { name } : {}), ...(appProperties ? { appProperties } : {}) },
        fields: FILE_FIELDS,
        supportsAllDrives: true,
      });
      return data;
    },
    async fetchThumbnail(fileId) {
      const file = await this.getFile(fileId);
      if (!file.thumbnailLink) return null;
      const res = await oauth.request({ url: file.thumbnailLink, responseType: 'stream' });
      return { contentType: res.headers['content-type'] || 'image/jpeg', stream: res.data };
    },
  };
}
