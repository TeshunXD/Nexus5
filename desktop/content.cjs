// Content service: reads the game catalog and streams encrypted game packages.
// Runs in the main process only, so decryption keys never reach the web pages.
const { app, net } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const nxp = require('./crypto.cjs');
const config = require('./config.json');

const remoteBase = (process.env.NEXUS_CONTENT_URL || config.contentUrl || '').replace(/\/+$/, '');
const localDir = app.isPackaged ? path.join(process.resourcesPath, 'content') : path.join(__dirname, '..', 'content');
const cacheDir = () => path.join(app.getPath('userData'), 'GameCache');

let catalog = null; // { games, source: 'online' | 'offline' | 'bundled', base }

async function fetchRemote(rel, onBytes) {
  const res = await net.fetch(`${remoteBase}/${rel}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Server returned ${res.status} for ${rel}`);
  if (!onBytes || !res.body) return Buffer.from(await res.arrayBuffer());
  const reader = res.body.getReader();
  const parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    onBytes(value.length);
  }
  return Buffer.concat(parts);
}

async function loadCatalog(force = false) {
  if (catalog && !force) return catalog;
  const cached = path.join(cacheDir(), 'catalog.json');
  if (remoteBase) {
    try {
      const buf = await fetchRemote('catalog.json');
      const data = JSON.parse(buf.toString('utf8'));
      await fsp.mkdir(cacheDir(), { recursive: true });
      await fsp.writeFile(cached, buf);
      return (catalog = { ...data, source: 'online', base: remoteBase });
    } catch (e) {
      console.warn('[content] catalog fetch failed:', e.message);
      if (fs.existsSync(cached)) {
        return (catalog = { ...JSON.parse(await fsp.readFile(cached, 'utf8')), source: 'offline', base: remoteBase });
      }
    }
  }
  const local = path.join(localDir, 'catalog.json');
  if (fs.existsSync(local)) {
    return (catalog = { ...JSON.parse(await fsp.readFile(local, 'utf8')), source: 'bundled', base: 'nexus://content' });
  }
  return (catalog = { games: [], source: 'empty', base: 'nexus://content' });
}

/** Catalog as the pages see it: art turned into full URLs, keys removed. */
async function publicCatalog(force) {
  const c = await loadCatalog(force);
  const url = (p) => (p ? `${c.base}/${p}` : null);
  return {
    source: c.source,
    generated: c.generated,
    games: c.games.map(({ pkg, art, ...g }) => ({
      ...g,
      size: pkg.size,
      version: pkg.version,
      art: { cover: url(art.cover), hero: url(art.hero), logo: url(art.logo), screenshots: (art.screenshots || []).map(url) },
    })),
  };
}

async function readChunk(game, chunk, onBytes) {
  const file = path.join(cacheDir(), game.id, chunk.f);
  const check = (buf) => `${nxp.sha256(buf).slice(0, 24)}.bin` === chunk.f;
  try {
    const buf = await fsp.readFile(file);
    if (check(buf)) { onBytes(buf.length, true); return buf; }
  } catch { /* not cached */ }

  let buf;
  if (catalog.source === 'bundled') {
    buf = await fsp.readFile(path.join(localDir, game.id, chunk.f));
    onBytes(buf.length, true);
  } else {
    buf = await fetchRemote(`${game.id}/${chunk.f}`, (n) => onBytes(n, false));
    if (!check(buf)) throw new Error('Downloaded data failed its integrity check. Try again.');
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, buf); // still encrypted
  }
  return buf;
}

/**
 * Stream and decrypt a game in memory.
 * onProgress({ loaded, total, network, speed }) is called while chunks arrive.
 * Returns a Uint8Array of the project.
 */
async function loadGame(id, onProgress) {
  const c = await loadCatalog();
  const game = c.games.find((g) => g.id === id);
  if (!game) throw new Error('This game is no longer available.');
  const key = nxp.unwrapKey(id, game.pkg.key);
  const total = game.pkg.size;
  let loaded = 0, network = 0;
  const t0 = Date.now();
  let last = 0;
  const tick = (n, fromDisk) => {
    loaded += n;
    if (!fromDisk) network += n;
    const now = Date.now();
    if (now - last > 80 || loaded >= total) {
      last = now;
      onProgress({ loaded, total, network, speed: network / Math.max(0.25, (now - t0) / 1000) });
    }
  };

  const out = new Uint8Array(game.pkg.chunks.reduce((a, ch) => a + ch.s - 16, 0));
  const offsets = [];
  game.pkg.chunks.reduce((off, ch) => { offsets.push(off); return off + ch.s - 16; }, 0);
  let next = 0;
  const worker = async () => {
    while (next < game.pkg.chunks.length) {
      const i = next++;
      const enc = await readChunk(game, game.pkg.chunks[i], tick);
      out.set(nxp.decryptChunk(id, key, i, enc), offsets[i]);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out;
}

async function dirSize(dir) {
  let total = 0;
  for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? await dirSize(p) : (await fsp.stat(p)).size;
  }
  return total;
}

/** Per-game state: how much of each game is stored for offline play. */
async function storageInfo() {
  const c = await loadCatalog();
  const games = {};
  for (const g of c.games) {
    if (c.source === 'bundled') { games[g.id] = { ready: true, stored: g.pkg.size, bundled: true }; continue; }
    let stored = 0, have = 0;
    for (const ch of g.pkg.chunks) {
      const st = await fsp.stat(path.join(cacheDir(), g.id, ch.f)).catch(() => null);
      if (st) { stored += st.size; have++; }
    }
    games[g.id] = { ready: have === g.pkg.chunks.length, stored };
  }
  return { total: await dirSize(cacheDir()), games };
}

async function clearCache(id) {
  await fsp.rm(id ? path.join(cacheDir(), id) : cacheDir(), { recursive: true, force: true });
}

module.exports = { loadCatalog, publicCatalog, loadGame, storageInfo, clearCache, localDir, remoteBase };
