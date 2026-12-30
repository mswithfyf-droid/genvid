import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createMockDrive } from '../server/drive/mock.js';
import { createCatalog } from '../server/catalog.js';
import { replaceOriginal, archiveRejected } from '../server/replace.js';
import { createMediaLinks } from '../server/media-links.js';

const models = [{ id: 'coco', name: 'Coco', folderName: 'COCO', referenceFolderName: 'REFERENCIA COCO' }];

async function firstVideo() {
  const drive = createMockDrive();
  const catalog = createCatalog(drive, models);
  const { days } = await catalog.listDays('coco');
  const withVideos = days.find((d) => d.videoIds.length);
  const video = await catalog.describeVideo(withVideos.videoIds[0]);
  // El "resultado" se sirve como flujo local en lugar de descargarse de internet.
  drive.streamFile = async () => ({ status: 200, headers: {}, stream: Readable.from([Buffer.from('resultado-de-prueba')]) });
  return { drive, catalog, video };
}

test('al aprobar, el nuevo ocupa el nombre del original y el original va a ANTIGUOS', async () => {
  const { drive, catalog, video } = await firstVideo();
  const name = video.file.name;
  const r = await replaceOriginal({ drive, video, attempt: { n: 1, resultUrl: `/api/videos/${video.file.id}/stream` } });

  const fresh = await drive.getFile(r.newFileId);
  assert.equal(fresh.name, name);
  assert.equal(fresh.parents[0], video.dayFolderId);

  const old = await drive.getFile(video.file.id);
  assert.match(old.name, /\(antiguo\)\.mp4$/);
  const archive = await drive.getFile(old.parents[0]);
  assert.equal(archive.name, 'ANTIGUOS');
  assert.equal(archive.parents[0], video.dayFolderId);

  // El original archivado sigue siendo accesible desde la app (para comparar).
  const described = await catalog.describeVideo(video.file.id);
  assert.equal(described.archived, true);
});

test('un resultado rechazado se guarda en DESCARTADOS', async () => {
  const { drive, video } = await firstVideo();
  const saved = await archiveRejected({ drive, video, attempt: { n: 2, resultUrl: `/api/videos/${video.file.id}/stream` } });
  assert.match(saved.name, /descartado, intento 2/);
  const folder = await drive.getFile(saved.folderId);
  assert.equal(folder.name, 'DESCARTADOS');
});

test('enlaces temporales firmados', () => {
  const links = createMediaLinks('x'.repeat(40), 'https://genvid.example');
  const u = new URL(links.url('abc'));
  assert.equal(links.verify('abc', u.searchParams.get('exp'), u.searchParams.get('sig')), true);
  assert.equal(links.verify('otro', u.searchParams.get('exp'), u.searchParams.get('sig')), false);
  assert.equal(links.verify('abc', '1', u.searchParams.get('sig')), false);
});
