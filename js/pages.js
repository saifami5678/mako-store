// Discover, categories, search, an app's page, the library and settings.
import { state, call, pic, findApp, connect, tidyServer, mem, reload, formLink, hasServer, signIn, signOut, newToken } from './api.js';
import { h, toast, size, day, stars, tile, icon, ask, sheet, busy, span, ago } from './ui.js';
import { uninstall, library as installed } from './install.js';
import { jobs, startInstall } from './jobs.js';
import { syncing, syncAll, backUp, bringBack } from './saves.js';
import { CATEGORIES, PLATFORMS } from '../shared/rules.js';
import { iconOf, ready, rating, openApp, needsUpdate, getButton, library, browse, downloads, pins, togglePin } from './parts.js';
import { surprise, looks } from './palette.js';
import { openPanel } from './open.js';

const thisDevice = () => { const u = navigator.userAgent; return /android/i.test(u) ? 'android' : /iphone|ipad|ipod/i.test(u) || (/mac/i.test(u) && navigator.maxTouchPoints > 1) ? 'ios' : /win/i.test(u) ? 'windows' : /mac/i.test(u) ? 'mac' : 'linux'; };
let installEvent = null; addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
export async function getStore() { if (!installEvent) { location.hash = '#/get'; return; } const e = installEvent; installEvent = null; e.prompt(); if ((await e.userChoice).outcome === 'accepted') toast('Mako Store is now on this device.'); }

/** Soft light behind a picture, made from the picture's own colours. */
function glow(src) { const c = h('canvas', { class: 'glow', 'aria-hidden': 'true' }); c.width = 24; c.height = 14; const i = new Image(); i.onload = () => { c.getContext('2d').drawImage(i, 0, 0, 24, 14); c.classList.add('on'); }; if (src) i.src = src; return c; }

