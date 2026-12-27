// Mako Store server in the cloud: the same server as on a computer at home (server/core.mjs), but awake day and night.
// It runs on Cloudflare's free plan as one Durable Object, which keeps the database and the files. Set it up with docs/CLOUD.md.
import { DurableObject } from 'cloudflare:workers';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { HEADERS, OPEN, PREFLIGHT, makeCore } from '../server/core.mjs';
import { LATER, TABLES } from '../server/schema.mjs';
import { checkWeb } from '../shared/rules.js';
import { useCrc } from '../shared/zip.js';

useCrc(crc32);
const ROW = 1.6e6;   // a database row holds up to 2 MB, and ten of these are one uploaded piece
// The free plan holds 5 GB in all, so the limits are smaller than at home. Programs (.exe, .apk) stay out, because nothing here can scan them for viruses.
const LIMITS = { webZip: 200e6, native: 0, perPerson: 400e6, keepFree: 300e6, unpacked: 1e9, saves: 20e6 }, HIGHEST = { webZip: 1e9, perPerson: 3e9 };

export class Store extends DurableObject {
  constructor(ctx, env) { super(ctx, env); ctx.blockConcurrencyWhile(() => this.start()); }

  async start() {
    const { sql } = this.ctx.storage, all = (q, ...a) => [...sql.exec(q, ...a)];
    sql.exec(TABLES); for (const [table, col, kind] of LATER) if (!all(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = '${col}'`).length) sql.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${kind}`);
    sql.exec('CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, size INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS rows (file INTEGER NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (file, n)); CREATE TABLE IF NOT EXISTS notes (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);');
    const db = { all, get: (q, ...a) => all(q, ...a)[0], run: (q, ...a) => { sql.exec(q, ...a).toArray(); const r = all('SELECT last_insert_rowid() id, changes() n')[0]; return { lastInsertRowid: r.id, changes: r.n }; }, tx: (f) => this.ctx.storage.transactionSync(f) };

    // Files are cut into rows. A file is found by its name: up/…, builds/… or images/….
    const find = (name) => db.get('SELECT id, size FROM files WHERE name = ?', name), row = (id, n) => { const d = db.get('SELECT data FROM rows WHERE file = ? AND n = ?', id, n)?.data; return d && new Uint8Array(d); };
    const make = (name) => find(name)?.id ?? db.run('INSERT INTO files (name) VALUES (?)', name).lastInsertRowid, wipe = (name) => { const f = find(name); if (f) db.tx(() => { db.run('DELETE FROM rows WHERE file = ?', f.id); db.run('DELETE FROM files WHERE id = ?', f.id); }); };
    const put = (id, n, d) => db.run('INSERT OR REPLACE INTO rows VALUES (?,?,?)', id, n, d), breathe = () => new Promise((ok) => setTimeout(ok, 0));
    const store = {
      begin: async (id) => { make(`up/${id}`); }, drop: async (id) => wipe(`up/${id}`),
      keep: async (id, sum) => { const f = find(`up/${id}`), size = db.get('SELECT SUM(LENGTH(data)) n FROM rows WHERE file = ?', f.id).n; if (find(`builds/${sum}`)) wipe(`up/${id}`); else db.run('UPDATE files SET name = ?, size = ? WHERE id = ?', `builds/${sum}`, size, f.id); },
      async *chunks(id) { const f = find(`up/${id}`); for (let n = 0, d; (d = row(f.id, n)); n++) { yield d; if (n % 8 === 7) await breathe(); } },
      piece: async (id, from) => {
        const f = find(`up/${id}`); let n = Math.floor(from / ROW), at = 0; const buf = new Uint8Array(ROW);
        return { write: async (c) => { for (let i = 0; i < c.length;) { const k = Math.min(ROW - at, c.length - i); buf.set(c.subarray(i, i + k), at); at += k; i += k; if (at === ROW) { put(f.id, n++, buf); at = 0; } } }, close: async () => { if (at) put(f.id, n, buf.slice(0, at)); at = 0; } };
      },
      putImage: async (name, d) => { if (find(`images/${name}`)) return; const id = make(`images/${name}`); for (let n = 0; n * ROW < d.length; n++) put(id, n, new Uint8Array(d.subarray(n * ROW, (n + 1) * ROW))); db.run('UPDATE files SET size = ? WHERE id = ?', d.length, id); },
      size: async (kind, name) => find(`${kind}/${name}`)?.size ?? 0, list: async (kind) => all('SELECT name FROM files WHERE name LIKE ?', `${kind}/%`).map((r) => r.name.slice(kind.length + 1)), remove: async (kind, name) => wipe(`${kind}/${name}`),
      free: async () => Math.max(0, Number(this.env.ROOM || 5e9) - sql.databaseSize),
    };
    /** A part of a stored file as a stream, one row at a time. */
    this.stream = ({ kind, name, a, b }) => { const f = find(`${kind}/${name}`); let at = a; return new ReadableStream({ pull(c) { if (at > b) return c.close(); const n = Math.floor(at / ROW), d = row(f.id, n).subarray(at - n * ROW, b + 1 - n * ROW); at += d.length; c.enqueue(d); } }); };
    const source = (id) => { const f = find(`up/${id}`), size = db.get('SELECT SUM(LENGTH(data)) n FROM rows WHERE file = ?', f.id).n; let last = -1, held; return { size, read: async (a, b) => { b = Math.min(b, size); const out = new Uint8Array(Math.max(0, b - a)); for (let at = a; at < b;) { const n = Math.floor(at / ROW); if (n !== last) { held = row(f.id, n); last = n; } const d = held.subarray(at - n * ROW, Math.min(held.length, b - n * ROW)); out.set(d, at - a); at += d.length; } return out; } }; };

    // The apps on the GitHub shelf can be rated here too, so their list is fetched now and then.
    let shelf = JSON.parse(db.get(`SELECT value FROM notes WHERE key = 'shelf'`)?.value || '{"apps":[]}'), seen = db.get(`SELECT at FROM notes WHERE key = 'shelf'`)?.at || 0;
    this.refresh = async () => { if (Date.now() - seen < 3e5) return; seen = Date.now(); try { const r = await fetch(new URL('catalog/catalog.json', this.env.SITE), { signal: AbortSignal.timeout(8000) }), j = r.ok && await r.json(); if (Array.isArray(j?.apps)) { shelf = { apps: j.apps.map(({ id, name }) => ({ id, name })) }; db.run(`INSERT OR REPLACE INTO notes VALUES ('shelf', ?, ?)`, JSON.stringify(shelf), seen); } } catch { /* the old list stays */ } };
    if (!seen) await this.refresh();

    // A code works once. Setting a new one in Cloudflare lets an owner who forgot the password back in.
    const mark = (c) => createHash('sha256').update(c).digest('hex'), code = () => { const c = String(this.env.OWNER_CODE || '').trim(); return c.length >= 8 && db.get(`SELECT value FROM notes WHERE key = 'used code'`)?.value !== mark(c) ? c : null; };
    this.core = await makeCore({
      kind: 'cloud', db, store, limits: LIMITS, highest: HIGHEST, shelf: () => shelf, ownerCode: code, ownerDone: async () => { db.run(`INSERT OR REPLACE INTO notes VALUES ('used code', ?, ?)`, mark(code()), Date.now()); }, backup: async () => null, later: (p) => this.ctx.waitUntil(p),
      check: async (platform, filename, id, o) => checkWeb(source(id), o),
    });
    if (!await this.ctx.storage.getAlarm()) await this.ctx.storage.setAlarm(Date.now() + 864e5);
  }

  async alarm() { await this.ctx.storage.setAlarm(Date.now() + 864e5); await this.core.chores(); }

  async fetch(request) {
    this.ctx.waitUntil(this.refresh()); const url = new URL(request.url); let path; try { path = decodeURIComponent(url.pathname); } catch { path = '/'; }
    const r = await this.core.handle({ method: request.method, url, path, header: (n) => request.headers.get(n), ip: request.headers.get('cf-connecting-ip') || 'local', length: Number(request.headers.get('content-length') || 0), body: request.body || [] });
    if (typeof r.body === 'string') return new Response(r.body || null, r); if (request.method === 'HEAD') return new Response(null, r);
    const { readable, writable } = new FixedLengthStream(r.b - r.a + 1); this.ctx.waitUntil(this.stream(r.body).pipeTo(writable).catch(() => {})); return new Response(readable, { status: r.status, headers: r.headers });
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: PREFLIGHT });
    if (pathname.startsWith('/api/') || pathname.startsWith('/files/')) return env.STORE.get(env.STORE.idFromName('mako'), { locationHint: env.NEAR || 'apac' }).fetch(request);
    if (pathname === '/') return Response.redirect(env.SITE, 302);
    return new Response(JSON.stringify({ error: 'Not found.' }), { status: 404, headers: { ...HEADERS, ...OPEN, 'Content-Type': 'application/json' } });
  },
};
