// Everything the server remembers is in one SQLite file inside server/data.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LATER, TABLES } from './schema.mjs';

export function openDb(dir) {
  for (const d of ['', 'builds', 'images', 'tmp', 'backups']) mkdirSync(join(dir, d), { recursive: true });
  const db = new DatabaseSync(join(dir, 'store.db'));
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; ${TABLES}`);
  for (const [table, col, kind] of LATER) if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${kind}`);
  const cache = new Map();
  const q = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  return { get: (sql, ...a) => q(sql).get(...a), all: (sql, ...a) => q(sql).all(...a), run: (sql, ...a) => q(sql).run(...a), close: () => db.close(), copyTo: (path) => db.prepare('VACUUM INTO ?').run(path),
    tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}
