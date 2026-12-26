// The sealed box. Uploaded games run inside a sandboxed frame that has no address of its own, so a game cannot read
// the store, your sign-in, your files or another game. This script runs first inside that frame. It gets the game's
// files from the player and makes ordinary web code (images, sounds, fetch, modules, workers, saving) use them.
(() => {
  'use strict';
  const ROOT = 'https://app.invalid/', out = parent;
  addEventListener('message', function first(ev) {
    if (ev.source !== out || ev.data?.mako !== 'files') return;
    removeEventListener('message', first); start(ev.data);
  });
  addEventListener('error', (e) => { if (e.message) out.postMessage({ mako: 'error', text: `${e.message} (line ${e.lineno})` }, '*'); });
  addEventListener('unhandledrejection', (e) => out.postMessage({ mako: 'error', text: String(e.reason?.message || e.reason) }, '*'));
  out.postMessage({ mako: 'ready' }, '*');

  async function start({ files, entry, saves, internet, own: trusted, pictures }) {
    // Big files arrive as Blobs, which cost no memory. Only text has to be read before the game starts.
    await Promise.all(files.map(async (f) => { if (f.blob && /\.(html?|css|m?js)$/i.test(f.path)) f.buf = await f.blob.arrayBuffer(); }));
    if (!internet) for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) try { delete window[k]; window[k] = undefined; } catch { /* not there */ }
    const map = new Map(files.map((f) => [f.path, f])), low = new Map(files.map((f) => [f.path.toLowerCase(), f.path]));
    const folder = (p) => ROOT + p.slice(0, p.lastIndexOf('/') + 1), read = (p) => new TextDecoder().decode(map.get(p).buf);
    const urls = new Map(), busy = new Set();
    /** A path inside the game, undefined if the game has no such file, or null if the address is not the game's. */
    const find = (ref, base = folder(entry)) => {
      ref = String(ref); if (!ref || /^(data|blob|javascript|mailto|about):|^#/i.test(ref)) return null;
      let u; try { u = new URL(ref, base); } catch { return null; } if (!u.href.startsWith(ROOT)) return null;
      let p = u.pathname.slice(1); try { p = decodeURIComponent(p); } catch { /* keep as is */ } if (!p || p.endsWith('/')) p += 'index.html';
      return map.has(p) ? p : low.get(p.toLowerCase());
    };
    const blob = (key, body, type) => { const u = URL.createObjectURL(new Blob([body], { type })); urls.set(key, u); return u; };
    const css = (text, base) => text.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, ref) => { const p = find(ref, base); return p ? `url("${urlOf(p)}")` : m; })
      .replace(/@import\s+(['"])([^'"]+)\1/g, (m, q, ref) => { const p = find(ref, base); return p ? `@import "${urlOf(p)}"` : m; });
    const urlOf = (p) => {
      if (urls.has(p)) return urls.get(p); const f = map.get(p);
      if (/\.css$/i.test(p) && !busy.has(p)) { busy.add(p); return blob(p, css(read(p), ROOT + p), f.type); }
      return blob(p, f.buf || f.blob, f.type);
    };

    /* Modules. Every import inside the game is renamed to "@@/path", and an import map says where that is. */
    const relative = (s) => /^(\.{0,2}\/|https:\/\/app\.invalid\/)/.test(s);
    const rename = (code, from, name) => code
      .replace(/(\bfrom\s*|\bimport\s*)(["'])([^"'\n]{1,300})\2/g, (m, kw, q, s) => { const p = relative(s) && find(s, ROOT + from); return p ? kw + q + name(p) + q : m; })
      .replace(/(^|[^.\w$])import\s*\(/g, (m, a) => `${a}__makoImport(${JSON.stringify(from)},`).replace(/\bimport\.meta\.url\b/g, JSON.stringify(ROOT + from));
    const moduleUrl = (p) => urls.get('m:' + p) || blob('m:' + p, rename(read(p), p, (x) => '@@/' + x), 'text/javascript');
    const flat = (p, seen = []) => urls.get('w:' + p) || blob('w:' + p, rename(read(p), p, (x) => (seen.includes(x) ? '' : flat(x, [...seen, p]))), 'text/javascript');
    Object.defineProperty(window, '__makoImport', { value: (from, s) => { s = String(s); const p = relative(s) && find(s, ROOT + from); return import(p ? '@@/' + p : s); } });
    const importMap = (own) => {
      const imports = {}; for (const p of map.keys()) if (/\.m?js$/i.test(p)) imports['@@/' + p] = moduleUrl(p);
      for (const [k, v] of Object.entries(own?.imports || {})) {
        if (k.endsWith('/')) { const dir = new URL(v, folder(entry)).href; if (dir.startsWith(ROOT)) { for (const p of map.keys()) if ((ROOT + p).startsWith(dir) && /\.m?js$/i.test(p)) imports[k + (ROOT + p).slice(dir.length)] = moduleUrl(p); } else imports[k] = v; }
        else { const p = find(v); imports[k] = p ? moduleUrl(p) : v; }
      }
      return JSON.stringify({ imports });
    };

    /* Saving. The browser gives a sealed frame no storage, so saves go to the player, which keeps them per game. */
    let timer; const send = () => { clearTimeout(timer); timer = 0; out.postMessage({ mako: 'save', data: Object.fromEntries(kept) }, '*'); };
    const kept = new Map(Object.entries(saves || {}));
    const storage = (m, changed) => {
      const api = { getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem(k, v) { v = String(v); let n = v.length; for (const [a, b] of m) if (a !== String(k)) n += a.length + b.length; if (n > 5e6) throw new DOMException('This game has used all its save space.', 'QuotaExceededError'); m.set(String(k), v); changed(); }, removeItem(k) { m.delete(String(k)); changed(); }, clear() { m.clear(); changed(); }, key: (i) => [...m.keys()][i] ?? null };
      return new Proxy(api, { get: (t, k) => (k === 'length' ? m.size : k in t ? t[k] : typeof k === 'string' && m.has(k) ? m.get(k) : undefined), set: (t, k, v) => (api.setItem(k, v), true), deleteProperty: (t, k) => (api.removeItem(k), true), has: (t, k) => k in t || m.has(k), ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: (t, k) => (m.has(k) ? { value: m.get(k), enumerable: true, configurable: true, writable: true } : undefined) });
    };
    const fix = (o, k, v) => { try { Object.defineProperty(o, k, { configurable: true, ...v }); } catch { /* this browser does not allow it */ } };
    const local = storage(kept, () => { timer ||= setTimeout(send, 150); }), sess = storage(new Map(), () => {}); let cookies = '';
    if (!trusted) { fix(window, 'localStorage', { get: () => local }); fix(window, 'sessionStorage', { get: () => sess }); fix(window, 'indexedDB', { get: () => undefined }); }   // the owner's apps keep their normal storage
    if (!trusted) fix(document, 'cookie', { get: () => cookies, set: (v) => { cookies = String(v).split(';')[0]; } });
    const never = new Promise(() => {}); fix(navigator, 'serviceWorker', { get: () => ({ register: () => never, ready: never, controller: null, getRegistrations: async () => [], getRegistration: async () => undefined, addEventListener() {}, removeEventListener() {} }) });
    for (const k of ['pushState', 'replaceState']) { const f = history[k]; history[k] = function (...a) { try { f.apply(this, a.slice(0, 2)); } catch { /* not allowed here */ } }; }
    window.open = (u) => { if (u) out.postMessage({ mako: 'link', url: String(u) }, '*'); return null; };

    /* What the player can do from outside: press keys for the on-screen buttons, and take a picture for the store page. */
    const uses = {}, note = (k) => { if (!uses[k]) { uses[k] = true; setTimeout(() => out.postMessage({ mako: 'uses', uses }, '*')); } }, kindOf = (t) => (/^key/.test(t) ? 'keys' : /^(touch|pointerdown|pointermove)/.test(t) ? 'touch' : null);
    const listen = EventTarget.prototype.addEventListener; EventTarget.prototype.addEventListener = function (t, ...r) { const k = kindOf(String(t)); if (k) note(k); return listen.call(this, t, ...r); };
    for (const C of [Window, Document, HTMLElement]) for (const k of ['onkeydown', 'onkeyup', 'onkeypress', 'ontouchstart', 'onpointerdown']) { const at = C === Window ? window : C.prototype, d = Object.getOwnPropertyDescriptor(at, k); if (d?.set && d.configurable) Object.defineProperty(at, k, { ...d, set(v) { if (v) note(kindOf(k.slice(2))); d.set.call(this, v); } }); }
    const pads = navigator.getGamepads?.bind(navigator); if (pads) fix(navigator, 'getGamepads', { writable: true, value: () => { note('pad'); return pads(); } });   // writable: pygame switches it off itself where Safari refuses it
    if (pictures) { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, o, ...r) { return g.call(this, k, /^(experimental-)?webgl/.test(k) ? { ...o, preserveDrawingBuffer: true } : o, ...r); }; }
    const press = ({ key, code, n, down }) => { const at = document.activeElement || document.body || document, make = (t, x = {}) => new KeyboardEvent(t, { key, code, keyCode: n, which: n, bubbles: true, cancelable: true, composed: true, view: window, ...x }); const go = at.dispatchEvent(make(down ? 'keydown' : 'keyup')); if (down && go && (key.length === 1 || key === 'Enter')) at.dispatchEvent(make('keypress', { charCode: key === 'Enter' ? 13 : key.charCodeAt(0) })); };
    const picture = () => { let best = null, area = 0; for (const c of document.querySelectorAll('canvas')) { const r = c.getBoundingClientRect(), a = r.width * r.height; if (a > area && c.width > 50) { best = c; area = a; } } if (!best || area < innerWidth * innerHeight * 0.3) { out.postMessage({ mako: 'picture' }, '*'); return; } requestAnimationFrame(() => setTimeout(() => { try { best.toBlob((blob) => out.postMessage({ mako: 'picture', blob }, '*')); } catch { out.postMessage({ mako: 'picture' }, '*'); } })); };
    const orders = (e) => { if (e.source !== out || !e.data?.mako) return; e.stopImmediatePropagation(); if (e.data.mako === 'key') press(e.data); else if (e.data.mako === 'snap') picture(); };

    /* Loading files from code. */
    const swap = (v) => { const p = find(v); return p ? urlOf(p) : v; };
    const realFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => { const p = find(input?.url ?? input); if (p === null) return realFetch(input, init); if (!p) return new Response('Not found', { status: 404, statusText: 'Not Found' }); const f = map.get(p), all = f.blob || f.buf, total = f.blob ? f.blob.size : f.buf.byteLength, want = /^bytes=(\d+)-(\d*)$/.exec(new Headers(init?.headers || input?.headers).get('range') || ''); if (want) { const a = +want[1], b = Math.min(want[2] ? +want[2] : Infinity, total - 1); return new Response(all.slice(a, b + 1), { status: 206, headers: { 'Content-Type': f.type, 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${total}` } }); } return new Response(f.blob || f.buf.slice(0), { status: 200, headers: { 'Content-Type': f.type, 'Content-Length': total } }); };
    const xo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { const p = find(u); return p ? xo.call(this, 'GET', (urls.get('x:' + p) || blob('x:' + p, map.get(p).buf || map.get(p).blob, map.get(p).type)), ...r) : xo.call(this, m, u, ...r); };
    const prop = (C, k, f = swap) => { const d = C && Object.getOwnPropertyDescriptor(C.prototype, k); if (d?.set) Object.defineProperty(C.prototype, k, { ...d, set(v) { d.set.call(this, f(v, this)); } }); };
    const script = (v, el) => { const p = find(v); return !p ? v : el.type === 'module' ? moduleUrl(p) : urlOf(p); };
    const set = (v) => String(v).split(',').map((x) => { const [u, ...r] = x.trim().split(/\s+/); return [swap(u), ...r].join(' '); }).join(', ');
    prop(HTMLImageElement, 'src'); prop(HTMLImageElement, 'srcset', set); prop(HTMLMediaElement, 'src'); prop(HTMLSourceElement, 'src'); prop(HTMLVideoElement, 'poster'); prop(HTMLLinkElement, 'href'); prop(HTMLScriptElement, 'src', script); prop(HTMLInputElement, 'src');
    const loads = (el, k) => /^(src|poster)$/.test(k) || (/^(xlink:)?href$/.test(k) && /^(link|image|use|feimage)$/i.test(el.localName));
    const sa = Element.prototype.setAttribute; Element.prototype.setAttribute = function (k, v) { const n = String(k).toLowerCase(); return sa.call(this, k, loads(this, n) ? (this.localName === 'script' ? script(v, this) : swap(v)) : n === 'srcset' ? set(v) : v); };
    const RealAudio = window.Audio; window.Audio = function (src) { const a = new RealAudio(); if (src !== undefined) { a.preload = 'auto'; a.src = src; } return a; }; window.Audio.prototype = RealAudio.prototype;
    if (window.FontFace) { const F = window.FontFace; window.FontFace = function (n, s, d) { return new F(n, typeof s === 'string' ? css(s, folder(entry)) : s, d); }; window.FontFace.prototype = F.prototype; }
    if (window.AudioWorklet) { const add = AudioWorklet.prototype.addModule; AudioWorklet.prototype.addModule = function (u, o) { const p = find(u); return add.call(this, p ? flat(p) : u, o); }; }
    const inWorker = (table, root, dir) => {
      const at = (u) => { try { const x = new URL(u, dir); return x.href.startsWith(root) ? table[decodeURIComponent(x.pathname.slice(1))] : 0; } catch { return 0; } };
      const f = self.fetch; self.fetch = (u, o) => f(at(u?.url ?? u) || u, o); const is = self.importScripts; if (is) self.importScripts = (...a) => is.apply(self, a.map((u) => at(u) || u));
      const o = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { return o.call(this, m, at(u) || u, ...r); };
    };
    const RealWorker = window.Worker; window.Worker = function (u, o) {
      const p = find(u); if (!p) return new RealWorker(u, o);
      const table = {}; for (const k of map.keys()) table[k] = urlOf(k); const lead = `(${inWorker})(${JSON.stringify(table)},${JSON.stringify(ROOT)},${JSON.stringify(folder(p))});\n`;
      // Browsers refuse to start a module worker from a sealed frame, so a plain worker loads the module and holds early messages for it.
      if (o?.type === 'module') return new RealWorker(URL.createObjectURL(new Blob([`${lead}{const q=[],hold=(e)=>{q.push(e);e.stopImmediatePropagation()};addEventListener('message',hold);import(${JSON.stringify(flat(p))}).then(()=>{removeEventListener('message',hold);for(const e of q)dispatchEvent(new MessageEvent('message',{data:e.data,ports:[...e.ports]}))},(e)=>setTimeout(()=>{throw e}))}`], { type: 'text/javascript' })));
      return new RealWorker(URL.createObjectURL(new Blob([lead, read(p)], { type: 'text/javascript' })), o);
    }; window.Worker.prototype = RealWorker.prototype;

    /* The page itself. */
    const doc = new DOMParser().parseFromString(read(entry), 'text/html'); let own = null; const modules = !!doc.querySelector('script[type="module"],script[type="importmap"]');
    for (const el of doc.querySelectorAll('base,meta[http-equiv],link[rel~="manifest"],link[rel~="preload"],link[rel~="modulepreload"],link[rel~="preconnect"],link[rel~="dns-prefetch"]')) el.remove();
    for (const el of doc.querySelectorAll('script[type="importmap"]')) { try { own = JSON.parse(el.textContent); } catch { /* ignore a broken map */ } el.remove(); }
    for (const el of doc.querySelectorAll('*')) {
      el.removeAttribute('integrity');
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (el.localName === 'script' && n === 'src') { const p = find(a.value); if (p) a.value = el.type === 'module' ? moduleUrl(p) : urlOf(p); }
        else if (loads(el, n)) a.value = swap(a.value); else if (n === 'srcset') a.value = set(a.value); else if (n === 'style' && a.value.includes('url(')) a.value = css(a.value, folder(entry));
      }
      if (el.localName === 'style') el.textContent = css(el.textContent, folder(entry));
      if (el.localName === 'script' && el.type === 'module' && !el.src) el.textContent = rename(el.textContent, entry, (p) => '@@/' + p);
    }
    if (modules) { const s = doc.createElement('script'); s.type = 'importmap'; s.textContent = importMap(own).replace(/</g, '\\u003c'); doc.head.prepend(s); }
    const b = doc.createElement('base'); b.href = folder(entry); doc.head.prepend(b);
    const html = (doc.doctype ? '<!doctype html>' : '') + doc.documentElement.outerHTML;
    document.open(); listen.call(window, 'message', orders);
    addEventListener('pagehide', () => { if (timer) send(); });
    addEventListener('error', (e) => { if (e.message) out.postMessage({ mako: 'error', text: `${e.message} (line ${e.lineno})` }, '*'); });
    document.addEventListener('click', (e) => {
      const a = e.target.closest?.('a[href]'); if (!a || e.defaultPrevented) return; const h = a.getAttribute('href'); if (/^javascript:/i.test(h)) return;
      e.preventDefault(); if (h.startsWith('#')) { location.hash = h; return; }
      const p = find(h); if (p && /\.html?$/i.test(p)) out.postMessage({ mako: 'page', path: p }, '*'); else if (p === null) out.postMessage({ mako: 'link', url: a.href }, '*');
    });
    const mend = (el) => { if (el.nodeType !== 1) return; for (const k of ['src', 'poster']) { const v = el.getAttribute(k); if (v && find(v)) sa.call(el, k, el.localName === 'script' ? script(v, el) : swap(v)); } const s = el.getAttribute('style'); if (s?.includes('url(')) { const t = css(s, folder(entry)); if (t !== s) sa.call(el, 'style', t); } if (el.localName === 'style' && el.textContent.includes('url(')) { const t = css(el.textContent, folder(entry)); if (t !== el.textContent) el.textContent = t; } };
    new MutationObserver((list) => { for (const m of list) { if (m.type === 'attributes') mend(m.target); else for (const n of m.addedNodes) { mend(n); n.querySelectorAll?.('[src],[poster],[style*="url("],style').forEach(mend); } } }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'style', 'poster'] });
    document.write(html); document.close();
    out.postMessage({ mako: 'started', title: document.title }, '*');
  }
})();
