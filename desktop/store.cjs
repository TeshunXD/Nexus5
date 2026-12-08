// Small JSON store for profile, settings and play stats (userData/nexus-profile.json).
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const DEFAULTS = () => ({
  profile: { name: (os.userInfo().username || 'Player').replace(/^\w/, (c) => c.toUpperCase()), avatar: 0 },
  settings: {
    closeToTray: true,
    launchOnStartup: false,
    minimizeOnLaunch: false,
    framerate: 'game', // 'game' | 30 | 60
    interpolation: 'game', // 'game' | true | false
    highQualityPen: 'game',
    showFps: false,
    volume: 100,
    gamepad: true,
    startFullscreen: false,
  },
  stats: {},
  favorites: [],
  recent: [],
  window: null,
  windowMaximized: false,
});

let data = DEFAULTS();
let file = null;
let timer = null;
const listeners = new Set();

function load() {
  file = path.join(app.getPath('userData'), 'nexus-profile.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    const d = DEFAULTS();
    data = { ...d, ...saved, profile: { ...d.profile, ...saved.profile }, settings: { ...d.settings, ...saved.settings } };
  } catch { /* first run */ }
}
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 1)); } catch { /* ignore */ }
  }, 150);
}
const get = () => data;
function update(fn) { fn(data); save(); for (const l of listeners) l(data); }
const onChange = (fn) => listeners.add(fn);

module.exports = { load, get, update, onChange };
