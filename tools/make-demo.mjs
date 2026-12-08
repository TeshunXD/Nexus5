// Builds a small sample Scratch 3 project (games/sample-orbit/game.sb3) so the
// launcher has something to play before you add your own games.
//   npm run demo
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';

const md5 = (s) => createHash('md5').update(s).digest('hex');
let n = 0;
const id = () => `b${++n}`;

// ---------- art ----------
const stars = Array.from({ length: 90 }, (_, i) => {
  const x = (i * 137.5) % 480, y = (i * 71.3 + (i % 7) * 23) % 360, r = (i % 5) / 4 + 0.4;
  return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="#fff" opacity="${0.25 + (i % 4) / 6}"/>`;
}).join('');
const backdrop = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"><defs><radialGradient id="g" cx=".5" cy=".55" r=".8"><stop offset="0" stop-color="#1a2b6b"/><stop offset=".6" stop-color="#0a1030"/><stop offset="1" stop-color="#04060f"/></radialGradient></defs><rect width="480" height="360" fill="url(#g)"/>${stars}<circle cx="240" cy="190" r="120" fill="none" stroke="#4f8cff" stroke-opacity=".18" stroke-width="2"/></svg>`;
const ship = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><polygon points="24,3 43,14 43,34 24,45 5,34 5,14" fill="#0d1838" stroke="#fff" stroke-width="3.5"/><path d="M17 32V16l14 16V16" fill="none" stroke="#4f8cff" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const orb = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30"><defs><radialGradient id="o" cx=".35" cy=".35" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#ffd36b"/><stop offset="1" stop-color="#ff7a1a"/></radialGradient></defs><circle cx="15" cy="15" r="12" fill="url(#o)"/><circle cx="15" cy="15" r="14" fill="none" stroke="#ffb347" stroke-opacity=".5" stroke-width="2"/></svg>`;

const files = {};
const costume = (name, svg, cx, cy) => {
  const assetId = md5(svg);
  files[`${assetId}.svg`] = strToU8(svg);
  return { name, bitmapResolution: 1, dataFormat: 'svg', assetId, md5ext: `${assetId}.svg`, rotationCenterX: cx, rotationCenterY: cy };
};

// ---------- block helpers ----------
// Each helper returns { first, last, blocks } so scripts can be chained.
function script(blocksOut, x, y, ...stack) {
  let prev = null, first = null;
  for (const b of stack) {
    const bid = b._id;
    blocksOut[bid].parent = prev;
    if (prev) blocksOut[prev].next = bid; else { first = bid; blocksOut[bid].topLevel = true; blocksOut[bid].x = x; blocksOut[bid].y = y; }
    prev = bid;
  }
  return first;
}
function mk(B, opcode, { inputs = {}, fields = {}, shadow = false } = {}) {
  const bid = id();
  B[bid] = { opcode, next: null, parent: null, inputs, fields, shadow, topLevel: false };
  return { _id: bid };
}
const num = (v) => [1, [4, String(v)]];
const txt = (v) => [1, [10, String(v)]];
function sub(B, parentRef, ...stack) {
  const first = script(B, 0, 0, ...stack);
  B[first].topLevel = false; delete B[first].x; delete B[first].y;
  B[first].parent = parentRef._id;
  return [2, first];
}
function setParent(B, childId, parentId) { B[childId].parent = parentId; }
function keyPressed(B, key) {
  const menu = mk(B, 'sensing_keyoptions', { fields: { KEY_OPTION: [key, null] }, shadow: true });
  const b = mk(B, 'sensing_keypressed', { inputs: { KEY_OPTION: [1, menu._id] } });
  setParent(B, menu._id, b._id);
  return b;
}
function ifThen(B, cond, ...body) {
  const b = mk(B, 'control_if');
  setParent(B, cond._id, b._id);
  B[b._id].inputs.CONDITION = [2, cond._id];
  B[b._id].inputs.SUBSTACK = sub(B, b, ...body);
  return b;
}
function forever(B, ...body) {
  const b = mk(B, 'control_forever');
  B[b._id].inputs.SUBSTACK = sub(B, b, ...body);
  return b;
}
function gotoRandom(B) {
  const menu = mk(B, 'motion_goto_menu', { fields: { TO: ['_random_', null] }, shadow: true });
  const b = mk(B, 'motion_goto', { inputs: { TO: [1, menu._id] } });
  setParent(B, menu._id, b._id);
  return b;
}
function touching(B, what) {
  const menu = mk(B, 'sensing_touchingobjectmenu', { fields: { TOUCHINGOBJECTMENU: [what, null] }, shadow: true });
  const b = mk(B, 'sensing_touchingobject', { inputs: { TOUCHINGOBJECTMENU: [1, menu._id] } });
  setParent(B, menu._id, b._id);
  return b;
}

const SCORE_ID = 'nexusScoreVar';

// ---------- stage ----------
const stageBlocks = {};
script(stageBlocks, 0, 0,
  mk(stageBlocks, 'event_whenflagclicked'),
  mk(stageBlocks, 'data_setvariableto', { inputs: { VALUE: txt(0) }, fields: { VARIABLE: ['Score', SCORE_ID] } }),
);

// ---------- ship ----------
const S = {};
const SPEED = 6;
script(S, 0, 0,
  mk(S, 'event_whenflagclicked'),
  mk(S, 'motion_gotoxy', { inputs: { X: num(0), Y: num(0) } }),
  mk(S, 'looks_sayforsecs', { inputs: { MESSAGE: txt('Arrow keys or a controller to fly. Grab the orbs!'), SECS: num(2.5) } }),
  forever(S,
    ifThen(S, keyPressed(S, 'right arrow'), mk(S, 'motion_changexby', { inputs: { DX: num(SPEED) } })),
    ifThen(S, keyPressed(S, 'left arrow'), mk(S, 'motion_changexby', { inputs: { DX: num(-SPEED) } })),
    ifThen(S, keyPressed(S, 'up arrow'), mk(S, 'motion_changeyby', { inputs: { DY: num(SPEED) } })),
    ifThen(S, keyPressed(S, 'down arrow'), mk(S, 'motion_changeyby', { inputs: { DY: num(-SPEED) } })),
    mk(S, 'looks_changeeffectby', { inputs: { CHANGE: num(2) }, fields: { EFFECT: ['COLOR', null] } }),
  ),
);

// ---------- orb ----------
const O = {};
script(O, 0, 0,
  mk(O, 'event_whenflagclicked'),
  gotoRandom(O),
  forever(O,
    mk(O, 'motion_turnright', { inputs: { DEGREES: num(4) } }),
    ifThen(O, touching(O, 'Ship'),
      mk(O, 'data_changevariableby', { inputs: { VALUE: num(1) }, fields: { VARIABLE: ['Score', SCORE_ID] } }),
      gotoRandom(O),
    ),
  ),
);

const target = (o) => ({
  isStage: false, variables: {}, lists: {}, broadcasts: {}, comments: {}, currentCostume: 0, sounds: [],
  volume: 100, layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around', ...o,
});

const project = {
  targets: [
    {
      isStage: true, name: 'Stage', variables: { [SCORE_ID]: ['Score', 0] }, lists: {}, broadcasts: {}, blocks: stageBlocks, comments: {},
      currentCostume: 0, costumes: [costume('Space', backdrop, 240, 180)], sounds: [], volume: 100, layerOrder: 0,
      tempo: 60, videoTransparency: 50, videoState: 'on', textToSpeechLanguage: null,
    },
    target({ name: 'Ship', blocks: S, costumes: [costume('ship', ship, 24, 24)], layerOrder: 2, direction: 90, rotationStyle: "don't rotate" }),
    target({ name: 'Orb', blocks: O, costumes: [costume('orb', orb, 15, 15)], layerOrder: 1, x: 120, y: 80 }),
  ],
  monitors: [{
    id: SCORE_ID, mode: 'large', opcode: 'data_variable', params: { VARIABLE: 'Score' }, spriteName: null, value: 0,
    width: 0, height: 0, x: 8, y: 8, visible: true, sliderMin: 0, sliderMax: 100, isDiscrete: true,
  }],
  extensions: [],
  meta: { semver: '3.0.0', vm: '0.2.0', agent: 'Nexus Launcher sample generator' },
};

files['project.json'] = strToU8(JSON.stringify(project));
const out = new URL('../games/sample-orbit/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('game.sb3', out), zipSync(files));
console.log('Wrote games/sample-orbit/game.sb3');
