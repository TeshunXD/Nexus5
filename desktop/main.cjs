// Nexus Launcher: main process.
const { app, BrowserWindow, ipcMain, protocol, net, Tray, Menu, nativeImage, shell, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

app.setName('Nexus Launcher');
if (process.platform === 'win32') app.setAppUserModelId('com.nexus.launcher');
// Games need WebGL: don't let Chromium's GPU blocklist disable it on older machines.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
if (process.env.NEXUS_SOFTWARE_GL) { app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

protocol.registerSchemesAsPrivileged([{
  scheme: 'nexus',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

const content = require('./content.cjs');
const store = require('./store.cjs');

const APP_DIR = path.join(__dirname, '..', 'app');
const ICON = path.join(APP_DIR, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const HEADLESS_TEST = !!process.env.NEXUS_TEST; // used by automated screenshot tests

let launcher = null, splash = null, tray = null, quitting = false;
const running = new Map(); // gameId -> { win, started }

// ---------- nexus:// protocol ----------
function serveFrom(root, rel) {
  const file = path.normalize(path.join(root, decodeURIComponent(rel)));
  if (!file.startsWith(root + path.sep)) return new Response('Forbidden', { status: 403 });
  if (!fs.existsSync(file)) return new Response('Not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}
function registerProtocol() {
  protocol.handle('nexus', (req) => {
    const { host, pathname } = new URL(req.url);
    if (host === 'app') return serveFrom(APP_DIR, pathname === '/' ? 'index.html' : pathname);
    if (host === 'content') return serveFrom(content.localDir, pathname);
    return new Response('Not found', { status: 404 });
  });
}

// ---------- windows ----------
const webPrefs = {
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  spellcheck: false,
};

function createSplash() {
  splash = new BrowserWindow({
    width: 440, height: 280, frame: false, resizable: false, transparent: false, backgroundColor: '#07090f',
    show: false, center: true, skipTaskbar: false, icon: ICON, title: 'Nexus Launcher', webPreferences: webPrefs,
  });
  splash.loadURL('nexus://app/splash.html');
  splash.once('ready-to-show', () => splash.show());
}

function createLauncher() {
  const s = store.get();
  const area = screen.getPrimaryDisplay().workAreaSize;
  const bounds = s.window || { width: Math.min(1440, area.width - 80), height: Math.min(900, area.height - 60) };
  launcher = new BrowserWindow({
    ...bounds, minWidth: 1000, minHeight: 640, frame: false, show: false, backgroundColor: '#0b0d12',
    title: 'Nexus Launcher', icon: ICON, webPreferences: webPrefs,
  });
  if (s.windowMaximized) launcher.maximize();
  launcher.loadURL('nexus://app/index.html');
  const sendState = () => launcher.webContents.send('win:state', { maximized: launcher.isMaximized() });
  launcher.on('maximize', sendState);
  launcher.on('unmaximize', sendState);
  const saveBounds = () => {
    if (!launcher || launcher.isDestroyed()) return;
    store.update((d) => { d.windowMaximized = launcher.isMaximized(); if (!launcher.isMaximized()) d.window = launcher.getBounds(); });
  };
  launcher.on('resize', saveBounds);
  launcher.on('move', saveBounds);
  launcher.on('close', (e) => {
    if (!quitting && store.get().settings.closeToTray && !HEADLESS_TEST) { e.preventDefault(); launcher.hide(); }
  });
  launcher.on('closed', () => { launcher = null; });
  launcher.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function showLauncher() {
  if (!launcher) createLauncher();
  if (launcher.isMinimized()) launcher.restore();
  launcher.show();
  launcher.focus();
}

function broadcast(channel, data) {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, data);
}
const runningList = () => [...running.entries()].map(([id, r]) => ({ id, started: r.started, loading: r.loading }));

async function launchGame(id) {
  const existing = running.get(id);
  if (existing) { existing.win.show(); existing.win.focus(); return; }
  const c = await content.loadCatalog();
  const game = c.games.find((g) => g.id === id);
  if (!game) throw new Error('Game not found');
  const area = screen.getPrimaryDisplay().workAreaSize;
  const ratio = game.player.width / game.player.height;
  const h = Math.min(area.height - 120, 760);
  const win = new BrowserWindow({
    width: Math.round(h * ratio), height: h + 32, minWidth: 480, minHeight: 360, frame: false, backgroundColor: '#000',
    title: game.title, icon: ICON, show: false, webPreferences: { ...webPrefs, backgroundThrottling: false },
  });
  win.setAspectRatio(ratio, { width: 0, height: 32 });
  running.set(id, { win, started: Date.now(), loading: true });
  win.loadURL(`nexus://app/player.html?game=${encodeURIComponent(id)}`);
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    const r = running.get(id);
    running.delete(id);
    if (r && !r.loading) {
      const secs = Math.round((Date.now() - r.started) / 1000);
      store.update((d) => {
        const st = (d.stats[id] ||= { playtime: 0, launches: 0, lastPlayed: null });
        st.playtime += secs;
        st.lastPlayed = Date.now();
      });
    }
    broadcast('games:running', runningList());
    broadcast('store:changed', store.get());
  });
  store.update((d) => {
    const st = (d.stats[id] ||= { playtime: 0, launches: 0, lastPlayed: null });
    st.launches++;
    st.lastPlayed = Date.now();
  });
  broadcast('games:running', runningList());
  broadcast('store:changed', store.get());
  if (store.get().settings.minimizeOnLaunch && launcher && !HEADLESS_TEST) launcher.minimize();
}

// ---------- tray ----------
function createTray() {
  const img = nativeImage.createFromPath(path.join(APP_DIR, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('Nexus Launcher');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Store', click: () => { showLauncher(); launcher.webContents.send('nav', 'store'); } },
    { label: 'Library', click: () => { showLauncher(); launcher.webContents.send('nav', 'library'); } },
    { type: 'separator' },
    ...store.get().recent.slice(0, 5).map((id) => ({ label: `Play ${titleOf(id)}`, click: () => launchGame(id).catch(() => {}) })),
    { type: 'separator' },
    { label: 'Settings', click: () => { showLauncher(); launcher.webContents.send('nav', 'settings'); } },
    { label: 'Exit Nexus', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showLauncher);
  store.onChange(() => tray && tray.setContextMenu(menu()));
}
let titles = {};
const titleOf = (id) => titles[id] || id;

// ---------- updates ----------
async function checkForUpdates(report) {
  if (!app.isPackaged) { report({ state: 'dev' }); return; }
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.on('update-available', (i) => broadcast('update', { state: 'downloading', version: i.version }));
    autoUpdater.on('update-downloaded', (i) => broadcast('update', { state: 'ready', version: i.version }));
    autoUpdater.on('error', () => {});
    ipcMain.handle('update:install', () => { quitting = true; autoUpdater.quitAndInstall(); });
    const r = await Promise.race([autoUpdater.checkForUpdates(), new Promise((res) => setTimeout(res, 4000))]);
    report({ state: r && r.isUpdateAvailable ? 'downloading' : 'current' });
  } catch {
    report({ state: 'current' });
  }
}

// ---------- IPC ----------
function ipc() {
  const win = (e) => BrowserWindow.fromWebContents(e.sender);
  ipcMain.on('win:minimize', (e) => win(e)?.minimize());
  ipcMain.on('win:maximize', (e) => { const w = win(e); if (w) w.isMaximized() ? w.unmaximize() : w.maximize(); });
  ipcMain.on('win:close', (e) => win(e)?.close());
  ipcMain.on('win:fullscreen', (e, on) => { const w = win(e); if (w) w.setFullScreen(on ?? !w.isFullScreen()); });
  ipcMain.handle('win:isFullscreen', (e) => !!win(e)?.isFullScreen());

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome,
    platform: process.platform, contentUrl: content.remoteBase || null, packaged: app.isPackaged,
  }));
  ipcMain.handle('catalog:get', async (_e, force) => {
    const c = await content.publicCatalog(force);
    titles = Object.fromEntries(c.games.map((g) => [g.id, g.title]));
    return c;
  });
  ipcMain.handle('storage:info', () => content.storageInfo());
  ipcMain.handle('storage:clear', (_e, id) => content.clearCache(id));

  ipcMain.handle('store:get', () => store.get());
  ipcMain.handle('store:setSetting', (_e, key, value) => {
    store.update((d) => { d.settings[key] = value; });
    if (key === 'launchOnStartup' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!value, args: ['--hidden'] });
    return store.get();
  });
  ipcMain.handle('store:setProfile', (_e, profile) => { store.update((d) => { Object.assign(d.profile, profile); }); return store.get(); });
  ipcMain.handle('store:toggleFavorite', (_e, id) => {
    store.update((d) => { d.favorites = d.favorites.includes(id) ? d.favorites.filter((x) => x !== id) : [...d.favorites, id]; });
    return store.get();
  });

  ipcMain.handle('games:launch', async (_e, id) => {
    await launchGame(id);
    store.update((d) => { d.recent = [id, ...d.recent.filter((x) => x !== id)].slice(0, 10); });
  });
  ipcMain.handle('games:running', () => runningList());
  ipcMain.handle('games:stop', (_e, id) => running.get(id)?.win.close());

  ipcMain.handle('player:info', async (_e, id) => {
    const c = await content.publicCatalog();
    return { game: c.games.find((g) => g.id === id), settings: store.get().settings, profile: store.get().profile };
  });
  // Player window: stream + decrypt in the main process, hand bytes to the page.
  ipcMain.handle('player:load', async (e, id) => {
    const c = await content.publicCatalog();
    const game = c.games.find((g) => g.id === id);
    const data = await content.loadGame(id, (p) => {
      if (!e.sender.isDestroyed()) e.sender.send('player:progress', p);
      broadcast('activity', { id, title: game.title, ...p });
    });
    broadcast('activity', null);
    return data;
  });
  ipcMain.on('player:started', (_e, id) => {
    const r = running.get(id);
    if (r) { r.loading = false; r.started = Date.now(); }
    broadcast('games:running', runningList());
  });
  ipcMain.on('player:failed', () => broadcast('activity', null));
}

// ---------- lifecycle ----------
app.on('second-instance', showLauncher);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || HEADLESS_TEST) app.quit(); });

app.whenReady().then(async () => {
  store.load();
  registerProtocol();
  ipc();
  Menu.setApplicationMenu(null);
  const hidden = process.argv.includes('--hidden');
  if (!hidden && !HEADLESS_TEST) createSplash();
  createLauncher();
  if (!HEADLESS_TEST) createTray();

  const minSplash = new Promise((r) => setTimeout(r, HEADLESS_TEST ? 0 : 1600));
  const report = (u) => splash && !splash.isDestroyed() && splash.webContents.send('splash:status', u);
  report({ state: 'checking' });
  await Promise.all([checkForUpdates(report), content.loadCatalog().catch(() => {}), minSplash]);
  report({ state: 'starting' });
  if (!hidden) showLauncher();
  if (splash && !splash.isDestroyed()) splash.close();
  splash = null;
});
