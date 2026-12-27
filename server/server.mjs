// Mako Store server for a computer at home. Needs only Node.js 22.13 or newer, nothing to install. What it does is in core.mjs.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, open, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { spawn } from 'node:child_process';
import { openDb } from './db.mjs';
import { checkBuild } from './checks.mjs';
import { HEADERS, OPEN, Stop, failed, makeCore, ranged } from './core.mjs';
import { SHELF, putPackage, shelfSize, tidyShelf } from './shelf.mjs';
import { HIGHEST, PLATFORMS, typeOf } from '../shared/rules.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = /^\/(index\.html|player\.html|sw\.js|manifest\.webmanifest|store\.config\.json|favicon\.ico|(css|js|fonts|icons|shared|catalog|runtime)\/[\w./-]+)$/;

export async function startServer({ port = 8080, dataDir = join(ROOT, 'server', 'data'), root = ROOT, quiet = false } = {}) {
  const db = openDb(dataDir), file = (...p) => join(dataDir, ...p), part = (id) => file('tmp', `up-${id}`);
  const shelf = () => { try { return JSON.parse(readFileSync(join(root, 'catalog', 'catalog.json'), 'utf8')); } catch { return { apps: [] }; } };

  // The first owner proves they are at this computer by typing the code from this window.
  let setup = null;
  if (!db.get(`SELECT 1 FROM users WHERE role = 'owner'`)) { setup = existsSync(file('owner-code.txt')) ? readFileSync(file('owner-code.txt'), 'utf8').trim() : randomBytes(5).toString('hex'); writeFileSync(file('owner-code.txt'), setup); }

  /** Files are kept in folders: builds and images by their fingerprint, unfinished uploads in tmp. */
  const store = {
    begin: (id) => writeFile(part(id), ''), drop: (id) => rm(part(id), { force: true }), keep: (id, sum) => rename(part(id), file('builds', sum)), chunks: (id) => createReadStream(part(id), { highWaterMark: 4 << 20 }),
    piece: async (id, from) => { const f = await open(part(id), 'r+'); let at = from; return { write: async (c) => { let w = 0; while (w < c.length) w += (await f.write(c, w, c.length - w, at + w)).bytesWritten; at += c.length; }, close: () => f.close() }; },
    putImage: async (name, d) => { const t = file('tmp', randomBytes(12).toString('hex')); await writeFile(t, d); await rename(t, file('images', name)); },
    size: async (kind, name) => (await stat(file(kind, name))).size, list: (kind) => readdir(file(kind)), remove: (kind, name) => rm(file(kind, name), { force: true }), free: async () => { const d = await statfs(dataDir); return d.bavail * d.bsize; },
  };
  // Once a day everything the store knows (accounts, ratings, saves) is copied to server/data/backups. The last seven copies are kept.
  const backups = async () => (await readdir(file('backups'))).filter((f) => /^store-\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
  const backUp = async () => { const name = `store-${new Date().toLocaleDateString('sv')}.db`, l = await backups(); if (!l.includes(name)) { await rm(file('backups', 'half.db'), { force: true }); db.copyTo(file('backups', 'half.db')); await rename(file('backups', 'half.db'), file('backups', name)); l.push(name); } for (const f of l.sort().slice(0, -7)) await rm(file('backups', f), { force: true }); };

  /** Copies approved apps into catalog/, which GitHub Pages serves even while this server is off. */
  async function exportShelf({ app, publicApp, buildsOf }) {
    const cat = shelf(), out = join(root, 'catalog'), skipped = []; let n = 0;
    await mkdir(join(out, 'packages'), { recursive: true }); await mkdir(join(out, 'images'), { recursive: true });
    const gone = db.all(`SELECT id FROM apps WHERE state = 'removed'`).map((r) => r.id); cat.apps = cat.apps.filter((a) => !gone.includes(a.id));
    for (const row of db.all(`SELECT id FROM apps WHERE state = 'live' AND listing IS NOT NULL`)) {
      const a = app(row.id), p = publicApp(a);
      for (const b of buildsOf(a.id, ['live'])) {
        const max = b.platform === 'web' ? SHELF.web : SHELF.file, there = (p.builds[b.platform].sha256 && cat.apps.find((x) => x.id === a.id)?.builds?.[b.platform]?.sha256 === b.sha256);
        if (b.size > max || (!there && shelfSize(root) + b.size > SHELF.total)) { delete p.builds[b.platform]; skipped.push(`${p.name} (${PLATFORMS[b.platform].name})`); continue; }
        const { pieces, piece, ...at } = putPackage(root, file('builds', b.sha256), `${a.id}-${b.platform}`, extname(b.filename).toLowerCase()); p.builds[b.platform] = { version: b.version, notes: b.notes || undefined, ...at, ...(b.platform === 'web' ? { piece, pieces } : {}) };
      }
      if (!Object.keys(p.builds).length) continue;
      const pic = async (x) => { const name = `${a.id}-${x.slice(0, 10)}${extname(x)}`; await copyFile(file('images', x), join(out, 'images', name)); return `catalog/images/${name}`; };
      p.icon = await pic(a.listing.icon); p.shots = await Promise.all((a.listing.shots || []).map(pic));
      cat.apps = [...cat.apps.filter((x) => x.id !== a.id), p]; n++;
    }
    await writeFile(join(out, 'catalog.json'), JSON.stringify(cat, null, 2) + '\n'); tidyShelf(root, cat); return { copied: n, skipped };
  }

  const core = await makeCore({
    kind: 'pc', db, store, limits: {}, highest: HIGHEST, shelf, ownerCode: () => setup, ownerDone: async () => { setup = null; await rm(file('owner-code.txt'), { force: true }); },
    check: (platform, filename, id, o) => checkBuild(platform, filename, part(id), o), backup: async () => (await backups()).at(-1)?.slice(6, 16) || null, later: () => {}, exportShelf,
  });
  const chores = async () => { await core.chores(); await backUp().catch((e) => console.error('The daily backup did not work:', e.message)); }; await chores(); const timer = setInterval(() => chores().catch(() => {}), 36e5); timer.unref();

  /** Lets the rest of a refused upload pass by, so that the browser hears the reason. Windows drops the answer otherwise. */
  const drain = (req) => new Promise((ok) => { if (req.complete || req.destroyed) return ok(); let n = 0; const t = setTimeout(ok, 15e3), end = () => { clearTimeout(t); ok(); }; req.on('data', (c) => { if ((n += c.length) > 40e6) end(); }); for (const e of ['end', 'close', 'error']) req.once(e, end); req.resume(); });
  const page = async (req, path) => {   // the store's own files, and nothing else
    if (!/^(GET|HEAD)$/.test(req.method)) throw new Stop(405, 'Not allowed.'); if (path === '/') path = '/index.html'; const f = join(root, normalize(path));
    if (!PUBLIC.test(path) || path.includes('..') || !f.startsWith(root) || !existsSync(f) || !(await stat(f)).isFile()) throw new Stop(404, 'Not found.');
    const r = ranged((await stat(f)).size, req.headers.range, { ...HEADERS, ...(path.startsWith('/catalog/') ? OPEN : {}), 'Content-Type': typeOf(f), 'Cache-Control': 'no-cache' }); return r.status === 416 ? r : { ...r, body: { path: f, a: r.a, b: r.b } };
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); let path, r; try { path = decodeURIComponent(url.pathname); } catch { path = '/'; }
    const from = req.socket.remoteAddress || '', local = /^(::1|127\.|::ffff:127\.)/.test(from);
    if (req.method === 'OPTIONS' || path.startsWith('/api/') || path.startsWith('/files/')) r = await core.handle({ method: req.method, url, path, header: (n) => req.headers[n], ip: (local && req.headers['cf-connecting-ip']) || from, length: Number(req.headers['content-length'] || 0), body: req.iterator({ destroyOnReturn: false }) });   // stopping half way must not cut the line, or the answer never arrives
    else try { r = await page(req, path); } catch (e) { r = failed(e, { method: req.method, path }); }
    if (!req.complete) { await drain(req); if (!req.complete) res.setHeader('Connection', 'close'); }
    res.writeHead(r.status, r.headers); if (typeof r.body === 'string' || req.method === 'HEAD') res.end(req.method === 'HEAD' ? undefined : r.body);
    else createReadStream(r.body.path || file(r.body.kind, r.body.name), { start: r.body.a, end: r.body.b }).on('error', () => res.destroy()).pipe(res);
    if (!req.complete) req.resume();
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
  return { port, close: () => new Promise((ok) => { clearInterval(timer); server.close(() => { db.close(); ok(); }); server.closeAllConnections(); }), ownerCode: () => setup, resetPassword: async (name, pass) => db.run('UPDATE users SET pass = ? WHERE name = ?', await core.hashPass(pass), name).changes };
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
