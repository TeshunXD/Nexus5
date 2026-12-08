import { $, $$, esc, icon, WINCTL, bindWinCtl, fmtBytes, fmtPlaytime, fmtAgo, fmtDate, toast, menu } from './ui.js';

const S = {
  catalog: { games: [], source: 'empty' },
  store: null,
  running: [],
  storage: { total: 0, games: {} },
  activity: null,
  route: { view: 'store' },
  history: [],
  future: [],
  filter: { lib: 'all', libQuery: '', genre: 'All', query: '' },
  settingsTab: 'account',
};
const main = $('#main');
const game = (id) => S.catalog.games.find((g) => g.id === id);
const isRunning = (id) => S.running.some((r) => r.id === id);
const runState = (id) => { const r = S.running.find((x) => x.id === id); return r ? (r.loading ? 'Launching…' : 'Playing now') : null; };
const stats = (id) => S.store.stats[id] || { playtime: 0, launches: 0, lastPlayed: null };
const initials = (n) => (n || '?').trim().slice(0, 1).toUpperCase();
const AVATARS = ['linear-gradient(135deg,#4f8cff,#7c4dff)', 'linear-gradient(135deg,#ff5f6d,#ffc371)', 'linear-gradient(135deg,#11998e,#38ef7d)', 'linear-gradient(135deg,#f953c6,#b91d73)', 'linear-gradient(135deg,#00c6ff,#0072ff)', 'linear-gradient(135deg,#232526,#5b6478)'];

// ---------- chrome ----------
$('#winctl').innerHTML = WINCTL;
bindWinCtl($('#winctl'));
nexus.window.onState(({ maximized }) => {
  $('[data-win="max"]').innerHTML = maximized
    ? '<svg viewBox="0 0 10 10"><rect x=".5" y="2.5" width="7" height="7"/><path d="M2.5 2.5v-2h7v7h-2"/></svg>'
    : '<svg viewBox="0 0 10 10"><rect x=".5" y=".5" width="9" height="9"/></svg>';
});
$('.titlebar').addEventListener('dblclick', (e) => { if (!e.target.closest('button,input,label')) nexus.window.maximize(); });
$('#nav-back').innerHTML = icon('back');
$('#nav-fwd').innerHTML = icon('fwd');
$('#tb-settings').innerHTML = icon('gear');
$('#global-search .sicon').outerHTML = icon('search');
$$('.tabs button').forEach((b) => b.addEventListener('click', () => go({ view: b.dataset.tab })));
$('#nav-back').addEventListener('click', back);
$('#nav-fwd').addEventListener('click', forward);
$('#tb-settings').addEventListener('click', () => go({ view: 'settings' }));
$('#tb-profile').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  menu(r.left, r.bottom + 6, [
    { label: 'Edit profile', icon: 'user', run: () => { S.settingsTab = 'account'; go({ view: 'settings' }); } },
    { label: 'Settings', icon: 'gear', run: () => go({ view: 'settings' }) },
    '-',
    { label: 'Refresh library', icon: 'refresh', run: () => refreshCatalog(true) },
  ]);
});
const search = $('#global-search input');
search.addEventListener('input', () => { S.filter.query = search.value; if (S.route.view !== 'store') go({ view: 'store' }); else render(); });
addEventListener('keydown', (e) => {
  if (e.altKey && e.key === 'ArrowLeft') back();
  if (e.altKey && e.key === 'ArrowRight') forward();
  if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); search.focus(); }
  if (e.key === 'F5') refreshCatalog(true);
});
addEventListener('mouseup', (e) => { if (e.button === 3) back(); if (e.button === 4) forward(); });

function go(route, push = true) {
  if (push && JSON.stringify(route) !== JSON.stringify(S.route)) { S.history.push(S.route); S.future = []; }
  S.route = route;
  render();
}
function back() { if (S.history.length) { S.future.push(S.route); S.route = S.history.pop(); render(); } }
function forward() { if (S.future.length) { S.history.push(S.route); S.route = S.future.pop(); render(); } }

