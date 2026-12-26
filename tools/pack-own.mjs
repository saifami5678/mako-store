// Puts the store owner's own apps on the shelf.   node tools/pack-own.mjs <folder that holds the project folders> [app id]
// The list of apps is in tools/own-apps.json. Apps added this way are marked as the owner's, so they run without the sealed box.
import { readdirSync, readFileSync, writeFileSync, statSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname, extname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { makeZip } from '../shared/zip.js';
import { checkWeb } from '../shared/rules.js';
import { inflate } from '../server/checks.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), from = process.argv[2], only = process.argv[3], shelfFile = join(root, 'catalog/catalog.json');
if (!from) { console.log('Say where the project folders are, for example:  node tools/pack-own.mjs ..'); process.exit(1); }
const shelf = existsSync(shelfFile) ? JSON.parse(readFileSync(shelfFile)) : { apps: [] };
const sha = (d) => createHash('sha256').update(d).digest('hex');
for (const d of ['packages', 'images']) mkdirSync(join(root, 'catalog', d), { recursive: true });
const walk = (dir, base = '') => readdirSync(join(dir, base), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => (e.name.startsWith('.') || e.name === 'node_modules' ? [] : e.isDirectory() ? walk(dir, join(base, e.name)) : [join(base, e.name).replace(/\\/g, '/')]));

const { owner } = JSON.parse(readFileSync(join(root, 'store.config.json')));
const list = JSON.parse(readFileSync(join(root, 'tools/own-apps.json'))), made = [];
for (const a of list) {
  if (only && a.id !== only) continue; const { folder, take, skip, icon, shots, version, ...page } = a, old = shelf.apps.find((x) => x.id === a.id);
  if (a.soon) { made.push({ ...page }); continue; }
  const dir = join(from, folder); if (!existsSync(dir)) { console.log(`Skipped ${a.name}: ${dir} is not there.`); continue; }
  const inside = (p, l) => l.some((x) => p === x || p.startsWith(x + '/')), files = walk(dir).filter((p) => (take ? inside(p, take) : true) && !inside(p, skip || []));
  const zip = makeZip(files.map((p) => ({ name: p, data: new Uint8Array(readFileSync(join(dir, p))) })), (d) => new Uint8Array(deflateRawSync(d, { level: 9 })));
  const report = await checkWeb(zip, inflate); if (!report.ok) { console.log(`Skipped ${a.name}: ${report.errors[0]}`); continue; }
  const hash = sha(zip), file = `catalog/packages/${a.id}-web-${hash.slice(0, 10)}.zip`; if (old?.builds?.web?.file && old.builds.web.file !== file) rmSync(join(root, old.builds.web.file), { force: true }); writeFileSync(join(root, file), zip);
  const pic = (p) => { const src = isAbsolute(p) ? p : join(dir, p); if (!existsSync(src)) return null; const d = readFileSync(src), name = `catalog/images/${a.id}-${sha(d).slice(0, 10)}${extname(p)}`; writeFileSync(join(root, name), d); return name; };
  let updated = new Date().toISOString(); try { updated = new Date(execFileSync('git', ['-C', dir, 'log', '-1', '--format=%cI']).toString().trim()).toISOString(); } catch { /* not a git folder */ }
  const kept = (shots || []).map(pic).filter(Boolean);
  made.push({ ...page, developer: owner, trusted: true, updated, icon: pic(icon) || old?.icon, shots: kept.length ? kept : old?.shots || [], builds: { web: { version, size: zip.length, sha256: hash, file } } });
  console.log(`${a.name}: ${files.length} files, ${(zip.length / 1e6).toFixed(1)} MB${report.warnings.length ? '\n  ' + report.warnings.join('\n  ') : ''}`);
}
const ids = new Set(made.map((a) => a.id)); shelf.apps = [...made, ...shelf.apps.filter((a) => !ids.has(a.id))].sort((a, b) => !!a.soon - !!b.soon);
writeFileSync(shelfFile, JSON.stringify(shelf, null, 2) + '\n');