function spotlight(apps, have) {
  const list = apps.filter((a) => a.shots?.length).slice(0, 5); if (!list.length) return null; const box = h('section', { class: 'spot', 'aria-label': 'Featured' });
  const show = (n) => { const a = list[n], src = pic(a, a.shots[0]);
    box.replaceChildren(glow(src), h('div', { class: 'stext' }, tile(a, iconOf(a), 'big'), h('h2', {}, a.name), h('p', { class: 'lede' }, a.tagline), h('p', { class: 'note' }, [a.builds.web && size(a.builds.web.size), a.internet ? 'some parts use the internet' : 'works fully offline'].filter(Boolean).join(', ')), h('div', { class: 'row' }, getButton(a, have.get(a.id), true), h('a', { class: 'btn quiet', href: `#/app/${a.id}` }, 'Details'))),
      h('a', { class: 'sshot', href: `#/app/${a.id}`, tabindex: '-1', 'aria-hidden': 'true' }, h('img', { src, alt: '' })),
      h('div', { class: 'spick' }, list.length > 1 ? list.map((x, i) => h('button', { type: 'button', 'aria-label': `Show ${x.name}`, title: x.name, 'aria-pressed': String(i === n), onclick: async () => { have = await library(); show(i); box.querySelectorAll('.spick button')[i].focus({ preventScroll: true }); } }, tile(x, iconOf(x), 'small'))) : null, h('button', { type: 'button', class: 'any', onclick: surprise }, icon('any'), 'Surprise me'))); };
  show(0); return box;
}
export async function home() {
  const apps = ready(), soon = state.apps.filter((a) => a.soon), have = await library(), recent = [...have.values()].filter((x) => !x.trial && x.opened).sort((a, b) => b.opened - a.opened).slice(0, 4);
  return [h('div', { class: 'hello' }, h('h1', {}, 'Discover'), h('p', { class: 'note' }, 'Free games and apps. Install one once and it opens without internet.'), standalone() ? null : h('button', { type: 'button', class: 'btn quiet', onclick: getStore }, icon('get'), 'Get the store app')), spotlight(apps, have),
    recent.length ? h('section', {}, h('h2', {}, 'Continue'), h('ul', { class: 'recent' }, recent.map((x) => h('li', {}, h('button', { type: 'button', onclick: () => openApp(x.id), 'aria-label': `Continue ${x.name}` }, tile(x, x.icon), h('span', {}, h('strong', {}, x.name), h('small', {}, x.time >= 60 ? `${span(x.time)} so far, ${ago(x.opened)}` : `Opened ${ago(x.opened)}`))))))) : null,
    apps.length ? await browse(apps) : h('p', { class: 'note' }, 'There are no apps yet. Publish the first one.'), openPanel(),
    soon.length ? h('section', {}, h('h2', {}, 'Being made'), h('ul', { class: 'soonlist' }, soon.map((a) => h('li', {}, tile(a, null), h('div', {}, h('h3', {}, a.name), h('p', { class: 'note' }, a.tagline), a.early ? h('p', {}, h('a', { href: a.early, target: '_blank', rel: 'noopener' }, 'Play the early version'), h('span', { class: 'note' }, ' in the browser, best on a computer')) : null))))) : null];
}
export async function category(key) {
  if (!CATEGORIES[key]) return missing(); const apps = ready().filter((a) => a.category === key);
  return [h('h1', {}, CATEGORIES[key]), apps.length ? await browse(apps, { filter: false, title: '' }) : h('p', { class: 'note' }, 'Nothing here yet. ', h('a', { href: '#/publish' }, 'Publish the first one'), '.')];
}
export async function search(q) {
  const box = h('input', { type: 'search', value: q, placeholder: 'Search games and apps', 'aria-label': 'Search games and apps', autocomplete: 'off' }), out = h('div', { class: 'results' });
  const paint = async (text) => { const words = text.toLowerCase().split(/\s+/).filter(Boolean), score = (a) => { let s = 0; for (const w of words) { const n = a.name.toLowerCase().includes(w) * 4 + (a.tagline || '').toLowerCase().includes(w) * 2 + `${a.about} ${a.developer} ${CATEGORIES[a.category]}`.toLowerCase().includes(w); if (!n) return 0; s += n; } return s; };
    const hits = words.length ? ready().map((a) => [score(a), a]).filter((x) => x[0]).sort((a, b) => b[0] - a[0]).map((x) => x[1]) : ready(); out.replaceChildren(hits.length ? await browse(hits, { title: '', keepOrder: words.length > 0 }) : h('p', { class: 'note' }, 'Nothing matches. Try a shorter word.')); };
  let wait; box.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(() => { history.replaceState(null, '', `#/search?q=${encodeURIComponent(box.value.trim())}`); paint(box.value); }, 160); }); await paint(q);
  return [h('h1', {}, 'Search'), h('form', { class: 'bigfind', role: 'search', onsubmit: (e) => { e.preventDefault(); box.blur(); } }, icon('find'), box), out];
}
export const missing = () => [h('h1', {}, 'This page is not here'), h('p', {}, 'The app may have been taken down, or the link has a mistake.'), h('p', {}, h('a', { class: 'btn', href: '#/' }, 'Go to Discover'))];

