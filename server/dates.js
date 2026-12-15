// Interpreta los nombres de las carpetas de día.
//
// En Drive hoy las carpetas se llaman "DD/MM" (p. ej. "14/12"), sin año.
// SUPOSICIÓN: el año se deduce eligiendo el más cercano a la fecha actual
// (así "02/01" visto en diciembre se entiende como enero del año siguiente).
// También se aceptan "DD/MM/YYYY", "DD-MM", "DD.MM" y "YYYY-MM-DD".

const pad = (n) => String(n).padStart(2, '0');

function isValid(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function nearestYear(m, d, today) {
  const y = today.getUTCFullYear();
  const candidates = [y - 1, y, y + 1].filter((yy) => isValid(yy, m, d));
  let best = null;
  let bestDiff = Infinity;
  for (const yy of candidates) {
    const diff = Math.abs(Date.UTC(yy, m - 1, d) - today.getTime());
    if (diff < bestDiff) {
      bestDiff = diff;
      best = yy;
    }
  }
  return best;
}

/**
 * Devuelve "YYYY-MM-DD" o null si el nombre no parece una fecha.
 */
export function parseDayFolderName(name, today = new Date()) {
  const s = String(name).trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    return isValid(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,2})(?:[/.\-](\d{2}|\d{4}))?$/))) {
    const d = +m[1];
    const mo = +m[2];
    let y = m[3] ? +m[3] : null;
    if (y !== null && y < 100) y += 2000;
    if (y === null) y = nearestYear(mo, d, today);
    if (y === null || !isValid(y, mo, d)) return null;
    return `${y}-${pad(mo)}-${pad(d)}`;
  }
  return null;
}

const WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function dayLabel(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAYS[dt.getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}
