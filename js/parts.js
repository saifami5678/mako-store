// Pieces used on several pages: the install manager, app cards and the sortable app list.
import { state, call, pic, mem } from './api.js';
import { h, toast, size, stars, tile, icon } from './ui.js';
import { install } from './install.js';
import { CATEGORIES } from '../shared/rules.js';
import * as db from './db.js';

export const iconOf = (a) => pic(a, a.icon);
export const ready = () => state.apps.filter((a) => !a.soon);
export const rating = (id) => { const s = state.stats[id]; return s?.ratings ? h('span', { class: 'rate' }, stars(s.rating), `${s.rating} (${s.ratings})`) : null; };
export const openApp = (id) => { location.href = `player.html?id=${encodeURIComponent(id)}`; };
export const needsUpdate = (x) => { const w = state.apps.find((a) => a.id === x.id)?.builds.web; return !!(w?.sha256 && w.sha256 !== x.key); };

/* Installs keep going while people look around. Every button and the sidebar follow the same job. */
export const jobs = new Map(); const tell = (id) => dispatchEvent(new CustomEvent('mako:job', { detail: id }));
export async function startInstall(app) {
  if (jobs.has(app.id)) return; const job = { app, p: 0 }; jobs.set(app.id, job); tell(app.id);
  try { await install(app, (p) => { const was = Math.round(job.p * 100); job.p = p; if (Math.round(p * 100) !== was) tell(app.id); }); toast(`${app.name} is installed. It now opens without internet.`); if (state.server) call('POST', `api/apps/${app.id}/installed`).catch(() => {}); }
  catch (e) { toast(e.name === 'QuotaExceededError' ? 'There is not enough space on this device.' : e.message === 'Failed to fetch' ? 'The download stopped. Check your internet and try again.' : e.message); }
  jobs.delete(app.id); tell(app.id); dispatchEvent(new Event('mako:library'));
}
export function getButton(app, have, main) {
  if (app.soon) return h('span', { class: 'note' }, 'Coming soon'); if (!app.builds.web) return h('a', { class: 'btn quiet', href: `#/app/${app.id}` }, 'Downloads');
  const b = h('button', { class: `btn get ${main ? '' : 'soft'}`, type: 'button', 'data-app': app.id });
  const paint = (x) => { const job = jobs.get(app.id), up = x && needsUpdate(x); b.classList.toggle('filling', !!job); if (job) { b.style.setProperty('--p', job.p); b.textContent = `${Math.round(job.p * 100)}%`; b.onclick = null; b.setAttribute('aria-label', `Installing ${app.name}`); return; } b.textContent = !x ? 'Install' : up ? 'Update' : 'Open'; b.setAttribute('aria-label', `${b.textContent} ${app.name}`); b.onclick = x && !up ? () => openApp(app.id) : () => startInstall(app); };
  let seen = false; const follow = async (e) => { if (b.isConnected) seen = true; else if (seen) return removeEventListener('mako:job', follow); if (e.detail === app.id) paint(jobs.has(app.id) ? null : await db.get('lib', app.id).catch(() => null)); };
  addEventListener('mako:job', follow); paint(have); return b;
}
export const library = async () => new Map((await db.all('lib').catch(() => [])).map((x) => [x.id, x]));

const card = (a, have) => h('article', { class: 'card' }, h('a', { class: 'shot', href: `#/app/${a.id}`, tabindex: '-1', 'aria-hidden': 'true' }, a.shots?.[0] ? h('img', { src: pic(a, a.shots[0]), alt: '', loading: 'lazy' }) : tile(a, iconOf(a), 'big')),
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
