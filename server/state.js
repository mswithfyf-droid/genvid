// Estado, intentos e historial de cada vídeo, guardado en data/state.json.
// Suficiente para una sola instancia; si la app crece, se cambia por una base de datos.
import fs from 'node:fs';
import path from 'node:path';

export const STATUSES = ['pendiente', 'en_proceso', 'revision', 'aprobado', 'error'];

const empty = () => ({ status: 'pendiente', history: [], attempts: [] });

export function createStateStore(dataDir, fileName = 'state.json', { fresh = false } = {}) {
  const file = path.join(dataDir, fileName);
  let db = !fresh && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { videos: {} };

  const persist = () => {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, file);
  };

  return {
    get(fileId) {
      return { ...empty(), ...db.videos[fileId] };
    },
    getMany(ids) {
      return Object.fromEntries(ids.map((id) => [id, this.get(id).status]));
    },
    /** Cambia el estado y deja constancia en el historial (trazabilidad). */
    update(fileId, status, event = {}, patch = {}) {
      if (!STATUSES.includes(status)) throw new Error(`Estado no válido: ${status}`);
      const cur = this.get(fileId);
      db.videos[fileId] = {
        ...cur,
        ...patch,
        status,
        history: [...cur.history, { at: new Date().toISOString(), status, ...event }],
      };
      persist();
      return db.videos[fileId];
    },
    /** Modifica el último intento sin cambiar el estado. */
    patchAttempt(fileId, n, patch) {
      const cur = this.get(fileId);
      cur.attempts = cur.attempts.map((a) => (a.n === n ? { ...a, ...patch } : a));
      db.videos[fileId] = cur;
      persist();
      return cur;
    },
    /** Últimos eventos de todos los vídeos, del más reciente al más antiguo. */
    activity(limit = 100) {
      const events = [];
      for (const [fileId, v] of Object.entries(db.videos)) {
        for (const e of v.history) events.push({ fileId, meta: v.meta || null, ...e });
      }
      return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
    },
    counts(ids) {
      const c = Object.fromEntries(STATUSES.map((s) => [s, 0]));
      for (const id of ids) c[this.get(id).status]++;
      return c;
    },
  };
}
