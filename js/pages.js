// Front page, categories, search, an app's page, the library and settings.
import { state, call, pic, findApp, connect, tidyServer, mem, reload, formLink, signIn, signOut, newToken } from './api.js';
import { h, toast, size, day, stars, capsule, ask, sheet, busy } from './ui.js';
import { install, uninstall, library } from './install.js';
import { CATEGORIES, PLATFORMS } from '../shared/rules.js';
import { machine } from './machine.js';
import * as db from './db.js';
import { openPanel } from './open.js';

const iconOf = (a) => pic(a, a.icon);
const rating = (id) => { const s = state.stats[id]; return s?.ratings ? h('span', { class: 'rate' }, stars(s.rating), `${s.rating} (${s.ratings})`) : null; };
const thisDevice = () => { const u = navigator.userAgent; return /android/i.test(u) ? 'android' : /iphone|ipad|ipod/i.test(u) || (/mac/i.test(u) && navigator.maxTouchPoints > 1) ? 'ios' : /win/i.test(u) ? 'windows' : /mac/i.test(u) ? 'mac' : 'linux'; };
export const openApp = (id) => { location.href = `player.html?id=${encodeURIComponent(id)}`; };

/** The Install button. It fills like a capsule while it works and turns into Open. */
export function getButton(app, have, big) {
  const web = app.builds.web;
  if (app.soon) return h('span', { class: 'soon' }, 'Coming soon');
  if (!web) return h('a', { class: 'btn', href: `#/app/${app.id}` }, 'See downloads');
  const b = h('button', { class: `btn pill ${big ? 'big' : ''}`, type: 'button', 'data-app': app.id });
  const show = (x) => { const update = x && web.sha256 && x.key !== web.sha256; b.textContent = !x ? 'Install' : update ? 'Update' : 'Open'; b.setAttribute('aria-label', `${b.textContent} ${app.name}`); b.classList.toggle('have', !!x && !update); b.onclick = x && !update ? () => openApp(app.id) : go; };
  const go = async () => {
    b.onclick = null; b.classList.add('filling'); const step = (p) => { b.style.setProperty('--p', p); const t = `${Math.round(p * 100)}%`; if (b.textContent !== t) b.textContent = t; }; step(0);
    try { await install(app, step); b.classList.add('pop'); toast(`${app.name} is installed. It now opens without internet.`); if (state.server) call('POST', `api/apps/${app.id}/installed`).catch(() => {}); } catch (e) { toast(e.name === 'QuotaExceededError' ? 'There is not enough space on this device.' : e.message === 'Failed to fetch' ? 'The download stopped. Check your internet and try again.' : e.message); }
    b.classList.remove('filling'); show(await db.get('lib', app.id).catch(() => null)); dispatchEvent(new Event('mako:library'));
  };
  show(have); return b;
}
const card = (app, have, lead) => h('article', { class: `app ${lead ? 'lead' : ''}` },
  h('a', { class: 'shot', href: `#/app/${app.id}`, tabindex: '-1', 'aria-hidden': 'true' }, app.shots?.[0] ? h('img', { src: pic(app, app.shots[0]), alt: '', loading: 'lazy' }) : h('span', { class: `noshot ${app.category}` }, app.icon && h('img', { src: iconOf(app), alt: '', loading: 'lazy' }))),
  h('div', { class: 'meta' }, capsule(app, iconOf(app)), h('div', { class: 'words' }, h('h3', {}, h('a', { href: `#/app/${app.id}` }, app.name)), h('p', {}, app.tagline), rating(app.id)), getButton(app, have)));
const lib = async () => new Map((await db.all('lib').catch(() => [])).map((x) => [x.id, x]));
const grid = async (apps, lead) => { const have = await lib(); return h('div', { class: 'grid' }, apps.map((a, i) => card(a, have.get(a.id), lead && i === 0))); };
const ready = () => state.apps.filter((a) => !a.soon), coming = () => state.apps.filter((a) => a.soon);

let installEvent = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; dispatchEvent(new Event('mako:installable')); });
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function storeButton() {
  if (standalone()) return h('a', { class: 'btn quiet', href: '#/library' }, 'Open my library');
  return h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (installEvent) { const e = installEvent; installEvent = null; e.prompt(); if ((await e.userChoice).outcome === 'accepted') toast('Mako Store is now on this device.'); return; }
    location.hash = '#/get';
  } }, 'Get the store app');
}

