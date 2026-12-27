// Handles games that arrive through the GitHub upload form. Runs inside GitHub Actions (.github/workflows/uploads.yml).
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATEGORIES, LIMITS, checkListing, checkWeb, cleanVersion, gb, imageType, slug } from '../shared/rules.js';
import { joined, listZip, makeZip, rezip } from '../shared/zip.js';
import { openParcel } from '../shared/parcel.js';
import '../server/checks.mjs';
import { SHELF, putPackage, shelfSize, tidyShelf } from '../server/shelf.mjs';

const sha = (...x) => { const h = createHash('sha256'); for (const p of x) h.update(p); return h.digest('hex'); };
export function readForm(body) {
  const f = {}; for (const part of String(body || '').replace(/\r/g, '').split(/^### /m).slice(1)) { const i = part.indexOf('\n'), v = part.slice(i + 1).trim(); f[part.slice(0, i).trim()] = v === '_No response_' ? '' : v; }
  const links = (t) => [...new Set([...String(t || '').matchAll(/https:\/\/github\.com\/user-attachments\/(?:files|assets)\/[\w./%-]+/g)].map((m) => m[0]))];
  return { name: f.Name, tagline: f['One line about it'], about: f.Description, category: Object.entries(CATEGORIES).find(([, v]) => v === f.Category)?.[0], version: f.Version, notes: (f['What is new'] || '').slice(0, 1000), zip: gameLinks(f['Game file']), icon: links(f.Icon), shots: links(f.Screenshots).slice(0, LIMITS.shots), rights: /\[x\] I made this/i.test(f['Please confirm'] || ''), internet: /\[x\] It needs the internet/i.test(f['Please confirm'] || '') };
}
/** The one place the game comes from: an attached file, a zip in a Release or a project on GitHub, or a whole GitHub project (or one folder of it). Never another website. */
export function gameLinks(text) {
  const out = new Set(); for (const [raw] of String(text || '').matchAll(/https:\/\/[^\s)"'<>\]]+/g)) {
    let u; try { u = new URL(raw.replace(/[.,;]+$/, '')); } catch { continue; } if (u.origin !== 'https://github.com' || u.username) continue; const p = u.pathname.replace(/\/+$/, ''), who = '[\\w.-]+/[\\w.-]+';
    if (/^\/user-attachments\/files\/\d+\/[^/]+\.(zip|html?|pyw?)$/i.test(p)) out.add(u.origin + p);
    else if (new RegExp(`^/${who}/releases/download/.+\\.zip$`, 'i').test(p)) out.add(u.origin + p);
    else if (new RegExp(`^/${who}/(?:raw|blob)/.+\\.zip$`, 'i').test(p)) out.add(u.origin + p.replace('/blob/', '/raw/'));
    else if (new RegExp(`^/${who}(?:/tree/[^/]+(?:/.+)?)?$`).test(p) && !/^\/(user-attachments|orgs|topics|settings|marketplace|sponsors|features)\//.test(p)) out.add(u.origin + p);
  } return [...out];
}
/** Fetches the game and gives back one zip, whatever was sent. */
async function fetchGame(link, load) {
  if (/\.html?$/i.test(link)) return makeZip([{ name: 'index.html', data: await load(link, SHELF.web) }]); if (/\.pyw?$/i.test(link)) return makeZip([{ name: 'main.py', data: await load(link, SHELF.web) }]); if (/\.zip$/i.test(link)) return load(link, SHELF.web);
  const [, who, ref, folder] = /^https:\/\/github\.com\/([^/]+\/[^/]+)(?:\/tree\/([^/]+)(?:\/(.+))?)?$/.exec(link), all = await load(`https://github.com/${who}/archive/${ref || 'HEAD'}.zip`, SHELF.web), list = (await listZip(all)).filter((e) => !e.dir && !e.link), top = list[0]?.name.split('/')[0] + '/' + (folder ? decodeURIComponent(folder) + '/' : '');
  const keep = list.filter((e) => e.name.startsWith(top) && !/(^|\/)(\.git|\.github|node_modules|tests?)\//.test(e.name.slice(top.length))).map((e) => ({ entry: e, name: e.name.slice(top.length) })); if (!keep.length) throw new Error('That folder of the GitHub project is empty, or the link is not right.'); return joined(await rezip(all, keep));
}
/** An icon for a game that has none: a calm pattern of squares, always the same for the same name. */
export function patternIcon(name) {
  const S = 256, C = 32, h = createHash('sha256').update(name).digest(), back = [20, 37, 54], front = [[142, 174, 210], [143, 181, 155], [196, 141, 155], [201, 176, 134]][h[31] % 4], rows = Buffer.alloc((S * 3 + 1) * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const cx = Math.floor(x / C) - 1, cy = Math.floor(y / C) - 1, m = cx > 2 ? 5 - cx : cx, on = cx >= 0 && cx < 6 && cy >= 0 && cy < 6 && h[cy * 3 + m] % 5 < 2; rows.set(on ? front : back, y * (S * 3 + 1) + 1 + x * 3); }
  const crc = (d) => { let c = ~0; for (const b of d) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; }, part = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; }, head = Buffer.alloc(13); head.writeUInt32BE(S, 0); head.writeUInt32BE(S, 4); head.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(rows)), part('IEND', Buffer.alloc(0))]));
}
async function get(url, max) {
  const r = await fetch(url, { signal: AbortSignal.timeout(480e3) }); if (!r.ok) throw new Error(`GitHub did not hand over ${url} (${r.status}).`);
  const parts = []; let n = 0; for await (const c of r.body) { if ((n += c.length) > max) throw new Error(`A file is larger than ${gb(max)}.`); parts.push(c); } return new Uint8Array(Buffer.concat(parts));
}
export async function inspect(issue, load = get) {
  const f = readForm(issue.body), errors = []; let warnings = [], zip, icon, shots = [], own = {};
  if (!f.rights) errors.push('Confirm that you made it or are allowed to share it.');
  if (f.zip.length !== 1) errors.push(f.zip.length ? 'There is more than one game under "Game file". Leave only one.' : 'Drop your game under "Game file", or paste the link to it on GitHub.');
  if (!errors.length) try {
    zip = await fetchGame(f.zip[0], load); let r = await checkWeb(zip); if (r.ok) { const p = await openParcel(zip); if (p) { own = p.listing; icon = p.icon; shots = p.shots; zip = joined(p.parts); r = await checkWeb(zip); } } errors.push(...r.errors); warnings = r.warnings;
    const pic = async (u) => load(u, LIMITS.image); if (f.icon.length) icon = await pic(f.icon[0]); if (f.shots.length) shots = await Promise.all(f.shots.map(pic));
  } catch (e) { errors.push(e.message); }
  const s = (k) => f[k] || String(own[k] || ''), checked = checkListing({ name: s('name'), tagline: s('tagline'), about: s('about'), category: f.category || own.category, internet: f.internet || own.internet === true }), version = cleanVersion(s('version') || '1.0'), listing = checked.listing;
  if (!errors.length) { if (!s('name') && !s('tagline')) errors.push('Write a name, one line about it and a description. Or open the store, choose Publish, and let it prepare the file for you: then everything is inside.'); else errors.push(...checked.errors); if (!version) errors.push('Write the version like 1.0.'); }
  if (!errors.length) try { const kind = (d) => { const type = imageType(d); if (!type) throw new Error('Pictures must be PNG, JPG or WebP.'); return { d, type }; }; if (!icon) warnings = [...warnings, 'It has no icon, so the store draws a pattern.']; icon = kind(icon || patternIcon(listing.name)); shots = shots.slice(0, LIMITS.shots).map(kind); } catch (e) { errors.push(e.message); }
  const code = errors.length ? null : sha(JSON.stringify([listing, version]), zip, icon.d, ...shots.map((x) => x.d)).slice(0, 12);
  return { listing, version, notes: (f.notes || String(own.notes || '')).slice(0, 1000), errors, warnings, zip, icon, shots, code };
}
export function shelve(root, issue, r) {
  const file = join(root, 'catalog/catalog.json'), cat = JSON.parse(readFileSync(file)), by = issue.user.login, base = slug(r.listing.name) || 'app'; let id = base;
  const free = (x) => { const a = cat.apps.find((y) => y.id === x); return !a || a.by === by; }; for (let n = 2; !free(id); n++) id = `${base}-${n}`;
  for (const d of ['packages', 'images']) mkdirSync(join(root, 'catalog', d), { recursive: true });
  const old = cat.apps.find((a) => a.id === id); if (shelfSize(root) + r.zip.length > SHELF.total) throw new Error('The GitHub shelf is full. Take something down first, or publish this one through the store\'s own server.');
  const temp = join(tmpdir(), `mako-in-${process.pid}.zip`); writeFileSync(temp, r.zip); const pack = putPackage(root, temp, `${id}-web`, '.zip'); rmSync(temp);
  const save = (dir, name, d) => { const p = `catalog/${dir}/${id}-${name}`; writeFileSync(join(root, p), d); return p; }, pic = ({ d, type }) => save('images', `${sha(d).slice(0, 10)}.${type}`, d);
  const { name, tagline, about, category, internet } = r.listing;
  const app = { id, name, tagline, about, category, internet, developer: by, by, issue: issue.number, updated: new Date().toISOString(), icon: pic(r.icon), shots: r.shots.map(pic), builds: { web: { version: r.version, notes: r.notes || undefined, ...pack } }, history: [{ platform: 'web', version: r.version, notes: r.notes || '', date: new Date().toISOString() }, ...(old?.history || [])].slice(0, 12) };
  cat.apps = [...cat.apps.filter((a) => a.id !== id && !a.soon), app, ...cat.apps.filter((a) => a.soon && a.id !== id)]; writeFileSync(file, JSON.stringify(cat, null, 2) + '\n'); tidyShelf(root, cat); return app;
}
/** Takes an app off the shelf: the one that came with this post, or the one that is named. The owner's own apps stay. */
export function unshelve(root, issue, id) {
  const file = join(root, 'catalog/catalog.json'), cat = JSON.parse(readFileSync(file)), a = cat.apps.find((x) => (id ? x.id === id : x.issue === issue.number)); if (!a || !a.by || a.trusted) return null;
  cat.apps = cat.apps.filter((x) => x !== a); writeFileSync(file, JSON.stringify(cat, null, 2) + '\n'); tidyShelf(root, cat); return a;
}
const list = (x) => x.map((e) => `- ${e.replace(/[<>@`]/g, ' ')}`).join('\n');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ev = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH)), { issue } = ev, api = `${process.env.GITHUB_API_URL || 'https://api.github.com'}/repos/${process.env.GITHUB_REPOSITORY}/issues/${issue.number}`;
  const call = async (method, path, body) => { const r = await fetch(api + path, { method, headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`GitHub said ${r.status}: ${await r.text()}`); }, say = (body) => call('POST', '/comments', { body });
  const root = join(dirname(fileURLToPath(import.meta.url)), '..'), plain = (t) => t.replace(/[<>@`*]/g, ' ');
  if (process.argv[2] === 'remove') { const a = unshelve(root, issue, /^\/remove\s+([\w-]+)/.exec(ev.comment.body)?.[1]); await say(a ? `**${plain(a.name)}** is taken down. It disappears from the store in a few minutes. People who installed it keep their copy.` : 'There is no uploaded app to take down here. To name one, write `/remove` and the last part of its address in the store.'); process.exit(a ? 0 : 1); }
  const r = await inspect(issue);
  if (process.argv[2] === 'check') {
    await say(r.errors.length ? `This cannot go in the store yet:\n\n${list(r.errors)}\n\nChange your post above, and it is checked again.` : `The automatic check found no blocking problems.${r.warnings.length ? `\n\nFor the store owner to look at:\n\n${list(r.warnings)}` : ''}\n\n**Store owner:** download the file above and open it in the store with “Open a file” to try it. To publish exactly these files, reply with:\n\n\`\`\`\n/approve ${r.code}\n\`\`\`\n\nLater, \`/remove\` takes it down again.`);
  } else {
    const code = /^\/approve\s+([0-9a-f]{12})\b/.exec(ev.comment.body)?.[1];
    if (r.errors.length || !code || code !== r.code) { await say(r.errors.length ? `Not published:\n\n${list(r.errors)}` : 'Not published. The code does not match what is in the post now, so it may have changed after you looked. Check it again and use the newest code.'); process.exit(1); }
    const app = shelve(root, issue, r); const [o, n] = process.env.GITHUB_REPOSITORY.split('/');
    await say(`**${plain(app.name)}** is approved. It appears in the store in a few minutes: https://${o}.github.io/${n}/#/app/${app.id}`); await call('PATCH', '', { state: 'closed' });
  }
}
