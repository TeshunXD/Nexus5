// The only bridge between the pages and the app. Pages get no Node.js access.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => {
  const h = (_e, data) => fn(data);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

contextBridge.exposeInMainWorld('nexus', {
  window: {
    minimize: () => ipcRenderer.send('win:minimize'),
    maximize: () => ipcRenderer.send('win:maximize'),
    close: () => ipcRenderer.send('win:close'),
    fullscreen: (on) => ipcRenderer.send('win:fullscreen', on),
    isFullscreen: () => ipcRenderer.invoke('win:isFullscreen'),
    onState: on('win:state'),
  },
  app: {
    info: () => ipcRenderer.invoke('app:info'),
    onUpdate: on('update'),
    installUpdate: () => ipcRenderer.invoke('update:install'),
    onNav: on('nav'),
    onSplash: on('splash:status'),
  },
  catalog: {
    get: (force) => ipcRenderer.invoke('catalog:get', force),
  },
  storage: {
    info: () => ipcRenderer.invoke('storage:info'),
    clear: (id) => ipcRenderer.invoke('storage:clear', id),
  },
  store: {
    get: () => ipcRenderer.invoke('store:get'),
    setSetting: (k, v) => ipcRenderer.invoke('store:setSetting', k, v),
    setProfile: (p) => ipcRenderer.invoke('store:setProfile', p),
    toggleFavorite: (id) => ipcRenderer.invoke('store:toggleFavorite', id),
    onChange: on('store:changed'),
  },
  games: {
    launch: (id) => ipcRenderer.invoke('games:launch', id),
    stop: (id) => ipcRenderer.invoke('games:stop', id),
    running: () => ipcRenderer.invoke('games:running'),
    onRunning: on('games:running'),
    onActivity: on('activity'),
  },
  player: {
    info: (id) => ipcRenderer.invoke('player:info', id),
    load: (id) => ipcRenderer.invoke('player:load', id),
    onProgress: on('player:progress'),
    started: (id) => ipcRenderer.send('player:started', id),
    failed: () => ipcRenderer.send('player:failed'),
  },
});
