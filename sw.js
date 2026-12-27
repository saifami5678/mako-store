// Keeps the store working without internet and hands installed apps their files.
// Everything is kept in IndexedDB, because other sites on the same github.io address may clear the normal cache.
const SHELL = ['./', 'index.html', 'player.html', 'store.config.json', 'manifest.webmanifest', 'css/store.css', 'catalog/catalog.json', 'icons/icon-192.png',
  'fonts/kaku-400.woff2', 'fonts/kaku-500.woff2', 'fonts/kaku-700.woff2', 'shared/rules.js', 'shared/parcel.js', 'shared/zip.js',
  'js/py/run.html', 'js/py/_mako.py', 'js/py/_turns.py', 'js/py/turtle.py', ...['app', 'api', 'box', 'db', 'disk', 'glean', 'install', 'jobs', 'open', 'ownsaves', 'pad', 'pages', 'palette', 'parts', 'player', 'publish', 'python', 'saves', 'stats', 'theme', 'ui', 'upload', 'py/run'].map((f) => `js/${f}.js`)];
const BASE = new URL('./', location).pathname;
let dbp;
const db = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('mako-store', 1);
  r.onupgradeneeded = () => { for (const s of ['lib', 'files', 'saves', 'shell']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; r.result.onclose = () => { dbp = null; }; ok(r.result); }; r.onerror = () => { dbp = null; no(r.error); };
}));
const get = async (store, key) => { const d = await db(); return new Promise((ok, no) => { const r = d.transaction(store).objectStore(store).get(key); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
const put = async (store, key, val) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(store, 'readwrite'); t.objectStore(store).put(val, key); t.oncomplete = ok; t.onerror = () => no(t.error); }); };
const keep = async (key, res) => { try { await put('shell', key, { type: res.headers.get('Content-Type') || '', buf: await res.arrayBuffer() }); } catch { /* storage full: the store still works online */ } };
const kept = async (key) => { const f = await get('shell', key).catch(() => null); return f && new Response(f.buf, { headers: { 'Content-Type': f.type } }); };

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(Promise.all(SHELL.map(async (p) => { const r = await fetch(new Request(p, { cache: 'reload' })); if (r.ok) await keep(p === './' ? 'index.html' : p, r); }))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(BASE)) return;
  let p = u.pathname.slice(BASE.length); try { p = decodeURIComponent(p); } catch { return; }
  if (p.startsWith('play/')) { e.respondWith(play(p.slice(5), e.request)); return; }
  if (/^(api|files|runtime|catalog\/packages)\//.test(p)) return;
  p ||= 'index.html';
  e.respondWith((async () => {
    const net = fetch(e.request, e.request.mode === 'navigate' ? {} : { cache: 'no-cache' }).then((r) => { if (r.ok && r.status === 200) e.waitUntil(keep(p, r.clone())); return r; });
    const slow = new Promise((ok) => setTimeout(ok, 3000));
    try { return await Promise.race([net, slow.then(() => kept(p)).then((r) => r || net)]); } catch { return (await kept(p)) || Response.error(); }
  })());
});

// Files of the owner's own installed apps, at play/<app>/<file>. Uploaded apps never come here: they run sealed, see js/box.js.
const HELPER = `try{const s={register:()=>new Promise(()=>{}),ready:new Promise(()=>{}),controller:null,getRegistration:async()=>undefined,getRegistrations:async()=>[],addEventListener(){},removeEventListener(){}};Object.defineProperty(navigator,'serviceWorker',{get:()=>s,configurable:true})}catch(e){}`;
async function play(rest, req) {
  const cut = rest.indexOf('/'), id = cut < 0 ? rest : rest.slice(0, cut); let path = cut < 0 ? '' : rest.slice(cut + 1);
  if (path === '__store.js') return new Response(HELPER, { headers: { 'Content-Type': 'text/javascript' } });
  const app = await get('lib', id); if (!app || !app.trusted) return new Response('This app is not installed.', { status: 404 });
  if (!path || path.endsWith('/')) path += path ? 'index.html' : app.entry;
  const f = await get('files', `${id}\n${app.key}\n${path}`); if (!f) return new Response('Not found', { status: 404 });
  if (f.disk) { let d = await (await navigator.storage.getDirectory()).getDirectoryHandle('mako-store'); const p = f.disk.split('/'), n = p.pop(); for (const x of p) d = await d.getDirectoryHandle(x); f.blob = await (await d.getFileHandle(n)).getFile(); }
  const all = f.blob || f.buf, total = f.blob ? f.blob.size : f.buf.byteLength, headers = { 'Content-Type': f.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (f.type.startsWith('text/html')) { const t = new TextDecoder().decode(f.buf || await f.blob.arrayBuffer()), tag = '<script src="' + BASE + 'play/' + id + '/__store.js"></script>'; return new Response(/<head[^>]*>/i.test(t) ? t.replace(/<head[^>]*>/i, (m) => m + tag) : tag + t, { headers }); }
  const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || '');
  if (r) { const a = +r[1], b = Math.min(r[2] ? +r[2] : Infinity, total - 1); return new Response(all.slice(a, b + 1), { status: 206, headers: { ...headers, 'Content-Range': `bytes ${a}-${b}/${total}` } }); }
  return new Response(all, { headers });
}