function renderChrome() {
  const v = S.route.view;
  $$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === v));
  $('#nav-back').disabled = !S.history.length;
  $('#nav-fwd').disabled = !S.future.length;
  const p = S.store.profile;
  $('#pname').textContent = p.name;
  $('#avatar').textContent = initials(p.name);
  $('#avatar').style.background = AVATARS[p.avatar % AVATARS.length];
  renderFooter();
}

function renderFooter() {
  const a = S.activity;
  const src = S.catalog.source;
  const conn = { online: ['Connected to Nexus', ''], offline: ['Offline mode: using saved games', 'off'], bundled: ['Local library', ''], empty: ['No library', 'off'] }[src] || ['', ''];
  const run = S.running.filter((r) => !r.loading).map((r) => game(r.id)?.title).filter(Boolean);
  $('#footer').innerHTML = `
    ${a ? `<div class="act">${icon('download')}<span>Streaming <b>${esc(a.title)}</b></span><div class="bar"><i style="width:${(a.loaded / a.total * 100).toFixed(1)}%"></i></div><span>${fmtBytes(a.loaded)} / ${fmtBytes(a.total)}${a.network ? ` · ${fmtBytes(a.speed)}/s` : ''}</span></div>` : ''}
    ${run.length ? `<div class="running">${icon('pad')} Playing ${esc(run.join(', '))}</div>` : ''}
    <div class="conn"><i class="${conn[1]}"></i>${conn[0]}</div>`;
}

// ---------- shared bits ----------
function playButton(g, variant = 'big') {
  const r = S.running.find((x) => x.id === g.id);
  const cls = variant === 'big' ? 'btn primary play' : variant === 'icon' ? 'btn primary icon' : 'btn primary';
  const label = (t) => (variant === 'icon' ? '' : t);
  if (r && r.loading) return `<button class="${cls} loading" data-play="${g.id}"><span class="spinner"></span>${label('LAUNCHING')}</button>`;
  if (r) return `<button class="${cls} running" data-stop="${g.id}" title="Stop">${icon('stop', 'fill')}${label('STOP')}</button>`;
  return `<button class="${cls}" data-play="${g.id}" title="Play">${icon('play', 'fill')}${label(variant === 'big' ? 'PLAY' : 'Play now')}</button>`;
}
async function launch(id) {
  try {
    await nexus.games.launch(id);
  } catch (e) {
    toast('Could not start the game', String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'info', 6000);
  }
}
function wireActions(root) {
  root.querySelectorAll('[data-play]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); launch(b.dataset.play); }));
  root.querySelectorAll('[data-stop]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); nexus.games.stop(b.dataset.stop); }));
  root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => go({ view: 'library', id: b.dataset.open })));
}
function statusLabel(g) {
  const st = S.storage.games[g.id];
  if (isRunning(g.id)) return '<span class="run">Playing now</span>';
  if (st?.bundled) return 'Installed';
  if (st?.ready) return 'Ready offline';
  return 'Streams instantly';
}

