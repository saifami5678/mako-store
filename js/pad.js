// On-screen buttons for games that were made for a keyboard, and support for game controllers. The buttons are the keys the game itself uses.
import { h, icon, sheet, toast } from './ui.js';

const A = (key, code, n, name) => ({ key, code, n, name });
export const KEYS = {
  Up: A('ArrowUp', 'ArrowUp', 38, 'Up'), Down: A('ArrowDown', 'ArrowDown', 40, 'Down'), Left: A('ArrowLeft', 'ArrowLeft', 37, 'Left'), Right: A('ArrowRight', 'ArrowRight', 39, 'Right'),
  Space: A(' ', 'Space', 32, 'Space'), Enter: A('Enter', 'Enter', 13, 'Enter'), Shift: A('Shift', 'ShiftLeft', 16, 'Shift'), Ctrl: A('Control', 'ControlLeft', 17, 'Ctrl'), Tab: A('Tab', 'Tab', 9, 'Tab'), Esc: A('Escape', 'Escape', 27, 'Esc'),
  ...Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => [c, A(c.toLowerCase(), 'Key' + c, c.charCodeAt(0), c)])), ...Object.fromEntries([...'0123456789'].map((c) => [c, A(c, 'Digit' + c, 48 + +c, c)])),
};
const WAYS = { arrows: ['Up', 'Down', 'Left', 'Right'], wasd: ['W', 'S', 'A', 'D'] }, ORDER = ['Space', 'Z', 'X', 'C', 'E', 'F', 'Enter', 'Shift', 'R', 'Q', 'J', 'K', 'L', 'P', 'Ctrl', 'M', 'I', 'H', 'Tab', 'Esc'];
const SAME = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Return: 'Enter', Escape: 'Esc', ShiftLeft: 'Shift', ShiftRight: 'Shift', LSHIFT: 'Shift', RSHIFT: 'Shift', Shift_L: 'Shift', Control: 'Ctrl', ControlLeft: 'Ctrl', LCTRL: 'Ctrl', Spacebar: 'Space', space: 'Space' };
const NUM = Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [v.n, k]));

