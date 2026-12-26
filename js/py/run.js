// Runs a Python game inside the sealed box: text on the page, drawing on the canvas, keys from the keyboard or the pad.
import { loadPyodide } from './pyodide.mjs';
const $ = (id) => document.getElementById(id), out = $('text'), bar = $('bar'), canvas = $('canvas'), screen = $('screen'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const say = (t, cls) => { t = t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''); if (!t) return; const stick = out.scrollHeight - out.scrollTop - out.clientHeight < 60, last = out.lastChild; if (last?.nodeName === 'SPAN' && last.className === (cls || '') && last.textContent.length < 4000) last.textContent += t; else { const s = document.createElement('span'); s.className = cls || ''; s.textContent = t; out.append(s); } while (out.childNodes.length > 800) out.firstChild.remove(); out.classList.add('used'); if (stick) out.scrollTop = out.scrollHeight; };
const quick = new MessageChannel(), queue = []; quick.port1.onmessage = () => queue.shift()?.();
let want = null; const fit = () => { if (!want) return; const k = Math.min(screen.clientWidth / want[0], screen.clientHeight / want[1]), s = k > 1 && k < 1.15 ? 1 : k; canvas.style.width = `${want[0] * s}px`; canvas.style.height = `${want[1] * s}px`; }; new ResizeObserver(fit).observe(screen);
window.mako = {
  sleep: (ms) => (ms < 4 ? new Promise((ok) => { queue.push(ok); quick.port2.postMessage(0); }) : wait(ms)),
  frame: () => new Promise((ok) => { const t = setTimeout(ok, 120); requestAnimationFrame(() => { clearTimeout(t); ok(); }); }),
  show(w, h) { screen.hidden = false; document.body.classList.add('drawing'); want = [w, h]; fit(); if (!document.querySelector('form')) canvas.focus({ preventScroll: true }); },
  clear() { out.replaceChildren(); },
  input(prompt) { if (prompt) say(prompt); return new Promise((ok) => { const f = document.createElement('form'), i = document.createElement('input'); i.autocomplete = 'off'; i.autocapitalize = 'off'; i.setAttribute('aria-label', prompt || 'Your answer'); f.append(i); out.append(f); out.classList.add('used'); out.scrollTop = out.scrollHeight; i.focus(); f.addEventListener('submit', (e) => { e.preventDefault(); f.remove(); say(i.value + '\n', 'you'); ok(i.value); }); }); },
  image: async (bytes) => createImageBitmap(new Blob([bytes.slice ? bytes.slice() : bytes])), title(t) { document.title = t; },
};
out.addEventListener('click', () => { if (!String(getSelection())) out.querySelector('input')?.focus(); });
if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
for (const b of document.querySelectorAll('#pad button')) { const send = (type) => window.dispatchEvent(new KeyboardEvent(type, { key: b.dataset.k, code: b.dataset.c || b.dataset.k, keyCode: +b.dataset.n, which: +b.dataset.n, bubbles: true, cancelable: true })); b.addEventListener('pointerdown', (e) => { e.preventDefault(); send('keydown'); }); for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, () => send('keyup')); }

const url = (p) => p.split('/').map(encodeURIComponent).join('/'), bytes = async (p) => new Uint8Array(await (await fetch(p)).arrayBuffer());
try {
  const job = await (await fetch('job.json')).json(); document.title = job.name; if (/^[^]*$/.test(job.main) && !('Suspending' in WebAssembly)) say('This browser is a little old for Python games. If this one freezes, update the browser or use Chrome, Edge or Firefox.\n\n', 'err');
  const py = await loadPyodide({ indexURL: 'https://app.invalid/__py/', env: { HOME: '/app', PYTHONUNBUFFERED: '1', SDL_VIDEO_CENTERED: '1', PYGAME_HIDE_SUPPORT_PROMPT: '1' } });
  if (job.libs.length) { bar.textContent = 'Loading libraries…'; await py.loadPackage(job.libs, { messageCallback() {} }); }
  const d1 = new TextDecoder(), d2 = new TextDecoder(); py.setStdout({ write: (b) => (say(d1.decode(b, { stream: true })), b.length), isatty: true }); py.setStderr({ write: (b) => (say(d2.decode(b, { stream: true }), 'err'), b.length), isatty: true });
  const FS = py.FS, dir = (p) => { let at = ''; for (const x of p.split('/').slice(0, -1)) { at += '/' + x; try { FS.mkdir(at); } catch { /* there already */ } } };
  const put = (p, data) => { dir(p.slice(1)); FS.writeFile(p, data); }; for (const p of job.files) put('/app/' + p, await bytes('../' + url(p))); for (const p of ['_mako.py', 'turtle.py']) put('/mako/' + p, await bytes(p));
  // Files a game writes, such as high scores, are kept with its saves.
  const SAVE = 'mako:files', first = Date.now(); let kept = {}; try { kept = JSON.parse(localStorage.getItem(SAVE)) || {}; } catch { /* no saves yet */ } for (const [p, t] of Object.entries(kept)) put(p, Uint8Array.from(atob(t), (c) => c.charCodeAt(0)));
  const walk = (at) => FS.readdir(at).filter((x) => x !== '.' && x !== '..' && x !== '__pycache__').flatMap((x) => { const p = `${at}/${x}`, s = FS.stat(p); return FS.isDir(s.mode) ? walk(p) : [[p, s]]; }); let sum = '';
  const store = () => { try { const now = walk('/app').filter(([p, s]) => s.mtime > startAt || p in kept), sig = now.map(([p, s]) => p + +s.mtime).join(); if (sig === sum || now.reduce((n, x) => n + x[1].size, 0) > 1.5e6) return; sum = sig; const all = {}; for (const [p] of now) { let t = ''; for (const c of FS.readFile(p)) t += String.fromCharCode(c); all[p] = btoa(t); } if (now.length) localStorage.setItem(SAVE, JSON.stringify(all)); } catch { /* too large to keep */ } }; const startAt = Date.now(); setInterval(store, 1500);
  py.canvas.setCanvas2D(canvas); bar.hidden = true;
  const run = async () => { bar.hidden = true; await py.runPythonAsync(`import sys\nif '/mako' not in sys.path: sys.path.insert(0, '/mako')\nimport _mako\n_mako.run(${JSON.stringify('/app/' + job.main)}, ${job.libs.includes('pygame-ce') ? 'True' : 'False'})`); store(); const b = document.createElement('button'); b.textContent = 'Run again'; b.onclick = () => { store(); location.reload(); }; bar.replaceChildren('The program has finished.', b); bar.hidden = false; };
  window.STARTED = true; await run(); window.FINISHED = true;
} catch (e) { bar.hidden = true; say(`Python could not start: ${e.message}\n`, 'err'); throw e; }
