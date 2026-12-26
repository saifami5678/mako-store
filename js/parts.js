// Pieces used on several pages: the Install button, downloads, app cards and the sortable app list.
import { state, pic, mem } from './api.js';
import { h, size, stars, tile, icon } from './ui.js';
import { jobs, startInstall, pause, resume, cancel } from './jobs.js';
import { CATEGORIES } from '../shared/rules.js';
import * as db from './db.js';

export const iconOf = (a) => pic(a, a.icon);
export const ready = () => state.apps.filter((a) => !a.soon);
export const rating = (id) => { const s = state.stats[id]; return s?.ratings ? h('span', { class: 'rate' }, stars(s.rating), `${s.rating} (${s.ratings})`) : null; };
export const openApp = (id) => { location.href = `player.html?id=${encodeURIComponent(id)}`; };
export const needsUpdate = (x) => { const w = state.apps.find((a) => a.id === x.id)?.builds.web; return !!(w?.sha256 && w.sha256 !== x.key); };

/** Install, Update or Open. While a download runs, it shows how far it is. */
const WORDS = { queued: () => 'Waiting', waiting: () => 'No internet', paused: () => 'Resume', failed: () => 'Try again' };
export function getButton(app, have, main) {
  if (app.soon) return h('span', { class: 'note' }, 'Coming soon'); if (!app.builds.web) return h('a', { class: 'btn quiet', href: `#/app/${app.id}` }, 'Downloads');
  const b = h('button', { class: `btn get ${main ? '' : 'soft'}`, type: 'button', 'data-app': app.id });
  const paint = (x) => { const job = jobs.get(app.id), up = x && needsUpdate(x), text = job ? WORDS[job.state]?.() || `${Math.round(job.p * 100)}%` : !x ? 'Install' : up ? 'Update' : 'Open'; b.classList.toggle('filling', !!job); b.style.setProperty('--p', job?.p || 0); b.textContent = text; b.setAttribute('aria-label', job && /%|Wait|No/.test(text) ? `Installing ${app.name}` : `${text} ${app.name}`); b.onclick = job ? () => (/paused|failed|waiting/.test(job.state) ? resume(app.id) : (location.hash = '#/library')) : x && !up ? () => openApp(app.id) : () => startInstall(app); };
  let seen = false; const follow = async (e) => { if (b.isConnected) seen = true; else if (seen) return removeEventListener('mako:job', follow); if (e.detail === app.id) paint(jobs.has(app.id) ? null : await db.get('lib', app.id).catch(() => null)); };
  addEventListener('mako:job', follow); paint(have); return b;
}
/** The downloads that are going on, with pause and cancel. Keeps itself up to date. */
export function downloads() {
  const list = h('ul', { class: 'loads' }), box = h('section', { class: 'panel downloads', 'aria-label': 'Downloads' }, h('h2', {}, 'Downloads'), list), rows = new Map();
  const left = (j) => { if (!(j.speed > 1000) || j.state !== 'downloading') return ''; const s = (j.total - j.got) / j.speed; return s < 5 ? ', almost done' : s < 90 ? `, about ${Math.ceil(s / 5) * 5} seconds left` : `, about ${Math.ceil(s / 60)} minutes left`; };
  const say = (j) => ({ queued: 'Waiting for its turn', waiting: 'Waiting for the internet', paused: `Paused at ${size(j.got)} of ${size(j.total)}`, unpacking: 'Unpacking', failed: j.error, downloading: `${size(j.got)} of ${size(j.total)}${j.speed > 1000 ? `, ${size(j.speed)} a second` : ''}${left(j)}` })[j.state];
  const paint = () => {
    for (const [id, r] of rows) if (!jobs.has(id)) { r.el.remove(); rows.delete(id); }
    for (const [id, j] of jobs) { let r = rows.get(id); if (!r) { const bar = h('span', {}), note = h('p', { class: 'note' }), act = h('button', { type: 'button', class: 'btn quiet slim', onclick: () => (/downloading|queued/.test(jobs.get(id)?.state) ? pause(id) : resume(id)) }); r = { bar, note, act, el: h('li', {}, tile(j.app, iconOf(j.app)), h('div', { class: 'words' }, h('h3', {}, j.app.name), h('div', { class: 'bar' }, bar), note), h('div', { class: 'acts' }, act, h('button', { type: 'button', class: 'link', 'aria-label': `Cancel ${j.app.name}`, onclick: () => cancel(id) }, 'Cancel'))) }; rows.set(id, r); list.append(r.el); }
      r.bar.style.width = `${j.p * 100}%`; r.note.textContent = say(j); r.act.textContent = { downloading: 'Pause', queued: 'Pause', failed: 'Try again' }[j.state] || 'Resume'; r.act.hidden = j.state === 'unpacking'; } box.hidden = !jobs.size; };
  let seen = false; const follow = () => { if (box.isConnected) seen = true; else if (seen) return removeEventListener('mako:job', follow); paint(); }; addEventListener('mako:job', follow); paint(); return box;
}
/* Pinned apps stay in the side menu. */
export const pins = () => { try { return (JSON.parse(mem.get('mako.pins')) || []).filter((id) => state.apps.some((a) => a.id === id)); } catch { return []; } };
export const togglePin = (id) => { const l = pins(), on = !l.includes(id); mem.set('mako.pins', JSON.stringify(on ? [...l, id].slice(-8) : l.filter((x) => x !== id))); dispatchEvent(new Event('mako:pins')); return on; };
export const library = async () => new Map((await db.all('lib').catch(() => [])).map((x) => [x.id, x]));

