// Estado e historial de cada vídeo, guardado en data/state.json.
// Suficiente para una sola instancia; si la app crece, se cambia por una base de datos.
import fs from 'node:fs';
import path from 'node:path';

export const STATUSES = ['pendiente', 'en_proceso', 'revision', 'aprobado', 'error'];

export function createStateStore(dataDir) {
  const file = path.join(dataDir, 'state.json');
  let db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { videos: {} };

  const persist = () => {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, file);
  };

  return {
    get(fileId) {
      return db.videos[fileId] || { status: 'pendiente', history: [] };
    },
    getMany(ids) {
      return Object.fromEntries(ids.map((id) => [id, this.get(id).status]));
    },
    /** Cambia el estado y deja constancia en el historial (trazabilidad). */
    update(fileId, status, event = {}) {
      if (!STATUSES.includes(status)) throw new Error(`Estado no válido: ${status}`);
      const cur = this.get(fileId);
      db.videos[fileId] = {
        status,
        history: [...cur.history, { at: new Date().toISOString(), status, ...event }],
      };
      persist();
      return db.videos[fileId];
    },
  };
}
