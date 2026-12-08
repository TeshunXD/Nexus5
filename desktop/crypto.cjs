// Nexus Package (NXP) format, shared by the packer (tools/pack.mjs) and the app.
//
// A game is split into 4 MiB chunks, and each chunk is encrypted with AES-256-GCM.
// Chunk files are named by the hash of their encrypted bytes, so no file
// anywhere is called .sb3 and the cache never holds a readable project.
//
//   gameKey  = HMAC(siteKey, "nxp/game/" + sha256(sb3))          (32 bytes)
//   chunk i  = AES-GCM(gameKey, iv = HMAC(gameKey, "nxp/iv/" + i)[0..12], aad = "<id>:<i>")
//   catalog  = gameKey wrapped with AES-GCM(HMAC(siteKey, "nxp/wrap"))
//
// The site key lives only in the desktop app's main process, never in the page.
// It is never committed: `npm run build` writes desktop/site-key.json from the NEXUS_KEY
// environment variable or the local .nexus-key file (created on first build).
// Content and installer must be built with the same key.
const crypto = require('node:crypto');

const CHUNK_SIZE = 4 * 1024 * 1024;
const FORMAT = 1;

let cached = null;
const siteKey = () => (cached ||= Buffer.from(require('./site-key.json').key, 'base64'));
const hmac = (key, msg) => crypto.createHmac('sha256', key).update(msg).digest();
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function aesGcmEncrypt(key, iv, data, aad) {
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(Buffer.from(aad));
  return Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
}
function aesGcmDecrypt(key, iv, data, aad) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) d.setAAD(Buffer.from(aad));
  d.setAuthTag(data.subarray(data.length - 16));
  return Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
}

const chunkIv = (gameKey, i) => hmac(gameKey, `nxp/iv/${i}`).subarray(0, 12);

function wrapKey(gameId, gameKey) {
  const iv = crypto.randomBytes(12);
  return Buffer.concat([iv, aesGcmEncrypt(hmac(siteKey(), 'nxp/wrap'), iv, gameKey, `wrap:${gameId}`)]).toString('base64');
}
function unwrapKey(gameId, wrapped) {
  const b = Buffer.from(wrapped, 'base64');
  return aesGcmDecrypt(hmac(siteKey(), 'nxp/wrap'), b.subarray(0, 12), b.subarray(12), `wrap:${gameId}`);
}

/** Encrypt an sb3 file. Returns { key, wrapped, chunks: [{ name, data, size }] }. */
function encryptGame(gameId, sb3) {
  const gameKey = hmac(siteKey(), `nxp/game/${sha256(sb3)}`);
  const chunks = [];
  for (let i = 0, off = 0; off < sb3.length; i++, off += CHUNK_SIZE) {
    const data = aesGcmEncrypt(gameKey, chunkIv(gameKey, i), sb3.subarray(off, off + CHUNK_SIZE), `${gameId}:${i}`);
    chunks.push({ name: `${sha256(data).slice(0, 24)}.bin`, data, size: data.length });
  }
  return { key: gameKey, wrapped: wrapKey(gameId, gameKey), chunks };
}

function decryptChunk(gameId, gameKey, i, data) {
  return aesGcmDecrypt(gameKey, chunkIv(gameKey, i), data, `${gameId}:${i}`);
}

module.exports = { FORMAT, CHUNK_SIZE, sha256, encryptGame, decryptChunk, unwrapKey };
