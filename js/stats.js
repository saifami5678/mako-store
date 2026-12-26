// How an app is doing: installs per day and ratings, for the person who made it.
import { state, call, findApp } from './api.js';
import { h } from './ui.js';

const NS = 'http://www.w3.org/2000/svg', s = (t, a, ...k) => { const e = document.createElementNS(NS, t); for (const [x, v] of Object.entries(a)) e.setAttribute(x, v); e.append(...k); return e; };
const short = (d) => new Date(d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function chart(days) {
  const W = 720, H = 190, L = 34, B = 24, top = Math.max(4, ...days.map((d) => d.installs)), step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000, 20000].find((x) => top / x <= 4) || top, max = Math.ceil(top / step) * step, slot = (W - L) / days.length, y = (v) => 10 + (H - B - 10) * (1 - v / max);
  const tip = h('p', { class: 'tip', role: 'status' }, ' '), svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'plot', role: 'img', 'aria-label': `Installs per day over 30 days, ${plural(days.reduce((n, d) => n + d.installs, 0), 'install')} in total` });
  for (let v = 0; v <= max; v += step) svg.append(s('line', { x1: L, x2: W, y1: y(v), y2: y(v), class: v ? 'grid-l' : 'base-l' }), s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
  days.forEach((d, i) => { const x = L + i * slot, w = Math.min(16, slot - 2), t = y(d.installs), b = y(0), r = Math.min(4, b - t), bx = x + (slot - w) / 2; const g = s('g', { class: 'day' }); if (d.installs) g.append(s('path', { d: `M${bx} ${b}V${t + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${b}z` })); g.append(s('rect', { x, y: 0, width: slot, height: H - B, fill: 'transparent' }));
    const on = () => { tip.textContent = `${short(d.day)}: ${plural(d.installs, 'install')}`; svg.querySelectorAll('.day').forEach((e) => e.classList.toggle('on', e === g)); }; g.addEventListener('pointerenter', on); g.addEventListener('pointerdown', on); svg.append(g); if (i % 7 === 1) svg.append(s('text', { x: i > 27 ? W : x + slot / 2, y: H - 6, 'text-anchor': i > 27 ? 'end' : 'middle' }, short(d.day))); });
  svg.addEventListener('pointerleave', () => { tip.textContent = ' '; svg.querySelectorAll('.on').forEach((e) => e.classList.remove('on')); });
  return h('div', { class: 'chart' }, tip, svg, h('details', {}, h('summary', {}, 'Show as a table'), h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Day'), h('th', {}, 'Installs'))), h('tbody', {}, days.slice().reverse().map((d) => h('tr', {}, h('td', {}, short(d.day)), h('td', {}, String(d.installs))))))));
}
export async function statsPage(id, name) {
  if (!state.server || !state.me) { location.hash = '#/publish'; return []; } const r = await call('GET', `api/apps/${id}/stats`), month = r.days.reduce((n, d) => n + d.installs, 0), most = Math.max(1, ...r.stars);
  return [h('h1', {}, `How ${name || findApp(id)?.name || 'it'} is doing`), h('dl', { class: 'facts' }, ...[['Installs in 30 days', month], ['Installs in total', r.installs], ['Rating', r.ratings ? `${r.rating} of 5` : 'None yet'], ['Reviews', r.ratings]].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, String(b))))),
    h('section', {}, h('h2', {}, 'Installs per day'), month ? chart(r.days) : h('p', { class: 'note' }, 'No installs in the last 30 days. Share the link to your app\'s page to get started.')),
    h('section', { class: 'narrow' }, h('h2', {}, 'Ratings'), r.ratings ? h('ul', { class: 'spread' }, [5, 4, 3, 2, 1].map((n) => h('li', {}, h('span', {}, plural(n, 'star')), h('div', { class: 'bar' }, h('span', { style: `width:${r.stars[n - 1] / most * 100}%` })), h('span', { class: 'note' }, String(r.stars[n - 1]))))) : h('p', { class: 'note' }, 'Nobody has rated it yet.'), findApp(id) ? h('p', {}, h('a', { href: `#/app/${id}` }, 'Read and answer reviews')) : null)];
}
