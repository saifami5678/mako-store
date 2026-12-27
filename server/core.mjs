// The heart of the server: accounts, uploads, checks, reviews, saves, the review desk. It does not know where it runs.
// Two homes use it: server/server.mjs on the owner's computer, and cloud/worker.mjs day and night at Cloudflare.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { LIMITS, PLATFORMS, checkListing, cleanVersion, gb, imageType, slug, typeOf } from '../shared/rules.js';

const kdf = promisify(scrypt);
const sha = (x) => createHash('sha256').update(x).digest('hex');
export class Stop extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra; } }
export const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
// Any page may ask, because sign-in uses a token the page has to send itself, never a cookie.
export const OPEN = { 'Access-Control-Allow-Origin': '*' }, PREFLIGHT = { ...OPEN, 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '86400' };
/** Which part of a file was asked for. */
export function ranged(size, range, headers) {
  const r = /^bytes=(\d*)-(\d*)$/.exec(range || ''); let a = 0, b = size - 1, status = 200;
  if (r && (r[1] || r[2])) { if (r[1]) { a = +r[1]; if (r[2]) b = Math.min(b, +r[2]); } else a = Math.max(0, size - r[2]); if (a > b) return { status: 416, headers: { 'Content-Range': `bytes */${size}` }, body: '' }; status = 206; headers = { ...headers, 'Content-Range': `bytes ${a}-${b}/${size}` }; }
  return { status, headers: { 'Accept-Ranges': 'bytes', 'Content-Length': String(b - a + 1), ...headers }, a, b };
}

