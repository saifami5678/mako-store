// Two places hold apps: the shelf on GitHub (always there) and the personal server (there when it is switched on).
const HOME = new URL('./', document.baseURI).href;
export const state = { config: {}, server: null, needsOwner: false, limits: null, me: null, apps: [], stats: {}, ready: null };
const mem = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private window */ } } };
export { mem };
const tokenKey = () => `mako.token:${state.server}`;
export const authHeaders = () => { const t = state.server && mem.get(tokenKey()); return t ? { Authorization: `Bearer ${t}` } : {}; };
export const file = (p) => new URL(p, state.server).href;

/** quiet: a lost connection does not count as the server being off. Used by uploads, which simply try again. */
export async function call(method, path, body, { quiet = false, ms = 3e4 } = {}) {
  if (!state.server) throw new Error('The server is off right now.');
  let r; try { r = await fetch(new URL(path, state.server), { method, headers: { ...authHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) }); } catch { if (!quiet) { state.server = null; state.me = null; } throw Object.assign(new Error('The server did not answer. Check that it is switched on.'), { network: true }); }
  const j = await r.json().catch(() => ({})); if (r.status === 401 && state.me) { state.me = null; mem.set(tokenKey(), null); }
  if (!r.ok) throw Object.assign(new Error(j.error || 'The server had a problem. Try again.'), { report: j.report, status: r.status }); return j;
}
/** Sends a file and reports how far it is. */
export const send = (method, path, blob, step) => new Promise((ok, no) => {
  const x = new XMLHttpRequest(); x.open(method, new URL(path, state.server)); for (const [k, v] of Object.entries(authHeaders())) x.setRequestHeader(k, v);
  // A connection can die without saying so: 20 seconds without movement, or 3 minutes without an answer once everything is sent.
  let dog; const alive = (ms = 2e4) => { clearTimeout(dog); dog = setTimeout(() => x.abort(), ms); }; alive(); x.upload.onload = () => alive(18e4); x.onloadend = () => clearTimeout(dog); x.onabort = () => no(new Error('The connection stopped. Trying again.'));
  x.upload.onprogress = (e) => { if (e.loaded < e.total) alive(); if (e.lengthComputable) step?.(e.loaded / e.total); };
  x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch { /* handled below */ } if (x.status < 300) ok(j); else no(Object.assign(new Error(j.error || 'The upload did not finish. Try again.'), { report: j.report, status: x.status })); };
  x.onerror = () => no(new Error('The upload was cut off. Check the connection and try again.')); x.send(blob);
});
export async function signIn(kind, body) { const r = await call('POST', `api/${kind}`, body); mem.set(tokenKey(), r.token); state.me = (await call('GET', 'api/me').catch(() => null))?.me || r.me; }
export async function signOut() { await call('POST', 'api/signout').catch(() => {}); mem.set(tokenKey(), null); state.me = null; }
export const newToken = (t) => mem.set(tokenKey(), t);

async function reach(url) {
  try { const r = await fetch(new URL('api/health', url), { signal: AbortSignal.timeout(6000), cache: 'no-store' }); const j = r.ok && await r.json(); return j?.store === 'mako' ? j : null; } catch { return null; }
}
export const tidyServer = (s) => { try { const u = new URL(/^https?:\/\//.test(s) ? s : 'https://' + s); if (!/^https?:$/.test(u.protocol)) return null; return u.origin + '/'; } catch { return null; } };
export async function connect(url) { const j = await reach(url); if (!j) return false; state.server = url; state.needsOwner = j.needsOwner; state.limits = j.limits; state.me = (await call('GET', 'api/me').catch(() => ({}))).me || null; return true; }

/** The server and account used last time, without loading the whole store. For the player. */
export async function quickConnect() { const url = mem.get('mako.last'); return !!url && !!mem.get(`mako.token:${url}`) && connect(url); }

/** Is there a server that ought to answer? A store without one is complete too: apps from the shelf, uploads through GitHub. */
export const hasServer = () => !!(state.config.server || mem.get('mako.server') || !/\.github\.io$/.test(location.hostname));
const soon = (ms) => new Promise((ok) => setTimeout(ok, ms, 'late'));
export async function load() {
  const json = (p) => fetch(new URL(p, HOME)).then((r) => r.json());
  const [config, shelf] = await Promise.all([json('store.config.json').catch(() => ({})), json('catalog/catalog.json').catch(() => ({ apps: [] }))]);
  state.config = config;
  // Only apps on the store's own shelf can be marked as the owner's. A connected server can never give itself that.
  const fromShelf = shelf.apps.map((a) => ({ ...a, base: HOME, builds: a.builds || {} })); state.apps = fromShelf;
  const own = /\.github\.io$/.test(location.hostname) ? null : HOME, mine = tidyServer(config.server || '');
  const join = async () => { for (const url of [...new Set([mem.get('mako.server'), own, mine].filter(Boolean))]) if (await connect(url)) break; await merge(fromShelf, [HOME, mine]); };
  // A server that takes long does not hold up the store. Its part appears when it answers.
  const joined = join(); if (await Promise.race([joined, soon(2500)]) === 'late') joined.then(() => state.server && dispatchEvent(new Event('mako:late'))); return state;
}
/** Adds what the server knows: its own apps, the numbers, and what was taken down. Only the store's own server can hide an app from the shelf. */
async function merge(fromShelf, ownServers) {
  mem.set('mako.last', state.server); if (state.server) try {
    const live = await call('GET', 'api/catalog'); state.stats = live.stats; const ids = new Set(live.apps.map((a) => a.id)), gone = new Set(ownServers.includes(state.server) ? live.removed : []);
    state.apps = [...live.apps.map(({ trusted, saves, ...a }) => ({ ...a, base: state.server, live: true })), ...fromShelf.filter((a) => !ids.has(a.id) && !gone.has(a.id))];
  } catch { state.server = null; }
}
export const reload = () => (state.ready = load());
export const findApp = (id) => state.apps.find((a) => a.id === id);
export const pic = (a, p) => p && new URL(p, a.base).href;
const pics = new Map();
/** Pictures that are not public yet need the sign-in, so they are fetched first. */
export async function privatePic(p) { if (!p) return null; if (!pics.has(p)) pics.set(p, fetch(file(p), { headers: authHeaders() }).then((r) => (r.ok ? r.blob() : null)).then((b) => b && URL.createObjectURL(b)).catch(() => null)); return pics.get(p); }
export const formLink = (t = 'submit-app.yml', title = '') => `https://github.com/${state.config.repo}/issues/new?template=${t}${title && `&title=${encodeURIComponent(title)}`}`;
