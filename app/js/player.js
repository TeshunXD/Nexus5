// Nexus Player: runs one Scratch game from memory using TurboWarp's Scaffolding.
import { $, $$, esc, icon, WINCTL, bindWinCtl, fmtBytes } from './ui.js';
import { Gamepads } from './gamepad.js';

const id = new URLSearchParams(location.search).get('game');
const TIPS = [
  'Press <kbd>Shift</kbd>+<kbd>Tab</kbd> any time to open the Nexus overlay.',
  'Press <kbd>F11</kbd> to switch to fullscreen.',
  'Controllers work too: the D-pad and left stick act as arrow keys.',
  'Games you have played start faster next time and work offline.',
];

$('#winctl').innerHTML = WINCTL;
bindWinCtl($('#winctl'));
$('#fs-btn').innerHTML = icon('expand');
$('#ltip').innerHTML = TIPS[Math.floor(Math.random() * TIPS.length)];
document.querySelector('.lprog').classList.add('indet');

let scaffolding = null, game = null, settings = null, paused = false, sessionStart = 0, pads = null;

// ---------- fullscreen ----------
async function setFullscreen(on) {
  nexus.window.fullscreen(on);
  setTimeout(syncFullscreen, 120);
}
async function syncFullscreen() {
  const fs = await nexus.window.isFullscreen();
  document.body.classList.toggle('fullscreen', fs);
  $('#loading').style.inset = fs ? '0' : '';
  scaffolding?.relayout();
}
addEventListener('resize', () => { syncFullscreen(); });
$('#fs-btn').addEventListener('click', () => setFullscreen());

// ---------- overlay ----------
const OV = { resume: ['play', 'Resume'], restart: ['restart', 'Restart game'], fullscreen: ['expand', 'Fullscreen'], exit: ['exit', 'Exit game'] };
$$('[data-ov]').forEach((b) => { const [ic, l] = OV[b.dataset.ov]; b.innerHTML = `${icon(ic)}${l}`; });
$$('[data-ov]').forEach((b) => b.addEventListener('click', () => overlayAction(b.dataset.ov)));
function overlayAction(a) {
  if (a === 'resume') toggleOverlay(false);
  if (a === 'restart') { toggleOverlay(false); scaffolding.stopAll(); scaffolding.greenFlag(); }
  if (a === 'fullscreen') { setFullscreen(); toggleOverlay(false); }
  if (a === 'exit') nexus.window.close();
}
let clockTimer = null;
function toggleOverlay(force) {
  if (!scaffolding) return;
  const show = force ?? $('#overlay').hidden;
  $('#overlay').hidden = !show;
  paused = show;
  const loop = scaffolding.vm.runtime.frameLoop;
  const ctx = scaffolding.audioEngine?.audioContext;
  if (show) {
    loop?.stop?.();
    ctx?.suspend();
    const mins = Math.max(1, Math.round((Date.now() - sessionStart) / 60000));
    $('#ov-time').textContent = `Playing for ${mins} minute${mins === 1 ? '' : 's'}`;
    const tick = () => { $('#ov-clock').textContent = new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
    tick(); clockTimer = setInterval(tick, 10000);
    $('[data-ov="resume"]').focus();
  } else {
    loop?.start?.();
    ctx?.resume();
    clearInterval(clockTimer);
    document.activeElement?.blur();
  }
}
// Capture before Scaffolding's own key listeners, so the overlay keys never reach the game.
addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); toggleOverlay(); return; }
  if (e.key === 'F11') { e.preventDefault(); setFullscreen(); return; }
  if (paused) {
    if (e.key === 'Escape') toggleOverlay(false);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) moveOverlayFocus(e.key);
    if (e.key !== 'Enter' && e.key !== ' ') { e.stopImmediatePropagation(); }
    return;
  }
}, true);
addEventListener('keyup', (e) => { if (paused) e.stopImmediatePropagation(); }, true);
function moveOverlayFocus(key) {
  const btns = $$('[data-ov]');
  const i = Math.max(0, btns.indexOf(document.activeElement));
  const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[key];
  btns[Math.min(btns.length - 1, Math.max(0, i + d))].focus();
}

