// Everything the server remembers is in one SQLite file inside server/data.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function openDb(dir) {
  for (const d of ['', 'builds', 'images', 'tmp']) mkdirSync(join(dir, d), { recursive: true });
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
  `);
  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  return { get: (sql, ...a) => q(sql).get(...a), all: (sql, ...a) => q(sql).all(...a), run: (sql, ...a) => q(sql).run(...a), close: () => db.close(),
    tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
