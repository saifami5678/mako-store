// Mako Store server. Needs only Node.js 22.13 or newer, nothing to install.
import { createServer } from 'node:http';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { openDb } from './db.mjs';
import { checkBuild } from './checks.mjs';
import { LIMITS, PLATFORMS, checkListing, cleanVersion, imageType, slug, typeOf } from '../shared/rules.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const kdf = promisify(scrypt);
const sha = (x) => createHash('sha256').update(x).digest('hex');
class Stop extends Error { constructor(code, msg, extra) { super(msg); this.code = code; this.extra = extra; } }
const PUBLIC = /^\/(index\.html|player\.html|sw\.js|manifest\.webmanifest|store\.config\.json|favicon\.ico|(css|js|fonts|icons|shared|catalog|runtime)\/[\w./-]+)$/;

export async function startServer({ port = 8080, dataDir = join(ROOT, 'server', 'data'), root = ROOT, quiet = false } = {}) {
  const db = openDb(dataDir), now = () => Date.now();
  const file = (...p) => join(dataDir, ...p);
  const shelf = () => { try { return JSON.parse(readFileSync(join(root, 'catalog', 'catalog.json'), 'utf8')); } catch { return { apps: [] }; } };

  // The first owner proves they are at this computer by typing the code from this window.
  let setup = null;
  const hasOwner = () => !!db.get(`SELECT 1 FROM users WHERE role = 'owner'`);
  if (!hasOwner()) { setup = existsSync(file('owner-code.txt')) ? readFileSync(file('owner-code.txt'), 'utf8').trim() : randomBytes(5).toString('hex'); writeFileSync(file('owner-code.txt'), setup); }

  /* ---------- people ---------- */
  const hashPass = async (p, salt = randomBytes(16)) => `${salt.toString('hex')}:${(await kdf(p.normalize('NFKC'), salt, 32)).toString('hex')}`;
  const samePass = async (p, stored) => { const [s, h] = stored.split(':'); return timingSafeEqual(await kdf(p.normalize('NFKC'), Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex')); };
  const decoy = await hashPass(randomBytes(8).toString('hex'));
  const session = (user) => { const t = randomBytes(32).toString('base64url'); db.run('INSERT INTO sessions VALUES (?,?,?)', sha(t), user, now() + 60 * 864e5); return t; };
  const whoIs = (req) => {
    const t = /^Bearer ([\w-]{20,80})$/.exec(req.headers.authorization || '')?.[1]; if (!t) return null;
    return db.get('SELECT u.id, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user WHERE s.hash = ? AND s.expires > ? AND u.blocked = 0', sha(t), now()) || null;
  };
  const buckets = new Map();
  const limit = (req, kind, max, seconds) => {
    const local = /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '');
    const ip = (local && req.headers['cf-connecting-ip']) || req.socket.remoteAddress, k = kind + ip, t = now();
    let b = buckets.get(k); if (!b || b.until < t) buckets.set(k, b = { n: 0, until: t + seconds * 1e3 });
    if (++b.n > max) throw new Stop(429, `Too many tries. Wait ${Math.ceil((b.until - t) / 60e3)} min and try again.`);
    if (buckets.size > 5000) for (const [x, y] of buckets) if (y.until < t) buckets.delete(x);
  };

  /* ---------- reading requests ---------- */
  const readJson = async (req) => {
    let n = 0; const parts = [];
    for await (const c of req) { if ((n += c.length) > 64e3) throw new Stop(413, 'That is too long.'); parts.push(c); }
    try { const v = JSON.parse(Buffer.concat(parts).toString() || '{}'); if (v && typeof v === 'object') return v; } catch { /* below */ }
    throw new Stop(400, 'The request could not be read.');
  };
  const receive = async (req, max) => {
    const path = file('tmp', randomBytes(12).toString('hex')), h = createHash('sha256'), out = createWriteStream(path); let size = 0;
    try {
      if (Number(req.headers['content-length'] || 0) > max) throw new Stop(413, `The file is too large. The limit is ${Math.round(max / 1e6)} MB.`);
      for await (const c of req) { if ((size += c.length) > max) throw new Stop(413, `The file is too large. The limit is ${Math.round(max / 1e6)} MB.`); h.update(c); if (!out.write(c)) await new Promise((ok) => out.once('drain', ok)); }
      await new Promise((ok, no) => out.end((e) => (e ? no(e) : ok())));
      if (!size) throw new Stop(400, 'The file is empty.');
      return { path, size, sha256: h.digest('hex') };
    } catch (e) { out.destroy(); await rm(path, { force: true }); throw e; }
  };
  const image = async (req) => {
    const f = await receive(req, LIMITS.image), kind = imageType(await readFile(f.path));
    if (!kind) { await rm(f.path, { force: true }); throw new Stop(400, 'Pictures must be PNG, JPG or WebP.'); }
    const name = `${f.sha256}.${kind}`; await rename(f.path, file('images', name)); return name;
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
    for (const b of buildsOf(a.id, states)) builds[b.platform] ??= { version: b.version, size: b.size, sha256: b.sha256, file: `files/build/${b.id}/${encodeURIComponent(b.filename)}` };
    return { id: a.id, name: listing.name, tagline: listing.tagline, about: listing.about, category: listing.category, internet: listing.internet, developer: a.dev,
      icon: listing.icon && `files/img/${listing.icon}`, shots: (listing.shots || []).map((s) => `files/img/${s}`), updated: new Date(a.updated).toISOString(), builds };
  };
  const forDev = (a) => ({ ...publicApp(a, a.draft, ['new', 'live']), state: a.state, waiting: !!a.waiting, note: a.note, live: !!a.listing && a.state === 'live',
    files: buildsOf(a.id, ['new', 'live']).map(({ id, platform, version, filename, size, sha256, report, state }) => ({ id, platform, version, filename, size, sha256, report, state })) });
  const imageIsLive = (name) => db.all(`SELECT listing FROM apps WHERE state = 'live' AND listing IS NOT NULL`).some((r) => r.listing.includes(name));
  const sweep = async () => {   // delete files nobody points to any more
    const keep = new Set(db.all('SELECT sha256 FROM builds').map((b) => b.sha256));
    const { readdir } = await import('node:fs/promises');
    for (const f of await readdir(file('builds'))) if (!keep.has(f)) await rm(file('builds', f), { force: true });
    const text = db.all('SELECT draft, listing FROM apps').map((a) => a.draft + a.listing).join();
    for (const f of await readdir(file('images'))) if (!text.includes(f)) await rm(file('images', f), { force: true });
  };

  /* ---------- the routes ---------- */
  const need = (me) => { if (!me) throw new Stop(401, 'Sign in first.'); return me; };
  const boss = (me) => { if (need(me).role !== 'owner') throw new Stop(403, 'Only the store owner can do this.'); return me; };
  const routes = [
    ['GET', /^\/api\/health$/, () => ({ store: 'mako', name: 'Mako Store server', needsOwner: !hasOwner(), limits: LIMITS })],
    ['POST', /^\/api\/signup$/, async ({ req }) => {
      limit(req, 'signup', 8, 3600);
      const b = await readJson(req), name = String(b.name || '').trim().replace(/\s+/g, ' '), pass = String(b.password || '');
      if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{1,23}$/u.test(name)) throw new Stop(400, 'Names are 2 to 24 letters or numbers.');
      if (pass.length < 8 || pass.length > 200) throw new Stop(400, 'Passwords need at least 8 characters.');
      let role = 'member';
      if (b.ownerCode) { if (!setup || hasOwner() || String(b.ownerCode).trim() !== setup) throw new Stop(403, 'That owner code is not right.'); role = 'owner'; }
      if (db.get('SELECT 1 FROM users WHERE name = ?', name)) throw new Stop(409, 'Someone already uses that name.');
      const h = await hashPass(pass);
      let id; try { id = Number(db.run('INSERT INTO users (name, pass, role, created) VALUES (?,?,?,?)', name, h, role, now()).lastInsertRowid); } catch { throw new Stop(409, 'Someone already uses that name.'); }
      if (role === 'owner') { setup = null; await rm(file('owner-code.txt'), { force: true }); }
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
    ['POST', /^\/api\/signout$/, ({ req }) => { const t = (req.headers.authorization || '').slice(7); db.run('DELETE FROM sessions WHERE hash = ?', sha(t)); return {}; }],
    ['GET', /^\/api\/me$/, ({ me }) => ({ me: me && { name: me.name, role: me.role } })],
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
      const st = {}; for (const id of new Set([...apps, ...shelf().apps].map((a) => a.id))) st[id] = stats(id);
      return { apps, stats: st, removed: db.all(`SELECT id FROM apps WHERE state = 'removed'`).map((r) => r.id) };
    }],
    ['POST', /^\/api\/apps\/([\w-]+)\/installed$/, ({ req, id }) => { limit(req, 'count' + id, 3, 864e2); known(id); db.run('INSERT INTO counts VALUES (?,1) ON CONFLICT(app) DO UPDATE SET installs = installs + 1', id); return {}; }],
    ['GET', /^\/api\/apps\/([\w-]+)\/reviews$/, ({ id, me }) => ({ ...stats(id), reviews: db.all('SELECT r.stars, r.text, r.created, u.name, u.id FROM reviews r JOIN users u ON u.id = r.user WHERE app = ? ORDER BY r.created DESC LIMIT 100', id).map((r) => ({ stars: r.stars, text: r.text, created: r.created, name: r.name, mine: r.id === me?.id, key: me?.role === 'owner' ? r.id : undefined })) })],
    ['PUT', /^\/api\/apps\/([\w-]+)\/review$/, async ({ req, id, me }) => {
      need(me); limit(req, 'review', 20, 3600); known(id); const b = await readJson(req), stars = Math.round(Number(b.stars));
      if (!(stars >= 1 && stars <= 5)) throw new Stop(400, 'Choose 1 to 5 stars.');
      if (app(id)?.user === me.id) throw new Stop(403, 'You cannot rate your own app.');
      db.run('INSERT OR REPLACE INTO reviews VALUES (?,?,?,?,?)', id, me.id, stars, String(b.text || '').trim().slice(0, 600), now()); return {};
    }],
    ['DELETE', /^\/api\/apps\/([\w-]+)\/review(?:\/(\d+))?$/, ({ id, me, m }) => { need(me); if (m[2]) boss(me); db.run('DELETE FROM reviews WHERE app = ? AND user = ?', id, m[2] ? Number(m[2]) : me.id); return {}; }],
    ['POST', /^\/api\/apps\/([\w-]+)\/report$/, async ({ req, id }) => {
      limit(req, 'report', 6, 3600); known(id); const b = await readJson(req);
      if (!['copied', 'harmful', 'broken', 'other'].includes(b.reason)) throw new Stop(400, 'Choose what is wrong.');
      db.run('INSERT INTO reports (app, reason, text, created) VALUES (?,?,?,?)', id, b.reason, String(b.text || '').trim().slice(0, 1500), now()); return {};
    }],

    ['GET', /^\/api\/mine$/, ({ me }) => ({ apps: db.all('SELECT a.*, u.name AS dev FROM apps a JOIN users u ON u.id = a.user WHERE a.user = ? ORDER BY a.updated DESC', need(me).id).map((a) => forDev(parse(a))) })],
    ['POST', /^\/api\/apps$/, async ({ req, me }) => {
      need(me); limit(req, 'create', 10, 3600);
      const { listing, errors } = checkListing(await readJson(req)); if (errors.length) throw new Stop(400, errors[0]);
      if (db.get('SELECT COUNT(*) n FROM apps WHERE user = ?', me.id).n >= 50) throw new Stop(409, 'One account can have 50 apps.');
      const base = slug(listing.name) || 'app', taken = new Set(shelf().apps.map((a) => a.id)); let id = base;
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
    ['PUT', /^\/api\/apps\/([\w-]+)\/builds\/(\w+)$/, async ({ req, id, me, m, url }) => {
      need(me); limit(req, 'upload', 20, 3600); const a = mine(id, me); editable(a); const platform = m[2];
      if (!Object.hasOwn(PLATFORMS, platform)) throw new Stop(400, 'Unknown kind of device.');
      const version = cleanVersion(url.searchParams.get('version')); if (!version) throw new Stop(400, 'Give the file a version number, like 1.0.');
      const filename = (url.searchParams.get('filename') || '').replace(/^.*[\\/]/, '').replace(/[^\w.() -]/g, '_').slice(-80) || `${id}.zip`;
      const f = await receive(req, platform === 'web' ? LIMITS.webZip : LIMITS.native);
      const report = await checkBuild(platform, filename, f.path);
      if (!report.ok) { await rm(f.path, { force: true }); throw new Stop(422, report.errors[0], { report }); }
      await rename(f.path, file('builds', f.sha256));
      db.run(`DELETE FROM builds WHERE app = ? AND platform = ? AND state = 'new'`, id, platform);
      db.run('INSERT INTO builds (app, platform, version, filename, size, sha256, report, created) VALUES (?,?,?,?,?,?,?,?)', id, platform, version, filename, f.size, f.sha256, JSON.stringify(report), now());
      touch(a); return { report, app: forDev(app(id)) };
    }],
    ['POST', /^\/api\/apps\/([\w-]+)\/submit$/, async ({ req, id, me }) => {
      const a = mine(id, need(me)); editable(a); const b = await readJson(req);
      if (!b.rights) throw new Stop(400, 'Confirm that you made it or are allowed to share it.');
      if (!a.draft.icon) throw new Stop(400, 'Add an icon.');
      if (!buildsOf(id, ['new', 'live']).length) throw new Stop(400, 'Add at least one file.');
      db.run(`UPDATE apps SET waiting = 1, note = '', updated = ? WHERE id = ?`, now(), id); return forDev(app(id));
    }],
    ['POST', /^\/api\/apps\/([\w-]+)\/takeback$/, ({ id, me }) => { mine(id, need(me)); db.run('UPDATE apps SET waiting = 0 WHERE id = ?', id); return forDev(app(id)); }],
    ['DELETE', /^\/api\/apps\/([\w-]+)$/, async ({ id, me }) => { need(me); const a = app(id); if (!a) throw new Stop(404, 'That app does not exist.'); if (a.user !== me.id) boss(me); db.tx(() => { db.run('DELETE FROM reviews WHERE app = ?', id); db.run('DELETE FROM apps WHERE id = ?', id); }); await sweep(); return {}; }],

    ['GET', /^\/api\/desk$/, ({ me }) => { boss(me); return {
      waiting: db.all('SELECT id FROM apps WHERE waiting = 1 ORDER BY updated').map((r) => forDev(app(r.id))),
      live: db.all(`SELECT id FROM apps WHERE listing IS NOT NULL ORDER BY updated DESC`).map((r) => forDev(app(r.id))),
      reports: db.all('SELECT * FROM reports WHERE open = 1 ORDER BY created DESC'),
    }; }],
    ['POST', /^\/api\/desk\/([\w-]+)\/(approve|reject|remove|restore)$/, async ({ req, id, me, m }) => {
      boss(me); const a = app(id); if (!a) throw new Stop(404, 'That app does not exist.'); const b = await readJson(req), note = String(b.note || '').trim().slice(0, 600), what = m[2];
      if (what === 'approve') {
        if (!a.waiting) throw new Stop(409, 'This app is not waiting any more. Reload the page.');
        // Approve exactly what the owner looked at. If the files changed since, stop.
        const fresh = buildsOf(id, ['new']); if (b.seen && JSON.stringify(b.seen.slice().sort()) !== JSON.stringify(fresh.map((x) => x.sha256).sort())) throw new Stop(409, 'The files changed while you were looking. Check them again.');
        db.tx(() => {
          for (const x of fresh) { db.run(`DELETE FROM builds WHERE app = ? AND platform = ? AND state = 'live'`, id, x.platform); db.run(`UPDATE builds SET state = 'live' WHERE id = ?`, x.id); }
          db.run(`UPDATE apps SET listing = draft, state = 'live', waiting = 0, note = '', updated = ? WHERE id = ?`, now(), id);
        }); await sweep();
      } else if (what === 'reject') { if (note.length < 3) throw new Stop(400, 'Write what needs to change, so they can fix it.'); db.run('UPDATE apps SET waiting = 0, note = ? WHERE id = ?', note, id); }
      else if (what === 'remove') db.run(`UPDATE apps SET state = 'removed', waiting = 0, note = ? WHERE id = ?`, note || 'Taken down by the store owner.', id);
      else db.run(`UPDATE apps SET state = CASE WHEN listing IS NULL THEN 'draft' ELSE 'live' END, note = '' WHERE id = ?`, id);
      return forDev(app(id));
    }],
    ['POST', /^\/api\/desk\/reports\/(\d+)\/close$/, ({ me, m }) => { boss(me); db.run('UPDATE reports SET open = 0 WHERE id = ?', Number(m[1])); return {}; }],
    ['POST', /^\/api\/desk\/export$/, async ({ me }) => { boss(me); return exportShelf(); }],
  ];
  function known(id) { if (app(id)?.listing || shelf().apps.some((a) => a.id === id)) return; throw new Stop(404, 'That app does not exist.'); }

  /** Copies approved apps into catalog/, which GitHub Pages serves even while this server is off. */
  async function exportShelf() {
    const cat = shelf(), out = join(root, 'catalog'), skipped = []; let n = 0;
    await mkdir(join(out, 'packages'), { recursive: true }); await mkdir(join(out, 'images'), { recursive: true });
    const gone = db.all(`SELECT id FROM apps WHERE state = 'removed'`).map((r) => r.id); cat.apps = cat.apps.filter((a) => !gone.includes(a.id));
    for (const row of db.all(`SELECT id FROM apps WHERE state = 'live' AND listing IS NOT NULL`)) {
      const a = app(row.id), p = publicApp(a);
      for (const b of buildsOf(a.id, ['live'])) {
        if (b.size > 95e6) { delete p.builds[b.platform]; skipped.push(`${p.name} (${PLATFORMS[b.platform].name})`); continue; }
        const name = `${a.id}-${b.platform}-${b.sha256.slice(0, 10)}${extname(b.filename).toLowerCase()}`; await copyFile(file('builds', b.sha256), join(out, 'packages', name)); p.builds[b.platform].file = `catalog/packages/${name}`;
      }
      if (!Object.keys(p.builds).length) continue;
      const pic = async (x) => { const name = `${a.id}-${x.slice(0, 10)}${extname(x)}`; await copyFile(file('images', x), join(out, 'images', name)); return `catalog/images/${name}`; };
      p.icon = await pic(a.listing.icon); p.shots = await Promise.all((a.listing.shots || []).map(pic));
      cat.apps = [...cat.apps.filter((x) => x.id !== a.id), p]; n++;
    }
    await writeFile(join(out, 'catalog.json'), JSON.stringify(cat, null, 2) + '\n'); return { copied: n, skipped };
  }

  /* ---------- sending files ---------- */
  const send = async (req, res, path, headers) => {
    const { size } = await stat(path); const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let a = 0, b = size - 1, code = 200;
    if (r && (r[1] || r[2])) { if (r[1]) { a = +r[1]; if (r[2]) b = Math.min(b, +r[2]); } else a = Math.max(0, size - r[2]); if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; } code = 206; headers['Content-Range'] = `bytes ${a}-${b}/${size}`; }
    res.writeHead(code, { 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, ...headers });
    if (req.method === 'HEAD') return res.end(); createReadStream(path, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
  };
  const files = async (req, res, path, me) => {
    let m = /^\/files\/img\/([0-9a-f]{64}\.(?:png|jpg|webp))$/.exec(path);
    if (m) { const live = imageIsLive(m[1]); if (!live && !(me && (me.role === 'owner' || db.all('SELECT draft FROM apps WHERE user = ?', me.id).some((a) => a.draft.includes(m[1]))))) throw new Stop(404, 'Not found.'); return send(req, res, file('images', m[1]), { 'Content-Type': typeOf(m[1]), 'Cache-Control': live ? 'public, max-age=604800' : 'no-store' }); }
    m = /^\/files\/build\/(\d+)\//.exec(path); const b = m && db.get('SELECT b.*, a.state AS appState, a.user FROM builds b JOIN apps a ON a.id = b.app WHERE b.id = ?', Number(m[1]));
    if (!b || !((b.state === 'live' && b.appState === 'live') || (me && (me.role === 'owner' || me.id === b.user)))) throw new Stop(404, 'Not found.');
    return send(req, res, file('builds', b.sha256), { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${b.filename.replace(/["\\]/g, '_')}"`, 'Cache-Control': 'no-store' });
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); let path; try { path = decodeURIComponent(url.pathname); } catch { path = '/'; }
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
    const api = path.startsWith('/api/') || path.startsWith('/files/');
    // Any page may ask, because sign-in uses a token the page has to send itself, never a cookie.
    if (api || path.startsWith('/catalog/')) res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '86400' }).end(); return; }
      if (path.startsWith('/files/') && /^(GET|HEAD)$/.test(req.method)) return await files(req, res, path, whoIs(req));
      if (path.startsWith('/api/')) {
        for (const [method, re, fn] of routes) { const m = method === req.method && re.exec(path); if (!m) continue;
          const body = await fn({ req, url, m, id: m[1], me: whoIs(req) }); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body ?? {})); return; }
        throw new Stop(404, 'Not found.');
      }
      if (!/^(GET|HEAD)$/.test(req.method)) throw new Stop(405, 'Not allowed.');
      if (path === '/') path = '/index.html';
      const f = join(root, normalize(path));
      if (!PUBLIC.test(path) || path.includes('..') || !f.startsWith(root) || !existsSync(f) || !(await stat(f)).isFile()) throw new Stop(404, 'Not found.');
      return await send(req, res, f, { 'Content-Type': typeOf(f), 'Cache-Control': 'no-cache' });
    } catch (e) {
      const known = e instanceof Stop; if (!known) console.error(new Date().toISOString(), req.method, path, e);
      if (res.headersSent) return res.destroy();
      if (!req.complete) res.setHeader('Connection', 'close');
      res.writeHead(known ? e.code : 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: known ? e.message : 'The server had a problem. Try again.', ...(e.extra || {}) }));
      if (!req.complete) req.resume();
    }
  });
  server.requestTimeout = 0; server.headersTimeout = 30e3;
  await new Promise((ok, no) => server.once('error', no).listen(port, ok));
  port = server.address().port;
  if (!quiet) {
    const lan = Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${port}`);
    console.log(`\n  Mako Store is running.\n\n  On this computer:   http://localhost:${port}${lan[0] ? `\n  On the same Wi-Fi:  ${lan[0]}  (browsing only, installing needs https)` : ''}\n  Your data is in:    ${dataDir}`);
    if (setup) console.log(`\n  First time? Open the store, choose "Create account" and type this owner code:\n\n      ${setup}\n`);
    console.log('\n  Keep this window open. Close it to stop the server.\n');
  }
  return { port, close: () => new Promise((ok) => { server.close(() => { db.close(); ok(); }); server.closeAllConnections(); }), ownerCode: () => setup, resetPassword: async (name, pass) => db.run('UPDATE users SET pass = ? WHERE name = ?', await hashPass(pass), name).changes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8080), dataDir = process.env.MAKO_DATA || undefined;
  if (process.argv[2] === 'reset-password') {
    const s = await startServer({ port: 0, dataDir, quiet: true }), pass = randomBytes(6).toString('base64url');
    console.log(await s.resetPassword(process.argv[3] || '', pass) ? `New password for ${process.argv[3]}: ${pass}` : 'No account has that name.'); await s.close();
  } else try {
    await startServer({ port, dataDir });
    if (process.argv.includes('--open')) { const u = `http://localhost:${port}`; if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', u], { detached: true, stdio: 'ignore' }); else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [u], { detached: true, stdio: 'ignore' }).on('error', () => {}); }
  } catch (e) { console.error(e.code === 'EADDRINUSE' ? `\n  Something already uses port ${port}. The store may already be running: http://localhost:${port}\n` : e); process.exit(1); }
}
