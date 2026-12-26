// Reads a game's own files to fill in the publishing form: its name, a description, an icon. The maker can change everything afterwards.
import { asSource, entryBlob, entryBytes } from '../shared/zip.js';
import { typeOf, webFiles } from '../shared/rules.js';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim(), DULL = /^(document|index|home|main|untitled|my game|new page|webgl player|vite app|react app|game|title)$/i;
const line = (s) => { const t = clean(s); if (t.length <= 90) return t; const first = /^.{12,88}?[.!?](?=\s)/.exec(t)?.[0]; return first || t.slice(0, 88).replace(/\s+\S*$/, '') + '…'; };
/** Plain paragraphs of a README, without headings, lists, code, pictures and links. */
const readme = (t) => t.replace(/```[^]*?```/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !/^([#>|*+-]|\d+\.|!\[|\[!|<|```)/.test(p)).map((p) => clean(p.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]+/g, ''))).filter((p) => p.length > 30).slice(0, 4);

export async function glean(zip) {
  const src = asSource(zip), w = await webFiles(src), by = new Map(w.files.map((f) => [f.path, f])), out = { name: '', tagline: '', about: '', icon: null, kind: w.kind }; if (!w.entry) return out;
  const text = async (f, max = 3e6) => (f && f.size <= max ? new TextDecoder().decode(await entryBytes(src, f)) : ''), at = (ref) => { try { return by.get(decodeURIComponent(new URL(ref, `https://x.invalid/${w.entry}`).pathname.slice(1))); } catch { return null; } };
  const icons = [], main = await text(by.get(w.entry)), info = w.all.filter((e) => /(^|\/)readme(\.md|\.txt)?$/i.test(e.name)).sort((a, b) => a.name.length - b.name.length)[0], para = info ? readme(await text(info, 2e5)) : [];
  if (w.kind === 'web') {
    const doc = new DOMParser().parseFromString(main, 'text/html'), meta = (n) => clean(doc.querySelector(`meta[name="${n}"],meta[property="${n}"]`)?.getAttribute('content')); let m = {}; const mf = doc.querySelector('link[rel~="manifest"]')?.getAttribute('href'); if (mf) try { m = JSON.parse(await text(at(mf), 1e5)); } catch { /* none, or broken */ }
    out.name = [m.name, meta('application-name'), meta('og:title'), doc.title, m.short_name].map(clean).find((x) => x && !DULL.test(x)) || ''; const about = [meta('description'), clean(m.description), meta('og:description')].find((x) => x.length > 8) || ''; out.tagline = about; if (about) para.unshift(about);
    for (const i of m.icons || []) { const f = at(new URL(i.src || '', `https://x.invalid/${mf}`).pathname); if (f) icons.push(f); } for (const l of doc.querySelectorAll('link[rel~="apple-touch-icon"],link[rel~="icon"]')) { const f = at(l.getAttribute('href') || ''); if (f) icons.push(f); }
  } else {
    out.name = clean(/\b(?:set_caption|title)\(\s*f?(['"])(.{2,40}?)\1/.exec(main)?.[2]); const doc = /^(?:\s*#[^\n]*\n|\s*\n)*\s*[rR]?("""|''')([^]*?)\1/.exec(main)?.[2] || (/^((?:\s*#(?!!)[^\n]*\n)+)/.exec(main)?.[1] || '').replace(/^\s*#\s?/gm, ''); const t = clean(doc); if (t.length > 8 && !/coding[:=]/.test(t)) { out.tagline = t; para.unshift(t); }
  }
  if (DULL.test(out.name) || /[{}<>]/.test(out.name)) out.name = ''; out.name = out.name.slice(0, 40); out.tagline = line(out.tagline || para[0] || ''); const more = [...new Set(para)]; out.about = (more.length > 1 && more[0] === out.tagline ? more.slice(1) : more).join('\n\n').slice(0, 3000);
  icons.push(...w.files.filter((f) => /(^|\/)(app-?|game-?)?(icon|logo|favicon)[^/]*\.(png|webp|jpe?g|svg)$/i.test(f.path)).sort((a, b) => b.size - a.size).slice(0, 5));
  let best = 0; for (const f of new Set(icons)) { if (f.size > 8e6) continue; const blob = await entryBlob(src, f, typeOf(f.path)), n = await measure(blob); if (n > best) { best = n; out.icon = blob; } if (best >= 512) break; } if (best < 96) out.icon = null;
  return out;
}
/** The size of a picture, if it is nearly square. Drawings (SVG) have no size of their own, so they count as large. */
async function measure(blob) { const i = await picture(blob).catch(() => null); if (!i) return 0; const w = i.naturalWidth, h = i.naturalHeight; if (blob.type === 'image/svg+xml') return !w || !h || Math.abs(w - h) < w * 0.2 ? 500 : 0; return Math.abs(w - h) <= w * 0.25 ? Math.min(w, h) : 0; }
export const picture = (blob) => new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(blob); i.onload = () => { ok(i); setTimeout(() => URL.revokeObjectURL(u), 1e3); }; i.onerror = () => { URL.revokeObjectURL(u); no(new Error('That picture could not be opened. Use PNG, JPG or WebP.')); }; i.src = u; });
const TINT = { games: '#8eaed2', learning: '#8fb59b', music: '#c48d9b', tools: '#c9b086' };
/** An icon for a game that has none: its first letter on the colour of its category. */
export async function letterIcon(name, category) {
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 512; await document.fonts?.load('500 260px Kaku').catch(() => {});
  g.fillStyle = TINT[category] || TINT.games; g.fillRect(0, 0, 512, 512); g.fillStyle = '#142536'; g.font = '500 270px Kaku, sans-serif'; g.textAlign = 'center'; const t = [...(name.trim() || 'A')][0].toUpperCase(), m = g.measureText(t); g.fillText(t, 256, 256 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
