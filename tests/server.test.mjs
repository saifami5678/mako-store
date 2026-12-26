import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { startServer } from '../server/server.mjs';
import { makeZip, listZip } from '../shared/zip.js';
import { LIMITS, checkWeb } from '../shared/rules.js';
import { putPackage, tidyShelf } from '../server/shelf.mjs';

process.env.MAKO_SCANNER = fileURLToPath(new URL('fixtures/scan-clean.mjs', import.meta.url));
const enc = (s) => new TextEncoder().encode(s), pack = (o) => makeZip(Object.entries(o).map(([name, d]) => ({ name, data: typeof d === 'string' ? enc(d) : d })), (d) => new Uint8Array(deflateRawSync(d)));
const put = async (app, platform, version, filename, data, token, extra = {}) => {
  const up = await call('POST', `/api/apps/${app}/uploads`, { platform, version, filename, size: data.length, ...extra }, token); if (up.status !== 200) return up;
  for (let n = 0; n * up.piece < data.length; n++) if (!up.have.includes(n)) { const r = await call('PUT', `/api/uploads/${up.id}/${n}`, data.subarray(n * up.piece, (n + 1) * up.piece), token, true); if (r.status !== 200) return r; }
  let r = await call('POST', `/api/uploads/${up.id}/finish`, {}, token); while (r.state === 'checking') { await new Promise((k) => setTimeout(k, 15)); r = await call('GET', `/api/uploads/${up.id}`, null, token); } return r;
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const game = pack({ 'my-game/index.html': '<!doctype html><title>Hi</title><p>Play</p>', 'my-game/js/a.js': 'console.log(1)' });
const about = { name: 'Bubble Hop', tagline: 'Jump between bubbles', about: 'Hop from bubble to bubble before they pop.', category: 'games' };
let s, base, root, owner, dev, other;
const call = async (method, path, body, token, raw) => { const r = await fetch(base + path, { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, body: raw ? body : body && JSON.stringify(body) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, ...(typeof j === 'object' ? j : { text: j }) }; };

before(async () => {
  root = mkdtempSync(join(tmpdir(), 'mako-')); mkdirSync(join(root, 'catalog')); writeFileSync(join(root, 'catalog/catalog.json'), JSON.stringify({ apps: [{ id: 'sbs-cycle', name: 'SBS Cycle!' }] })); writeFileSync(join(root, 'index.html'), 'store'); writeFileSync(join(root, 'secret.txt'), 'no');
  s = await startServer({ port: 0, dataDir: join(root, 'server/data'), root, quiet: true }); base = `http://127.0.0.1:${s.port}`;
});
after(() => s.close());

test('the owner account needs the code from the server window, once', async () => {
  const code = s.ownerCode(); assert.match(code, /^[0-9a-f]{10}$/);
  assert.equal((await call('POST', '/api/signup', { name: 'Eve', password: 'password1', ownerCode: 'wrong' })).status, 403);
  const r = await call('POST', '/api/signup', { name: 'Owner', password: 'password1', ownerCode: code }); assert.equal(r.me.role, 'owner'); owner = r.token;
  assert.equal((await call('POST', '/api/signup', { name: 'Eve', password: 'password1', ownerCode: code })).status, 403);
});
test('accounts: weak passwords, taken names and wrong passwords are refused', async () => {
  assert.equal((await call('POST', '/api/signup', { name: 'Dev', password: 'short' })).status, 400);
  dev = (await call('POST', '/api/signup', { name: 'Dev', password: 'password2' })).token; other = (await call('POST', '/api/signup', { name: 'Other', password: 'password3' })).token;
  assert.equal((await call('POST', '/api/signup', { name: 'dev', password: 'password2' })).status, 409);
  assert.equal((await call('POST', '/api/signin', { name: 'Dev', password: 'nope-nope' })).status, 401);
  assert.equal((await call('POST', '/api/signin', { name: 'dev', password: 'password2' })).me.name, 'Dev');
  assert.equal((await call('GET', '/api/me', null, 'x'.repeat(30))).me, null);
});
test('an upload is hidden until the owner approves it, then anyone can download it', async () => {
  const { id } = await call('POST', '/api/apps', about, dev); assert.equal(id, 'bubble-hop');
  assert.equal((await call('POST', `/api/apps/${id}/submit`, { rights: true }, dev)).status, 400);
  assert.equal((await call('PUT', `/api/apps/${id}/icon`, enc('<svg onload=alert(1)>'), dev, true)).status, 400);
  assert.equal((await call('PUT', `/api/apps/${id}/icon`, PNG, dev, true)).status, 200);
  assert.equal((await put(id, 'web', '1.0', 'g.zip', game, other)).status, 403);
  const up = await put(id, 'web', '1.0', 'g.zip', game, dev); assert.equal(up.state, 'done', up.error); assert.equal(up.report.scan.clean, true);
  assert.equal((await call('POST', `/api/apps/${id}/submit`, {}, dev)).status, 400);
  const sub = await call('POST', `/api/apps/${id}/submit`, { rights: true }, dev); assert.equal(sub.waiting, true);
  const file = '/' + sub.builds.web.file;
  assert.equal((await call('GET', '/api/catalog')).apps.length, 0); assert.equal((await call('GET', file)).status, 404); assert.equal((await call('GET', '/' + sub.icon)).status, 404);
  assert.equal((await call('GET', file, null, other)).status, 404); assert.equal((await fetch(base + file, { headers: { Authorization: `Bearer ${owner}` } })).status, 200);
  assert.equal((await call('GET', '/api/desk', null, dev)).status, 403); assert.equal((await call('POST', `/api/desk/${id}/approve`, {}, dev)).status, 403);
  assert.equal((await call('POST', `/api/desk/${id}/approve`, { seen: ['other'] }, owner)).status, 409);
  assert.equal((await call('POST', `/api/desk/${id}/approve`, { seen: [sub.files[0].sha256] }, owner)).status, 200);
  const c = await call('GET', '/api/catalog'); assert.equal(c.apps[0].developer, 'Dev');
  const got = new Uint8Array(await (await fetch(base + file)).arrayBuffer()); assert.deepEqual(got, game);
  const part = await fetch(base + file, { headers: { Range: 'bytes=2-5' } }); assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 4);
});
test('changing a live app keeps the old version up until the new one is approved', async () => {
  await call('PATCH', '/api/apps/bubble-hop', { tagline: 'Something else' }, dev);
  const g2 = pack({ 'index.html': '<p>2</p>' }); await put('bubble-hop', 'web', '2.0', 'g.zip', g2, dev, { notes: 'New bubbles' }); await call('POST', '/api/apps/bubble-hop/submit', { rights: true }, dev);
  let a = (await call('GET', '/api/catalog')).apps[0]; assert.equal(a.tagline, about.tagline); assert.equal(a.builds.web.version, '1.0');
  assert.equal((await call('PATCH', '/api/apps/bubble-hop', { tagline: 'Sneaky change' }, dev)).status, 409);
  assert.equal((await call('POST', '/api/desk/bubble-hop/reject', {}, owner)).status, 400);
  assert.equal((await call('POST', '/api/desk/bubble-hop/reject', { note: 'Please fix the title' }, owner)).note, 'Please fix the title');
  await call('POST', '/api/apps/bubble-hop/submit', { rights: true }, dev); await call('POST', '/api/desk/bubble-hop/approve', {}, owner);
  a = (await call('GET', '/api/catalog')).apps[0]; assert.equal(a.builds.web.version, '2.0'); assert.equal(a.tagline, 'Something else'); assert.deepEqual(a.history.map((h) => [h.version, h.notes]), [['2.0', 'New bubbles'], ['1.0', '']]);
});
test('ratings, reports and take-downs', async () => {
  assert.equal((await call('PUT', '/api/apps/bubble-hop/review', { stars: 5 }, dev)).status, 403); assert.equal((await call('PUT', '/api/apps/bubble-hop/review', { stars: 9 }, other)).status, 400);
  await call('PUT', '/api/apps/bubble-hop/review', { stars: 4, text: '<b>good</b>' }, other); await call('PUT', '/api/apps/sbs-cycle/review', { stars: 5 }, other);
  const c = await call('GET', '/api/catalog'); assert.equal(c.stats['bubble-hop'].rating, 4); assert.equal(c.stats['sbs-cycle'].rating, 5);
  assert.equal((await call('PUT', '/api/apps/nothing/review', { stars: 4 }, other)).status, 404);
  await call('POST', '/api/apps/bubble-hop/report', { reason: 'copied', text: 'mine' }); assert.equal((await call('GET', '/api/desk', null, owner)).reports.length, 1);
  await call('POST', '/api/desk/bubble-hop/remove', { note: 'Copied' }, owner); const d = await call('GET', '/api/catalog'); assert.equal(d.apps.length, 0); assert.deepEqual(d.removed, ['bubble-hop']);
  assert.equal((await call('PATCH', '/api/apps/bubble-hop', { tagline: 'Back again' }, dev)).status, 409);
  await call('POST', '/api/desk/bubble-hop/restore', {}, owner); assert.equal((await call('GET', '/api/catalog')).apps.length, 1);
});
test('approved apps can be copied to the GitHub shelf', async () => {
  assert.equal((await call('POST', '/api/desk/export', {}, dev)).status, 403);
  const r = await call('POST', '/api/desk/export', {}, owner); assert.equal(r.copied, 1);
  const cat = JSON.parse(readFileSync(join(root, 'catalog/catalog.json'))); assert.equal(cat.apps.length, 2); const a = cat.apps.find((x) => x.id === 'bubble-hop');
  assert.ok(existsSync(join(root, a.builds.web.file))); assert.ok(existsSync(join(root, a.icon)));
});
test('only the store\'s own files are served', async () => {
  assert.equal((await call('GET', '/')).text, 'store');
  for (const p of ['/secret.txt', '/server/data/store.db', '/catalog/../server/data/store.db', '/catalog/%2e%2e/secret.txt', '/css/..%2f..%2fsecret.txt', '/package.json']) assert.equal((await call('GET', p)).status, 404, p);
});
test('dangerous and broken zips are refused with a reason', async () => {
  const bad = async (z) => (await checkWeb(z)).errors.join(' ');
  assert.match(await bad(enc('hello')), /not a zip/); assert.match(await bad(pack({ 'a.txt': 'x' })), /cannot tell which file/); assert.match(await bad(pack({ 'index.html': 'x', '../../evil.js': 'x' })), /leave its own folder/);
  assert.match(await bad(pack({ 'index.html': 'x', 'setup.exe': 'MZ' })), /is a program/); assert.match(await bad(pack({ 'index.html': '<script src=coinhive.min.js>' })), /miner/);
  const z = pack({ 'index.html': 'hello hello hello hello' }); const e = (await listZip(z))[0]; z[e.at + 30 + 10 + 2] ^= 0xff; assert.match(await bad(z), /unpacked|checksum/);
  const bomb = pack({ 'index.html': 'x', 'b.bin': new Uint8Array(1000) }); const dv = new DataView(bomb.buffer); const d = bomb.lastIndexOf(0x50, bomb.length - 23); let p = d; while (dv.getUint32(p, true) !== 0x02014b50) p--; dv.setUint32(p + 24, 0xf0000000, true); assert.match(await bad(bomb), /looks like a trap/);
  const ok = await checkWeb(pack({ 'index.html': 'fetch("https://api.bad.site/x")' })); assert.deepEqual(ok.hosts, ['api.bad.site']);
});
test('programs must be what their name says, and a failed virus scan blocks them', async () => {
  await call('POST', '/api/apps', { ...about, name: 'Tool One' }, other);
  assert.match((await put('tool-one', 'windows', '1', 'a.exe', enc('not a program'), other)).error, /real \.exe/);
  assert.match((await put('tool-one', 'android', '1', 'a.exe', enc('MZ'), other)).error, /Android/);
  assert.equal((await put('tool-one', 'windows', '1', 'a.exe', enc('MZ program'), other)).state, 'done');
  process.env.MAKO_SCANNER = fileURLToPath(new URL('fixtures/scan-bad.mjs', import.meta.url)); const r = await put('tool-one', 'windows', '2', 'a.exe', enc('MZ program 2'), other); process.env.MAKO_SCANNER = fileURLToPath(new URL('fixtures/scan-clean.mjs', import.meta.url));
  assert.equal(r.state, 'failed'); assert.match(r.error, /dangerous/);
});
test('a big upload can stop half way and carry on, and damaged pieces are sent again', async () => {
  const P = LIMITS.piece, noise = randomBytes(P * 2 + 5000), big = pack({ 'index.html': '<p>big</p>', 'data.bin': new Uint8Array(noise) }), start = () => call('POST', '/api/apps/tool-one/uploads', { platform: 'web', version: '1', filename: 'big.zip', size: big.length, print: 'abc' }, other);
  const a = await start(); assert.deepEqual(a.have, []); const at = (n) => big.subarray(n * P, (n + 1) * P), sum = (d) => createHash('sha256').update(d).digest('hex');
  assert.equal((await call('PUT', `/api/uploads/${a.id}/0?sha=${sum(at(1))}`, at(0), other, true)).status, 422); assert.equal((await call('PUT', `/api/uploads/${a.id}/0?sha=${sum(at(0))}`, at(0), other, true)).status, 200);
  assert.equal((await call('PUT', `/api/uploads/${a.id}/1`, at(1), dev, true)).status, 404); assert.equal((await call('PUT', `/api/uploads/${a.id}/9`, at(1), other, true)).status, 400); assert.equal((await call('POST', `/api/uploads/${a.id}/finish`, {}, other)).status, 409);
  assert.equal((await call('GET', '/api/mine', null, other)).uploads[0].have, 1); const b = await start(); assert.equal(b.id, a.id); assert.deepEqual(b.have, [0]);
  const r = await put('tool-one', 'web', '1', 'big.zip', big, other, { print: 'abc' }); assert.equal(r.state, 'done', r.error); const m = await call('GET', '/api/mine', null, other); assert.equal(m.uploads.length, 0);
  const w = m.apps.find((x) => x.id === 'tool-one').builds.web; assert.equal(w.sha256, sum(big)); assert.deepEqual(w.pieces, [0, 1, 2].map((n) => sum(at(n))));
});
test('the owner sets the limits, and accounts cannot fill the disk', async () => {
  assert.equal((await call('PUT', '/api/desk/settings', { webZip: 3e9 }, dev)).status, 403); assert.equal((await call('PUT', '/api/desk/settings', { webZip: 9e9 }, owner)).status, 400);
  const ask = (size, platform = 'web') => call('POST', '/api/apps/tool-one/uploads', { platform, version: '2', filename: 'x.zip', size }, other); assert.match((await ask(2.1e9)).error, /2 GB/);
  await call('PUT', '/api/desk/settings', { webZip: 3e9, perPerson: 40e6 }, owner); assert.equal((await call('GET', '/api/health')).limits.webZip, 3e9); assert.match((await ask(30e6)).error, /account can hold 40 MB/);
  await call('PUT', '/api/desk/settings', { perPerson: 1e12, native: 100e9 }, owner); assert.match((await ask(99e9, 'windows')).error, /free space/); await call('PUT', '/api/desk/settings', { webZip: 2e9 }, owner);
});
test('saves follow an account, and never overwrite a newer one by accident', async () => {
  const save = (b, t = dev) => call('PUT', '/api/saves/bubble-hop', { device: 'Phone', ...b }, t); const a = await save({ data: { n: '1' } }); assert.equal(a.status, 200); assert.equal((await save({ data: { n: '2' } })).status, 409);
  const b = await save({ data: { n: '2' }, base: a.updated }); assert.ok(b.updated > a.updated); assert.equal((await call('GET', '/api/saves/bubble-hop', null, dev)).data.n, '2'); assert.equal((await call('GET', '/api/saves/bubble-hop', null, other)).status, 404); assert.equal((await save({ data: { n: 5 } })).status, 400); assert.equal((await save({ data: { n: '9' }, force: true })).status, 200);
});
test('makers see their numbers and can reply to reviews, others cannot', async () => {
  await call('POST', '/api/apps/bubble-hop/installed', {}); assert.equal((await call('GET', '/api/apps/bubble-hop/stats', null, other)).status, 403); const s1 = await call('GET', '/api/apps/bubble-hop/stats', null, dev); assert.equal(s1.days.length, 30); assert.equal(s1.days.at(-1).installs, 1); assert.deepEqual(s1.stars, [0, 0, 0, 1, 0]);
  const key = (await call('GET', '/api/apps/bubble-hop/reviews', null, dev)).reviews[0].key; assert.equal((await call('PUT', `/api/apps/bubble-hop/reply/${key}`, { text: 'x' }, other)).status, 403); await call('PUT', `/api/apps/bubble-hop/reply/${key}`, { text: 'Thank you' }, dev); assert.equal((await call('GET', '/api/apps/bubble-hop/reviews')).reviews[0].reply, 'Thank you'); assert.equal((await call('GET', '/api/apps/sbs-cycle/stats', null, owner)).status, 200);
});
test('the owner sees who has an account, helps with a lost password once, and can block someone', async () => {
  const mika = (await call('POST', '/api/signup', { name: 'Mika', password: 'first-password' })).token; assert.equal((await call('POST', '/api/desk/people/1/code', {}, mika)).status, 403);
  const all = (await call('GET', '/api/desk', null, owner)).people, u = all.find((x) => x.name === 'Mika'), me = all.find((x) => x.role === 'owner'); assert.ok(u && !('pass' in u)); assert.equal((await call('POST', `/api/desk/people/${me.id}/block`, {}, owner)).status, 409);
  const { code } = await call('POST', `/api/desk/people/${u.id}/code`, {}, owner); assert.match(code, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/); const reset = (c, password = 'second-password') => call('POST', '/api/reset', { name: 'mika', code: c, password });
  assert.equal((await reset('aaaa-bbbb-cccc')).status, 403); assert.equal((await reset(code, 'short')).status, 400); const r = await reset(code.toUpperCase().replace(/-/g, ' ')); assert.equal(r.me.name, 'Mika'); assert.equal((await call('GET', '/api/me', null, mika)).me, null); assert.equal((await reset(code)).status, 403);
  assert.equal((await call('GET', '/api/me', null, r.token)).me.name, 'Mika'); await call('POST', `/api/desk/people/${u.id}/block`, {}, owner); assert.equal((await call('GET', '/api/me', null, r.token)).me, null); assert.equal((await call('POST', '/api/signin', { name: 'Mika', password: 'second-password' })).status, 401); await call('POST', `/api/desk/people/${u.id}/allow`, {}, owner); assert.equal((await call('POST', '/api/signin', { name: 'Mika', password: 'second-password' })).status, 200);
});
test('the owner is told how much is waiting, and everything is copied once a day', async () => {
  await call('POST', '/api/apps/sbs-cycle/report', { reason: 'broken', text: '' }); assert.ok((await call('GET', '/api/me', null, owner)).me.todo >= 1); assert.equal((await call('GET', '/api/me', null, dev)).me.todo, 0);
  const l = readdirSync(join(root, 'server/data/backups')); assert.equal(l.length, 1); assert.match(l[0], /^store-\d{4}-\d\d-\d\d\.db$/); assert.match((await call('GET', '/api/desk', null, owner)).backup, /^\d{4}-/);
});
test('games over 90 MB are cut into parts for GitHub and fit together again', async () => {
  const d = mkdtempSync(join(tmpdir(), 'mako-s-')), f = join(d, 'g.zip'), data = randomBytes(100e6); writeFileSync(f, data); const r = putPackage(d, f, 'big-web', '.zip'); assert.equal(r.parts.length, 3); assert.ok(r.parts.every((p) => statSync(join(d, p)).size <= 48e6)); assert.deepEqual(Buffer.concat(r.parts.map((p) => readFileSync(join(d, p)))), data); assert.equal(r.pieces.length, 7);
  tidyShelf(d, { apps: [] }); assert.equal(existsSync(join(d, r.parts[0])), false);
});
test('guessing passwords is slowed down', async () => { let last; for (let i = 0; i < 16; i++) last = await call('POST', '/api/signin', { name: 'Owner', password: 'guess-' + i }); assert.equal(last.status, 429); });
test('deleting an account removes its apps and reviews', async () => { assert.equal((await call('DELETE', '/api/me', null, other)).status, 200); assert.equal((await call('GET', '/api/me', null, other)).me, null); assert.equal((await call('GET', '/api/apps/bubble-hop/reviews')).ratings, 0); });
