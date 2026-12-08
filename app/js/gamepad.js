// Maps controllers to keyboard keys for Scratch games (standard gamepad layout).
// A game can override the mapping in its meta.json, e.g. "gamepad": { "a": "z", "b": "x" }.
const DEFAULT = {
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  a: ' ', b: 'z', x: 'x', y: 'c', lb: 'q', rb: 'e', lt: 'Shift', rt: 'Enter', back: 'Escape',
};
// standard mapping button indices
const BTN = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, up: 12, down: 13, left: 14, right: 15 };
const KEYNAMES = { space: ' ', enter: 'Enter', shift: 'Shift', escape: 'Escape', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const normKey = (k) => KEYNAMES[String(k).toLowerCase()] ?? (String(k).length === 1 ? String(k).toLowerCase() : k);

export class Gamepads {
  constructor({ mapping, key, onStart, onConnect, overlay, overlayNav }) {
    this.map = { ...DEFAULT };
    for (const [k, v] of Object.entries(mapping || {})) this.map[k] = normKey(v);
    this.key = key; this.onStart = onStart; this.overlay = overlay; this.overlayNav = overlayNav;
    this.down = new Set();
    this.prevStart = false;
    this.prevNav = {};
    this.known = new Set();
    this.onConnect = onConnect;
    this.raf = requestAnimationFrame(() => this.poll());
  }
  stop() { cancelAnimationFrame(this.raf); for (const k of this.down) this.key(k, false); this.down.clear(); }
  poll() {
    this.raf = requestAnimationFrame(() => this.poll());
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
    for (const p of pads) if (!this.known.has(p.index)) { this.known.add(p.index); this.onConnect?.(p.id); }
    const want = new Set();
    let start = false;
    const nav = {};
    for (const p of pads) {
      const pressed = (i) => !!p.buttons[i]?.pressed;
      const [ax, ay] = [p.axes[0] || 0, p.axes[1] || 0];
      const dir = { up: pressed(BTN.up) || ay < -0.5, down: pressed(BTN.down) || ay > 0.5, left: pressed(BTN.left) || ax < -0.5, right: pressed(BTN.right) || ax > 0.5 };
      for (const [name, idx] of Object.entries(BTN)) {
        const on = name in dir ? dir[name] : pressed(idx);
        if (name === 'start') { start ||= on; continue; }
        if (on && this.map[name]) want.add(this.map[name]);
        if (on) nav[name] = true;
      }
    }
    if (start && !this.prevStart) this.onStart();
    this.prevStart = start;

    if (this.overlay()) {
      for (const k of this.down) this.key(k, false);
      this.down.clear();
      const edges = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
      for (const [n, k] of Object.entries(edges)) if (nav[n] && !this.prevNav[n]) this.overlayNav(k);
      if (nav.a && !this.prevNav.a) this.overlayNav('press');
      if (nav.b && !this.prevNav.b) this.onStart();
      this.prevNav = nav;
      return;
    }
    this.prevNav = nav;
    for (const k of want) if (!this.down.has(k)) { this.down.add(k); this.key(k, true); }
    for (const k of [...this.down]) if (!want.has(k)) { this.down.delete(k); this.key(k, false); }
  }
}
