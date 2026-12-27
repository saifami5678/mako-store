// Quick search: Ctrl K (or / ) from anywhere. Finds apps, pages and actions, all from the keyboard.
import { state } from './api.js';
import { h, tile, icon, toast } from './ui.js';
import { iconOf, ready, library, openApp } from './parts.js';
import { pickFile } from './open.js';
import { CATEGORIES } from '../shared/rules.js';

const go = (to) => () => { location.hash = `#/${to}`; };
export const surprise = () => { const l = ready(); if (l.length) location.hash = `#/app/${l[Math.floor(Math.random() * l.length)].id}`; };
const actions = () => [['Open a file', 'file', pickFile, 'zip html py python play load import'], ['Surprise me', 'any', surprise, 'random'], ['My library', 'lib', go('library'), 'installed games updates storage'], ['Publish an app', 'up', go('publish'), 'upload share developer'], state.me?.role === 'owner' && ['Review desk', 'desk', go('desk'), 'approve reports owner'], ['Account and settings', 'me', go('account'), 'sign in password connect server saves backup'], ['Rules and privacy', 'shield', go('rules'), 'terms report delete data help'], ['Get the store app', 'get', go('get'), 'install phone laptop home screen'],
  ...Object.entries(CATEGORIES).filter(([k]) => ready().some((a) => a.category === k)).map(([k, v]) => [v, k, go('c/' + k), 'category']), ['Navy colours', 'look', () => theme('navy'), 'theme dark mode'], ['Light colours', 'look', () => theme('light'), 'theme mode bright'], ['Match this device', 'look', () => theme('auto'), 'theme colours auto system']].filter(Boolean);
export const theme = (t) => { window.makoTheme(t); dispatchEvent(new Event('mako:theme')); toast({ navy: 'Navy colours', light: 'Light colours', auto: 'Colours now match this device' }[t]); };

/** The Navy, Light, Auto switch. */
export function looks(extra = '') { const now = document.documentElement.dataset.theme, all = [['navy', 'Navy'], ['light', 'Light'], ['auto', 'Auto']].map(([t, n]) => h('button', { type: 'button', 'data-look': t, 'aria-pressed': String(t === now), onclick: () => { theme(t); document.querySelectorAll('[data-look]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.look === t))); } }, n)); return h('div', { class: `looks ${extra}`, role: 'group', 'aria-label': 'Colours' }, all); }

export function openPalette(start = '') {
  if (document.querySelector('dialog[open]')) return; let have = new Map(); const input = h('input', { type: 'text', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'found', 'aria-autocomplete': 'list', 'aria-label': 'Search apps and actions', placeholder: 'Search apps and actions', autocomplete: 'off', spellcheck: 'false' }), list = h('ul', { id: 'found', role: 'listbox', 'aria-label': 'Results' });
  const d = h('dialog', { class: 'palette' }, h('div', { class: 'pfind' }, icon('find'), input), list, h('p', { class: 'pkeys' }, h('span', {}, h('kbd', {}, '↑'), h('kbd', {}, '↓'), ' to move'), h('span', {}, h('kbd', {}, 'Enter'), ' to choose'), h('span', {}, h('kbd', {}, 'Esc'), ' to close'))); let items = [], at = 0;
  const pick = (i) => { const x = items[i]; if (!x) return; d.close(); x.run(); };
  const mark = (i) => { at = (i + items.length) % items.length; [...list.querySelectorAll('[role=option]')].forEach((e, n) => { e.setAttribute('aria-selected', String(n === at)); if (n === at) { input.setAttribute('aria-activedescendant', e.id); e.scrollIntoView({ block: 'nearest' }); } }); };
  const paint = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean), hit = (t) => words.every((w) => t.toLowerCase().includes(w)), begins = (t) => (words[0] && t.toLowerCase().startsWith(words[0]) ? 0 : 1);
    const apps = ready().filter((a) => hit(`${a.name} ${a.tagline} ${a.developer} ${CATEGORIES[a.category]}`)).sort((a, b) => begins(a.name) - begins(b.name)).slice(0, 6).map((a) => ({ text: a.name, sub: a.tagline, art: tile(a, iconOf(a), 'small'), hint: have.has(a.id) ? 'Open' : 'See page', run: have.has(a.id) ? () => openApp(a.id) : go(`app/${a.id}`) }));
    for (const x of have.values()) if (x.mine && hit(x.name)) apps.push({ text: x.name, sub: 'From your files', art: tile(x, x.icon, 'small'), hint: 'Open', run: () => openApp(x.id) });
    const acts = actions().filter(([t, , , more]) => hit(`${t} ${more}`)).slice(0, words.length ? 6 : 7).map(([text, i, run]) => ({ text, art: h('span', { class: 'art' }, icon(i)), run }));
    if (words.length) acts.push({ text: `Search the store for “${input.value.trim()}”`, art: h('span', { class: 'art' }, icon('find')), run: go(`search?q=${encodeURIComponent(input.value.trim())}`) });
    items = []; list.replaceChildren(); for (const [title, group] of [['Apps', apps], ['Actions', acts]]) { if (!group.length) continue; list.append(h('li', { role: 'presentation', class: 'phead' }, title)); for (const x of group) { const n = items.push(x) - 1; list.append(h('li', { role: 'option', id: `f${n}`, onclick: () => pick(n), onpointermove: () => at !== n && mark(n) }, x.art, h('span', { class: 'ptext' }, x.text, x.sub ? h('small', {}, x.sub) : null), x.hint ? h('span', { class: 'note' }, x.hint) : null)); } } mark(0);
  };
  input.addEventListener('input', paint); input.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); mark(at + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); mark(at - 1); } else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); pick(at); } });
  d.addEventListener('close', () => d.remove()); d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); input.value = start; document.body.append(d); d.showModal(); input.focus(); paint();
  library().then((m) => { have = m; if (d.open) { const keep = at; paint(); mark(Math.min(keep, items.length - 1)); } });   // open at once, then add what is installed
}
addEventListener('keydown', (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName); if ((e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && !e.ctrlKey)) { e.preventDefault(); openPalette(); } });