const card = (a, have) => h('article', { class: 'card' }, h('a', { class: 'shot', href: `#/app/${a.id}`, tabindex: '-1', 'aria-hidden': 'true' }, a.shots?.[0] ? h('img', { src: pic(a, a.shots[a.card] || a.shots[0]), alt: '', loading: 'lazy' }) : tile(a, iconOf(a), 'big')),
  h('div', { class: 'under' }, tile(a, iconOf(a)), h('div', { class: 'words' }, h('h3', {}, h('a', { href: `#/app/${a.id}` }, a.name)), h('p', {}, a.tagline)), getButton(a, have)));
const row = (a, have) => h('article', { class: 'line' }, tile(a, iconOf(a)), h('div', { class: 'words' }, h('h3', {}, h('a', { href: `#/app/${a.id}` }, a.name)), h('p', {}, a.tagline)), h('span', { class: 'cell' }, CATEGORIES[a.category]), h('span', { class: 'cell' }, a.builds.web ? size(a.builds.web.size) : 'Program'), h('span', { class: 'cell' }, rating(a.id) || 'No ratings yet'), getButton(a, have));

const SORTS = { new: ['Newest first', (a, b) => new Date(b.updated) - new Date(a.updated)], name: ['Name', (a, b) => a.name.localeCompare(b.name)], small: ['Smallest first', (a, b) => (a.builds.web?.size || 9e15) - (b.builds.web?.size || 9e15)], best: ['Best rated', (a, b) => (state.stats[b.id]?.rating || 0) - (state.stats[a.id]?.rating || 0)] };
/** The app list with its filters. keepOrder is for search results, which arrive best match first. */
export async function browse(apps, { filter = true, title = 'All apps', keepOrder = false } = {}) {
  let cat = '', offline = false, sort = keepOrder ? '' : mem.get('mako.sort') || 'new', view = mem.get('mako.view') || 'grid'; if (sort && !SORTS[sort]) sort = 'new';
  const have = await library(), out = h('div', {}), count = h('span', { class: 'note', role: 'status' }), cats = Object.keys(CATEGORIES).filter((k) => apps.some((a) => a.category === k));
  const paint = async () => { const mine = await library(); let l = apps.filter((a) => (!cat || a.category === cat) && (!offline || !a.internet)); if (sort) l = [...l].sort(SORTS[sort][1]); out.className = view === 'list' ? 'lines' : 'grid'; out.replaceChildren(...(l.length ? l.map((a) => (view === 'list' ? row : card)(a, mine.get(a.id) || have.get(a.id))) : [h('p', { class: 'note' }, 'Nothing fits these filters.')])); count.textContent = `${l.length} app${l.length === 1 ? '' : 's'}`; };
  const chips = [['', 'All'], ...cats.map((k) => [k, CATEGORIES[k]])].map(([k, t]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k === cat), onclick: () => { cat = k; chips.forEach((c, i) => c.setAttribute('aria-pressed', String((i ? cats[i - 1] : '') === k))); paint(); } }, t));
  const off = h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', onclick: () => { offline = !offline; off.setAttribute('aria-pressed', String(offline)); paint(); } }, 'Works fully offline');
  const order = h('select', { 'aria-label': 'Sort by', onchange: () => { sort = order.value; if (sort) mem.set('mako.sort', sort); paint(); } }, keepOrder ? h('option', { value: '' }, 'Best match') : null, Object.entries(SORTS).map(([k, v]) => h('option', { value: k, selected: k === sort }, v[0])));
  const views = [['grid', 'Show as pictures'], ['list', 'Show as a list']].map(([k, t]) => h('button', { type: 'button', class: 'iconbtn', title: t, 'aria-label': t, 'aria-pressed': String(k === view), onclick: () => { view = k; mem.set('mako.view', k); views.forEach((b, i) => b.setAttribute('aria-pressed', String((i ? 'list' : 'grid') === k))); paint(); } }, icon(k)));
  await paint(); return h('section', { class: 'browse' }, h('div', { class: 'tools' }, title ? h('h2', {}, title) : null, count, h('div', { class: 'chips' }, filter && cats.length > 1 ? chips : null, off), h('div', { class: 'sort' }, order, views)), out);
}
