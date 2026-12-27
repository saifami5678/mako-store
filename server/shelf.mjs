// Puts packages on the GitHub shelf (the catalog folder). GitHub refuses files over 100 MB, so bigger games are cut into parts that the store joins again.
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { HUB, LIMITS } from '../shared/rules.js';

export const SHELF = { file: 90e6, part: 48e6, web: HUB.game, total: 900e6 };
const sha = (d) => createHash('sha256').update(d).digest('hex');
export const shelfSize = (root) => { const d = join(root, 'catalog/packages'); return existsSync(d) ? readdirSync(d).reduce((n, f) => n + statSync(join(d, f)).size, 0) : 0; };

/** Copies a package from disk. Returns what the catalogue needs to know about it. */
export function putPackage(root, path, name, ext) {
  const dir = join(root, 'catalog/packages'), size = statSync(path).size, all = createHash('sha256'), pieces = [], fd = openSync(path, 'r'), buf = Buffer.allocUnsafe(LIMITS.piece), out = { size, piece: LIMITS.piece, pieces }; mkdirSync(dir, { recursive: true });
  try {
    const next = () => { let n = 0; while (n < buf.length) { const r = readSync(fd, buf, n, buf.length - n, null); if (!r) break; n += r; } return buf.subarray(0, n); };
    for (let b = next(); b.length; b = next()) { all.update(b); pieces.push(sha(b)); } out.sha256 = all.digest('hex'); const base = `${name}-${out.sha256.slice(0, 10)}`;
    if (size <= SHELF.file) { out.file = `catalog/packages/${base}${ext}`; copyFileSync(path, join(root, out.file)); return out; }
    out.parts = []; out.partSize = SHELF.part; const cut = Buffer.allocUnsafe(SHELF.part);
    for (let at = 0; at < size; at += SHELF.part) { let n = 0; const want = Math.min(SHELF.part, size - at); while (n < want) n += readSync(fd, cut, n, want - n, at + n); const p = `catalog/packages/${base}.${String(out.parts.length + 1).padStart(3, '0')}.part`; writeFileSync(join(root, p), cut.subarray(0, want)); out.parts.push(p); }
    return out;
  } finally { closeSync(fd); }
}
/** Deletes packages and pictures that no app uses any more. */
export function tidyShelf(root, cat) { const text = JSON.stringify(cat); for (const d of ['packages', 'images']) { const p = join(root, 'catalog', d); if (existsSync(p)) for (const f of readdirSync(p)) if (!text.includes(`catalog/${d}/${f}"`)) rmSync(join(p, f)); } }
