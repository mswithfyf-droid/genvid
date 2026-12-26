// Guarda en Drive un resultado aprobado.
//
// Regla acordada con el equipo (26-12-2026):
//   - El vídeo nuevo ocupa el lugar del original: misma carpeta del día y mismo nombre.
//   - El original no se borra: se mueve a <día>/ANTIGUOS y se renombra "<nombre> (antiguo).<ext>".
//
// Orden pensado para no perder nada si algo falla a mitad:
//   1. Subir el nuevo con nombre provisional "(nuevo)".   Si falla, el original sigue intacto.
//   2. Mover y renombrar el original a ANTIGUOS.
//   3. Dar al nuevo el nombre definitivo.
// Tras subir se comprueban tamaño y md5 contra lo que devuelve Drive.
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable, PassThrough } from 'node:stream';
import { ARCHIVE_FOLDER } from './catalog.js';

export const REJECTED_FOLDER = 'DESCARTADOS';

function splitName(name) {
  const ext = path.extname(name);
  return { base: name.slice(0, name.length - ext.length), ext };
}

async function openResult(drive, resultUrl) {
  // Resultado simulado: apunta a un vídeo de Drive servido por esta misma app.
  const local = /^\/api\/videos\/([^/]+)\/stream$/.exec(resultUrl);
  if (local) return (await drive.streamFile(local[1])).stream;
  const res = await fetch(resultUrl);
  if (!res.ok || !res.body) throw new Error(`No se pudo descargar el resultado (${res.status})`);
  return Readable.fromWeb(res.body);
}

/** Cuenta bytes y calcula el md5 mientras el vídeo pasa hacia Drive. */
function measured(stream) {
  const hash = crypto.createHash('md5');
  const out = new PassThrough();
  const info = { bytes: 0, md5: null };
  stream.on('data', (c) => {
    hash.update(c);
    info.bytes += c.length;
  });
  stream.on('end', () => (info.md5 = hash.digest('hex')));
  stream.on('error', (e) => out.destroy(e));
  stream.pipe(out);
  return { stream: out, info };
}

/** Comprueba que Drive guardó exactamente lo que se envió. */
function verifyUpload(uploaded, info) {
  if (info.bytes === 0) throw new Error('El resultado descargado está vacío.');
  if (uploaded.size && Number(uploaded.size) !== info.bytes) {
    throw new Error(`Tamaño distinto en Drive (${uploaded.size} de ${info.bytes} bytes).`);
  }
  if (uploaded.md5Checksum && info.md5 && uploaded.md5Checksum !== info.md5) {
    throw new Error('La suma de control del archivo subido no coincide.');
  }
}

/** Guarda un resultado rechazado en <día>/DESCARTADOS, para poder aprender de él más adelante. */
export async function archiveRejected({ drive, video, attempt }) {
  const dayFolderId = video.dayFolderId;
  if (!dayFolderId || !attempt.resultUrl) return null;
  const { base, ext } = splitName(video.file.name);
  const folder = await drive.findOrCreateFolder(REJECTED_FOLDER, dayFolderId);
  const { stream, info } = measured(await openResult(drive, attempt.resultUrl));
  const uploaded = await drive.uploadFile({
    parentId: folder.id,
    name: `${base} (descartado, intento ${attempt.n})${ext || '.mp4'}`,
    mimeType: video.file.mimeType || 'video/mp4',
    stream,
    appProperties: { genvidOriginalId: video.file.id, genvidAttempt: String(attempt.n), genvidDecision: 'rechazado' },
  });
  verifyUpload(uploaded, info);
  return { fileId: uploaded.id, name: uploaded.name, folderId: folder.id };
}

export async function replaceOriginal({ drive, video, attempt }) {
  const original = { ...video.file };
  const dayFolderId = video.dayFolderId;
  if (!dayFolderId) throw new Error('El vídeo ya no está en su carpeta de día.');
  const { base, ext } = splitName(original.name);
  const steps = [];

  const { stream, info } = measured(await openResult(drive, attempt.resultUrl));
  const uploaded = await drive.uploadFile({
    parentId: dayFolderId,
    name: `${base} (nuevo)${ext || '.mp4'}`,
    mimeType: original.mimeType || 'video/mp4',
    stream,
    appProperties: { genvidOriginalId: original.id, genvidAttempt: String(attempt.n) },
  });
  verifyUpload(uploaded, info);
  steps.push('subido y comprobado');

  const archive = await drive.findOrCreateFolder(ARCHIVE_FOLDER, dayFolderId);
  const archivedName = `${base} (antiguo)${ext}`;
  await drive.updateFile(original.id, {
    name: archivedName,
    addParents: archive.id,
    removeParents: dayFolderId,
    appProperties: { genvidReplacedBy: uploaded.id },
  });
  steps.push('original archivado');

  await drive.updateFile(uploaded.id, { name: original.name });
  steps.push('renombrado');

  return {
    newFileId: uploaded.id,
    newName: original.name,
    archivedFileId: original.id,
    archivedName,
    archiveFolderId: archive.id,
    steps,
    at: new Date().toISOString(),
  };
}
