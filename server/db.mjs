// Everything the server remembers is in one SQLite file inside server/data.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function openDb(dir) {
  for (const d of ['', 'builds', 'images', 'tmp', 'backups']) mkdirSync(join(dir, d), { recursive: true });
  const db = new DatabaseSync(join(dir, 'store.db'));
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, pass TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', blocked INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS apps (id TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), draft TEXT NOT NULL, listing TEXT, state TEXT NOT NULL DEFAULT 'draft', waiting INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS builds (id INTEGER PRIMARY KEY, app TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE, platform TEXT NOT NULL, version TEXT NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, report TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'new', created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS reviews (app TEXT NOT NULL, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, stars INTEGER NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (app, user));
    CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, app TEXT NOT NULL, reason TEXT NOT NULL, text TEXT NOT NULL, open INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS counts (app TEXT PRIMARY KEY, installs INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS daily (app TEXT NOT NULL, day TEXT NOT NULL, installs INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (app, day));
    CREATE TABLE IF NOT EXISTS versions (id INTEGER PRIMARY KEY, app TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE, platform TEXT NOT NULL, version TEXT NOT NULL, notes TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY, app TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, platform TEXT NOT NULL, version TEXT NOT NULL, notes TEXT NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, print TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pieces (upload TEXT NOT NULL REFERENCES uploads(id) ON DELETE CASCADE, n INTEGER NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (upload, n));
    CREATE TABLE IF NOT EXISTS saves (user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, app TEXT NOT NULL, data TEXT NOT NULL, device TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user, app));
    CREATE TABLE IF NOT EXISTS codes (user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, hash TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value REAL NOT NULL);
  `);
  // Columns that came later. Older stores get them the first time they start.
  for (const [table, col, kind] of [['builds', 'notes', "TEXT NOT NULL DEFAULT ''"], ['builds', 'pieces', 'TEXT'], ['reviews', 'reply', "TEXT NOT NULL DEFAULT ''"]]) if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${kind}`);
  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  return { get: (sql, ...a) => q(sql).get(...a), all: (sql, ...a) => q(sql).all(...a), run: (sql, ...a) => q(sql).run(...a), close: () => db.close(), copyTo: (path) => db.prepare('VACUUM INTO ?').run(path),
    tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