// ---------- loading ----------
nexus.player.onProgress((p) => {
  document.querySelector('.lprog').classList.remove('indet');
  $('#lbar').style.width = `${(p.loaded / p.total * 100).toFixed(1)}%`;
  $('#lstate').textContent = p.network ? 'Streaming game data' : 'Loading game data';
  $('#lnum').textContent = `${fmtBytes(p.loaded)} of ${fmtBytes(p.total)}${p.network ? ` · ${fmtBytes(p.speed)}/s` : ''}`;
});

function fail(err) {
  console.error(err);
  nexus.player.failed();
  $('#loading').classList.add('done');
  $('#error').hidden = false;
  $('#err-msg').textContent = String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  $('#err-close').onclick = () => nexus.window.close();
}

const pick = (setting, def) => (setting === 'game' || setting === undefined ? def : setting);

async function start() {
  const res = await nexus.player.info(id);
  if (!res.game) throw new Error('This game is no longer available.');
  game = res.game; settings = res.settings;
  document.title = game.title;
  $('#gtitle').textContent = game.title;
  $('#ltitle').textContent = game.title;
  $('#ldev').textContent = game.developer;
  $('#lcover').src = game.art.cover;
  $('#lbg').style.backgroundImage = `url("${game.art.hero}")`;
  $('#ov-cover').src = game.art.cover;
  $('#ov-title').textContent = game.title;
  $('#ov-controls').innerHTML = (game.controls || []).map(([k, a]) => `<div><b>${esc(k)}</b><span>${esc(a)}</span></div>`).join('');
  if (settings.startFullscreen) setFullscreen(true);

  const data = await nexus.player.load(id);
  $('#lstate').textContent = 'Starting game…';
  document.querySelector('.lprog').classList.add('indet');

  const p = game.player;
  scaffolding = new Scaffolding.Scaffolding();
  scaffolding.width = p.width;
  scaffolding.height = p.height;
  scaffolding.resizeMode = 'preserve-ratio';
  scaffolding.editableLists = false;
  scaffolding.shouldConnectPeripherals = false;
  scaffolding.usePackagedRuntime = true;
  scaffolding.setup();
  scaffolding.appendTo($('#stage'));
  scaffolding.setUsername(res.profile.name);
  scaffolding.setAccentColor('#3b7bff');
  if (p.cloudSaves) scaffolding.addCloudProvider(new Scaffolding.CloudVariables.LocalStorageProvider(`nexus:cloud:${id}`));

  const vm = scaffolding.vm;
  vm.setTurboMode(!!p.turbo);
  vm.setFramerate(pick(settings.framerate, p.framerate));
  vm.setInterpolation(pick(settings.interpolation, p.interpolation));
  scaffolding.renderer.setUseHighQualityRender(pick(settings.highQualityPen, p.highQualityPen));
  vm.setRuntimeOptions({ maxClones: p.maxClones, fencing: p.fencing, miscLimits: p.miscLimits });
  if (scaffolding.audioEngine) scaffolding.audioEngine.inputNode.gain.value = settings.volume / 100;

  await scaffolding.loadProject(data);

  if (settings.showFps) {
    const el = $('#fps');
    el.hidden = false;
    let frames = 0;
    const step = vm.runtime._step.bind(vm.runtime);
    vm.runtime._step = () => { frames++; step(); };
    setInterval(() => { el.textContent = `${frames} FPS`; frames = 0; }, 1000);
  }
  if (settings.gamepad) {
    pads = new Gamepads({
      mapping: game.gamepad,
      key: (key, down) => { if (!paused) vm.postIOData('keyboard', { key, isDown: down }); },
      onStart: () => toggleOverlay(),
      onConnect: (name) => padToast(`${name.split('(')[0].trim() || 'Controller'} connected`),
      overlay: () => paused,
      overlayNav: (dir) => (dir === 'press' ? document.activeElement?.click() : moveOverlayFocus(dir)),
    });
  }
  $('#lbar').style.width = '100%';
  $('#loading').classList.add('done');
  scaffolding.start();
  scaffolding.greenFlag();
  sessionStart = Date.now();
  nexus.player.started(id);
  scaffolding.relayout();
}

function padToast(text) {
  const t = document.createElement('div');
  t.className = 'pad-toast';
  t.innerHTML = `${icon('pad')}${esc(text)}`;
  document.body.append(t);
  setTimeout(() => { t.style.opacity = 0; setTimeout(() => t.remove(), 400); }, 2500);
}

window.addEventListener('beforeunload', () => pads?.stop());
start().catch(fail);