// ---------- store ----------
let heroTimer = null;
function renderStore() {
  const games = S.catalog.games;
  if (!games.length) {
    main.innerHTML = `<div class="view"><div class="empty"><div>${icon('layers')}<h3>Your library is empty</h3><p>Put a Scratch game in <code>games/&lt;name&gt;/</code> and run <code>npm run build</code>,<br>or set <code>contentUrl</code> in <code>desktop/config.json</code> to stream from your site.</p></div></div></div>`;
    return;
  }
  const featured = games.filter((g) => g.featured).concat(games.filter((g) => !g.featured)).slice(0, 5);
  const genres = ['All', ...new Set(games.flatMap((g) => g.genres))];
  const q = S.filter.query.trim().toLowerCase();
  const list = games.filter((g) => (S.filter.genre === 'All' || g.genres.includes(S.filter.genre))
    && (!q || `${g.title} ${g.developer} ${g.genres.join(' ')}`.toLowerCase().includes(q)));
  const recent = S.store.recent.map(game).filter(Boolean).slice(0, 3);

  main.innerHTML = `<div class="view"><div class="store">
    ${q ? '' : `<section class="hero">
      ${featured.map((g, i) => `<div class="hero-slide ${i ? '' : 'on'}" data-i="${i}">
        <img src="${g.art.hero}" alt="">
        <div class="hero-info">
          <div class="eyebrow">${i === 0 ? 'Featured' : esc(g.genres[0] || 'Now playing')}</div>
          ${g.art.logo ? `<img class="logo" src="${g.art.logo}" alt="${esc(g.title)}">` : `<h1>${esc(g.title)}</h1>`}
          <p>${esc(g.tagline || g.description.slice(0, 140))}</p>
          <div class="row">${playButton(g, 'normal')}<button class="btn ghost" data-open="${g.id}">View in library</button></div>
        </div>
      </div>`).join('')}
      ${featured.length > 1 ? `<div class="hero-thumbs">${featured.map((g, i) => `<button class="${i ? '' : 'on'}" data-hero="${i}"><img src="${g.art.hero}" alt=""></button>`).join('')}</div>` : ''}
    </section>`}
    ${recent.length && !q ? `<section class="section"><div class="section-head"><h2>Jump back in</h2></div><div class="recent-row">
      ${recent.map((g, i) => `<div class="wide" role="button" tabindex="0" data-open="${g.id}" style="animation-delay:${i * 40}ms"><img src="${g.art.hero}" alt=""><div class="info"><div><b>${esc(g.title)}</b><span>${isRunning(g.id) ? 'Playing now' : `Last played ${fmtAgo(stats(g.id).lastPlayed).toLowerCase()}`}</span></div>${playButton(g, 'icon')}</div></div>`).join('')}
    </div></section>` : ''}
    <section class="section">
      <div class="section-head"><h2>${q ? `Results for “${esc(S.filter.query)}”` : 'All games'} <small>${list.length}</small></h2>
        <div class="chips">${genres.map((x) => `<button class="chip ${x === S.filter.genre ? 'on' : ''}" data-genre="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>
      ${list.length ? `<div class="grid">${list.map((g, i) => `<div class="card" role="button" tabindex="0" data-open="${g.id}" style="animation-delay:${Math.min(i, 12) * 30}ms">
        <div class="art">${isRunning(g.id) ? '<span class="badge live">Playing</span>' : ''}<img src="${g.art.cover}" alt="" loading="lazy"><span class="play-fab" data-play="${g.id}"><svg viewBox="0 0 24 24">${'<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.4-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z"/>'}</svg></span></div>
        <div class="meta"><div class="kicker">${esc(g.genres[0] || 'Game')}</div><b>${esc(g.title)}</b><span>${esc(g.developer)}</span></div>
      </div>`).join('')}</div>` : `<div class="empty"><div>${icon('search')}<h3>No games found</h3><p>Try a different search or genre.</p></div></div>`}
    </section>
  </div></div>`;

  wireActions(main);
  $$('[data-genre]', main).forEach((b) => b.addEventListener('click', () => { S.filter.genre = b.dataset.genre; render(); }));
  // hero carousel
  clearInterval(heroTimer);
  const slides = $$('.hero-slide', main), thumbs = $$('[data-hero]', main);
  let cur = 0;
  const show = (i) => {
    cur = (i + slides.length) % slides.length;
    slides.forEach((s, j) => s.classList.toggle('on', j === cur));
    thumbs.forEach((t, j) => { t.classList.remove('on'); if (j === cur) { void t.offsetWidth; t.classList.add('on'); } });
  };
  thumbs.forEach((t) => t.addEventListener('click', () => { show(+t.dataset.hero); restart(); }));
  const restart = () => { clearInterval(heroTimer); if (slides.length > 1) heroTimer = setInterval(() => show(cur + 1), 7000); };
  restart();
}

// ---------- library ----------
function renderLibrary() {
  const games = S.catalog.games;
  if (!games.length) { renderStore(); return; }
  const q = S.filter.libQuery.trim().toLowerCase();
  const f = S.filter.lib;
  const list = games
    .filter((g) => (f === 'all') || (f === 'fav' && S.store.favorites.includes(g.id)) || (f === 'ready' && S.storage.games[g.id]?.ready))
    .filter((g) => !q || g.title.toLowerCase().includes(q))
    .sort((a, b) => a.title.localeCompare(b.title));
  let id = S.route.id;
  if (!id || !game(id)) id = S.store.recent.find(game) || games[0].id;
  const g = game(id);
  const st = stats(id);
  const stor = S.storage.games[id] || {};
  const fav = S.store.favorites.includes(id);

  const prevScroll = $('.lib-list')?.scrollTop || 0;
  main.innerHTML = `<div class="view library">
    <aside class="lib-side">
      <div class="head"><label class="search">${icon('search')}<input id="lib-q" placeholder="Search library" value="${esc(S.filter.libQuery)}" spellcheck="false"></label></div>
      <div class="lib-filters">${[['all', 'All'], ['fav', 'Favorites'], ['ready', 'Offline']].map(([k, l]) => `<button class="${f === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
      <div class="lib-label"><span>Games</span><span>${list.length}</span></div>
      <div class="lib-list">${list.map((x) => `<button class="lib-item ${x.id === id ? 'on' : ''}" data-sel="${x.id}"><img src="${x.art.cover}" alt=""><span class="t"><b>${esc(x.title)}</b><span class="${isRunning(x.id) ? 'run' : ''}">${isRunning(x.id) ? runState(x.id) : stats(x.id).lastPlayed ? `Played ${fmtAgo(stats(x.id).lastPlayed).toLowerCase()}` : statusLabel(x)}</span></span>${S.store.favorites.includes(x.id) ? icon('star', 'star') : ''}</button>`).join('') || '<div class="empty" style="padding:30px 10px">Nothing here yet.</div>'}</div>
    </aside>
    <section class="detail">
      <div class="banner"><img src="${g.art.hero}" alt=""><div class="title">${g.art.logo ? `<img class="logo" src="${g.art.logo}" alt="${esc(g.title)}">` : `<h1>${esc(g.title)}</h1>`}<div class="by">${esc(g.developer)}</div></div></div>
      <div class="actionbar">
        ${playButton(g)}
        <div class="stats">
          <div class="stat"><small>Play time</small><b>${fmtPlaytime(st.playtime)}</b></div>
          <div class="stat"><small>Last played</small><b>${fmtAgo(st.lastPlayed)}</b></div>
          <div class="stat"><small>Size</small><b>${fmtBytes(g.size)}</b></div>
          <div class="stat"><small>Status</small><b>${stor.ready ? `<span class="ok">${icon('check')}</span>${stor.bundled ? 'Installed' : 'Ready offline'}` : `${icon('cloud')}Streams instantly`}</b></div>
        </div>
        <div class="spacer"></div>
        <div class="tools">
          <button class="btn icon fav ${fav ? 'on' : ''}" id="fav" title="${fav ? 'Remove from favorites' : 'Add to favorites'}">${icon('star')}</button>
          <button class="btn icon" id="more" title="More">${icon('more')}</button>
        </div>
      </div>
      <div class="detail-body">
        <div>
          <div class="block about"><h3>About this game</h3><p>${esc(g.description || g.tagline || 'No description yet.')}</p>
            ${g.genres.length ? `<div class="tags">${g.genres.map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}</div>
          ${g.art.screenshots.length ? `<div class="block"><h3>Screenshots</h3><div class="shots">${g.art.screenshots.map((s) => `<img src="${s}" alt="">`).join('')}</div></div>` : ''}
        </div>
        <div>
          <div class="block"><h3>Details</h3><div class="facts">
            <div><span>Developer</span><b>${esc(g.developer)}</b></div>
            <div><span>Publisher</span><b>${esc(g.publisher)}</b></div>
            <div><span>Release date</span><b>${fmtDate(g.released)}</b></div>
            <div><span>Engine</span><b>Scratch 3 · Nexus Player</b></div>
            <div><span>Version</span><b>${esc(g.version)}</b></div>
            <div><span>Sessions</span><b>${st.launches}</b></div>
          </div></div>
          ${g.controls.length ? `<div class="block"><h3>Controls</h3><div class="controls">${g.controls.map(([k, a]) => `<div><kbd>${esc(k)}</kbd><span>${esc(a)}</span></div>`).join('')}</div></div>` : ''}
        </div>
      </div>
    </section>
  </div>`;
  $('.lib-list').scrollTop = prevScroll;

  wireActions(main);
  $$('[data-sel]', main).forEach((b) => b.addEventListener('click', () => go({ view: 'library', id: b.dataset.sel })));
  $$('[data-sel]', main).forEach((b) => b.addEventListener('dblclick', () => launch(b.dataset.sel)));
  $$('[data-f]', main).forEach((b) => b.addEventListener('click', () => { S.filter.lib = b.dataset.f; render(); }));
  const lq = $('#lib-q');
  lq.addEventListener('input', () => { S.filter.libQuery = lq.value; const pos = lq.selectionStart; render(); const n = $('#lib-q'); n.focus(); n.setSelectionRange(pos, pos); });
  $('#fav').addEventListener('click', async () => { S.store = await nexus.store.toggleFavorite(id); render(); });
  $('#more').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const items = [
      { label: isRunning(id) ? 'Stop game' : 'Play', icon: isRunning(id) ? 'stop' : 'play', run: () => (isRunning(id) ? nexus.games.stop(id) : launch(id)) },
      { label: fav ? 'Remove from favorites' : 'Add to favorites', icon: 'star', run: () => $('#fav').click() },
    ];
    if (!stor.bundled && stor.stored) {
      items.push('-', { label: `Remove offline data (${fmtBytes(stor.stored)})`, icon: 'trash', danger: true, run: async () => { await nexus.storage.clear(id); await refreshStorage(); toast('Offline data removed', `${g.title} will stream next time you play.`, 'trash'); } });
    }
    menu(r.right - 240, r.bottom + 6, items);
  });
}

// ---------- settings ----------
function renderSettings() {
  const s = S.store.settings, p = S.store.profile;
  const tabs = [['account', 'Account', 'user'], ['gameplay', 'Gameplay', 'pad'], ['storage', 'Storage', 'drive'], ['app', 'Application', 'monitor'], ['about', 'About', 'info']];
  const t = S.settingsTab;
  const toggle = (key, title, desc) => `<div class="set-row"><div><b>${title}</b><span>${desc}</span></div><button class="toggle ${s[key] ? 'on' : ''}" data-toggle="${key}"></button></div>`;
  const seg = (key, title, desc, opts) => `<div class="set-row"><div><b>${title}</b><span>${desc}</span></div><div class="seg">${opts.map(([v, l]) => `<button class="${String(s[key]) === String(v) ? 'on' : ''}" data-seg="${key}" data-v="${v}">${l}</button>`).join('')}</div></div>`;
  let body = '';
  if (t === 'account') {
    body = `<h3>Account</h3><p>Your local Nexus profile. It is shown in the launcher and passed to games as the Scratch username.</p>
      <div class="set-group">
        <div class="set-row"><div><b>Display name</b><span>Up to 20 characters.</span></div><input class="text-in" id="pname-in" maxlength="20" value="${esc(p.name)}" spellcheck="false"></div>
        <div class="set-row"><div><b>Avatar color</b><span>Pick a style for your profile badge.</span></div><div style="display:flex;gap:8px">${AVATARS.map((a, i) => `<button class="avatar" data-av="${i}" style="background:${a};width:34px;height:34px;${i === p.avatar ? 'box-shadow:0 0 0 2px var(--bg),0 0 0 4px #fff' : ''}">${initials(p.name)}</button>`).join('')}</div></div>
      </div>`;
  } else if (t === 'gameplay') {
    body = `<h3>Gameplay</h3><p>These apply to every game. “Game default” uses what the developer chose.</p>
      <div class="set-group">
        ${seg('framerate', 'Frame rate', 'Scratch runs at 30 FPS by default. 60 FPS makes some games smoother.', [['game', 'Game default'], [30, '30 FPS'], [60, '60 FPS']])}
        ${seg('interpolation', 'Interpolation', 'Smooths movement between frames.', [['game', 'Game default'], [true, 'On'], [false, 'Off']])}
        ${seg('highQualityPen', 'High quality pen', 'Sharper pen drawings on large screens.', [['game', 'Game default'], [true, 'On'], [false, 'Off']])}
        <div class="set-row"><div><b>Volume</b><span>Master volume for games.</span></div><input type="range" min="0" max="100" value="${s.volume}" id="vol"></div>
        ${toggle('gamepad', 'Controller support', 'Use Xbox, PlayStation and other controllers. The D-pad and left stick act as arrow keys.')}
        ${toggle('startFullscreen', 'Start games in fullscreen', 'You can always press F11 to switch.')}
        ${toggle('showFps', 'Show FPS counter', 'Shows the frame rate in the corner while you play.')}
      </div>`;
  } else if (t === 'storage') {
    const used = S.storage.total;
    body = `<h3>Storage</h3><p>Games stream straight into memory and never install as project files. To make games start faster and work offline, Nexus keeps the encrypted game data it downloads.</p>
      <div class="set-group">
        <div class="set-row"><div><b>Offline game data</b><span>${fmtBytes(used)} used</span><div class="storage-bar"><i style="width:${Math.min(100, used / (512 * 1048576) * 100)}%"></i></div></div><button class="btn danger" id="clear-all" ${used ? '' : 'disabled'}>${icon('trash')}Clear all</button></div>
        ${S.catalog.games.map((g) => { const x = S.storage.games[g.id] || {}; return `<div class="set-row"><div><b>${esc(g.title)}</b><span>${x.bundled ? 'Included with the launcher' : x.ready ? `Ready offline · ${fmtBytes(x.stored)}` : x.stored ? `Partly saved · ${fmtBytes(x.stored)}` : 'Not saved: streams when played'}</span></div>${!x.bundled && x.stored ? `<button class="btn" data-clear="${g.id}">Remove</button>` : ''}</div>`; }).join('')}
      </div>`;
  } else if (t === 'app') {
    body = `<h3>Application</h3><p>How Nexus behaves on your computer.</p>
      <div class="set-group">
        ${toggle('launchOnStartup', 'Open Nexus when Windows starts', 'Starts minimized in the system tray.')}
        ${toggle('closeToTray', 'Keep running in the tray when closed', 'Closing the window hides Nexus instead of exiting.')}
        ${toggle('minimizeOnLaunch', 'Minimize the launcher when a game starts', '')}
      </div>`;
  } else {
    body = `<h3>About</h3><p>&nbsp;</p>
      <div class="set-group"><div class="about-card"><img src="assets/logo.svg" alt=""><div><h4>Nexus Launcher</h4><span id="ver">Version …</span></div></div></div>
      <div class="set-group">
        <div class="set-row"><div><b>Game library</b><span id="src"></span></div><button class="btn" id="refresh">${icon('refresh')}Refresh</button></div>
        <div class="set-row"><div><b>Scratch engine</b><span>TurboWarp Scaffolding (MPL-2.0). Scratch is a project of the Scratch Foundation.</span></div></div>
      </div>`;
  }
  main.innerHTML = `<div class="view settings">
    <aside class="set-side"><h2>Settings</h2>${tabs.map(([k, l, ic]) => `<button class="${k === t ? 'on' : ''}" data-tab2="${k}">${icon(ic)}${l}</button>`).join('')}</aside>
    <section class="set-main">${body}</section></div>`;

  $$('[data-tab2]', main).forEach((b) => b.addEventListener('click', () => { S.settingsTab = b.dataset.tab2; render(); }));
  $$('[data-toggle]', main).forEach((b) => b.addEventListener('click', async () => { S.store = await nexus.store.setSetting(b.dataset.toggle, !s[b.dataset.toggle]); render(); }));
  $$('[data-seg]', main).forEach((b) => b.addEventListener('click', async () => {
    const v = b.dataset.v;
    S.store = await nexus.store.setSetting(b.dataset.seg, v === 'game' ? 'game' : v === 'true' ? true : v === 'false' ? false : Number(v));
    render();
  }));
  $('#vol')?.addEventListener('change', async (e) => { S.store = await nexus.store.setSetting('volume', +e.target.value); });
  const pin = $('#pname-in');
  pin?.addEventListener('change', async () => { S.store = await nexus.store.setProfile({ name: pin.value.trim() || 'Player' }); renderChrome(); render(); });
  $$('[data-av]', main).forEach((b) => b.addEventListener('click', async () => { S.store = await nexus.store.setProfile({ avatar: +b.dataset.av }); renderChrome(); render(); }));
  $('#clear-all')?.addEventListener('click', async () => { await nexus.storage.clear(); await refreshStorage(); toast('Offline data cleared', 'Games will stream again the next time you play.', 'trash'); });
  $$('[data-clear]', main).forEach((b) => b.addEventListener('click', async () => { await nexus.storage.clear(b.dataset.clear); await refreshStorage(); }));
  if (t === 'about') {
    nexus.app.info().then((i) => {
      $('#ver').textContent = `Version ${i.version} · Electron ${i.electron}${i.packaged ? '' : ' · development build'}`;
      $('#src').textContent = i.contentUrl ? `Streaming from ${i.contentUrl} (${S.catalog.source})` : 'Using games included with the launcher';
    });
    $('#refresh').addEventListener('click', () => refreshCatalog(true));
  }
}

// ---------- render loop ----------
function render() {
  if (!S.store) return;
  renderChrome();
  if (S.route.view !== 'store') clearInterval(heroTimer);
  if (S.route.view === 'store') renderStore();
  else if (S.route.view === 'library') renderLibrary();
  else renderSettings();
}

async function refreshStorage() { S.storage = await nexus.storage.info(); render(); }
async function refreshCatalog(force) {
  S.catalog = await nexus.catalog.get(force);
  S.storage = await nexus.storage.info();
  render();
  if (force) toast('Library refreshed', `${S.catalog.games.length} game${S.catalog.games.length === 1 ? '' : 's'} available`, 'refresh', 2500);
}

nexus.store.onChange((st) => { S.store = st; if (S.route.view !== 'settings') render(); else renderChrome(); });
nexus.games.onRunning(async (r) => {
  const was = new Set(S.running.filter((x) => !x.loading).map((x) => x.id));
  S.running = r;
  for (const x of r) if (!x.loading && !was.has(x.id)) toast(`Now playing`, game(x.id)?.title || '', 'pad', 3000);
  S.storage = await nexus.storage.info();
  render();
});
nexus.games.onActivity((a) => { S.activity = a; renderFooter(); });
nexus.app.onNav((v) => go({ view: v }));
nexus.app.onUpdate((u) => {
  const pill = $('#update-pill');
  if (u.state === 'ready') {
    pill.innerHTML = `${icon('download')}Restart to update`;
    pill.classList.add('show');
    pill.onclick = () => nexus.app.installUpdate();
    toast('Update ready', `Nexus ${u.version} will install when you restart.`, 'download', 6000);
  }
});

(async () => {
  [S.store, S.catalog, S.running] = await Promise.all([nexus.store.get(), nexus.catalog.get(), nexus.games.running()]);
  S.storage = await nexus.storage.info();
  const start = new URLSearchParams(location.search).get('view');
  if (start) S.route = { view: start };
  render();
  if (S.catalog.source === 'offline') toast('You are offline', 'Showing games saved on this PC.', 'wifiOff', 5000);
})();