/** Reads a game's code and finds the keys it listens for. files: [{path, buf}]. */
export function keysIn(files, kind) {
  const all = new Set(), add = (into, k) => { k = SAME[k] || k; if (/^[a-z]$/.test(k)) k = k.toUpperCase(); else if (/^[A-Z]{2,}$/.test(k)) k = SAME[k] || k[0] + k.slice(1).toLowerCase(); k = SAME[k] || k; if (KEYS[k]) into.add(k); };
  for (const f of files) {
    if (!f.buf || !(kind === 'python' ? /\.pyw?$/i : /\.(m?js|html?)$/i).test(f.path) || f.buf.byteLength > 5e5) continue;
    const t = new TextDecoder().decode(f.buf), here = new Set(), each = (re) => { for (const m of t.matchAll(re)) add(here, m[1]); };
    if (kind === 'python') {
      each(/\bK_([A-Za-z0-9]+)\b/g); if (/\bturtle\b/.test(t)) { each(/['"](Up|Down|Left|Right|space|Return|Escape|Shift_L)['"]/g); each(/\bonkey(?:press|release)?\s*\([^\n]*?,\s*['"]([A-Za-z0-9])['"]/g); }
    } else {
      each(/['"`](Arrow(?:Up|Down|Left|Right)|Space|Spacebar|Enter|Escape|Shift(?:Left|Right)?|Control(?:Left)?|Tab)['"`]/g); each(/\b(Arrow(?:Up|Down|Left|Right))\b/g); each(/['"`]Key([A-Z])['"`]/g); each(/['"`]Digit(\d)['"`]/g); each(/\bKeyCodes\.([A-Z]+)\b/g);
      if (/key(?:down|up|press)/i.test(t)) {
        each(/(?:\bkey\b|\bk\b|\bcode\b)[^;\n'"]{0,30}[!=]==?\s*['"]([A-Za-z0-9])['"]/g); each(/\bcase\s+['"]([A-Za-z0-9])['"]/g); each(/\b(?:keys?|pressed|input|down|held)\s*\[\s*['"]([A-Za-z])['"]\s*\]/gi); each(/[{,]\s*['"]?([a-z])['"]?\s*:\s*(?:false|0|['"](?:up|down|left|right))/g);
        if (/[!=]==?\s*['"] ['"]|case\s+['"] ['"]|\[\s*['"] ['"]\s*\]|['"] ['"]\s*:/.test(t)) here.add('Space');
        if (/keyCode|\bwhich\b/.test(t)) for (const m of t.matchAll(/(?:(?:keyCode|which)\s*[!=]==?\s*|\bcase\s+|\[\s*|[{,]\s*)(\d{2})\b(?=\s*(?:[):&|;\]]|$))/gm)) if (NUM[m[1]]) here.add(NUM[m[1]]);
      }
      if (/createCursorKeys\s*\(/.test(t)) for (const k of [...WAYS.arrows, 'Space']) here.add(k);
    }
    if (here.size < 26) for (const k of here) all.add(k);   // a library that knows every key says nothing about this game
  }
  return all;
}
/** Chooses the pad for those keys: one set of directions and at most six buttons. */
export function layoutFor(keys) {
  const has = (l) => l.filter((k) => keys.has(k)).length, dirs = has(WAYS.arrows) >= 2 ? 'arrows' : has(WAYS.wasd) >= 3 ? 'wasd' : null, used = new Set(has(WAYS.wasd) >= 3 ? [...WAYS.wasd, ...WAYS.arrows] : WAYS.arrows);
  return { dirs, keys: ORDER.filter((k) => keys.has(k) && !used.has(k)).concat([...'ASDW'].filter((k) => keys.has(k) && !used.has(k) && dirs !== 'wasd')).slice(0, 6) };
}
export const empty = (l) => !l.dirs && !l.keys.length;

/** send(key, down) passes a key to the game. */
export function makePad(layout, send, change) {
  const down = new Map(), press = (k, by) => { if (!down.has(k)) { down.set(k, new Set()); send(KEYS[k], true); } down.get(k).add(by); }, lift = (k, by) => { const s = down.get(k); if (s?.delete(by) && !s.size) { down.delete(k); send(KEYS[k], false); } };
  const box = h('div', { class: 'pad', role: 'group', 'aria-label': 'Game buttons' }); let l = layout;
  /** Directions from a stick, a finger or a cross, so diagonals work too. */
  const steer = (by, x, y, dead) => { const w = WAYS[l.dirs]; if (!w) return ''; const far = Math.hypot(x, y) > dead, a = Math.atan2(y, x), near = (b) => far && Math.cos(a - b) > 0.42, on = [near(-Math.PI / 2), near(Math.PI / 2), near(Math.PI), near(0)]; on.forEach((v, i) => (v ? press(w[i], by) : lift(w[i], by))); return on.map((v, i) => (v ? 'udlr'[i] : '')).join(''); };
  const paint = () => {
    letGo(); const cross = l.dirs ? h('div', { class: 'cross', role: 'img', 'aria-label': l.dirs === 'wasd' ? 'Directions: W A S D' : 'Directions: arrow keys' }, ['u', 'd', 'l', 'r'].map((d) => h('i', { class: d }))) : h('span', {});
    if (l.dirs) { const move = (e) => { const r = cross.getBoundingClientRect(); cross.dataset.on = steer('t' + e.pointerId, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width * 0.1); }, end = (e) => { steer('t' + e.pointerId, 0, 0, 1); cross.dataset.on = ''; };
      cross.addEventListener('pointerdown', (e) => { e.preventDefault(); cross.setPointerCapture(e.pointerId); navigator.vibrate?.(6); move(e); }); cross.addEventListener('pointermove', (e) => { if (cross.hasPointerCapture(e.pointerId)) move(e); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) cross.addEventListener(t, end); }
    const buttons = h('div', { class: `keys n${l.keys.length}` }, l.keys.map((k) => { const b = h('button', { type: 'button', tabindex: '-1', class: KEYS[k].name.length > 1 ? 'word' : '' }, KEYS[k].name), end = (e) => { lift(k, 't' + e.pointerId); b.classList.remove('on'); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); navigator.vibrate?.(6); b.classList.add('on'); press(k, 't' + e.pointerId); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, end); return b; }));
    box.replaceChildren(cross, h('button', { type: 'button', class: 'padset', 'aria-label': 'Choose the buttons', onclick: edit }, icon('tools')), buttons);
  };
  const letGo = () => { for (const [k, s] of [...down]) { s.clear(); down.delete(k); send(KEYS[k], false); } };
  const edit = () => {
    letGo(); const pick = new Set(l.keys); let dirs = l.dirs; const say = h('p', { class: 'note', role: 'status' });
    const ways = [['arrows', 'Arrow keys'], ['wasd', 'W A S D'], [null, 'None']].map(([v, t]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(dirs === v), onclick: (e) => { dirs = v; ways.forEach((x) => x.setAttribute('aria-pressed', String(x === e.currentTarget))); } }, t));
    const keys = [...new Set([...ORDER, ...'WASDBGNOTUVY1234567890'])].filter((k) => KEYS[k]).map((k) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(pick.has(k)), onclick: (e) => { if (pick.has(k)) pick.delete(k); else if (pick.size >= 6) { say.textContent = 'Six buttons fit. Turn one off first.'; return; } else pick.add(k); say.textContent = ''; e.currentTarget.setAttribute('aria-pressed', String(pick.has(k))); } }, KEYS[k].name));
    const d = sheet('Choose the buttons', h('h3', {}, 'Directions'), h('div', { class: 'chips' }, ways), h('h3', {}, 'Buttons'), h('div', { class: 'chips' }, keys), say, h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => { d.close(); l = { dirs, keys: [...pick] }; paint(); change(l); } }, 'Use these'), h('button', { type: 'button', class: 'btn quiet', onclick: () => d.close() }, 'Cancel')));
  };
  box.addEventListener('contextmenu', (e) => e.preventDefault()); paint();
  return { box, steer, press, lift, letGo, edit, get layout() { return l; } };
}

/** A connected controller presses the same keys: stick or cross to move, the main buttons in the order of the pad, Start for Enter. */
export function useController(pad, wanted) {
  let on = false; const step = () => {
    const g = [...(navigator.getGamepads?.() || [])].find((x) => x?.connected); if (!g || !wanted()) { if (on) pad.letGo(); on = false; if (g) setTimeout(step, 500); else running = false; return; }
    if (!on) { on = true; toast('Your controller works in this game.'); }
    const b = (i) => !!g.buttons[i]?.pressed, x = (b(15) ? 1 : 0) - (b(14) ? 1 : 0) || g.axes[0] || 0, y = (b(13) ? 1 : 0) - (b(12) ? 1 : 0) || g.axes[1] || 0; pad.steer('c', x, y, 0.35);
    const k = pad.layout.keys; [0, 1, 2, 3, 4, 5].forEach((i) => { if (k[i]) (b(i) ? pad.press : pad.lift)(k[i], 'c' + i); }); if (!k.includes('Enter')) (b(9) ? pad.press : pad.lift)('Enter', 'c9');
    requestAnimationFrame(step);
  }; let running = false; const start = () => { if (!running) { running = true; step(); } }; addEventListener('gamepadconnected', start); if ([...(navigator.getGamepads?.() || [])].some(Boolean)) start();
}
