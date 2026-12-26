// Small building blocks. Text always goes in as text, never as HTML, so words typed by other people cannot run code.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else if (k === 'style') el.style.cssText = v;
    else if (k in el && !['list', 'form', 'type', 'href', 'src', 'width', 'height'].includes(k) && typeof v !== 'string') el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false)); return el;
}
const P = {
  home: 'M4 11l8-7 8 7v9h-6v-6h-4v6H4z', find: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21', lib: 'M4 4h6v16H4zM14 4l5.5 1.2-3.2 15L11 19', up: 'M12 16V4M7 9l5-5 5 5M4 20h16', me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5',
};
export const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('i'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[n]); s.append(p); return s; };
let tt; export function toast(text) { const t = document.getElementById('toast'); t.textContent = text; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 4500); }
export const size = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
export const day = (t) => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
export function sheet(title, ...kids) {
  const d = h('dialog', { class: 'sheet' }, h('h2', {}, title), ...kids); d.addEventListener('close', () => d.remove()); d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal(); return d;
}
export const ask = (title, text, yes, no = 'Cancel') => new Promise((ok) => {
  const d = sheet(title, h('p', {}, text), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => { ok(true); d.close(); } }, yes), h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, no))); d.addEventListener('close', () => ok(false));
});
export const stars = (n) => h('span', { class: 'stars', role: 'img', 'aria-label': `${n} out of 5 stars` }, h('span', { style: `width:${n * 20}%` }));
const COLOURS = { games: 'berry', learning: 'melon', music: 'soda', tools: 'orange' };
/** An app's icon inside its capsule. The colour tells you the category. */
export function capsule(app, src, extra = '') { return h('span', { class: `cap ${COLOURS[app?.category] || 'soda'} ${extra}`, 'aria-hidden': 'true' }, src ? h('img', { src, alt: '', loading: 'lazy', draggable: false }) : app?.mine ? h('b', {}, app.name[0]) : null); }
/** Runs a button's job once, shows that it is busy, and says what went wrong if it fails. */
export async function busy(btn, label, job) { if (btn.disabled) return; const old = [...btn.childNodes]; btn.disabled = true; btn.textContent = label; try { return await job(); } catch (e) { toast(e.message || 'That did not work. Try again.'); } finally { btn.disabled = false; btn.replaceChildren(...old); } }
export const quiet = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
