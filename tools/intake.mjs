// Handles games that arrive through the GitHub upload form. Runs inside GitHub Actions (.github/workflows/uploads.yml).
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATEGORIES, LIMITS, checkListing, checkWeb, cleanVersion, gb, imageType, slug } from '../shared/rules.js';
import '../server/checks.mjs';
import { SHELF, putPackage, shelfSize, tidyShelf } from '../server/shelf.mjs';

const sha = (...x) => { const h = createHash('sha256'); for (const p of x) h.update(p); return h.digest('hex'); };
export function readForm(body) {
  const f = {}; for (const part of String(body || '').replace(/\r/g, '').split(/^### /m).slice(1)) { const i = part.indexOf('\n'), v = part.slice(i + 1).trim(); f[part.slice(0, i).trim()] = v === '_No response_' ? '' : v; }
  const release = (t) => [...String(t || '').matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/download\/[^\s)"'<>]+\.zip/gi)].map((m) => m[0]);
  const links = (t) => [...new Set([...String(t || '').matchAll(/https:\/\/github\.com\/user-attachments\/(?:files|assets)\/[\w./%-]+/g)].map((m) => m[0]))];
  return { name: f.Name, tagline: f['One line about it'], about: f.Description, category: Object.entries(CATEGORIES).find(([, v]) => v === f.Category)?.[0], version: f.Version, notes: (f['What is new'] || '').slice(0, 1000), zip: [...links(f['Game file']), ...new Set(release(f['Game file']))], icon: links(f.Icon), shots: links(f.Screenshots).slice(0, LIMITS.shots), rights: /\[x\] I made this/i.test(f['Please confirm'] || ''), internet: /\[x\] It needs the internet/i.test(f['Please confirm'] || '') };
}
async function get(url, max) {
  const r = await fetch(url, { signal: AbortSignal.timeout(480e3) }); if (!r.ok) throw new Error(`GitHub did not hand over ${url} (${r.status}).`);
  const parts = []; let n = 0; for await (const c of r.body) { if ((n += c.length) > max) throw new Error(`A file is larger than ${gb(max)}.`); parts.push(c); } return new Uint8Array(Buffer.concat(parts));
}
export async function inspect(issue, load = get) {
  const f = readForm(issue.body), { listing, errors } = checkListing(f), version = cleanVersion(f.version); let warnings = [], zip, icon, shots = [];
  if (!version) errors.push('Write the version like 1.0.'); if (!f.rights) errors.push('Confirm that you made it or are allowed to share it.');
  if (f.zip.length !== 1) errors.push('Add exactly one zip under "Game file", or one link to a zip in a GitHub Release.'); if (!f.icon.length) errors.push('Add an icon.');
  if (!errors.length) try {
    zip = await load(f.zip[0], SHELF.web); const r = await checkWeb(zip); errors.push(...r.errors); warnings = r.warnings;
    const pic = async (u) => { const d = await load(u, LIMITS.image), type = imageType(d); if (!type) throw new Error('Pictures must be PNG, JPG or WebP.'); return { d, type }; }; icon = await pic(f.icon[0]); shots = await Promise.all(f.shots.map(pic));
  } catch (e) { errors.push(e.message); }
  const code = errors.length ? null : sha(JSON.stringify([listing, version]), zip, icon.d, ...shots.map((s) => s.d)).slice(0, 12);
  return { listing, version, notes: f.notes, errors, warnings, zip, icon, shots, code };
}
export function shelve(root, issue, r) {
  const file = join(root, 'catalog/catalog.json'), cat = JSON.parse(readFileSync(file)), by = issue.user.login, base = slug(r.listing.name) || 'app'; let id = base;
  const free = (x) => { const a = cat.apps.find((y) => y.id === x); return !a || a.by === by; }; for (let n = 2; !free(id); n++) id = `${base}-${n}`;
  for (const d of ['packages', 'images']) mkdirSync(join(root, 'catalog', d), { recursive: true });
  const old = cat.apps.find((a) => a.id === id); if (shelfSize(root) + r.zip.length > SHELF.total) throw new Error('The GitHub shelf is full. Take something down first, or publish this one through the store\'s own server.');
  const temp = join(tmpdir(), `mako-in-${process.pid}.zip`); writeFileSync(temp, r.zip); const pack = putPackage(root, temp, `${id}-web`, '.zip'); rmSync(temp);
  const save = (dir, name, d) => { const p = `catalog/${dir}/${id}-${name}`; writeFileSync(join(root, p), d); return p; }, pic = ({ d, type }) => save('images', `${sha(d).slice(0, 10)}.${type}`, d);
  const { name, tagline, about, category, internet } = r.listing;
  const app = { id, name, tagline, about, category, internet, developer: by, by, updated: new Date().toISOString(), icon: pic(r.icon), shots: r.shots.map(pic), builds: { web: { version: r.version, notes: r.notes || undefined, ...pack } }, history: [{ platform: 'web', version: r.version, notes: r.notes || '', date: new Date().toISOString() }, ...(old?.history || [])].slice(0, 12) };
  cat.apps = [...cat.apps.filter((a) => a.id !== id && !a.soon), app, ...cat.apps.filter((a) => a.soon && a.id !== id)]; writeFileSync(file, JSON.stringify(cat, null, 2) + '\n'); tidyShelf(root, cat); return app;
}
const list = (x) => x.map((e) => `- ${e.replace(/[<>@`]/g, ' ')}`).join('\n');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ev = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH)), { issue } = ev, api = `${process.env.GITHUB_API_URL || 'https://api.github.com'}/repos/${process.env.GITHUB_REPOSITORY}/issues/${issue.number}`;
  const call = async (method, path, body) => { const r = await fetch(api + path, { method, headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`GitHub said ${r.status}: ${await r.text()}`); }, say = (body) => call('POST', '/comments', { body });
  const r = await inspect(issue);
  if (process.argv[2] === 'check') {
    await say(r.errors.length ? `This cannot go in the store yet:\n\n${list(r.errors)}\n\nChange your post above and it is checked again.` : `The automatic check found no blocking problems.${r.warnings.length ? `\n\nFor the store owner to look at:\n\n${list(r.warnings)}` : ''}\n\n**Store owner:** download the zip above and try it. To publish exactly these files, reply with:\n\n\`\`\`\n/approve ${r.code}\n\`\`\``);
  } else {
    const code = /^\/approve\s+([0-9a-f]{12})\b/.exec(ev.comment.body)?.[1];
    if (r.errors.length || !code || code !== r.code) { await say(r.errors.length ? `Not published:\n\n${list(r.errors)}` : 'Not published. The code does not match what is in the post now, so it may have changed after you looked. Check it again and use the newest code.'); process.exit(1); }
    const app = shelve(join(dirname(fileURLToPath(import.meta.url)), '..'), issue, r); const [o, n] = process.env.GITHUB_REPOSITORY.split('/');
    await say(`**${app.name.replace(/[<>@`*]/g, ' ')}** is approved. It appears in the store in a few minutes: https://${o}.github.io/${n}/#/app/${app.id}`); await call('PATCH', '', { state: 'closed' });
  }
}
