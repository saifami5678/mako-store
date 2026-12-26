import { state, reload } from './api.js';
import { h, icon, toast } from './ui.js';
import * as pages from './pages.js';
import { publishPage, editPage, deskPage } from './publish.js';
import { clearTrials } from './install.js';
import { dropAnywhere } from './open.js';

const main = document.getElementById('main'), nav = document.getElementById('nav'), who = document.getElementById('who'), find = document.getElementById('find');
const LINKS = [['', 'Home', 'home', 'phone'], ['c/games', 'Games'], ['c/learning', 'Learning'], ['c/music', 'Music and art'], ['search', 'Search', 'find', 'phone'], ['library', 'Library', 'lib', 'both'], ['publish', 'Publish', 'up', 'both'], ['account', 'Account', 'me', 'phone']];
nav.append(...LINKS.map(([to, text, i, where]) => h('a', { href: `#/${to}`, class: where || 'wide', 'data-to': to }, i ? icon(i) : null, h('span', {}, text))));

let turn = 0;
async function show(keep) {
  const mine = ++turn, [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?'), [a = '', b = ''] = path.split('/'), q = new URLSearchParams(query).get('q') || '';
  await state.ready; let kids; const had = state.server, page = async () => (a === '' ? pages.home() : a === 'c' ? pages.category(b) : a === 'search' ? pages.search(q) : a === 'app' ? pages.appPage(b) : a === 'library' ? pages.libraryPage() : a === 'get' ? pages.getPage() : a === 'account' ? pages.account() : a === 'publish' ? (b ? editPage(b, new URLSearchParams(query).get('from')) : publishPage()) : a === 'desk' ? deskPage() : a === 'connect' ? pages.connectPage(new URLSearchParams(query).get('server') || '') : pages.missing());
  try { kids = await page().catch((e) => { if (had && !state.server) return page(); throw e; }); }   // the server went away: show the page as it is without one
  catch (e) { kids = [h('h1', {}, 'This page did not open'), h('p', {}, e.message), h('button', { class: 'btn', type: 'button', onclick: () => refresh() }, 'Try again')]; }
  if (mine !== turn) return;
  main.className = `p-${a || 'home'}`; main.replaceChildren(...kids.flat().filter(Boolean)); find.q.value = q;
  who.textContent = state.me ? state.me.name : state.server ? 'Sign in' : 'Account';
  for (const l of nav.children) { const on = l.dataset.to === (a === 'c' ? path : a); if (on) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current'); }
  const t = main.querySelector('h1')?.textContent; document.title = a && t ? `${t} | Mako Store` : 'Mako Store: free games and apps';
  if (!keep) { scrollTo(0, 0); if (turn > 1) main.focus({ preventScroll: true }); if (a === 'search' && matchMedia('(max-width: 760px)').matches && !q) find.q.focus(); }
}
const refresh = () => show(true);
addEventListener('hashchange', () => show()); addEventListener('mako:refresh', refresh);
document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
find.addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/search?q=${encodeURIComponent(find.q.value.trim())}`; find.q.blur(); });
let wait; find.q.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(async () => { if (!location.hash.startsWith('#/search')) return; const v = find.q.value; history.replaceState(null, '', `#/search?q=${encodeURIComponent(v.trim())}`); await show(true); find.q.value = v; }, 180); });
addEventListener('pageshow', (e) => { if (e.persisted) refresh(); });

dropAnywhere(); reload(); show(); clearTrials().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
addEventListener('online', async () => { if (!state.server) { await reload(); refresh(); } });
addEventListener('offline', () => toast('You are offline. Everything in your library still opens.'));