export async function home() {
  const apps = ready(), soon = coming();
  return [
    h('section', { class: 'hero' },
      h('div', { class: 'pitch' }, h('h1', {}, 'Turn the handle, find a game'), h('p', {}, 'Everything here is free. Install something once and it opens on this device, even without internet.'), h('div', { class: 'row' }, storeButton(), h('a', { class: 'btn quiet', href: '#/publish' }, 'Publish your own'))),
      machine(apps, iconOf, (a) => { location.hash = `#/app/${a.id}`; })),
    openPanel(),
    h('section', {}, h('h2', {}, 'In the machine now'), apps.length ? await grid(apps, apps.length === 3) : h('p', { class: 'empty' }, 'The machine is empty. Publish the first app.')),
    soon.length ? h('section', {}, h('h2', {}, 'Being made'), h('ul', { class: 'soonlist' }, soon.map((a) => h('li', {}, capsule(a, null, 'empty'), h('div', {}, h('h3', {}, a.name), h('p', {}, a.tagline)))))) : null,
  ];
}
export async function category(key) {
  if (!CATEGORIES[key]) return missing(); const apps = ready().filter((a) => a.category === key);
  return [h('h1', {}, CATEGORIES[key]), apps.length ? await grid(apps) : h('p', { class: 'empty' }, 'Nothing here yet. ', h('a', { href: '#/publish' }, 'Publish the first one'), '.')];
}
export async function search(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const score = (a) => { let s = 0; for (const w of words) { const n = a.name.toLowerCase().includes(w) * 4 + (a.tagline || '').toLowerCase().includes(w) * 2 + `${a.about} ${a.developer} ${CATEGORIES[a.category]}`.toLowerCase().includes(w); if (!n) return 0; s += n; } return s; };
  const hits = words.length ? ready().map((a) => [score(a), a]).filter((x) => x[0]).sort((a, b) => b[0] - a[0]).map((x) => x[1]) : ready();
  return [h('h1', {}, words.length ? `Results for “${q}”` : 'All games and apps'), hits.length ? await grid(hits) : h('p', { class: 'empty' }, 'Nothing matches. Try a shorter word, or ', h('a', { href: '#/search?q=' }, 'see everything'), '.')];
}
export const missing = () => [h('h1', {}, 'This page is not here'), h('p', {}, 'The app may have been taken down, or the link has a mistake.'), h('p', {}, h('a', { class: 'btn', href: '#/' }, 'Go to the front page'))];