function viewer(app, list, n) {
  const img = h('img', { alt: '' }), say = h('p', { class: 'note', role: 'status' }), show = (i) => { n = (i + list.length) % list.length; img.src = list[n]; img.alt = `Screenshot ${n + 1} of ${app.name}`; say.textContent = `${n + 1} of ${list.length}`; };
  const d = h('dialog', { class: 'viewer', 'aria-label': `Screenshots of ${app.name}` }, img, h('div', { class: 'vbar' }, list.length > 1 ? h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Previous', onclick: () => show(n - 1) }, icon('prev')) : null, say, list.length > 1 ? h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Next', onclick: () => show(n + 1) }, icon('next')) : null, h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Close', onclick: () => d.close() }, icon('shut'))));
  d.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') show(n + 1); if (e.key === 'ArrowLeft') show(n - 1); }); d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); d.addEventListener('close', () => d.remove()); show(n); document.body.append(d); d.showModal();
}
function pinButton(app) { const b = h('button', { type: 'button', class: 'iconbtn', onclick: () => { paint(togglePin(app.id)); } }, icon('pin')), paint = (on) => { b.setAttribute('aria-pressed', String(on)); b.title = on ? 'Unpin from the side menu' : 'Pin to the side menu'; b.setAttribute('aria-label', b.title); }; paint(pins().includes(app.id)); return b; }
/** What changed, version by version. */
function news(app) {
  const l = (app.history || []).filter((v) => v.notes || v.platform === 'web'), now = l.find((v) => v.notes); if (!now) return null; const line = (v) => h('li', {}, h('p', { class: 'note' }, `Version ${v.version}${v.platform === 'web' ? '' : ` for ${PLATFORMS[v.platform]?.name}`}, ${day(v.date)}`), v.notes ? h('p', { class: 'para' }, v.notes) : null), old = l.filter((v) => v !== now);
  return h('section', {}, h('h2', {}, 'What is new'), h('ul', { class: 'news' }, line(now)), old.length ? h('details', {}, h('summary', {}, 'Earlier versions'), h('ul', { class: 'news' }, old.map(line))) : null);
}
export async function maker(name) {
  const apps = ready().filter((a) => a.developer === name); if (!apps.length) return missing(); const rated = apps.map((a) => state.stats[a.id]).filter((s) => s?.ratings), n = rated.reduce((t, s) => t + s.ratings, 0);
  return [h('header', { class: 'makerhead' }, h('span', { class: 'face', 'aria-hidden': 'true' }, name[0].toUpperCase()), h('div', {}, h('h1', {}, name), h('p', { class: 'note' }, `${apps.length} app${apps.length === 1 ? '' : 's'}${n ? `, rated ${(rated.reduce((t, s) => t + s.rating * s.ratings, 0) / n).toFixed(1)} of 5` : ''}`))), await browse(apps, { filter: false, title: '' })];
}
const access = (app) => { const own = app.trusted, l = [['net', 'Internet', app.internet ? 'Uses it for some parts' : 'Not needed'], ['cam', 'Camera and microphone', own ? 'Asks you first' : 'Off'], ['lock', 'Your files and other apps', own ? 'Only files you choose' : 'Cannot see them'], ['save', 'Your progress', syncing() && (!own || app.saves) ? 'Saved here and in your account' : 'Saved on this device']]; return h('ul', { class: 'access' }, l.map(([i, a, b]) => h('li', {}, icon(i), h('span', {}, a, h('small', {}, b))))); };

