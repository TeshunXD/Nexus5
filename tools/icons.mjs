// Renders app/assets/logo.svg into icon.png and a multi-size icon.ico.
// Needs Playwright (dev only). Run once after changing the logo:  node tools/icons.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const svg = readFileSync(new URL('../app/assets/logo.svg', import.meta.url), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage();
const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
const pngs = {};
for (const s of sizes) {
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${s}px;height:${s}px}</style>${svg}`);
  pngs[s] = await page.screenshot({ omitBackground: true });
}
await browser.close();

// ICO with embedded PNGs (supported since Windows Vista).
const ico = [16, 24, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6 + 16 * ico.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(ico.length, 4);
let offset = header.length;
ico.forEach((s, i) => {
  const e = 6 + i * 16, data = pngs[s];
  header.writeUInt8(s >= 256 ? 0 : s, e); header.writeUInt8(s >= 256 ? 0 : s, e + 1);
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(data.length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += data.length;
});
const icoBuf = Buffer.concat([header, ...ico.map((s) => pngs[s])]);
mkdirSync(new URL('../build/', import.meta.url), { recursive: true });
writeFileSync(new URL('../app/assets/icon.png', import.meta.url), pngs[512]);
writeFileSync(new URL('../app/assets/icon.ico', import.meta.url), icoBuf);
writeFileSync(new URL('../build/icon.ico', import.meta.url), icoBuf);
writeFileSync(new URL('../build/icon.png', import.meta.url), pngs[512]);
console.log('icons written');
