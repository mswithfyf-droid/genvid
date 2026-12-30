// Drive simulado para ver la web sin credenciales (npm run demo).
// Reproduce la estructura real observada: Modelo / Cuenta / "DD/MM" / vídeos.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const SAMPLE_VIDEO = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4';

function buildTree() {
  const nodes = new Map();
  let n = 0;
  const add = (parent, name, mimeType = 'application/vnd.google-apps.folder', extra = {}) => {
    const id = `mock_${++n}`;
    nodes.set(id, { id, name, mimeType, parents: [parent], createdTime: new Date().toISOString(), ...extra });
    return id;
  };
  const today = new Date();
  const ddmm = (offset) => {
    const d = new Date(today.getTime() + offset * 86400000);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  };
  const structure = {
    'IVY 🏳️‍⚧️': ['ALI 1', 'ALI 2'],
    'COCO 🥥': ['IPHONE 11 (FISICO)', 'ALI 4', 'ALI 5 '],
  };
  for (const [model, accounts] of Object.entries(structure)) {
    const m = add('root', model);
    accounts.forEach((acc, ai) => {
      const a = add(m, acc);
      [-1, 0, 1].forEach((off) => {
        const day = add(a, ddmm(off));
        const count = (ai + off + 3) % 3;
        for (let i = 1; i <= count; i++) {
          add(day, `reel_${String(i).padStart(2, '0')}.mp4`, 'video/mp4', {
            size: String(1_200_000 + i * 1000),
            modifiedTime: new Date().toISOString(),
            videoMediaMetadata: { width: 1080, height: 1920, durationMillis: '7000' },
          });
        }
      });
    });
    const ref = add('root', `REFERENCIA ${model.split(' ')[0]}`);
    add(ref, 'referencia.jpg', 'image/jpeg');
  }
  return nodes;
}

export function createMockDrive(dataDir) {
  // Si existe data/sample.mp4 se usa ese vídeo; si no, uno de ejemplo de internet.
  const localSample = dataDir ? path.join(dataDir, 'sample.mp4') : null;
  const nodes = buildTree();
  const children = (parentId) => [...nodes.values()].filter((f) => f.parents[0] === parentId);
  const isFolder = (f) => f.mimeType === 'application/vnd.google-apps.folder';
  return {
    mode: 'mock',
    isConnected: () => true,
    authUrl: () => '/',
    async handleCallback() {},
    disconnect() {},
    async findFolderByPrefix(prefix, parentId = 'root') {
      const p = prefix.trim().toLowerCase();
      return children(parentId).find((f) => isFolder(f) && f.name.trim().toLowerCase().startsWith(p)) || null;
    },
    // Se devuelven copias, como hace la API real.
    listFolders: async (parentId) => children(parentId).filter(isFolder).map((f) => ({ ...f })),
    listVideos: async (parentId) => children(parentId).filter((f) => f.mimeType.startsWith('video/')).map((f) => ({ ...f })),
    listImages: async (parentId) => children(parentId).filter((f) => f.mimeType.startsWith('image/')).map((f) => ({ ...f })),
    async getFile(fileId) {
      const f = nodes.get(fileId);
      if (!f) throw Object.assign(new Error('not found'), { code: 404 });
      return { ...f };
    },
    async streamFile(_fileId, range) {
      if (localSample && fs.existsSync(localSample)) return streamLocal(localSample, range);
      const res = await fetch(SAMPLE_VIDEO, { headers: range ? { Range: range } : {} });
      return {
        status: res.status,
        headers: Object.fromEntries(res.headers),
        stream: Readable.fromWeb(res.body),
      };
    },
    async fetchThumbnail() {
      return null;
    },
    needsWriteScope: () => false,
    async findOrCreateFolder(name, parentId) {
      const found = children(parentId).find((f) => isFolder(f) && f.name === name);
      if (found) return { ...found };
      const id = `mock_f${nodes.size + 1}_${Date.now().toString(36)}`;
      const f = { id, name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId], createdTime: new Date().toISOString() };
      nodes.set(id, f);
      return { ...f };
    },
    async uploadFile({ parentId, name, mimeType, stream, appProperties }) {
      let bytes = 0;
      for await (const chunk of stream) bytes += chunk.length; // se descarta: la demo reproduce siempre el vídeo de ejemplo
      const id = `mock_u${nodes.size + 1}_${Date.now().toString(36)}`;
      const f = {
        id, name, mimeType, parents: [parentId], appProperties,
        size: String(bytes), createdTime: new Date().toISOString(), modifiedTime: new Date().toISOString(),
        videoMediaMetadata: { width: 1080, height: 1920, durationMillis: '7000' },
      };
      nodes.set(id, f);
      return { ...f };
    },
    async updateFile(fileId, { name, addParents, removeParents, appProperties }) {
      const f = nodes.get(fileId);
      if (name) f.name = name;
      if (appProperties) f.appProperties = { ...f.appProperties, ...appProperties };
      if (addParents) f.parents = [addParents];
      void removeParents;
      f.modifiedTime = new Date().toISOString();
      return { ...f };
    },
  };
}

function streamLocal(file, range) {
  const size = fs.statSync(file).size;
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (!m) {
    return {
      status: 200,
      headers: { 'content-type': 'video/mp4', 'content-length': String(size) },
      stream: fs.createReadStream(file),
    };
  }
  const start = m[1] ? Number(m[1]) : 0;
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return {
    status: 206,
    headers: {
      'content-type': 'video/mp4',
      'content-length': String(end - start + 1),
      'content-range': `bytes ${start}-${end}/${size}`,
    },
    stream: fs.createReadStream(file, { start, end }),
  };
}