export async function appPage(id) {
  const app = findApp(id); if (!app) return missing(); const have = (await lib()).get(id), dev = thisDevice();
  const native = Object.entries(app.builds).filter(([k]) => k !== 'web').sort(([a], [b]) => (b === dev) - (a === dev)), s = state.stats[id], web = app.builds.web;
  const box = h('div', {}); if (state.server) reviews(app, box);
  return [
    h('header', { class: 'apphead' }, capsule(app, iconOf(app), 'huge'), h('div', {}, h('h1', {}, app.name), h('p', { class: 'tag' }, app.tagline), h('p', { class: 'by' }, app.developer ? `By ${app.developer}` : '', rating(id)),
      h('div', { class: 'row' }, getButton(app, have, true), web && h('span', { class: 'note' }, `${size(web.size)}, works on phones and laptops`)))),
    app.shots?.length ? h('div', { class: 'shots', tabindex: '0', role: 'group', 'aria-label': 'Screenshots' }, app.shots.map((x, i) => h('img', { src: pic(app, x), alt: `Screenshot ${i + 1} of ${app.name}`, loading: i > 1 ? 'lazy' : null }))) : null,
    h('div', { class: 'cols' },
      h('div', {}, h('h2', {}, 'About'), ...(app.about || '').split(/\n{2,}/).map((p) => h('p', { class: 'para' }, p)),
        native.length ? h('section', {}, h('h2', {}, 'Download for a computer or phone'), h('ul', { class: 'files' }, native.map(([k, b]) => h('li', {}, h('div', {}, h('strong', {}, PLATFORMS[k].name), h('span', { class: 'note' }, `Version ${b.version}, ${size(b.size)}`)), h('button', { class: 'btn quiet', type: 'button', onclick: () => getNative(app, k, b) }, 'Download'))))) : null, box),
      h('aside', {}, h('dl', {}, ...[['Version', web?.version], ['Updated', app.updated && day(app.updated)], ['Category', CATEGORIES[app.category]], ['Installs', s?.installs || null], ['Internet', app.soon ? null : app.internet ? 'Uses the internet for some parts' : 'Not needed after installing'], ['Safety', app.soon ? null : app.trusted ? 'Made by the store owner' : web ? 'Runs sealed. It cannot see your files or other apps.' : 'Runs outside the store. Checked before it was listed.']].filter((x) => x[1]).flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, String(b))])),
        app.links?.map((l) => h('p', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.label))),
        have ? h('p', {}, h('button', { class: 'link', type: 'button', onclick: () => removeApp(have) }, 'Remove from this device')) : null,
        h('p', {}, h('button', { class: 'link', type: 'button', onclick: () => report(app) }, 'Report a problem')))),
  ];
}
async function getNative(app, k, b) {
  if (!await ask(`Download ${app.name} for ${PLATFORMS[k].name}?`, `This file runs outside the store, so the store cannot limit what it does. Only open it if you trust ${app.developer || 'the person who made it'}.`, 'Download')) return;
  h('a', { href: new URL(b.file, app.base).href, download: '' }).click(); if (state.server) call('POST', `api/apps/${app.id}/installed`).catch(() => {});
}
async function removeApp(x) { if (!await ask(`Remove ${x.name}?`, x.trusted ? 'The app is deleted from this device. You can install it again at any time.' : 'The app and your saved progress in it are deleted from this device.', 'Remove')) return; await uninstall(x.id); toast(`${x.name} is removed.`); dispatchEvent(new Event('mako:refresh')); }
function report(app) {
  if (!state.server) { window.open(formLink('report-app.yml'), '_blank', 'noopener'); return; }
  const why = h('select', { name: 'why', required: true }, h('option', { value: 'copied' }, 'It uses work that belongs to someone else'), h('option', { value: 'harmful' }, 'It is harmful or not suitable'), h('option', { value: 'broken' }, 'It does not work'), h('option', { value: 'other' }, 'Something else')), text = h('textarea', { rows: 4, maxlength: 1500 });
  const go = h('button', { class: 'btn', type: 'button', onclick: () => busy(go, 'Sending…', async () => { await call('POST', `api/apps/${app.id}/report`, { reason: why.value, text: text.value }); d.close(); toast('Thank you. The store owner will look at it.'); }) }, 'Send report');
  const d = sheet(`Report ${app.name}`, h('label', {}, 'What is wrong?', why), h('label', {}, 'Tell us more', text), h('div', { class: 'row' }, go, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Cancel')));
}
async function reviews(app, box) {
  let r; try { r = await call('GET', `api/apps/${app.id}/reviews`); } catch { return; } const mine = r.reviews.find((x) => x.mine); let n = mine?.stars || 0;
  const pickers = [1, 2, 3, 4, 5].map((i) => h('button', { type: 'button', class: 'star', 'aria-label': `${i} star${i > 1 ? 's' : ''}`, onclick: () => { n = i; paint(); } })), paint = () => pickers.forEach((p, i) => { p.classList.toggle('on', i < n); p.setAttribute('aria-pressed', i + 1 === n); }); paint();
  const text = h('textarea', { rows: 3, maxlength: 600, 'aria-label': 'Your review', placeholder: 'What did you think?' }); text.value = mine?.text || '';
  const save = h('button', { class: 'btn', type: 'button', onclick: () => busy(save, 'Saving…', async () => { if (!n) throw new Error('Choose 1 to 5 stars first.'); await call('PUT', `api/apps/${app.id}/review`, { stars: n, text: text.value }); toast('Your review is saved.'); reviews(app, box); }) }, mine ? 'Update review' : 'Save review');
  box.replaceChildren(h('h2', {}, 'Ratings'), state.me ? h('div', { class: 'myreview' }, h('div', { class: 'pick' }, pickers), text, save) : h('p', {}, h('a', { href: '#/account' }, 'Sign in'), ' to rate this app.'),
    h('ul', { class: 'reviews' }, r.reviews.map((x) => h('li', {}, h('div', {}, h('strong', {}, x.name), stars(x.stars), h('span', { class: 'note' }, day(x.created))), x.text && h('p', {}, x.text), x.key || x.mine ? h('button', { class: 'link', type: 'button', onclick: async () => { await call('DELETE', `api/apps/${app.id}/review${x.mine ? '' : '/' + x.key}`); reviews(app, box); } }, 'Delete') : null))));
}

export async function libraryPage() {
  const mine = await library().catch(() => []); if (!mine.length) return [h('h1', {}, 'My library'), h('p', { class: 'empty' }, 'Nothing is installed yet. Install something and it stays here, ready to open without internet.'), h('p', {}, h('a', { class: 'btn', href: '#/' }, 'Find something')), openPanel()];
  const est = await navigator.storage?.estimate?.().catch(() => null);
  return [h('h1', {}, 'My library'), h('ul', { class: 'library' }, mine.map((x) => { const a = findApp(x.id), update = a?.builds.web?.sha256 && a.builds.web.sha256 !== x.key;
    return h('li', {}, h('button', { class: 'openit', type: 'button', onclick: () => openApp(x.id), 'aria-label': `Open ${x.name}` }, capsule(x, x.icon, 'big')), h('div', {}, h('h2', {}, x.name), h('p', { class: 'note' }, x.mine ? `From your files, ${size(x.size)}` : `Version ${x.version}, ${size(x.size)}`), h('div', { class: 'row' }, h('button', { class: 'btn pill have', type: 'button', onclick: () => openApp(x.id) }, 'Open'), update ? getButton(a, x) : null, x.mine ? h('a', { href: `#/publish/new?from=${encodeURIComponent(x.id)}` }, 'Publish it') : null, h('button', { class: 'link', type: 'button', onclick: () => removeApp(x) }, 'Remove')))); })),
    openPanel(), est?.usage ? h('p', { class: 'note' }, `The store uses ${size(est.usage)} on this device.`) : null];
}

export function getPage() {
  const d = thisDevice(), here = { ios: 0, android: 1 }[d] ?? 2;
  const ways = [['iPhone and iPad', ['Open this page in Safari.', 'Tap the Share button.', 'Choose “Add to Home Screen”, then “Add”.']], ['Android', ['Open this page in Chrome.', 'Tap the menu with three dots.', 'Choose “Add to Home screen” or “Install app”.']], ['Windows, Mac and Linux', ['Open this page in Edge or Chrome.', 'Press the install icon at the right end of the address bar.', 'Choose “Install”. The store opens in its own window.']]];
  ways.unshift(...ways.splice(here, 1));
  return [h('h1', {}, 'Get the store app'), h('p', { class: 'lede' }, 'The store installs from this page. Nothing to download first, and it needs no app store.'),
    standalone() ? h('p', { class: 'empty' }, 'You are using the store app now.') : null, h('div', { class: 'ways' }, ways.map(([n, steps], i) => h('section', { class: i ? '' : 'here' }, h('h2', {}, n), i ? null : h('p', { class: 'note' }, 'This looks like your device'), h('ol', {}, steps.map((s) => h('li', {}, s))))))];
}

export function account() {
  const refresh = () => dispatchEvent(new Event('mako:refresh'));
  const server = h('section', { class: 'narrow' }, h('h2', {}, 'Server'), state.server ? h('p', {}, 'Connected to ', h('strong', {}, new URL(state.server).host), '.') : h('p', {}, 'The personal server is off, so accounts and ratings are resting. Installing and playing still work.'), serverForm(refresh));
  if (!state.server) return [h('h1', {}, 'Account'), server];
  if (state.me) {
    const old = h('input', { type: 'password', autocomplete: 'current-password' }), next = h('input', { type: 'password', autocomplete: 'new-password' });
    const save = h('button', { class: 'btn', type: 'button', onclick: () => busy(save, 'Saving…', async () => { newToken((await call('POST', 'api/password', { old: old.value, new: next.value })).token); old.value = next.value = ''; toast('Your password is changed.'); }) }, 'Change password');
    return [h('h1', {}, state.me.name), h('p', {}, state.me.role === 'owner' ? 'You own this store.' : 'You are signed in.'), h('div', { class: 'row' }, state.me.role === 'owner' ? h('a', { class: 'btn', href: '#/desk' }, 'Open the review desk') : null, h('a', { class: 'btn quiet', href: '#/publish' }, 'My published apps'), h('button', { class: 'btn quiet', type: 'button', onclick: async () => { await signOut(); refresh(); } }, 'Sign out')),
      h('section', { class: 'narrow' }, h('h2', {}, 'Password'), h('label', {}, 'Current password', old), h('label', {}, 'New password', next), save), server,
      state.me.role === 'owner' ? null : h('section', { class: 'narrow' }, h('h2', {}, 'Delete account'), h('p', {}, 'This deletes your account, your published apps and your reviews.'), h('button', { class: 'btn quiet', type: 'button', onclick: async () => { if (await ask('Delete your account?', 'Your published apps and reviews are deleted too. This cannot be undone.', 'Delete account')) try { await call('DELETE', 'api/me'); await signOut(); await reload(); refresh(); } catch (e) { toast(e.message); } } }, 'Delete account'))];
  }
  const name = h('input', { name: 'name', autocomplete: 'username', maxlength: 24, required: true }), pass = h('input', { type: 'password', autocomplete: 'current-password', required: true }), code = h('input', { autocomplete: 'off' });
  let making = state.needsOwner; const go = h('button', { class: 'btn', type: 'submit' }), flip = h('button', { class: 'link', type: 'button', onclick: () => { making = !making; paint(); } }), title = h('h1', {}), help = h('p', { class: 'note' }), ownerBox = h('label', {}, 'Owner code', h('span', { class: 'note' }, 'Shown in the server window. Leave it empty if this is not your store.'), code);
  const paint = () => { title.textContent = making ? 'Create account' : 'Sign in'; go.textContent = title.textContent; flip.textContent = making ? 'I already have an account' : 'I need an account'; ownerBox.hidden = !(making && state.needsOwner); pass.autocomplete = making ? 'new-password' : 'current-password'; help.textContent = making ? 'Use a nickname, not your full name. The store does not ask for an email address, so keep your password somewhere safe.' : ''; }; paint();
  const form = h('form', { class: 'narrow', onsubmit: (e) => { e.preventDefault(); busy(go, 'One moment…', async () => { await signIn(making ? 'signup' : 'signin', { name: name.value, password: pass.value, ...(making && code.value ? { ownerCode: code.value } : {}) }); state.needsOwner &&= state.me.role !== 'owner'; toast(`Hello, ${state.me.name}.`); refresh(); }); } }, title, help, h('label', {}, 'Name', name), h('label', {}, 'Password', pass), ownerBox, h('div', { class: 'row' }, go, flip));
  return [form, server];
}
function serverForm(refresh) {
  const input = h('input', { type: 'text', inputmode: 'url', placeholder: 'https://…', value: mem.get('mako.server') || '', autocapitalize: 'off', spellcheck: 'false' });
  const go = h('button', { class: 'btn quiet', type: 'submit' }, 'Connect');
  return h('details', {}, h('summary', {}, 'Use another server'), h('form', { onsubmit: (e) => { e.preventDefault(); busy(go, 'Connecting…', async () => {
    if (!input.value.trim()) { mem.set('mako.server', null); state.server = null; state.me = null; await reload(); refresh(); return; }
    const u = tidyServer(input.value.trim()); if (!u || !await connect(u)) throw new Error('No Mako Store server answered at that address.'); mem.set('mako.server', u); await reload(); toast('Connected.'); refresh(); }); } }, h('label', {}, 'Server address', h('span', { class: 'note' }, 'Leave it empty to go back to normal.'), input), go));
}
export async function connectPage(raw) {
  const u = tidyServer(raw); if (!u) return missing();
  const go = h('button', { class: 'btn', type: 'button', onclick: () => busy(go, 'Connecting…', async () => { if (!await connect(u)) throw new Error('That server did not answer. Check that it is switched on.'); mem.set('mako.server', u); await reload(); location.hash = '#/'; }) }, 'Connect');
  return [h('h1', {}, 'Connect to this server?'), h('p', {}, 'The store will use accounts, ratings and apps from ', h('strong', {}, new URL(u).host), '. Only connect if you know the person who sent you this link.'), h('div', { class: 'row' }, go, h('a', { class: 'btn quiet', href: '#/' }, 'Cancel'))];
}
