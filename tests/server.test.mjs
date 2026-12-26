import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { startServer } from '../server/server.mjs';
import { makeZip, listZip } from '../shared/zip.js';
import { checkWeb } from '../shared/rules.js';
import { inflate } from '../server/checks.mjs';

process.env.MAKO_SCANNER = '/bin/true';
const enc = (s) => new TextEncoder().encode(s), pack = (o) => makeZip(Object.entries(o).map(([name, d]) => ({ name, data: typeof d === 'string' ? enc(d) : d })), (d) => new Uint8Array(deflateRawSync(d)));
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
  assert.equal((await call('PUT', `/api/apps/${id}/builds/web?version=1.0&filename=g.zip`, game, other, true)).status, 403);
  const up = await call('PUT', `/api/apps/${id}/builds/web?version=1.0&filename=g.zip`, game, dev, true); assert.equal(up.status, 200, up.error); assert.equal(up.report.scan.clean, true);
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
  const g2 = pack({ 'index.html': '<p>2</p>' }); await call('PUT', '/api/apps/bubble-hop/builds/web?version=2.0&filename=g.zip', g2, dev, true); await call('POST', '/api/apps/bubble-hop/submit', { rights: true }, dev);
  let a = (await call('GET', '/api/catalog')).apps[0]; assert.equal(a.tagline, about.tagline); assert.equal(a.builds.web.version, '1.0');
  assert.equal((await call('PATCH', '/api/apps/bubble-hop', { tagline: 'Sneaky change' }, dev)).status, 409);
  assert.equal((await call('POST', '/api/desk/bubble-hop/reject', {}, owner)).status, 400);
  assert.equal((await call('POST', '/api/desk/bubble-hop/reject', { note: 'Please fix the title' }, owner)).note, 'Please fix the title');
  await call('POST', '/api/apps/bubble-hop/submit', { rights: true }, dev); await call('POST', '/api/desk/bubble-hop/approve', {}, owner);
  a = (await call('GET', '/api/catalog')).apps[0]; assert.equal(a.builds.web.version, '2.0'); assert.equal(a.tagline, 'Something else');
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
  const bad = async (z) => (await checkWeb(z, inflate)).errors.join(' ');
  assert.match(await bad(enc('hello')), /not a zip/); assert.match(await bad(pack({ 'a.txt': 'x' })), /cannot tell which file/); assert.match(await bad(pack({ 'index.html': 'x', '../../evil.js': 'x' })), /leave its own folder/);
  assert.match(await bad(pack({ 'index.html': 'x', 'setup.exe': 'MZ' })), /is a program/); assert.match(await bad(pack({ 'index.html': '<script src=coinhive.min.js>' })), /miner/);
  const z = pack({ 'index.html': 'hello hello hello hello' }); const e = listZip(z)[0]; z[e.at + 30 + 10 + 2] ^= 0xff; assert.match(await bad(z), /unpacked|checksum/);
  const bomb = pack({ 'index.html': 'x', 'b.bin': new Uint8Array(1000) }); const dv = new DataView(bomb.buffer); const d = bomb.lastIndexOf(0x50, bomb.length - 23); let p = d; while (dv.getUint32(p, true) !== 0x02014b50) p--; dv.setUint32(p + 24, 0xf0000000, true); assert.match(await bad(bomb), /unpack to more/);
  const ok = await checkWeb(pack({ 'index.html': 'fetch("https://api.bad.site/x")' }), inflate); assert.deepEqual(ok.hosts, ['api.bad.site']);
});
test('programs must be what their name says, and a failed virus scan blocks them', async () => {
  await call('POST', '/api/apps', { ...about, name: 'Tool One' }, other);
  assert.match((await call('PUT', '/api/apps/tool-one/builds/windows?version=1&filename=a.exe', enc('not a program'), other, true)).error, /real \.exe/);
  assert.match((await call('PUT', '/api/apps/tool-one/builds/android?version=1&filename=a.exe', enc('MZ'), other, true)).error, /Android/);
  assert.equal((await call('PUT', '/api/apps/tool-one/builds/windows?version=1&filename=a.exe', enc('MZ program'), other, true)).status, 200);
  process.env.MAKO_SCANNER = '/bin/false'; const r = await call('PUT', '/api/apps/tool-one/builds/windows?version=2&filename=a.exe', enc('MZ program 2'), other, true); process.env.MAKO_SCANNER = '/bin/true';
  assert.equal(r.status, 422); assert.match(r.error, /dangerous/);
});
test('guessing passwords is slowed down', async () => { let last; for (let i = 0; i < 16; i++) last = await call('POST', '/api/signin', { name: 'Owner', password: 'guess-' + i }); assert.equal(last.status, 429); });
test('deleting an account removes its apps and reviews', async () => { assert.equal((await call('DELETE', '/api/me', null, other)).status, 200); assert.equal((await call('GET', '/api/me', null, other)).me, null); assert.equal((await call('GET', '/api/apps/bubble-hop/reviews')).ratings, 0); });
