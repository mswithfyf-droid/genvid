// Traduce la estructura de Drive a modelos → cuentas → días → vídeos.
//
// Estructura real observada en Drive (dic. 2026):
//   <Modelo>/            p. ej. "IVY 🏳️‍⚧️" (IBI) y "COCO 🥥"
//     <Cuenta>/          p. ej. "ALI 1", "IPHONE 11 (FISICO)"
//       <Día>/           "DD/MM", p. ej. "14/12"
//         *.mp4
// SUPOSICIÓN: el día de un Reel lo marca la carpeta en la que está, no la
// fecha de subida ni el nombre del archivo.
import { parseDayFolderName, dayLabel } from './dates.js';

const TTL_MS = 60_000;

// Carpeta, dentro de cada día, donde se guardan los originales sustituidos.
export const ARCHIVE_FOLDER = 'ANTIGUOS';

export function createCatalog(drive, models) {
  const cache = new Map();
  const knownDayFolders = new Map(); // dayFolderId -> { modelId, account, date }

  async function cached(key, fn) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    const value = await fn();
    cache.set(key, { at: Date.now(), value });
    return value;
  }

  async function resolveModel(model) {
    return cached(`model:${model.id}`, async () => {
      const folder = model.folderId
        ? { id: model.folderId }
        : await drive.findFolderByPrefix(model.folderName);
      const reference = model.referenceFolderId
        ? { id: model.referenceFolderId }
        : model.referenceFolderName
          ? await drive.findFolderByPrefix(model.referenceFolderName)
          : null;
      return { ...model, folderId: folder?.id || null, referenceFolderId: reference?.id || null };
    });
  }

  function getModelConfig(modelId) {
    const m = models.find((x) => x.id === modelId);
    if (!m) throw Object.assign(new Error('Modelo desconocido'), { status: 404 });
    return m;
  }

  async function accountsOf(modelId) {
    const model = await resolveModel(getModelConfig(modelId));
    if (!model.folderId) return [];
    return cached(`accounts:${model.id}`, async () => {
      const folders = await drive.listFolders(model.folderId);
      return folders
        .map((f) => ({ id: f.id, name: f.name.trim() }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    });
  }

  async function dayFoldersOf(modelId) {
    const accounts = await accountsOf(modelId);
    return cached(`days:${modelId}`, async () => {
      const perAccount = await Promise.all(
        accounts.map(async (acc) => {
          const folders = await drive.listFolders(acc.id);
          return folders.map((f) => {
            const date = parseDayFolderName(f.name);
            if (date) knownDayFolders.set(f.id, { modelId, account: acc.name, date });
            return { id: f.id, name: f.name, date, account: acc };
          });
        }),
      );
      return perAccount.flat();
    });
  }

  return {
    async listModels() {
      return Promise.all(
        models.map(async (m) => {
          const r = await resolveModel(m);
          return {
            id: r.id,
            name: r.name,
            found: Boolean(r.folderId),
            accounts: r.folderId ? await accountsOf(r.id) : [],
          };
        }),
      );
    },

    async listDays(modelId) {
      const folders = await dayFoldersOf(modelId);
      const byDate = new Map();
      const undated = [];
      await Promise.all(
        folders.map(async (f) => {
          if (!f.date) {
            undated.push({ folder: f.name, account: f.account.name });
            return;
          }
          const videos = await cached(`videos:${f.id}`, () => drive.listVideos(f.id));
          if (!byDate.has(f.date)) byDate.set(f.date, { date: f.date, label: dayLabel(f.date), accounts: [], videoIds: [] });
          const d = byDate.get(f.date);
          d.accounts.push({ name: f.account.name, count: videos.length });
          d.videoIds.push(...videos.map((v) => v.id));
        }),
      );
      const days = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
      for (const d of days) d.accounts.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      return { days, undated };
    },

    async getDay(modelId, date) {
      const folders = (await dayFoldersOf(modelId)).filter((f) => f.date === date);
      const accounts = await Promise.all(
        folders.map(async (f) => {
          const videos = await cached(`videos:${f.id}`, () => drive.listVideos(f.id));
          return {
            account: f.account.name,
            folderId: f.id,
            videos: videos
              .map((v) => ({
                id: v.id,
                name: v.name,
                mimeType: v.mimeType,
                size: v.size ? Number(v.size) : null,
                modifiedTime: v.modifiedTime,
                durationMs: v.videoMediaMetadata?.durationMillis ? Number(v.videoMediaMetadata.durationMillis) : null,
              }))
              .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })),
          };
        }),
      );
      accounts.sort((a, b) => a.account.localeCompare(b.account, 'es'));
      return { date, label: dayLabel(date), accounts };
    },

    async referenceImages(modelId) {
      const model = await resolveModel(getModelConfig(modelId));
      if (!model.referenceFolderId) return [];
      return cached(`refs:${modelId}`, () => drive.listImages(model.referenceFolderId));
    },

    async isReferenceImage(modelId, fileId) {
      const refs = await this.referenceImages(modelId);
      return refs.some((r) => r.id === fileId);
    },

    /**
     * Solo se sirven vídeos que estén dentro de una carpeta de día de un modelo
     * configurado. Evita que la web sirva cualquier archivo de la cuenta de Drive.
     */
    async describeVideo(fileId) {
      const file = await drive.getFile(fileId);
      if (!file.mimeType?.startsWith('video/')) return null;
      const parent = file.parents?.[0];
      if (!knownDayFolders.has(parent)) {
        await Promise.all(models.map((m) => dayFoldersOf(m.id).catch(() => [])));
      }
      let where = knownDayFolders.get(parent);
      let archived = false;
      if (!where && parent) {
        // ¿Es un original sustituido, dentro de <día>/ANTIGUOS?
        const folder = await drive.getFile(parent).catch(() => null);
        if (folder?.name === ARCHIVE_FOLDER && knownDayFolders.has(folder.parents?.[0])) {
          where = knownDayFolders.get(folder.parents[0]);
          archived = true;
        }
      }
      return where ? { file, ...where, dayFolderId: archived ? null : parent, archived } : null;
    },

    clearCache() {
      cache.clear();
    },
    invalidateFolder(folderId) {
      cache.delete(`videos:${folderId}`);
    },
  };
}
