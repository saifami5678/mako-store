// Puts the store owner's own apps on the shelf. They are marked as the owner's, so they run without the sealed box.
//   node tools/pack-own.mjs --github [app id]     takes the newest version of each app from GitHub, if it changed
//   node tools/pack-own.mjs <folder> [app id]     takes them from project folders on this computer
// The list of apps is in tools/own-apps.json. GitHub runs the first form by itself, see .github/workflows/own-apps.yml.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync, rmSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { makeZip } from '../shared/zip.js';
import { checkWeb } from '../shared/rules.js';
import '../server/checks.mjs';
import { putPackage, tidyShelf } from '../server/shelf.mjs';
import { tmpdir } from 'node:os';

const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
/** What the owner wrote with each change, newest first. Lines that say nothing to a player are left out. */
export const notesFrom = (subjects) => subjects.map((s) => s.trim()).filter((s) => s.length > 12 && /\s\S+\s/.test(s) && !/^(merge|wip|fix(ed)? typo|commit [0-9a-z]{6,}|update [\w./-]+$|initial commit|bump|revert)/i.test(s)).slice(0, 5).map((s) => s.replace(/^./, (c) => c.toUpperCase()).replace(/([^.!?])$/, '$1.')).join('\n').slice(0, 900);
/** 2026.12.26, then 2026.12.26.2 for the second one on that day. */
export const versionFor = (date, taken) => { let v = date; for (let n = 2; taken.includes(v); n++) v = `${date}.${n}`; return v; };

export async function packOwn({ root, from, only, clone, say = console.log }) {
  const shelfFile = join(root, 'catalog/catalog.json'), shelf = existsSync(shelfFile) ? JSON.parse(readFileSync(shelfFile)) : { apps: [] }, { owner } = JSON.parse(readFileSync(join(root, 'store.config.json')));
  const sha = (d) => createHash('sha256').update(d).digest('hex'), changed = [], failed = []; for (const d of ['packages', 'images']) mkdirSync(join(root, 'catalog', d), { recursive: true });
  const walk = (dir, base = '') => readdirSync(join(dir, base), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => (e.name.startsWith('.') || e.name === 'node_modules' || e.isSymbolicLink() ? [] : e.isDirectory() ? walk(dir, join(base, e.name)) : [join(base, e.name).replace(/\\/g, '/')]));
  const made = [];
  for (const a of JSON.parse(readFileSync(join(root, 'tools/own-apps.json')))) {
    if (only && a.id !== only) continue; const { repo, take, skip, icon, shots, ...page } = a, old = shelf.apps.find((x) => x.id === a.id);
    if (a.soon) { made.push(page); continue; }
    const fresh = (extra) => ({ ...page, developer: owner, trusted: true, ...extra }), same = () => old && made.push(fresh({ updated: old.updated, icon: old.icon, shots: old.shots, builds: old.builds, history: old.history, source: old.source }));
    let dir; try { dir = clone ? clone(repo, old?.source?.commit) : join(from, repo.split('/')[1]); } catch (e) { failed.push(a.name); say(`${a.name}: GitHub did not answer, so the version in the store stays. ${e.message.split('\n')[0]}`); same(); continue; }
    if (!dir) { same(); continue; }                                       // nothing new
    if (!existsSync(dir)) { say(`${a.name}: ${dir} is not there.`); same(); continue; }
    const inside = (p, l) => l.some((x) => p === x || p.startsWith(x + '/')), files = walk(dir).filter((p) => (take ? inside(p, take) : true) && !inside(p, skip || []));
    const zip = makeZip(files.map((p) => ({ name: p, data: new Uint8Array(readFileSync(join(dir, p))) })), (d) => new Uint8Array(deflateRawSync(d, { level: 9 }))), report = await checkWeb(zip);
    if (!report.ok) { failed.push(a.name); say(`${a.name}: the new version was not taken. ${report.errors[0]}`); same(); continue; }
    let commit = null, day = new Date().toISOString().slice(0, 10).replace(/-/g, '.'), updated = new Date().toISOString(), notes = '';
    try { commit = git(dir, 'rev-parse', 'HEAD'); day = git(dir, 'log', '-1', '--format=%cd', '--date=format:%Y.%m.%d'); updated = new Date(git(dir, 'log', '-1', '--format=%cI')).toISOString(); let log = []; try { log = git(dir, 'log', '--format=%s', old?.source ? `${old.source.commit}..HEAD` : '-1').split('\n'); } catch { log = git(dir, 'log', '--format=%s', '-1').split('\n'); } notes = notesFrom(log); } catch { /* not a git folder */ }
    const pic = (p) => { const src = p.startsWith('store:') ? join(root, p.slice(6)) : join(dir, p); if (!existsSync(src)) return null; const d = readFileSync(src), name = `catalog/images/${a.id}-${sha(d).slice(0, 10)}${extname(p)}`; writeFileSync(join(root, name), d); return name; };
    const temp = join(tmpdir(), `mako-${a.id}.zip`); writeFileSync(temp, zip); const pack = putPackage(root, temp, `${a.id}-web`, '.zip'); rmSync(temp);
    const kept = (shots || []).map(pic).filter(Boolean), look = { icon: pic(icon) || old?.icon, shots: kept.length ? kept : old?.shots || [], source: commit ? { repo, commit } : undefined };
    if (old?.builds?.web?.sha256 === pack.sha256) { made.push(fresh({ updated: old.updated, builds: old.builds, history: old.history, ...look })); if (JSON.stringify(old.source) !== JSON.stringify(look.source)) changed.push(a.name); continue; }   // only files outside the app changed
    const version = versionFor(day, (old?.history || []).map((v) => v.version));
    made.push(fresh({ updated, ...look, builds: { web: { version, notes: notes || undefined, ...pack } }, history: [{ platform: 'web', version, notes, date: updated }, ...(old?.history || [])].slice(0, 12) })); changed.push(a.name);
    say(`${a.name}: version ${version}, ${files.length} files, ${(zip.length / 1e6).toFixed(1)} MB${notes ? '\n  ' + notes.replace(/\n/g, '\n  ') : ''}`);
  }
  const ids = new Set(made.map((a) => a.id)); shelf.apps = [...made, ...shelf.apps.filter((a) => !ids.has(a.id))].sort((a, b) => !!a.soon - !!b.soon);
  writeFileSync(shelfFile, JSON.stringify(shelf, null, 2) + '\n'); tidyShelf(root, shelf); return { changed, failed };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..'), [from, only] = process.argv.slice(2);
  if (!from) { console.log('Say where the project folders are, for example:  node tools/pack-own.mjs ..   or use --github'); process.exit(1); }
  const work = from === '--github' ? mkdtempSync(join(tmpdir(), 'mako-own-')) : null;
  const clone = work && ((repo, had) => {
    const url = `https://github.com/${repo}.git`, head = execFileSync('git', ['ls-remote', url, 'HEAD'], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().split(/\s/)[0]; if (!head) throw new Error('The project is empty.'); if (head === had) return null;
    const dir = join(work, repo.split('/')[1]); execFileSync('git', ['clone', '--quiet', '--depth', '50', url, dir], { stdio: ['ignore', 'pipe', 'pipe'] }); return dir;
  });
  const r = await packOwn({ root, from, only, clone }); if (work) rmSync(work, { recursive: true, force: true });
  console.log(r.changed.length ? `Changed: ${r.changed.join(', ')}` : 'Everything on the shelf is up to date.'); if (r.failed.length) process.exitCode = 1;
}
