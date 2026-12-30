// Enlaces temporales y firmados para que Higgsfield pueda descargar el vídeo
// original y la foto de referencia sin hacer públicos los archivos de Drive.
// Requiere que la app sea accesible desde internet (BASE_URL con https).
import crypto from 'node:crypto';

const TTL_S = 3 * 3600;

export function createMediaLinks(secret, baseUrl) {
  const sign = (fileId, exp) => crypto.createHmac('sha256', secret).update(`${fileId}.${exp}`).digest('base64url');
  return {
    url(fileId) {
      const exp = Math.floor(Date.now() / 1000) + TTL_S;
      return `${baseUrl}/media/${encodeURIComponent(fileId)}?exp=${exp}&sig=${sign(fileId, exp)}`;
    },
    verify(fileId, exp, sig) {
      if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
      const good = Buffer.from(sign(fileId, Number(exp)));
      const got = Buffer.from(String(sig));
      return good.length === got.length && crypto.timingSafeEqual(good, got);
    },
  };
}
