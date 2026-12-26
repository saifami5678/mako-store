import { state, reload } from './api.js';
import { h, icon, toast, quiet } from './ui.js';
import * as pages from './pages.js';
import { publishPage, editPage, deskPage } from './publish.js';
import { clearTrials } from './install.js';
import { dropAnywhere, pickFile } from './open.js';
import { openPalette, looks } from './palette.js';
import { jobs, library, needsUpdate, ready } from './parts.js';
import { CATEGORIES } from '../shared/rules.js';

const $ = (id) => document.getElementById(id), main = $('main'), side = $('side'), top_ = $('top'), tabs = $('tabs'), mac = /mac|iphone|ipad/i.test(navigator.userAgent);
const link = (to, text, i, extra) => h('a', { href: `#/${to}`, 'data-to': to }, icon(i), h('span', {}, text), extra);
let here = '';
async function frame() {   // the parts around the page: side menu, top row and the phone's bottom row
  const old = [...(await library()).values()].filter((x) => !x.trial && needsUpdate(x)).length, cats = Object.keys(CATEGORIES).filter((k) => ready().some((a) => a.category === k)), badge = old ? h('b', { class: 'badge', title: `${old} update${old > 1 ? 's' : ''}` }, String(old)) : null;
  side.replaceChildren(h('a', { class: 'brand', href: '#/' }, h('img', { src: 'icons/icon-192.png', alt: '', width: 32, height: 32 }), 'Mako Store'),
    h('nav', { 'aria-label': 'Main' }, link('', 'Discover', 'home'), cats.map((k) => link('c/' + k, CATEGORIES[k], k)), h('hr'), link('library', 'Library', 'lib', badge), link('publish', 'Publish', 'up'), state.me?.role === 'owner' ? link('desk', 'Review desk', 'desk') : null),
    h('div', { class: 'foot' }, h('div', { id: 'jobs', role: 'status' }), pages.standalone() ? null : h('button', { type: 'button', class: 'sidebtn', onclick: pages.getStore }, icon('get'), 'Get the store app'),
      h('a', { class: 'sidebtn', href: '#/account' }, h('i', { class: `dot ${state.server ? 'on' : ''}` }), state.server ? 'Server is on' : 'Server is off'),
      looks()));
  top_.replaceChildren(h('a', { class: 'brand', href: '#/' }, h('img', { src: 'icons/icon-192.png', alt: '', width: 32, height: 32 }), 'Mako Store'), h('button', { type: 'button', class: 'quick', onclick: () => openPalette() }, icon('find'), h('span', {}, 'Search apps and actions'), h('kbd', {}, mac ? '⌘ K' : 'Ctrl K')),
    h('button', { type: 'button', class: 'btn quiet slim', onclick: pickFile }, icon('file'), h('span', {}, 'Open a file')), h('a', { class: 'me', href: '#/account' }, state.me ? h('b', {}, state.me.name[0].toUpperCase()) : icon('me'), h('span', {}, state.me ? state.me.name : state.server ? 'Sign in' : 'Account')));
  tabs.replaceChildren(link('', 'Discover', 'home'), link('search', 'Search', 'find'), link('library', 'Library', 'lib', badge?.cloneNode(true)), link('publish', 'Publish', 'up'), link('account', 'Account', 'me')); mark(); busyNow();
}
function mark() { for (const l of document.querySelectorAll('[data-to]')) if (l.dataset.to === here) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current'); }
function busyNow() { const box = $('jobs'); if (!box) return; const l = [...jobs.values()]; box.replaceChildren(...l.map((j) => h('div', { class: 'job' }, h('span', {}, `Installing ${j.app.name}`), h('div', { class: 'bar' }, h('span', { style: `width:${Math.round(j.p * 100)}%` }))))); }

let turn = 0;
async function show(keep) {
  const mine = ++turn, [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?'), [a = '', b = ''] = path.split('/'), q = new URLSearchParams(query).get('q') || '';
  await state.ready; let kids; const had = state.server, page = async () => (a === '' ? pages.home() : a === 'c' ? pages.category(b) : a === 'search' ? pages.search(q) : a === 'app' ? pages.appPage(b) : a === 'library' ? pages.libraryPage() : a === 'get' ? pages.getPage() : a === 'account' ? pages.account() : a === 'publish' ? (b ? editPage(b, new URLSearchParams(query).get('from')) : publishPage()) : a === 'desk' ? deskPage() : a === 'connect' ? pages.connectPage(new URLSearchParams(query).get('server') || '') : pages.missing());
  try { kids = await page().catch((e) => { if (had && !state.server) return page(); throw e; }); }   // the server went away: show the page as it is without one
  catch (e) { kids = [h('h1', {}, 'This page did not open'), h('p', {}, e.message), h('button', { class: 'btn', type: 'button', onclick: () => refresh() }, 'Try again')]; }
  if (mine !== turn) return;
  const put = () => { here = a === 'c' ? path : a; main.className = `p-${a || 'home'}`; main.replaceChildren(...kids.flat().filter(Boolean)); if (!keep) scrollTo(0, 0); };
  if (!keep && turn > 1 && document.startViewTransition && !quiet() && !document.hidden) await document.startViewTransition(put).updateCallbackDone; else put();
  const t = main.querySelector('h1')?.textContent; document.title = a && t ? `${t} | Mako Store` : 'Mako Store: free games and apps'; frame();
  if (!keep && turn > 1) { main.focus({ preventScroll: true }); if (a === 'search' && !q) main.querySelector('input')?.focus(); }
}
const refresh = () => show(true);
addEventListener('hashchange', () => show()); addEventListener('mako:refresh', refresh); addEventListener('mako:job', busyNow);
addEventListener('mako:library', () => (here === 'library' && !jobs.size ? refresh() : frame()));
document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });

dropAnywhere(); reload(); show(); clearTrials().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
addEventListener('online', async () => { if (!state.server) { await reload(); refresh(); } });
addEventListener('offline', () => toast('You are offline. Everything in your library still opens.'));
