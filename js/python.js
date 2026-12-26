// Gets Python ready for .py games: the language itself (kept once on the device) and the libraries a game asks for.
import * as db from './db.js';
const VERSION = '314.0.8', HERE = new URL('runtime/python/', document.baseURI), CDN = `https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`, KEY = `~py\n${VERSION}\n`;
const CORE = [['pyodide-lock.json', 0.12], ['pyodide.mjs', 0.02], ['pyodide.asm.mjs', 1.3], ['pyodide.asm.wasm', 9.6], ['python_stdlib.zip', 2.5]], HOSTED = /^(pygame_ce|numpy|pillow)-/;
const TYPE = (p) => (p.endsWith('.wasm') ? 'application/wasm' : /\.m?js$/.test(p) ? 'text/javascript' : p.endsWith('.json') ? 'application/json' : 'application/octet-stream');
const text = (b) => new TextDecoder().decode(b);

async function fetchFile(url, step) {
  const ctl = new AbortController(); let dog; const alive = () => { clearTimeout(dog); dog = setTimeout(() => ctl.abort(), 25e3); }; alive();
  let r; try { r = await fetch(url, { signal: ctl.signal }); } catch { throw new Error('Python could not be downloaded. Connect to the internet once, then it works offline.'); }
  if (!r.ok) throw new Error('Part of Python could not be downloaded. Try again.');
  const parts = []; let n = 0; try { for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; alive(); parts.push(value); step?.(n += value.length); } } catch { throw new Error('The download of Python stopped. Check the internet and try again.'); } finally { clearTimeout(dog); } return new Blob(parts).arrayBuffer();
}
/** The libraries a set of .py files imports, with everything those libraries need. */
export function librariesFor(sources, lock) {
  const by = {}; for (const p of Object.values(lock.packages)) for (const i of p.imports || []) by[i] ??= p; const want = new Map(), own = new Set(Object.keys(sources).map((p) => p.split('/').pop().replace(/\.py$/, '')));
  const add = (p) => { if (!p || want.has(p.name)) return; want.set(p.name, p); for (const d of p.depends || []) add(lock.packages[d.toLowerCase().replace(/[_.]/g, '-')]); };
  for (const code of Object.values(sources)) for (const m of code.matchAll(/^[ \t]*(?:from[ \t]+([\w.]+)[ \t]+import|import[ \t]+([^\n#;]+))/gm)) for (const x of (m[1] || m[2]).split(',')) { const n = x.trim().split(/[\s.]/)[0]; if (n && !own.has(n)) add(by[n]); }
  return [...want.values()];
}
/** Downloads what is missing and returns the names of the library files the game needs. */
export async function preparePython(sources, step) {
  const have = new Set(await db.keys('files', db.under(KEY))), todo = CORE.filter(([p]) => !have.has(KEY + p)); let total = todo.reduce((n, x) => n + x[1] * 1e6, 0), before = 0;
  const save = async (p, url, sha) => { const buf = await fetchFile(url, (n) => step?.(Math.min(1, (before + n) / (total || 1)))); if (sha) { const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join(''); if (h !== sha) throw new Error('A Python library arrived damaged. Try again.'); } before += buf.byteLength; await db.put('files', KEY + p, { path: p, type: TYPE(p), buf }); };
  for (const [p] of todo) await save(p, new URL(p, HERE));
  const libs = librariesFor(sources, JSON.parse(text((await db.get('files', KEY + 'pyodide-lock.json')).buf))), more = libs.filter((l) => !have.has(KEY + l.file_name)); total = before + more.length * 3e6;
  for (const l of more) await save(l.file_name, HOSTED.test(l.file_name) ? new URL(l.file_name, HERE) : CDN + l.file_name, l.sha256);
  return libs.map((l) => ({ name: l.name, file: l.file_name }));
}
/** Everything the sealed box needs to run a Python game, laid out next to the game's own files. */
export async function pythonFiles(app, gameFiles) {
  const core = await Promise.all([...CORE.map((x) => x[0]), ...(app.libs || []).map((l) => l.file)].map((p) => db.get('files', KEY + p))); if (core.some((x) => !x)) throw new Error('Python is missing on this device. Remove the game and add it again.');
  const mine = await Promise.all(['run.html', 'run.js', '_mako.py', '_turns.py', 'turtle.py'].map(async (p) => ({ path: p, type: p.endsWith('.html') ? 'text/html' : p.endsWith('.js') ? 'text/javascript' : 'text/plain', buf: await (await fetch(`js/py/${p}`)).arrayBuffer() })));
  const job = { main: app.entry, name: app.name, files: gameFiles.map((f) => f.path), libs: (app.libs || []).map((l) => l.name) };
  return [...core, ...mine, { path: 'job.json', type: 'application/json', buf: new TextEncoder().encode(JSON.stringify(job)).buffer }].map((f) => ({ ...f, path: '__py/' + f.path }));
}
export const dropPython = () => db.delRange('files', db.under('~py\n'));
