// Builds everything the app needs:
//   1. copies the Scratch runtime and fonts into app/vendor
//   2. encrypts every game in games/ into content/ (catalog.json + .bin chunks)
// Upload content/ to your website (for example Cloudflare Pages) to stream games
// to installed launchers, or leave it bundled inside the installer.
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
{
  const root0 = join(dirname(fileURLToPath(import.meta.url)), '..');
  const keyFile = join(root0, '.nexus-key');
  let key = process.env.NEXUS_KEY || (existsSync(keyFile) && readFileSync(keyFile, 'utf8').trim());
  if (!key) { key = (await import('node:crypto')).randomBytes(32).toString('base64'); writeFileSync(keyFile, key); console.log('created .nexus-key (keep it private, back it up)'); }
  writeFileSync(join(root0, 'desktop', 'site-key.json'), JSON.stringify({ key }));
}
const nxp = require('../desktop/crypto.cjs');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const GAMES = join(root, 'games');
const OUT = join(root, 'content');
const VENDOR = join(root, 'app', 'vendor');

// ---------- 1. vendor ----------
mkdirSync(VENDOR, { recursive: true });
const mod = (name) => join(root, 'node_modules', name);
copyFileSync(join(mod('@turbowarp/scaffolding'), 'dist', 'scaffolding-with-music.js'), join(VENDOR, 'scaffolding.js'));
copyFileSync(join(mod('@turbowarp/scaffolding'), 'LICENSE'), join(VENDOR, 'scaffolding.LICENSE.txt'));
copyFileSync(join(mod('@fontsource-variable/inter'), 'files', 'inter-latin-wght-normal.woff2'), join(VENDOR, 'inter.woff2'));

// ---------- 2. games ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(v + 255 * amt)));
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')}`;
}
const HEX = (cx, cy, r) => Array.from({ length: 6 }, (_, i) => {
  const a = Math.PI / 3 * i - Math.PI / 2;
  return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');

function generatedArt(kind, meta) {
  const c = meta.color || '#4f8cff';
  const [w, h] = kind === 'cover' ? [600, 900] : [1920, 640];
  const words = meta.title.toUpperCase().split(/\s+/);
  const size = kind === 'cover' ? Math.min(96, 1000 / Math.max(...words.map((x) => x.length)) ) : 0;
  const title = kind === 'cover'
    ? words.map((wd, i) => `<text x="48" y="${h - 90 - (words.length - 1 - i) * size * 0.95}" font-size="${size}">${esc(wd)}</text>`).join('')
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
<defs>
 <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(c, -0.25)}"/><stop offset=".55" stop-color="${shade(c, -0.55)}"/><stop offset="1" stop-color="#05070d"/></linearGradient>
 <radialGradient id="glow" cx=".72" cy=".3" r=".6"><stop offset="0" stop-color="${shade(c, 0.25)}" stop-opacity=".75"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
 <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></linearGradient>
</defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/><rect width="${w}" height="${h}" fill="url(#glow)"/>
<g fill="none" stroke="#fff" stroke-opacity=".10" stroke-width="3">
 <polygon points="${HEX(w * 0.72, h * 0.32, h * 0.28)}"/><polygon points="${HEX(w * 0.72, h * 0.32, h * 0.2)}"/><polygon points="${HEX(w * 0.72, h * 0.32, h * 0.12)}" stroke-opacity=".22"/>
</g>
<rect width="${w}" height="${h}" fill="url(#fade)"/>
<g font-family="Segoe UI, Inter, Arial, sans-serif" font-weight="900" fill="#fff" letter-spacing="-1">${title}</g>
${kind === 'cover' ? `<text x="50" y="${h - 48}" font-family="Segoe UI, Inter, Arial, sans-serif" font-size="22" font-weight="600" fill="#fff" fill-opacity=".7" letter-spacing="4">${esc((meta.developer || '').toUpperCase())}</text>` : ''}
</svg>`;
}

function findImage(dir, base) {
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']) if (existsSync(join(dir, base + ext))) return base + ext;
  return null;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const games = [];

for (const id of existsSync(GAMES) ? readdirSync(GAMES).sort() : []) {
  const dir = join(GAMES, id);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) { console.warn(`skip ${id}: folder names must be lowercase letters, numbers and dashes`); continue; }
  const sb3Name = existsSync(dir) && readdirSync(dir).find((f) => /\.sb[23]?$/i.test(f));
  if (!sb3Name) { console.warn(`skip ${id}: no .sb3 file`); continue; }
  const meta = existsSync(join(dir, 'meta.json')) ? JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) : {};
  meta.title ||= id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const sb3 = readFileSync(join(dir, sb3Name));
  const enc = nxp.encryptGame(id, sb3);
  const gdir = join(OUT, id);
  mkdirSync(gdir, { recursive: true });
  for (const ch of enc.chunks) writeFileSync(join(gdir, ch.name), ch.data);

  const art = {};
  for (const kind of ['cover', 'hero', 'logo']) {
    const found = findImage(dir, kind);
    if (found) { copyFileSync(join(dir, found), join(gdir, kind + extname(found))); art[kind] = `${id}/${kind}${extname(found)}`; }
    else if (kind !== 'logo') { writeFileSync(join(gdir, `${kind}.svg`), generatedArt(kind, meta)); art[kind] = `${id}/${kind}.svg`; }
  }
  const shots = existsSync(join(dir, 'screenshots')) ? readdirSync(join(dir, 'screenshots')).filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f)).sort() : [];
  if (shots.length) {
    cpSync(join(dir, 'screenshots'), join(gdir, 'screenshots'), { recursive: true });
    art.screenshots = shots.map((f) => `${id}/screenshots/${f}`);
  }

  const p = meta.player || {};
  games.push({
    id,
    title: meta.title,
    developer: meta.developer || 'Unknown developer',
    publisher: meta.publisher || meta.developer || 'Nexus',
    tagline: meta.tagline || '',
    description: meta.description || '',
    genres: meta.genres || [],
    released: meta.released || null,
    color: meta.color || '#4f8cff',
    featured: !!meta.featured,
    controls: meta.controls || [],
    gamepad: meta.gamepad || null,
    art,
    player: {
      framerate: p.framerate ?? 30,
      width: p.width ?? 480,
      height: p.height ?? 360,
      interpolation: p.interpolation ?? false,
      highQualityPen: p.highQualityPen ?? false,
      turbo: p.turbo ?? false,
      maxClones: p.maxClones ?? 300,
      fencing: p.fencing ?? true,
      miscLimits: p.miscLimits ?? true,
      cloudSaves: p.cloudSaves ?? true,
    },
    pkg: {
      format: nxp.FORMAT,
      version: nxp.sha256(sb3).slice(0, 12),
      size: enc.chunks.reduce((a, c) => a + c.size, 0),
      key: enc.wrapped,
      chunks: enc.chunks.map((c) => ({ f: c.name, s: c.size })),
    },
  });
  console.log(`packed ${id.padEnd(20)} ${(sb3.length / 1048576).toFixed(1)} MB -> ${enc.chunks.length} encrypted chunk(s)`);
}

const catalog = { format: nxp.FORMAT, generated: new Date().toISOString(), games };
writeFileSync(join(OUT, 'catalog.json'), JSON.stringify(catalog, null, 1));
// Lets installed launchers read the catalog from your site, and keeps chunks cached.
writeFileSync(join(OUT, '_headers'), `/*\n  Access-Control-Allow-Origin: *\n/catalog.json\n  Cache-Control: no-cache\n/*.bin\n  Cache-Control: public, max-age=31536000, immutable\n`);
console.log(`catalog: ${games.length} game(s) -> content/`);