export async function appPage(id) {
  const app = findApp(id); if (!app) return missing(); const all = await library(), have = all.get(id), dev = thisDevice(), web = app.builds.web, s = state.stats[id];
  const native = Object.entries(app.builds).filter(([k]) => k !== 'web').sort(([a], [b]) => (b === dev) - (a === dev)), pics = (app.shots || []).map((x) => pic(app, x)), box = h('div', {}); if (state.server) reviews(app, box);
  const more = ready().filter((a) => a.id !== id).sort((a, b) => (b.category === app.category) - (a.category === app.category)).slice(0, 3), url = `${location.href.split('#')[0]}#/app/${id}`;
  const share = async () => { try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: app.name, text: app.tagline, url }); else { await navigator.clipboard.writeText(url); toast('The link is copied.'); } } catch (e) { if (e.name !== 'AbortError') sheet('Share this link', h('input', { value: url, readonly: 'true', 'aria-label': 'Link' })); } };
  let big = null; const thumbs = pics.map((src, i) => h('button', { type: 'button', 'aria-label': `Screenshot ${i + 1}`, 'aria-pressed': String(!i), onclick: () => { big.firstChild.src = src; big.dataset.n = i; thumbs.forEach((t, k) => t.setAttribute('aria-pressed', String(k === i))); } }, h('img', { src, alt: '', loading: 'lazy' })));
  if (pics.length) big = h('button', { type: 'button', class: 'bigshot', 'data-n': 0, 'aria-label': 'Look at the screenshots in full size', onclick: () => viewer(app, pics, +big.dataset.n) }, h('img', { src: pics[0], alt: '' }));
  return [
    h('header', { class: 'apphead' }, glow(pics[0] || iconOf(app)), tile(app, iconOf(app), 'huge'), h('div', { class: 'who' }, h('h1', {}, app.name), h('p', { class: 'lede' }, app.tagline), h('p', { class: 'by' }, app.developer ? h('span', {}, 'By ', h('a', { href: `#/by/${encodeURIComponent(app.developer)}` }, app.developer)) : null, rating(id))), h('div', { class: 'row' }, getButton(app, have, true), app.soon ? null : pinButton(app), h('button', { type: 'button', class: 'iconbtn', title: 'Share', 'aria-label': `Share ${app.name}`, onclick: share }, icon('share')))),
    h('div', { class: 'cols' }, h('div', {}, pics.length ? h('section', { class: 'gallery' }, big, pics.length > 1 ? h('div', { class: 'thumbrow' }, thumbs) : null) : null,
      h('section', {}, h('h2', {}, 'About'), ...(app.about || '').split(/\n{2,}/).map((p) => h('p', { class: 'para' }, p)), app.links?.map((l) => h('p', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.label)))),
      news(app), native.length ? h('section', {}, h('h2', {}, 'Download for a computer or phone'), h('ul', { class: 'files' }, native.map(([k, b]) => h('li', {}, h('div', {}, h('strong', {}, PLATFORMS[k].name), h('span', { class: 'note' }, `Version ${b.version}, ${size(b.size)}`)), h('button', { class: 'btn quiet', type: 'button', onclick: () => getNative(app, k, b) }, 'Download'))))) : null, box),
    h('aside', {}, web ? h('section', { class: 'panel' }, h('h2', {}, 'What it can use'), access(app), h('p', { class: 'note' }, app.trusted ? 'Made by the store owner.' : 'It runs sealed off from the rest of your device.')) : app.soon ? null : h('section', { class: 'panel' }, h('h2', {}, 'Runs outside the store'), h('p', { class: 'note' }, 'The store cannot limit a program like this. It was checked before it was listed.')),
      h('section', { class: 'panel' }, h('h2', {}, 'Details'), h('dl', {}, ...[['Version', web?.version], ['Size', web && size(web.size)], ['Updated', app.updated && day(app.updated)], ['Category', CATEGORIES[app.category]], ['Installs', s?.installs || null], ['Works on', web ? 'Phones and laptops' : native.map(([k]) => PLATFORMS[k].name).join(', ')], ['Time played', have?.time >= 60 ? span(have.time) : null]].filter((x) => x[1]).flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, String(b))]))),
      h('div', { class: 'sidelinks' }, have ? h('button', { class: 'link', type: 'button', onclick: () => removeApp(have) }, 'Remove from this device') : null, h('button', { class: 'link', type: 'button', onclick: () => report(app) }, 'Report a problem')))),
    more.length ? h('section', {}, h('h2', {}, 'More to try'), h('ul', { class: 'recent' }, more.map((a) => h('li', {}, h('a', { href: `#/app/${a.id}` }, tile(a, iconOf(a)), h('span', {}, h('strong', {}, a.name), h('small', {}, a.tagline))))))) : null,
  ];
}
async function getNative(app, k, b) {
  if (!await ask(`Download ${app.name} for ${PLATFORMS[k].name}?`, `This file runs outside the store, so the store cannot limit what it does. Only open it if you trust ${app.developer || 'the person who made it'}.`, 'Download')) return;
  h('a', { href: new URL(b.file, app.base).href, download: '' }).click(); if (state.server) call('POST', `api/apps/${app.id}/installed`).catch(() => {});
}
async function removeApp(x) { if (!await ask(`Remove ${x.name}?`, x.trusted ? 'The app is deleted from this device. You can install it again at any time.' : 'The app and your saved progress in it are deleted from this device.', 'Remove')) return; await uninstall(x.id); toast(`${x.name} is removed.`); dispatchEvent(new Event('mako:refresh')); }
function report(app) {
  if (!state.server) { window.open(`${formLink('report-app.yml', `[Report] ${app.name}`)}&app=${encodeURIComponent(app.name)}`, '_blank', 'noopener'); return; }
  const why = h('select', { name: 'why', required: true }, h('option', { value: 'copied' }, 'It uses work that belongs to someone else'), h('option', { value: 'harmful' }, 'It is harmful or not suitable'), h('option', { value: 'broken' }, 'It does not work'), h('option', { value: 'other' }, 'Something else')), text = h('textarea', { rows: 4, maxlength: 1500 });
  const go = h('button', { class: 'btn', type: 'button', onclick: () => busy(go, 'Sending…', async () => { await call('POST', `api/apps/${app.id}/report`, { reason: why.value, text: text.value }); d.close(); toast('Thank you. The store owner will look at it.'); }) }, 'Send report');
  const d = sheet(`Report ${app.name}`, h('label', {}, 'What is wrong?', why), h('label', {}, 'Tell us more', text), h('div', { class: 'row' }, go, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Cancel')));
}
function answer(app, x, then) { const t = h('textarea', { rows: 4, maxlength: 600 }); t.value = x.reply || ''; const go = h('button', { class: 'btn', type: 'button', onclick: () => busy(go, 'Saving…', async () => { await call('PUT', `api/apps/${app.id}/reply/${x.key}`, { text: t.value }); d.close(); then(); }) }, 'Save reply'), d = sheet(`Reply to ${x.name}`, h('label', {}, 'Everyone can read this', t), h('div', { class: 'row' }, go, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Cancel'))); }
async function reviews(app, box) {
  let r; try { r = await call('GET', `api/apps/${app.id}/reviews`); } catch { return; } const mine = r.reviews.find((x) => x.mine); let n = mine?.stars || 0;
  const pickers = [1, 2, 3, 4, 5].map((i) => h('button', { type: 'button', class: 'star', 'aria-label': `${i} star${i > 1 ? 's' : ''}`, onclick: () => { n = i; paint(); } })), paint = () => pickers.forEach((p, i) => { p.classList.toggle('on', i < n); p.setAttribute('aria-pressed', i + 1 === n); }); paint();
  const text = h('textarea', { rows: 3, maxlength: 600, 'aria-label': 'Your review', placeholder: 'What did you think?' }); text.value = mine?.text || '';
  const save = h('button', { class: 'btn', type: 'button', onclick: () => busy(save, 'Saving…', async () => { if (!n) throw new Error('Choose 1 to 5 stars first.'); await call('PUT', `api/apps/${app.id}/review`, { stars: n, text: text.value }); toast('Your review is saved.'); reviews(app, box); }) }, mine ? 'Update review' : 'Save review');
  box.replaceChildren(h('h2', {}, 'Ratings'), r.canReply ? h('p', {}, h('a', { href: `#/publish/${app.id}/stats` }, 'See how this app is doing')) : state.me ? h('div', { class: 'myreview' }, h('div', { class: 'pick' }, pickers), text, save) : h('p', {}, h('a', { href: '#/account' }, 'Sign in'), ' to rate this app.'),
    h('ul', { class: 'reviews' }, r.reviews.map((x) => h('li', {}, h('div', {}, h('strong', {}, x.name), stars(x.stars), h('span', { class: 'note' }, day(x.created))), x.text && h('p', {}, x.text), x.reply ? h('blockquote', {}, h('span', { class: 'note' }, `${app.developer} replied`), h('br'), x.reply) : null, r.canReply && x.key ? h('button', { class: 'link', type: 'button', onclick: () => answer(app, x, () => reviews(app, box)) }, x.reply ? 'Change reply' : 'Reply') : null, ' ', (x.key && state.me?.role === 'owner') || x.mine ? h('button', { class: 'link', type: 'button', onclick: async () => { await call('DELETE', `api/apps/${app.id}/review${x.mine ? '' : '/' + x.key}`); reviews(app, box); } }, 'Delete') : null))));
}

export async function libraryPage() {
  const mine = await installed().catch(() => []), est = await navigator.storage?.estimate?.().catch(() => null), old = mine.filter(needsUpdate), total = mine.reduce((n, x) => n + x.size, 0);
  if (!mine.length) return [h('h1', {}, 'My library'), downloads(), jobs.size ? null : h('p', { class: 'lede' }, 'Nothing is installed yet. Whatever you install stays here, ready to open without internet.'), h('p', {}, h('a', { class: 'btn', href: '#/' }, 'Find something')), openPanel()];
  const all = h('button', { class: 'btn', type: 'button', onclick: () => { all.disabled = true; for (const x of old) startInstall(findApp(x.id)); } }, `Update all (${old.length})`);
  return [h('div', { class: 'libhead' }, h('div', {}, h('h1', {}, 'My library'), h('p', { class: 'note' }, `${mine.length} app${mine.length === 1 ? '' : 's'}, ${size(total)}`)), old.length ? all : null), downloads(),
    est?.quota ? h('div', { class: 'meter' }, h('div', { class: 'bar', role: 'img', 'aria-label': `${size(est.usage)} used of ${size(est.quota)} this device allows` }, h('span', { style: `width:${Math.max(0.6, est.usage / est.quota * 100).toFixed(2)}%` })), h('p', { class: 'note' }, `${size(est.usage)} used of the ${size(est.quota)} this device allows`)) : null,
    h('ul', { class: 'library' }, mine.map((x) => { const a = findApp(x.id), up = needsUpdate(x);
      return h('li', {}, tile(x, x.icon), h('div', { class: 'words' }, h('h2', {}, a ? h('a', { href: `#/app/${x.id}` }, x.name) : x.name), h('p', { class: 'note' }, x.mine ? `From your files, ${size(x.size)}` : `Version ${x.version}, ${size(x.size)}`)), h('span', { class: 'cell' }, x.opened ? `Opened ${ago(x.opened)}` : 'Not opened yet'), h('span', { class: 'cell' }, x.time >= 60 ? `${span(x.time)} played` : ''),
        h('div', { class: 'acts' }, x.mine ? h('a', { class: 'link', href: `#/publish/new?from=${encodeURIComponent(x.id)}` }, 'Publish it') : null, h('button', { class: 'link', type: 'button', 'aria-label': `Remove ${x.name}`, onclick: () => removeApp(x) }, 'Remove'), up ? getButton(a, x, true) : h('button', { class: 'btn soft get', type: 'button', onclick: () => openApp(x.id), 'aria-label': `Open ${x.name}` }, 'Open'))); })), h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: mem.get('mako.auto') === 'on', onchange: (e) => { mem.set('mako.auto', e.target.checked ? 'on' : null); if (e.target.checked) for (const x of old) startInstall(findApp(x.id)); } }), h('span', {}, 'Update apps by themselves', h('span', { class: 'note' }, 'Checked each time the store opens. It waits while data saving is on.'))), openPanel()];
}

export function getPage() {
  const d = thisDevice(), here = { ios: 0, android: 1 }[d] ?? 2;
  const ways = [['iPhone and iPad', ['Open this page in Safari.', 'Tap the Share button.', 'Choose “Add to Home Screen”, then “Add”.']], ['Android', ['Open this page in Chrome.', 'Tap the menu with three dots.', 'Choose “Add to Home screen” or “Install app”.']], ['Windows, Mac and Linux', ['Open this page in Edge or Chrome.', 'Press the install icon at the right end of the address bar.', 'Choose “Install”. The store opens in its own window.']]];
  ways.unshift(...ways.splice(here, 1));
  return [h('h1', {}, 'Get the store app'), h('p', { class: 'lede' }, 'The store installs from this page. Nothing to download first, and it needs no app store.'),
    standalone() ? h('p', { class: 'empty' }, 'You are using the store app now.') : null, h('div', { class: 'ways' }, ways.map(([n, steps], i) => h('section', { class: i ? '' : 'here' }, h('h2', {}, n), i ? null : h('p', { class: 'note' }, 'This looks like your device'), h('ol', {}, steps.map((s) => h('li', {}, s))))))];
}

/** What everyone who uses the store may expect, and what the store keeps about them. */
export function rulesPage() {
  const list = (...x) => h('ul', { class: 'plain' }, x.filter(Boolean).map((t) => h('li', {}, t))), part = (title, ...kids) => h('section', { class: 'read' }, h('h2', {}, title), ...kids), form = (t, text) => h('a', { href: formLink(t), target: '_blank', rel: 'noopener' }, text), on = !!state.server;
  return [h('h1', {}, 'Rules and privacy'), h('p', { class: 'lede' }, 'Short, and in plain words.'),
    part('If you publish something', list('You made it, or you are allowed to share everything in it. That includes pictures, music and characters.', 'Nothing harmful, hateful or sexual, and nothing that tricks people.', 'It does not ask for passwords or personal details.', 'Do not put your full name, school or address in it, or in the text around it.', 'It stays yours. You let this store show it and give it away for free, until you take it back.')),
    part('If something is wrong', h('p', {}, 'Every app has a “Report” link on its page. If somebody uses your work, use it too. The owner takes the app down first and then looks into it.')),
    part('What stays on your device', list('The games you install, your progress, and the files you open with “Open a file”.', 'The store has no ads and no trackers.')),
    part('What others can see', list('The store is a website on GitHub, so GitHub sees that your device visits it. The first Python game gets Python from a service called jsDelivr.', 'Uploading or reporting through GitHub is public, together with your GitHub name.', on ? 'With an account, people see your name, your reviews and the apps you published.' : null, 'Games run sealed off from the store and from each other. A game can only use the internet if its page says so.')),
    on ? part('What the server keeps', list('Your name, and your password in a form that cannot be read back. No email address.', 'Your reviews, your uploads, and your progress if “Carry on across my devices” is on.', 'How often each app is installed, without names.')) : null,
    part('Take it back', list(on ? h('span', {}, 'Delete your account under ', h('a', { href: '#/account' }, 'Account'), '. Your apps, reviews and saved progress go with it.') : null, h('span', {}, 'To remove a game you sent through GitHub, write that under your post there, or ', form('report-app.yml', 'send a note'), '.'), 'Remove a game from your library, and its files are gone from the device.'))].flat();
}

export function account() {
  const refresh = () => dispatchEvent(new Event('mako:refresh'));
  const server = h('section', { class: 'narrow' }, h('h2', {}, 'Server'), state.server ? h('p', {}, 'Connected to ', h('strong', {}, new URL(state.server).host), '.') : h('p', {}, hasServer() ? 'The server does not answer right now, so accounts and ratings are resting. Installing and playing still work.' : 'This store works without accounts. What you install and play stays on this device.'), serverForm(refresh));
  const restore = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Save file', onchange: async (e) => { try { const n = await bringBack(e.target.files[0]); toast(n ? 'Your saves are back.' : 'There was nothing to bring back in that file.'); } catch (err) { toast(err.message); } e.target.value = ''; } });
  const saves = h('section', { class: 'narrow' }, h('h2', {}, 'Saves'), state.me ? h('label', { class: 'tick' }, h('input', { type: 'checkbox', checked: mem.get('mako.sync') !== 'off', onchange: (e) => { mem.set('mako.sync', e.target.checked ? null : 'off'); if (syncing()) syncAll(); } }), h('span', {}, 'Carry on across my devices', h('span', { class: 'note' }, 'Your progress is kept in your account, so another device goes on where you stopped.'))) : h('p', { class: 'note' }, state.server ? 'Sign in to carry on where you stopped on another device. You can also keep a copy in a file.' : 'Your progress stays on this device. Keep a copy in a file, or take that file to another device.'), h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn quiet', onclick: backUp }, 'Back up to a file'), h('button', { type: 'button', class: 'btn quiet', onclick: () => restore.click() }, 'Bring back from a file'), restore));
  const colours = h('section', { class: 'narrow' }, h('h2', {}, 'Colours'), looks('wide'));
  const about = h('p', { class: 'note' }, h('a', { href: '#/rules' }, 'Rules and privacy'));
  if (!state.server) return [h('h1', {}, hasServer() ? 'Account' : 'Settings'), colours, saves, server, about];
  if (state.me) {
    const old = h('input', { type: 'password', autocomplete: 'current-password' }), next = h('input', { type: 'password', autocomplete: 'new-password' });
    const save = h('button', { class: 'btn', type: 'button', onclick: () => busy(save, 'Saving…', async () => { newToken((await call('POST', 'api/password', { old: old.value, new: next.value })).token); old.value = next.value = ''; toast('Your password is changed.'); }) }, 'Change password');
    return [h('h1', {}, state.me.name), h('p', {}, state.me.role === 'owner' ? 'You own this store.' : 'You are signed in.'), h('div', { class: 'row' }, state.me.role === 'owner' ? h('a', { class: 'btn', href: '#/desk' }, state.me.todo ? `Open the review desk (${state.me.todo})` : 'Open the review desk') : null, h('a', { class: 'btn quiet', href: '#/publish' }, 'My published apps'), h('button', { class: 'btn quiet', type: 'button', onclick: async () => { await signOut(); refresh(); } }, 'Sign out')),
      h('section', { class: 'narrow' }, h('h2', {}, 'Password'), h('label', {}, 'Current password', old), h('label', {}, 'New password', next), save), saves, colours, server,
      state.me.role === 'owner' ? null : h('section', { class: 'narrow' }, h('h2', {}, 'Delete account'), h('p', {}, 'This deletes your account, your published apps and your reviews.'), h('button', { class: 'btn quiet', type: 'button', onclick: async () => { if (await ask('Delete your account?', 'Your published apps and reviews are deleted too. This cannot be undone.', 'Delete account')) try { await call('DELETE', 'api/me'); await signOut(); await reload(); refresh(); } catch (e) { toast(e.message); } } }, 'Delete account'))];
  }
  const name = h('input', { name: 'name', autocomplete: 'username', maxlength: 24, required: true }), pass = h('input', { type: 'password', autocomplete: 'current-password', required: true }), code = h('input', { autocomplete: 'off' });
  let making = state.needsOwner; const go = h('button', { class: 'btn', type: 'submit' }), flip = h('button', { class: 'link', type: 'button', onclick: () => { making = !making; paint(); } }), title = h('h1', {}), help = h('p', { class: 'note' }), ownerBox = h('label', {}, 'Owner code', h('span', { class: 'note' }, 'Only for the person who set up this store. Everyone else leaves it empty.'), code);
  const paint = () => { title.textContent = making ? 'Create account' : 'Sign in'; go.textContent = title.textContent; flip.textContent = making ? 'I already have an account' : 'I need an account'; ownerBox.hidden = !(making && state.needsOwner); pass.autocomplete = making ? 'new-password' : 'current-password'; help.replaceChildren(...(making ? ['Use a nickname, not your full name. The store does not ask for an email address, so keep your password somewhere safe. With an account you agree to the ', h('a', { href: '#/rules' }, 'rules'), '.'] : [])); }; paint();
  const form = h('form', { class: 'narrow', onsubmit: (e) => { e.preventDefault(); busy(go, 'One moment…', async () => { await signIn(making ? 'signup' : 'signin', { name: name.value, password: pass.value, ...(making && code.value ? { ownerCode: code.value } : {}) }); state.needsOwner &&= state.me.role !== 'owner'; toast(`Hello, ${state.me.name}.`); refresh(); syncAll(); }); } }, title, help, h('label', {}, 'Name', name), h('label', {}, 'Password', pass), ownerBox, h('div', { class: 'row' }, go, flip), h('p', {}, h('button', { class: 'link', type: 'button', onclick: forgot }, 'I forgot my password')));
  return [form, colours, saves, server, about];
}
/** There are no email addresses here, so the store owner hands out a one-time code instead. */
function forgot() {
  const name = h('input', { autocomplete: 'username', maxlength: 24 }), code = h('input', { autocomplete: 'one-time-code', autocapitalize: 'off', placeholder: 'xxxx-xxxx-xxxx' }), pass = h('input', { type: 'password', autocomplete: 'new-password' });
  const go = h('button', { class: 'btn', type: 'button', onclick: () => busy(go, 'One moment…', async () => { await signIn('reset', { name: name.value, code: code.value, password: pass.value }); d.close(); toast(`Hello, ${state.me.name}. Your new password is saved.`); dispatchEvent(new Event('mako:refresh')); syncAll(); }) }, 'Save new password');
  const d = sheet('Choose a new password', h('p', { class: 'note' }, 'Ask the store owner for a code. They find it at the review desk, next to your name. It works once, for 24 hours. Is this your own store in the cloud? Then a new owner code works here.'), h('label', {}, 'Name', name), h('label', {}, 'Code from the store owner', code), h('label', {}, 'New password', pass), h('div', { class: 'row' }, go, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Cancel')));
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