/** home: { kind, db, store, limits, highest, shelf(), ownerCode(), ownerDone(), check(), backup(), later(), exportShelf? }. A request is { method, url, path, header(name), ip, length, body }. */
export async function makeCore(home) {
  const { db, store } = home, now = () => Date.now();
  const limits = () => { const l = { ...LIMITS, ...home.limits }; for (const r of db.all('SELECT * FROM settings')) if (r.key in l && r.key in home.highest) l[r.key] = r.value; return l; };
  const hasOwner = () => !!db.get(`SELECT 1 FROM users WHERE role = 'owner'`);

  /* ---------- people ---------- */
  const hashPass = async (p, salt = randomBytes(16)) => `${salt.toString('hex')}:${(await kdf(p.normalize('NFKC'), salt, 32)).toString('hex')}`;
  const samePass = async (p, stored) => { const [s, h] = stored.split(':'); return timingSafeEqual(await kdf(p.normalize('NFKC'), Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex')); };
  const decoy = await hashPass(randomBytes(8).toString('hex'));
  const session = (user) => { const t = randomBytes(32).toString('base64url'); db.run('INSERT INTO sessions VALUES (?,?,?)', sha(t), user, now() + 60 * 864e5); return t; };
  const whoIs = (req) => {
    const t = /^Bearer ([\w-]{20,80})$/.exec(req.header('authorization') || '')?.[1]; if (!t) return null;
    return db.get('SELECT u.id, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user WHERE s.hash = ? AND s.expires > ? AND u.blocked = 0', sha(t), now()) || null;
  };
  const buckets = new Map();
  const limit = (req, kind, max, seconds) => {
    const k = kind + req.ip, t = now();
    let b = buckets.get(k); if (!b || b.until < t) buckets.set(k, b = { n: 0, until: t + seconds * 1e3 });
    if (++b.n > max) throw new Stop(429, `Too many tries. Wait ${Math.ceil((b.until - t) / 60e3)} min and try again.`);
    if (buckets.size > 5000) for (const [x, y] of buckets) if (y.until < t) buckets.delete(x);
  };

  /* ---------- reading requests ---------- */
  const readAll = async (req, max, tooLong) => { if (req.length > max) throw new Stop(413, tooLong); let n = 0; const parts = []; for await (const c of req.body) { if ((n += c.length) > max) throw new Stop(413, tooLong); parts.push(c); } return Buffer.concat(parts); };
  const readJson = async (req, max = 64e3) => { const t = await readAll(req, max, 'That is too long.'); try { const v = JSON.parse(t.toString() || '{}'); if (v && typeof v === 'object') return v; } catch { /* below */ } throw new Stop(400, 'The request could not be read.'); };
  const image = async (req) => {
    const d = await readAll(req, LIMITS.image, `The file is too large. The limit is ${gb(LIMITS.image)}.`); if (!d.length) throw new Stop(400, 'The file is empty.');
    const kind = imageType(d); if (!kind) throw new Stop(400, 'Pictures must be PNG, JPG or WebP.'); const name = `${sha(d)}.${kind}`; await store.putImage(name, d); return name;
  };

  /* ---------- apps ---------- */
  const parse = (r) => r && { ...r, draft: JSON.parse(r.draft), listing: r.listing ? JSON.parse(r.listing) : null };
  const app = (id) => parse(db.get('SELECT a.*, u.name AS dev FROM apps a JOIN users u ON u.id = a.user WHERE a.id = ?', id));
  const buildsOf = (id, states) => db.all('SELECT * FROM builds WHERE app = ? ORDER BY id DESC', id).filter((b) => states.includes(b.state)).map((b) => ({ ...b, report: JSON.parse(b.report) }));
  const mine = (id, me) => { const a = app(id); if (!a) throw new Stop(404, 'That app does not exist.'); if (a.user !== me.id) throw new Stop(403, 'That app belongs to someone else.'); return a; };
  const touch = (a) => db.run('UPDATE apps SET draft = ?, updated = ? WHERE id = ?', JSON.stringify(a.draft), now(), a.id);
  const editable = (a) => { if (a.waiting) throw new Stop(409, 'This is waiting for a check. Take it back first if you want to change it.'); if (a.state === 'removed') throw new Stop(409, 'This app was taken down. Ask the store owner about it.'); };
  const stats = (id) => { const r = db.get('SELECT COUNT(*) n, AVG(stars) s FROM reviews WHERE app = ?', id); return { rating: r.n ? Math.round(r.s * 10) / 10 : null, ratings: r.n, installs: db.get('SELECT installs FROM counts WHERE app = ?', id)?.installs || 0 }; };
  const publicApp = (a, listing = a.listing, states = ['live']) => {
    const builds = {};
    for (const b of buildsOf(a.id, states)) builds[b.platform] ??= { version: b.version, size: b.size, sha256: b.sha256, notes: b.notes || undefined, ...(b.platform === 'web' && b.pieces ? { piece: LIMITS.piece, pieces: JSON.parse(b.pieces) } : {}), file: `files/build/${b.id}/${encodeURIComponent(b.filename)}` };
    return { id: a.id, name: listing.name, tagline: listing.tagline, about: listing.about, category: listing.category, internet: listing.internet, developer: a.dev,
      icon: listing.icon && `files/img/${listing.icon}`, shots: (listing.shots || []).map((s) => `files/img/${s}`), updated: new Date(a.updated).toISOString(), builds, history: db.all('SELECT platform, version, notes, created FROM versions WHERE app = ? ORDER BY id DESC LIMIT 12', a.id).map((v) => ({ platform: v.platform, version: v.version, notes: v.notes, date: new Date(v.created).toISOString() })) };
  };
  const forDev = (a) => ({ ...publicApp(a, a.draft, ['new', 'live']), state: a.state, waiting: !!a.waiting, note: a.note, live: !!a.listing && a.state === 'live',
    files: buildsOf(a.id, ['new', 'live']).map(({ id, platform, version, filename, size, sha256, report, state, notes }) => ({ id, platform, version, filename, size, sha256, report, state, notes })) });
  const imageIsLive = (name) => db.all(`SELECT listing FROM apps WHERE state = 'live' AND listing IS NOT NULL`).some((r) => r.listing.includes(name));
  /* ---------- big uploads: sent in pieces, so a lost connection costs one piece and not the whole file ---------- */
  const checking = new Map(), busy = (id) => { const c = checking.get(id); if (c?.until < now()) { checking.delete(id); return undefined; } return c; };
  const used = (user) => db.get('SELECT COALESCE(SUM(b.size), 0) n FROM builds b JOIN apps a ON a.id = b.app WHERE a.user = ?', user).n + db.get('SELECT COALESCE(SUM(size), 0) n FROM uploads WHERE user = ?', user).n;
  const upload = (id, me) => { const u = db.get('SELECT * FROM uploads WHERE id = ? AND user = ?', id, need(me).id); if (!u) throw new Stop(404, 'This upload is not there any more. Start it again.'); return u; };
  const have = (id) => db.all('SELECT n FROM pieces WHERE upload = ? ORDER BY n', id).map((r) => r.n);
  const dropUpload = async (id) => { db.run('DELETE FROM uploads WHERE id = ?', id); await store.drop(id); };
  async function finish(u) {
    const say = (step, p = 0) => checking.set(u.id, { state: 'checking', step, p }), end = (x) => checking.set(u.id, { ...x, until: now() + 6e5 });
    try {
      say('Putting it together'); const h = createHash('sha256'); let n = 0; for await (const c of store.chunks(u.id)) { h.update(c); n += c.length; say('Putting it together', n / u.size); }
      const sum = h.digest('hex'); say('Checking the files'); const report = await home.check(u.platform, u.filename, u.id, { limits: limits(), step: (p, step = 'Checking the files') => say(step, p) });
      const a = app(u.app); if (report.ok && (!a || a.waiting || a.state === 'removed')) { report.ok = false; report.errors.push('This app cannot be changed right now.'); }
      if (!report.ok) { await dropUpload(u.id); end({ state: 'failed', error: report.errors[0], report }); return; }
      const pieces = u.platform === 'web' ? JSON.stringify(db.all('SELECT hash FROM pieces WHERE upload = ? ORDER BY n', u.id).map((r) => r.hash)) : null;
      await store.keep(u.id, sum);
      db.tx(() => { db.run(`DELETE FROM builds WHERE app = ? AND platform = ? AND state = 'new'`, u.app, u.platform); db.run('INSERT INTO builds (app, platform, version, filename, size, sha256, report, created, notes, pieces) VALUES (?,?,?,?,?,?,?,?,?,?)', u.app, u.platform, u.version, u.filename, u.size, sum, JSON.stringify(report), now(), u.notes, pieces); db.run('DELETE FROM uploads WHERE id = ?', u.id); db.run('UPDATE apps SET updated = ? WHERE id = ?', now(), u.app); });
      end({ state: 'done', report });
    } catch (e) { console.error(e); end({ state: 'failed', error: 'The server could not check this file. Try again.' }); }
  }
  const sweep = async () => {   // delete files nobody points to any more
    const keep = new Set(db.all('SELECT sha256 FROM builds').map((b) => b.sha256)); for (const f of await store.list('builds')) if (!keep.has(f)) await store.remove('builds', f);
    const text = db.all('SELECT draft, listing FROM apps').map((a) => a.draft + a.listing).join(); for (const f of await store.list('images')) if (!text.includes(f)) await store.remove('images', f);
  };
  /** Now and then: unfinished uploads go after three days. */
  const chores = async () => { for (const u of db.all('SELECT id FROM uploads WHERE updated < ?', now() - 3 * 864e5)) if (checking.get(u.id)?.state !== 'checking') await dropUpload(u.id); db.run('DELETE FROM sessions WHERE expires < ?', now()); };

  /* ---------- the routes ---------- */
  const need = (me) => { if (!me) throw new Stop(401, 'Sign in first.'); return me; };
  const boss = (me) => { if (need(me).role !== 'owner') throw new Stop(403, 'Only the store owner can do this.'); return me; };
  const routes = [
    ['GET', /^\/api\/health$/, () => ({ store: 'mako', name: 'Mako Store server', home: home.kind, needsOwner: !hasOwner(), limits: limits() })],
    ['POST', /^\/api\/signup$/, async ({ req }) => {
      limit(req, 'signup', 8, 3600);
      const b = await readJson(req), name = String(b.name || '').trim().replace(/\s+/g, ' '), pass = String(b.password || '');
      if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{1,23}$/u.test(name)) throw new Stop(400, 'Names are 2 to 24 letters or numbers.');
      if (pass.length < 8 || pass.length > 200) throw new Stop(400, 'Passwords need at least 8 characters.');
      let role = 'member';
      if (b.ownerCode) { if (!home.ownerCode() || hasOwner() || String(b.ownerCode).trim() !== home.ownerCode()) throw new Stop(403, 'That owner code is not right.'); role = 'owner'; }
      if (db.get('SELECT 1 FROM users WHERE name = ?', name)) throw new Stop(409, 'Someone already uses that name.');
      const h = await hashPass(pass);
      let id; try { id = Number(db.run('INSERT INTO users (name, pass, role, created) VALUES (?,?,?,?)', name, h, role, now()).lastInsertRowid); } catch { throw new Stop(409, 'Someone already uses that name.'); }
      if (role === 'owner') await home.ownerDone();
      return { token: session(id), me: { name, role } };
    }],
    ['POST', /^\/api\/signin$/, async ({ req }) => {
      limit(req, 'signin', 12, 900);
      const b = await readJson(req), u = db.get('SELECT * FROM users WHERE name = ?', String(b.name || '').trim());
      const ok = await samePass(String(b.password || '').slice(0, 200), u?.pass || decoy);
      if (!u || !ok || u.blocked) throw new Stop(401, 'The name or password is not right.');
      db.run('DELETE FROM sessions WHERE expires < ?', now());
      return { token: session(u.id), me: { name: u.name, role: u.role } };
    }],
    ['POST', /^\/api\/signout$/, ({ req }) => { const t = (req.header('authorization') || '').slice(7); db.run('DELETE FROM sessions WHERE hash = ?', sha(t)); return {}; }],
    ['GET', /^\/api\/me$/, ({ me }) => ({ me: me && { name: me.name, role: me.role, todo: me.role === 'owner' ? db.get('SELECT (SELECT COUNT(*) FROM apps WHERE waiting = 1) + (SELECT COUNT(*) FROM reports WHERE open = 1) n').n : 0, fix: db.get(`SELECT COUNT(*) n FROM apps WHERE user = ? AND note <> '' AND waiting = 0`, me.id).n } })],
    ['POST', /^\/api\/reset$/, async ({ req }) => {   // a new password, with the one-time code the owner gave
      limit(req, 'signin', 12, 900); const b = await readJson(req), u = db.get('SELECT * FROM users WHERE name = ?', String(b.name || '').trim()), c = u && db.get('SELECT * FROM codes WHERE user = ? AND expires > ?', u.id, now());
      const own = u?.role === 'owner' && home.ownerCode() && String(b.code || '').trim() === home.ownerCode();   // the owner has nobody to ask, so a fresh owner code works for them
      if (!own) if (!c || u.blocked || c.hash !== sha(String(b.code || '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''))) throw new Stop(403, 'That name and code do not go together, or the code is too old.');
      if (String(b.password || '').length < 8 || String(b.password).length > 200) throw new Stop(400, 'Passwords need at least 8 characters.');
      const h = await hashPass(String(b.password)); db.tx(() => { db.run('UPDATE users SET pass = ? WHERE id = ?', h, u.id); db.run('DELETE FROM codes WHERE user = ?', u.id); db.run('DELETE FROM sessions WHERE user = ?', u.id); }); if (own) await home.ownerDone(); return { token: session(u.id), me: { name: u.name, role: u.role } };
    }],
    ['POST', /^\/api\/password$/, async ({ req, me }) => {
      need(me); limit(req, 'signin', 12, 900); const b = await readJson(req);
      if (!await samePass(String(b.old || ''), db.get('SELECT pass FROM users WHERE id = ?', me.id).pass)) throw new Stop(403, 'Your current password is not right.');
      if (String(b.new || '').length < 8 || String(b.new).length > 200) throw new Stop(400, 'Passwords need at least 8 characters.');
      db.run('UPDATE users SET pass = ? WHERE id = ?', await hashPass(String(b.new)), me.id); db.run('DELETE FROM sessions WHERE user = ?', me.id); return { token: session(me.id) };
    }],
    ['DELETE', /^\/api\/me$/, async ({ me }) => {
      need(me); if (me.role === 'owner') throw new Stop(409, 'The owner account cannot be deleted here.');
      db.tx(() => { db.run('DELETE FROM apps WHERE user = ?', me.id); db.run('DELETE FROM users WHERE id = ?', me.id); }); await sweep(); return {};
    }],

    ['GET', /^\/api\/catalog$/, () => {
      const apps = db.all(`SELECT a.*, u.name AS dev FROM apps a JOIN users u ON u.id = a.user WHERE a.state = 'live' AND a.listing IS NOT NULL ORDER BY a.updated DESC`).map((a) => publicApp(parse(a)));
      const st = {}; for (const id of new Set([...apps, ...home.shelf().apps].map((a) => a.id))) st[id] = stats(id);
      return { apps, stats: st, removed: db.all(`SELECT id FROM apps WHERE state = 'removed'`).map((r) => r.id) };
    }],
    ['POST', /^\/api\/apps\/([\w-]+)\/installed$/, ({ req, id }) => { limit(req, 'count' + id, 3, 864e2); known(id); db.run('INSERT INTO counts VALUES (?,1) ON CONFLICT(app) DO UPDATE SET installs = installs + 1', id); db.run('INSERT INTO daily VALUES (?,?,1) ON CONFLICT(app, day) DO UPDATE SET installs = installs + 1', id, new Date().toISOString().slice(0, 10)); return {}; }],
    ['GET', /^\/api\/apps\/([\w-]+)\/reviews$/, ({ id, me }) => ({ ...stats(id), reviews: db.all('SELECT r.stars, r.text, r.reply, r.created, u.name, u.id FROM reviews r JOIN users u ON u.id = r.user WHERE app = ? ORDER BY r.created DESC LIMIT 100', id).map((r) => ({ stars: r.stars, text: r.text, reply: r.reply, created: r.created, name: r.name, mine: r.id === me?.id, key: me?.role === 'owner' || runs(id, me) ? r.id : undefined })), canReply: runs(id, me) })],
    ['PUT', /^\/api\/apps\/([\w-]+)\/reply\/(\d+)$/, async ({ req, id, me, m }) => { need(me); if (!runs(id, me)) throw new Stop(403, 'Only the person who made this app can reply.'); const b = await readJson(req); if (!db.run('UPDATE reviews SET reply = ? WHERE app = ? AND user = ?', String(b.text || '').trim().slice(0, 600), id, Number(m[2])).changes) throw new Stop(404, 'That review is gone.'); return {}; }],
    ['GET', /^\/api\/apps\/([\w-]+)\/stats$/, ({ id, me }) => {
      need(me); if (!runs(id, me)) throw new Stop(403, 'Only the person who made this app can see this.'); const by = Object.fromEntries(db.all('SELECT day, installs FROM daily WHERE app = ?', id).map((r) => [r.day, r.installs]));
      const days = Array.from({ length: 30 }, (_, i) => new Date(now() - (29 - i) * 864e5).toISOString().slice(0, 10)).map((day) => ({ day, installs: by[day] || 0 }));
      return { ...stats(id), days, stars: [1, 2, 3, 4, 5].map((n) => db.get('SELECT COUNT(*) n FROM reviews WHERE app = ? AND stars = ?', id, n).n) };
    }],
    ['PUT', /^\/api\/apps\/([\w-]+)\/review$/, async ({ req, id, me }) => {
      need(me); limit(req, 'review', 20, 3600); known(id); const b = await readJson(req), stars = Math.round(Number(b.stars));
      if (!(stars >= 1 && stars <= 5)) throw new Stop(400, 'Choose 1 to 5 stars.');
      if (app(id)?.user === me.id) throw new Stop(403, 'You cannot rate your own app.');
      db.run('INSERT INTO reviews (app, user, stars, text, created) VALUES (?,?,?,?,?) ON CONFLICT(app, user) DO UPDATE SET stars = excluded.stars, text = excluded.text, created = excluded.created', id, me.id, stars, String(b.text || '').trim().slice(0, 600), now()); return {};
    }],
    ['DELETE', /^\/api\/apps\/([\w-]+)\/review(?:\/(\d+))?$/, ({ id, me, m }) => { need(me); if (m[2]) boss(me); db.run('DELETE FROM reviews WHERE app = ? AND user = ?', id, m[2] ? Number(m[2]) : me.id); return {}; }],
    ['POST', /^\/api\/apps\/([\w-]+)\/report$/, async ({ req, id }) => {
      limit(req, 'report', 6, 3600); known(id); const b = await readJson(req);
      if (!['copied', 'harmful', 'broken', 'other'].includes(b.reason)) throw new Stop(400, 'Choose what is wrong.');
      db.run('INSERT INTO reports (app, reason, text, created) VALUES (?,?,?,?)', id, b.reason, String(b.text || '').trim().slice(0, 1500), now()); return {};
    }],

    ['GET', /^\/api\/mine$/, ({ me }) => ({ apps: db.all('SELECT a.*, u.name AS dev FROM apps a JOIN users u ON u.id = a.user WHERE a.user = ? ORDER BY a.updated DESC', need(me).id).map((a) => forDev(parse(a))), used: used(me.id), limits: limits(), uploads: db.all('SELECT id, app, platform, version, filename, size, updated FROM uploads WHERE user = ? ORDER BY updated DESC', me.id).map((u) => ({ ...u, have: have(u.id).length })) })],
    ['POST', /^\/api\/apps$/, async ({ req, me }) => {
      need(me); limit(req, 'create', 10, 3600);
      const { listing, errors } = checkListing(await readJson(req)); if (errors.length) throw new Stop(400, errors[0]);
      if (db.get('SELECT COUNT(*) n FROM apps WHERE user = ?', me.id).n >= 50) throw new Stop(409, 'One account can have 50 apps.');
      const base = slug(listing.name) || 'app', taken = new Set(home.shelf().apps.map((a) => a.id)); let id = base;
      for (let n = 2; taken.has(id) || db.get('SELECT 1 FROM apps WHERE id = ?', id); n++) id = `${base}-${n}`;
      db.run('INSERT INTO apps (id, user, draft, created, updated) VALUES (?,?,?,?,?)', id, me.id, JSON.stringify({ ...listing, icon: null, shots: [] }), now(), now());
      return { id };
    }],
    ['PATCH', /^\/api\/apps\/([\w-]+)$/, async ({ req, id, me }) => {
      const a = mine(id, need(me)); editable(a); const { listing, errors } = checkListing({ ...a.draft, ...await readJson(req) }); if (errors.length) throw new Stop(400, errors[0]);
      a.draft = { ...a.draft, ...listing }; touch(a); return forDev(app(id));
    }],
    ['PUT', /^\/api\/apps\/([\w-]+)\/icon$/, async ({ req, id, me }) => { limit(req, 'image', 60, 3600); const a = mine(id, need(me)); editable(a); a.draft.icon = await image(req); touch(a); return forDev(app(id)); }],
    ['POST', /^\/api\/apps\/([\w-]+)\/shots$/, async ({ req, id, me }) => {
      limit(req, 'image', 60, 3600); const a = mine(id, need(me)); editable(a); if (a.draft.shots.length >= LIMITS.shots) throw new Stop(409, `Up to ${LIMITS.shots} screenshots.`);
      a.draft.shots.push(await image(req)); touch(a); return forDev(app(id));
    }],
    ['DELETE', /^\/api\/apps\/([\w-]+)\/shots$/, ({ id, me }) => { const a = mine(id, need(me)); editable(a); a.draft.shots = []; touch(a); return {}; }],
    ['POST', /^\/api\/apps\/([\w-]+)\/uploads$/, async ({ req, id, me }) => {
      need(me); limit(req, 'upload', 60, 3600); const a = mine(id, me); editable(a); const b = await readJson(req), platform = String(b.platform), size = Number(b.size), l = limits();
      if (!Object.hasOwn(PLATFORMS, platform)) throw new Stop(400, 'Unknown kind of device.'); if (platform !== 'web' && !l.native) throw new Stop(409, 'This store takes games and apps that run in the store, but no programs.');
      const version = cleanVersion(b.version); if (!version) throw new Stop(400, 'Give the file a version number, like 1.0.');
      if (!Number.isSafeInteger(size) || size < 1) throw new Stop(400, 'The file is empty.');
      const max = platform === 'web' ? l.webZip : l.native; if (size > max) throw new Stop(413, `The file is too large. The limit is ${gb(max)}.`);
      const filename = String(b.filename || '').replace(/^.*[\\/]/, '').replace(/[^\w.() -]/g, '_').slice(-80) || `${id}.zip`, print = String(b.print || '').slice(0, 80), notes = String(b.notes || '').trim().slice(0, 1000);
      const same = print && db.get('SELECT * FROM uploads WHERE app = ? AND user = ? AND platform = ? AND size = ? AND print = ?', id, me.id, platform, size, print);
      if (same && checking.get(same.id)?.state !== 'checking') { checking.delete(same.id); db.run('UPDATE uploads SET version = ?, notes = ?, updated = ? WHERE id = ?', version, notes, now(), same.id); return { id: same.id, piece: l.piece, have: have(same.id) }; }
      for (const u of db.all('SELECT id FROM uploads WHERE app = ? AND platform = ?', id, platform)) if (checking.get(u.id)?.state !== 'checking') await dropUpload(u.id);
      if (me.role !== 'owner' && used(me.id) + size > l.perPerson) throw new Stop(413, `Your account can hold ${gb(l.perPerson)}, and this file does not fit in what is left.`);
      if (await store.free() - size < l.keepFree) throw new Stop(507, 'The store does not have enough free space for this file.');
      const uid = randomBytes(12).toString('hex'); await store.begin(uid); db.run('INSERT INTO uploads VALUES (?,?,?,?,?,?,?,?,?,?)', uid, id, me.id, platform, version, notes, filename, size, print, now());
      return { id: uid, piece: l.piece, have: [] };
    }],
    ['PUT', /^\/api\/uploads\/([0-9a-f]{24})\/(\d+)$/, async ({ req, id, me, m, url }) => {
      const u = upload(id, me), n = Number(m[2]), from = n * LIMITS.piece, length = Math.min(LIMITS.piece, u.size - from); if (length <= 0) throw new Stop(400, 'That piece does not belong to this file.'); if (busy(id)) throw new Stop(409, 'This file is already being checked.');
      const want = url.searchParams.get('sha'), h = createHash('sha256'), f = await store.piece(id, from); let at = 0;
      try { for await (const c of req.body) { if (at + c.length > length) throw new Stop(413, 'That piece is too long.'); h.update(c); await f.write(c); at += c.length; } } finally { await f.close(); }
      const hash = h.digest('hex'); if (at !== length || (want && want !== hash)) throw new Stop(422, 'A piece arrived damaged.');
      db.run('INSERT OR REPLACE INTO pieces VALUES (?,?,?)', id, n, hash); db.run('UPDATE uploads SET updated = ? WHERE id = ?', now(), id); return {};
    }],
    ['POST', /^\/api\/uploads\/([0-9a-f]{24})\/finish$/, ({ id, me }) => {
      need(me); if (busy(id)) return checking.get(id); const u = upload(id, me); { if (have(id).length !== Math.ceil(u.size / LIMITS.piece)) throw new Stop(409, 'Some pieces are still missing.'); checking.set(id, { state: 'checking', step: 'Putting it together', p: 0 }); home.later(finish(u)); } return checking.get(id);
    }],
    ['GET', /^\/api\/uploads\/([0-9a-f]{24})$/, ({ id, me }) => { need(me); return busy(id) || { state: 'sending', have: have(upload(id, me).id) }; }],
    ['DELETE', /^\/api\/uploads\/([0-9a-f]{24})$/, async ({ id, me }) => { upload(id, me); if (checking.get(id)?.state === 'checking') throw new Stop(409, 'This file is being checked right now.'); await dropUpload(id); return {}; }],

    ['GET', /^\/api\/saves$/, ({ me }) => ({ saves: Object.fromEntries(db.all('SELECT app, device, updated FROM saves WHERE user = ?', need(me).id).map((r) => [r.app, { device: r.device, updated: r.updated }])) })],
    ['GET', /^\/api\/saves\/([\w-]+)$/, ({ id, me }) => { const r = db.get('SELECT * FROM saves WHERE user = ? AND app = ?', need(me).id, id); if (!r) throw new Stop(404, 'There is no save for this game.'); return { data: JSON.parse(r.data + db.all('SELECT data FROM save_parts WHERE user = ? AND app = ? ORDER BY n', me.id, id).map((x) => x.data).join('')), device: r.device, updated: r.updated }; }],
    ['PUT', /^\/api\/saves\/([\w-]+)$/, async ({ req, id, me }) => {
      need(me); known(id); const b = await readJson(req, 12e6), old = db.get('SELECT updated FROM saves WHERE user = ? AND app = ?', me.id, id)?.updated || 0; if (!b.data || typeof b.data !== 'object' || Object.values(b.data).some((v) => typeof v !== 'string')) throw new Stop(400, 'That save could not be read.');
      if (!b.force && old !== Number(b.base || 0)) throw new Stop(409, 'There is a newer save in your account.'); const data = JSON.stringify(b.data); const kept = (t) => db.get(`SELECT COALESCE(SUM(LENGTH(data)), 0) n FROM ${t} WHERE user = ? AND app <> ?`, me.id, id).n; if (kept('saves') + kept('save_parts') + data.length > limits().saves) throw new Stop(413, 'Your account has no more room for saves.');
      const t = Math.max(now(), old + 1); // Long saves are kept in parts, because a row in the cloud holds 2 MB. A cut never falls inside a letter.
      const parts = []; for (let i = 0; i < data.length;) { let e = Math.min(data.length, i + 5e5); if (e < data.length && /[\ud800-\udbff]/.test(data[e - 1])) e--; parts.push(data.slice(i, e)); i = e; }
      db.tx(() => { db.run('DELETE FROM save_parts WHERE user = ? AND app = ?', me.id, id); db.run('INSERT OR REPLACE INTO saves VALUES (?,?,?,?,?)', me.id, id, parts[0], String(b.device || '').slice(0, 40), t); parts.slice(1).forEach((p, n) => db.run('INSERT INTO save_parts VALUES (?,?,?,?)', me.id, id, n, p)); }); return { updated: t };
    }],

    ['PUT', /^\/api\/desk\/settings$/, async ({ req, me }) => { boss(me); const b = await readJson(req); for (const k of Object.keys(home.highest)) if (k in b) { const v = Number(b[k]); if (!(v >= 1e6 && v <= home.highest[k])) throw new Stop(400, `Choose between 1 MB and ${gb(home.highest[k])}.`); db.run('INSERT OR REPLACE INTO settings VALUES (?,?)', k, v); } return { limits: limits() }; }],
    ['POST', /^\/api\/apps\/([\w-]+)\/submit$/, async ({ req, id, me }) => {
      const a = mine(id, need(me)); editable(a); const b = await readJson(req);
      if (!b.rights) throw new Stop(400, 'Confirm that you made it or are allowed to share it.');
      if (!a.draft.icon) throw new Stop(400, 'Add an icon.');
      if (!buildsOf(id, ['new', 'live']).length) throw new Stop(400, 'Add at least one file.');
      db.run(`UPDATE apps SET waiting = 1, note = '', updated = ? WHERE id = ?`, now(), id); return forDev(app(id));
    }],
    ['POST', /^\/api\/apps\/([\w-]+)\/takeback$/, ({ id, me }) => { mine(id, need(me)); db.run('UPDATE apps SET waiting = 0 WHERE id = ?', id); return forDev(app(id)); }],
    ['DELETE', /^\/api\/apps\/([\w-]+)$/, async ({ id, me }) => { need(me); const a = app(id); if (!a) throw new Stop(404, 'That app does not exist.'); if (a.user !== me.id) boss(me); db.tx(() => { db.run('DELETE FROM reviews WHERE app = ?', id); db.run('DELETE FROM apps WHERE id = ?', id); }); await sweep(); return {}; }],

    ['GET', /^\/api\/desk$/, async ({ me }) => { boss(me); return {
      waiting: db.all('SELECT id FROM apps WHERE waiting = 1 ORDER BY updated').map((r) => forDev(app(r.id))),
      live: db.all(`SELECT id FROM apps WHERE listing IS NOT NULL ORDER BY updated DESC`).map((r) => forDev(app(r.id))),
      reports: db.all('SELECT * FROM reports WHERE open = 1 ORDER BY created DESC'), limits: limits(), highest: home.highest, home: home.kind, free: await store.free(), backup: await home.backup(),
      people: db.all(`SELECT u.id, u.name, u.role, u.blocked, u.created, (SELECT COUNT(*) FROM apps WHERE user = u.id) apps, (SELECT COALESCE(SUM(b.size), 0) FROM builds b JOIN apps a ON a.id = b.app WHERE a.user = u.id) used FROM users u ORDER BY u.role = 'owner' DESC, u.created DESC LIMIT 500`),
    }; }],
    ['POST', /^\/api\/desk\/people\/(\d+)\/(block|allow|code)$/, ({ me, m }) => {
      boss(me); const u = db.get('SELECT * FROM users WHERE id = ?', Number(m[1])); if (!u) throw new Stop(404, 'That account does not exist.'); if (u.role === 'owner') throw new Stop(409, 'This is your own account.');
      if (m[2] === 'code') { const abc = 'abcdefghjkmnpqrstuvwxyz23456789', c = [...randomBytes(12)].map((x) => abc[x % abc.length]).join(''); db.run('INSERT OR REPLACE INTO codes VALUES (?,?,?)', u.id, sha(c), now() + 864e5); return { code: c.replace(/(.{4})(?=.)/g, '$1-') }; }
      db.run('UPDATE users SET blocked = ? WHERE id = ?', m[2] === 'block' ? 1 : 0, u.id); if (m[2] === 'block') { db.run('DELETE FROM sessions WHERE user = ?', u.id); db.run('DELETE FROM codes WHERE user = ?', u.id); } return {};
    }],
    ['POST', /^\/api\/desk\/([\w-]+)\/(approve|reject|remove|restore)$/, async ({ req, id, me, m }) => {
      boss(me); const a = app(id); if (!a) throw new Stop(404, 'That app does not exist.'); const b = await readJson(req), note = String(b.note || '').trim().slice(0, 600), what = m[2];
      if (what === 'approve') {
        if (!a.waiting) throw new Stop(409, 'This app is not waiting any more. Reload the page.');
        // Approve exactly what the owner looked at. If the files changed since, stop.
        const fresh = buildsOf(id, ['new']); if (b.seen && JSON.stringify(b.seen.slice().sort()) !== JSON.stringify(fresh.map((x) => x.sha256).sort())) throw new Stop(409, 'The files changed while you were looking. Check them again.');
        db.tx(() => {
          for (const x of fresh) { db.run(`DELETE FROM builds WHERE app = ? AND platform = ? AND state = 'live'`, id, x.platform); db.run(`UPDATE builds SET state = 'live' WHERE id = ?`, x.id); db.run('INSERT INTO versions (app, platform, version, notes, created) VALUES (?,?,?,?,?)', id, x.platform, x.version, x.notes, now()); }
          db.run(`UPDATE apps SET listing = draft, state = 'live', waiting = 0, note = '', updated = ? WHERE id = ?`, now(), id);
        }); await sweep();
      } else if (what === 'reject') { if (note.length < 3) throw new Stop(400, 'Write what needs to change, so they can fix it.'); db.run('UPDATE apps SET waiting = 0, note = ? WHERE id = ?', note, id); }
      else if (what === 'remove') db.run(`UPDATE apps SET state = 'removed', waiting = 0, note = ? WHERE id = ?`, note || 'Taken down by the store owner.', id);
      else db.run(`UPDATE apps SET state = CASE WHEN listing IS NULL THEN 'draft' ELSE 'live' END, note = '' WHERE id = ?`, id);
      return forDev(app(id));
    }],
    ['POST', /^\/api\/desk\/reports\/(\d+)\/close$/, ({ me, m }) => { boss(me); db.run('UPDATE reports SET open = 0 WHERE id = ?', Number(m[1])); return {}; }],
    ['POST', /^\/api\/desk\/export$/, async ({ me }) => { boss(me); if (!home.exportShelf) throw new Stop(409, 'This works only on a server on your own computer.'); return home.exportShelf({ app, publicApp, buildsOf }); }],
  ];
  /** True for the person who made an app. The store owner also stands for the apps on the GitHub shelf. */
  function runs(id, me) { if (!me) return false; const a = app(id); return a ? a.user === me.id : me.role === 'owner' && home.shelf().apps.some((x) => x.id === id); }
  function known(id) { if (app(id)?.listing || home.shelf().apps.some((a) => a.id === id)) return; throw new Stop(404, 'That app does not exist.'); }

  /* ---------- sending files ---------- */
  const files = async (req, me) => {
    const give = async (kind, name, headers) => { const r = ranged(await store.size(kind, name), req.header('range'), { ...HEADERS, ...OPEN, ...headers }); return r.status === 416 ? { ...r, headers: { ...r.headers, ...OPEN } } : { ...r, body: { kind, name, a: r.a, b: r.b } }; };
    let m = /^\/files\/img\/([0-9a-f]{64}\.(?:png|jpg|webp))$/.exec(req.path);
    if (m) { const live = imageIsLive(m[1]); if (!live && !(me && (me.role === 'owner' || db.all('SELECT draft FROM apps WHERE user = ?', me.id).some((a) => a.draft.includes(m[1]))))) throw new Stop(404, 'Not found.'); return give('images', m[1], { 'Content-Type': typeOf(m[1]), 'Cache-Control': live ? 'public, max-age=604800' : 'no-store' }); }
    m = /^\/files\/build\/(\d+)\//.exec(req.path); const b = m && db.get('SELECT b.*, a.state AS appState, a.user FROM builds b JOIN apps a ON a.id = b.app WHERE b.id = ?', Number(m[1]));
    if (!b || !((b.state === 'live' && b.appState === 'live') || (me && (me.role === 'owner' || me.id === b.user)))) throw new Stop(404, 'Not found.');
    return give('builds', b.sha256, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${b.filename.replace(/["\\]/g, '_')}"`, 'Cache-Control': 'no-store' });
  };

  /** Answers one request with { status, headers, body }. A body is text, or { kind, name, a, b } for a part of a stored file. */
  async function handle(req) {
    try {
      if (req.method === 'OPTIONS') return { status: 204, headers: PREFLIGHT, body: '' };
      if (req.path.startsWith('/files/') && /^(GET|HEAD)$/.test(req.method)) return await files(req, whoIs(req));
      for (const [method, re, fn] of routes) { const m = method === req.method && re.exec(req.path); if (m) return { status: 200, headers: { ...HEADERS, ...OPEN, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(await fn({ req, url: req.url, m, id: m[1], me: whoIs(req) }) ?? {}) }; }
      throw new Stop(404, 'Not found.');
    } catch (e) { return failed(e, req); }
  }
  return { handle, chores, hashPass };
}
export function failed(e, req) {
  const known = e instanceof Stop; if (!known) console.error(new Date().toISOString(), req.method, req.path, e);
  return { status: known ? e.code : 500, headers: { ...HEADERS, ...OPEN, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ error: known ? e.message : 'The server had a problem. Try again.', ...(e.extra || {}) }) };
}
