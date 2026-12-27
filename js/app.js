import { state, call, reload, findApp, hasServer } from './api.js';
import { h, icon, tile, toast, quiet } from './ui.js';
import * as pages from './pages.js';
import { publishPage, editPage, deskPage } from './publish.js';
import { clearTrials } from './install.js';
import { dropAnywhere, pickFile } from './open.js';
import { openPalette, looks } from './palette.js';
import { iconOf, library, needsUpdate, pins, ready } from './parts.js';
import { jobs, restore } from './jobs.js';
import { syncAll } from './saves.js';
import { statsPage } from './stats.js';
import { CATEGORIES } from '../shared/rules.js';

const $ = (id) => document.getElementById(id), main = $('main'), side = $('side'), top_ = $('top'), tabs = $('tabs'), mac = /mac|iphone|ipad/i.test(navigator.userAgent);
const link = (to, text, i, extra) => h('a', { href: `#/${to}`, 'data-to': to }, icon(i), h('span', {}, text), extra);
const count = (n, what) => (n ? h('b', { class: 'badge', title: `${n} ${what}` }, String(n)) : null);
let here = '';
async function frame() {   // the parts around the page: side menu, top row and the phone's bottom row
  const old = [...(await library()).values()].filter((x) => !x.trial && needsUpdate(x)).length, cats = Object.keys(CATEGORIES).filter((k) => ready().some((a) => a.category === k)), badge = old ? h('b', { class: 'badge', title: `${old} update${old > 1 ? 's' : ''}` }, String(old)) : null;
  side.replaceChildren(h('a', { class: 'brand', href: '#/' }, h('img', { src: 'icons/icon-192.png', alt: '', width: 32, height: 32 }), 'Mako Store'),
    h('nav', { 'aria-label': 'Main' }, link('', 'Discover', 'home'), cats.map((k) => link('c/' + k, CATEGORIES[k], k)), h('hr'), link('library', 'Library', 'lib', badge), link('publish', 'Publish', 'up', count(state.me?.fix, 'needs changes')), state.me?.role === 'owner' ? link('desk', 'Review desk', 'desk', count(state.me.todo, 'waiting for you')) : null, pins().length ? [h('hr'), pins().map((id) => { const a = findApp(id); return h('a', { href: `#/app/${id}`, 'data-to': `app/${id}` }, tile(a, iconOf(a), 'mini'), h('span', {}, a.name)); })] : null),
    h('div', { class: 'foot' }, h('div', { id: 'jobs', role: 'status' }), pages.standalone() ? null : h('button', { type: 'button', class: 'sidebtn', onclick: pages.getStore }, icon('get'), 'Get the store app'),
      state.server || hasServer() ? h('a', { class: 'sidebtn', href: '#/account' }, h('i', { class: `dot ${state.server ? 'on' : ''}` }), state.server ? 'Server is on' : 'Server is off') : null,
      h('a', { class: 'sidebtn', href: '#/rules' }, icon('shield'), 'Rules and privacy'),
      looks()));
  top_.replaceChildren(h('a', { class: 'brand', href: '#/' }, h('img', { src: 'icons/icon-192.png', alt: '', width: 32, height: 32 }), 'Mako Store'), h('button', { type: 'button', class: 'quick', onclick: () => openPalette() }, icon('find'), h('span', {}, 'Search apps and actions'), h('kbd', {}, mac ? '⌘ K' : 'Ctrl K')),
    h('button', { type: 'button', class: 'btn quiet slim', onclick: pickFile }, icon('file'), h('span', {}, 'Open a file')), h('a', { class: 'me', href: '#/account' }, state.me ? h('b', {}, state.me.name[0].toUpperCase()) : icon('me'), h('span', {}, state.me ? state.me.name : state.server ? 'Sign in' : hasServer() ? 'Account' : 'Settings')));
  tabs.replaceChildren(link('', 'Discover', 'home'), link('search', 'Search', 'find'), link('library', 'Library', 'lib', badge?.cloneNode(true)), link('publish', 'Publish', 'up', count(state.me?.fix, 'needs changes')), link('account', state.server || hasServer() ? 'Account' : 'Settings', 'me', count(state.me?.todo, 'waiting for you'))); mark(); busyNow();
}
function mark() { for (const l of document.querySelectorAll('[data-to]')) if (l.dataset.to === here) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current'); }
function busyNow() { const box = $('jobs'); if (!box) return; const l = [...jobs.values()]; box.replaceChildren(...l.map((j) => h('a', { class: 'job', href: '#/library' }, h('span', {}, { paused: `${j.app.name} is paused`, waiting: `${j.app.name} waits for the internet`, failed: `${j.app.name} did not install`, queued: `${j.app.name} is next` }[j.state] || `Installing ${j.app.name}`), h('div', { class: 'bar' }, h('span', { style: `width:${Math.round(j.p * 100)}%` }))))); }

let turn = 0;
async function show(keep) {
  const mine = ++turn, [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?'), [a = '', b = '', c = ''] = path.split('/'), q = new URLSearchParams(query).get('q') || '';
  await state.ready; let kids; const had = state.server, page = async () => (a === '' ? pages.home() : a === 'c' ? pages.category(b) : a === 'search' ? pages.search(q) : a === 'app' ? pages.appPage(b) : a === 'library' ? pages.libraryPage() : a === 'get' ? pages.getPage() : a === 'account' ? pages.account() : a === 'by' ? pages.maker(decodeURIComponent(b)) : a === 'publish' ? (c === 'stats' ? statsPage(b) : b ? editPage(b, new URLSearchParams(query).get('from')) : publishPage()) : a === 'desk' ? deskPage() : a === 'rules' ? pages.rulesPage() : a === 'connect' ? pages.connectPage(new URLSearchParams(query).get('server') || '') : pages.missing());
  try { kids = await page().catch((e) => { if (had && !state.server) return page(); throw e; }); }   // the server went away: show the page as it is without one
  catch (e) { kids = [h('h1', {}, 'This page did not open'), h('p', {}, e.message), h('button', { class: 'btn', type: 'button', onclick: () => refresh() }, 'Try again')]; }
  if (mine !== turn) return;
  const put = () => { here = a === 'c' || a === 'app' ? path : a; main.className = `p-${a || 'home'}`; main.replaceChildren(...kids.flat().filter(Boolean)); if (!keep) scrollTo(0, 0); };
  // Behind other windows nothing is drawn and the change would wait for ever, so after a moment it happens without the effect.
  if (!keep && turn > 1 && document.startViewTransition && !quiet() && !document.hidden) { const t = document.startViewTransition(put); for (const x of [t.ready, t.finished]) x.catch(() => {}); const hurry = setTimeout(() => t.skipTransition(), 400); await t.updateCallbackDone; clearTimeout(hurry); } else put();
  const t = main.querySelector('h1')?.textContent; document.title = a && t ? `${t} | Mako Store` : 'Mako Store: free games and apps'; frame();
  if (!keep && turn > 1) { main.focus({ preventScroll: true }); if (a === 'search' && !q) main.querySelector('input')?.focus(); }
}
const refresh = () => show(true);
addEventListener('hashchange', () => show()); addEventListener('mako:refresh', refresh); addEventListener('mako:job', busyNow);
addEventListener('mako:library', () => { if (here === 'library') refresh(); else frame(); syncAll(); }); addEventListener('mako:pins', frame);
addEventListener('mako:late', () => { if (here === 'publish') frame(); else refresh(); });   // a form that is being filled in stays as it is
document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });

dropAnywhere(); reload(); show(); clearTrials().catch(() => {}); state.ready.then(async () => { await restore(); syncAll(); }).catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
// The numbers in the menu stay fresh while the store is open, and so does the review desk.
let asked = Date.now(); async function news() {
  if (document.hidden || !state.server || !state.me || Date.now() - asked < 45e3) return; asked = Date.now(); const was = JSON.stringify(state.me), r = await call('GET', 'api/me', undefined, { quiet: true }).catch(() => null); if (!r) return; state.me = r.me;
  if (JSON.stringify(r.me) !== was) { if (here === 'desk' && !document.querySelector('dialog[open]')) refresh(); else frame(); }
}
setInterval(news, 6e4); document.addEventListener('visibilitychange', news);
addEventListener('online', async () => { if (!state.server) { await reload(); refresh(); } });
addEventListener('offline', () => toast('You are offline. Everything in your library still opens.'));
