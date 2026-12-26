// The capsule machine on the front page. Real apps sit among empty capsules. Turn the handle to get one at random.
import { h, capsule, quiet } from './ui.js';

export function machine(apps, src, pick) {
  const win = h('div', { class: 'mwin' }), knob = h('button', { class: 'knob', type: 'button', 'aria-label': 'Turn the handle to get a random app' }, h('span', {}));
  const root = h('div', { class: 'machine' }, win, h('div', { class: 'mbase' }, h('p', {}, 'Turn the handle and see what drops'), knob));
  let W = 0, H = 0, balls = [], raf = 0, turn = 0, calm = 0;
  const tones = ['berry', 'melon', 'soda', 'orange'];
  function build() {
    W = win.clientWidth; H = win.clientHeight; if (!W) return; const real = apps.slice(0, 10), r = Math.min(H * 0.19, W * 0.105), small = r * 0.72;
    const area = W * H * 0.62; let filled = 0; balls = []; win.replaceChildren();
    const add = (app, rad) => { const el = app ? h('a', { class: 'ball', href: `#/app/${app.id}`, 'aria-label': app.name, title: app.name }, capsule(app, src(app))) : h('span', { class: 'ball' }, h('span', { class: `cap empty ${tones[balls.length % 4]}` })); el.style.width = el.style.height = rad * 2 + 'px'; win.append(el);
      balls.push({ el, app, r: rad, x: rad + ((balls.length * 137.5) % 100) / 100 * (W - 2 * rad), y: -rad - balls.length * rad * 0.9, px: 0, py: 0, a: ((balls.length * 71) % 60) - 30 }); filled += 4 * rad * rad; };
    let i = 0; const empties = Math.max(0, Math.floor((area - real.length * 4 * r * r) / (4 * small * small)));
    for (let n = 0; n < Math.max(real.length, empties); n++) { if (n < empties) add(null, small); if (n % 2 === 1 || n >= empties) if (i < real.length) add(real[i++], r); } while (i < real.length) add(real[i++], r);
    for (const b of balls) { b.px = b.x; b.py = b.y; }
    calm = 0; if (quiet()) { for (let n = 0; n < 900; n++) step(); draw(); } else run();
  }
  function step() {
    let fast = 0;
    for (const b of balls) { const vx = (b.x - b.px) * 0.985, vy = (b.y - b.py) * 0.985; b.px = b.x; b.py = b.y; b.x += vx; b.y += vy + 0.32; b.a += vx * 2.2 / (b.r / 40); fast = Math.max(fast, Math.abs(vx) + Math.abs(vy)); }
    for (let k = 0; k < 6; k++) {
      for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) { const a = balls[i], b = balls[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, o = a.r + b.r - d; if (o > 0) { const m = (o / d) * 0.5, w = (2 * b.r) / (a.r + b.r), v = 2 - w; a.x -= dx * m * w; a.y -= dy * m * w; b.x += dx * m * v; b.y += dy * m * v; } }
      for (const b of balls) { if (b.x < b.r) b.x = b.r; if (b.x > W - b.r) b.x = W - b.r; if (b.y > H - b.r) { b.y = H - b.r; b.px += (b.x - b.px) * 0.08; } }
    }
    calm = fast < 0.5 ? calm + 1 : 0;
  }
  const draw = () => { for (const b of balls) b.el.style.transform = `translate(${(b.x - b.r).toFixed(1)}px,${(b.y - b.r).toFixed(1)}px) rotate(${b.a.toFixed(1)}deg)`; };
  function run() { cancelAnimationFrame(raf); const go = () => { if (!root.isConnected) return; step(); step(); draw(); if (calm < 40) raf = requestAnimationFrame(go); }; raf = requestAnimationFrame(go); }
  knob.addEventListener('click', () => {
    if (knob.disabled || !apps.length) return; const app = apps[Math.floor(Math.random() * apps.length)]; turn += 360; knob.firstChild.style.transform = `rotate(${turn}deg)`;
    if (quiet()) return pick(app); knob.disabled = true; calm = 0; for (const b of balls) { b.px = b.x - (Math.random() - 0.5) * 16; b.py = b.y + Math.random() * 13; } run(); setTimeout(() => { knob.disabled = false; pick(app); }, 850);
  });
  let last = 0; new ResizeObserver(() => { if (Math.abs(win.clientWidth - last) > 8) { last = win.clientWidth; build(); } }).observe(win);
  return root;
}
