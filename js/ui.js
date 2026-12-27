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
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', pin: 'M9 4h6l-1 6 3 3.5H7L10 10zM12 13.5V20',
  home: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.8 8.2l-2.2 5.4-5.4 2.2 2.2-5.4z', games: 'M7 8h10a5 5 0 0 1 5 5v1.5a2.5 2.5 0 0 1-4.6 1.4L16.3 14H7.700l-1.1 1.900A2.5 2.5 0 0 1 2 14.500V13a5 5 0 0 1 5-5zM8 9.800v3M6.5 11.300h3M15.5 10.500h.01M17.5 12.300h.01', learning: 'M12 6.500C10 5 7 4.5 3.5 5v13.500C7 18 10 18.5 12 20c2-1.5 5-2 8.5-1.500V5C17 4.5 14 5 12 6.500zM12 6.500V20', music: 'M9 18V5.500l11-2V16M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', tools: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  find: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.300L20 20', lib: 'M4 4h5v16H4zM9 4h5v16H9zM15 5l4.5-1 3 15.2-4.5 1z', up: 'M12 15.500V4M7.5 8.500L12 4l4.5 4.500M4 15v4.500h16V15', me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.500c0-3.8 3.4-6 7.5-6s7.5 2.2 7.5 6',
  shield: 'M12 3l7.500 3v5.500c0 4.500-3 7.800-7.500 9.500-4.500-1.700-7.500-5-7.500-9.500V6zM9 12l2.200 2.200L15 10',
  desk: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM8.5 14l2.5 2.5 4.5-5', file: 'M3 7V5h6l2 2.500h9V10M3 7v12h15.500L21.5 10H6L3 19', get: 'M12 4v10.500M7.5 10.500L12 15l4.5-4.500M4 19.500h16', grid: 'M4 4h6.500v6.500H4zM13.5 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.5 13.500H20V20h-6.500z', list: 'M4 6h16M4 12h16M4 18h16',
  share: 'M12 14.500V3.500M8 7l4-3.500L16 7M6 11H5v9.500h14V11h-1', net: 'M2.5 9.500a14 14 0 0 1 19 0M6 13a9 9 0 0 1 12 0M9.3 16.500a4 4 0 0 1 5.4 0M12 20h.01', cam: 'M3 7h11v10H3zM14 10.500l7-3.500v10l-7-3.5', lock: 'M6 11h12v9.500H6zM8.5 11V7.500a3.5 3.5 0 0 1 7 0V11', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6', any: 'M4 7h3.500c4 0 5 10 9 10H20M4 17h3.500c1.5 0 2.6-1.4 3.5-3M13.5 10c.8-1.6 1.7-3 3-3H20M17.5 4.500L20 7l-2.5 2.500M17.5 14.500L20 17l-2.5 2.5', look: 'M12 3.500a8.5 8.5 0 1 0 0 17zM12 3.500a8.5 8.5 0 0 1 0 17', prev: 'M14.5 5L8 12l6.5 7', next: 'M9.5 5l6.5 7-6.5 7', shut: 'M6 6l12 12M18 6L6 18', time: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5.500l3.5 2',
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
/** An app's icon. Without a picture it shows the first letter, tinted by category. */
export function tile(app, src, extra = '') { return h('span', { class: `tile t-${app?.category || 'none'} ${extra}`, 'aria-hidden': 'true' }, src ? h('img', { src, alt: '', loading: 'lazy', draggable: false }) : h('b', {}, app?.name?.[0]?.toUpperCase() || '')); }
export const span = (s) => (s < 60 ? 'under a minute' : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
export function ago(t) { const d = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : `on ${new Date(t).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`; }
/** Runs a button's job once, shows that it is busy, and says what went wrong if it fails. */
export async function busy(btn, label, job) { if (btn.disabled) return; const old = [...btn.childNodes]; btn.disabled = true; btn.textContent = label; try { return await job(); } catch (e) { toast(e.message || 'That did not work. Try again.'); } finally { btn.disabled = false; btn.replaceChildren(...old); } }
export const quiet = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
