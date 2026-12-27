// The store as a visitor meets it on the internet, with no server: the real address, served from this folder.
// It also prepares a game for the GitHub form, and lets the GitHub robot read exactly that file.
// Run: PLAYWRIGHT=<folder with playwright> node tests/visitor.mjs [folder for pictures]
import { mkdirSync, readFileSync } from 'node:fs'; import { join } from 'node:path'; import assert from 'node:assert/strict';
import { inspect } from '../tools/intake.mjs'; import { listZip } from '../shared/zip.js'; import { zip } from './fixtures/make.mjs'; import { chrome, go, SITE } from './fixtures/site.mjs';
const pics = process.argv[2], b = await chrome(), { open } = b; if (pics) mkdirSync(pics, { recursive: true }); let ok = 0, bad = 0;
const snap = (p, n) => pics && p.screenshot({ path: join(pics, `${n}.png`), fullPage: true });
const test = async (name, f) => { try { await f(); ok++; console.log('ok  ', name); } catch (e) { bad++; console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 6).join('\n     ')); } };
const p = await open(), words = async (q = p) => (await q.locator('body').innerText()).replace(/\s+/g, ' ');

await test('nothing says that something is off or missing', async () => { for (const [n, h] of [['home', ''], ['publish', '#/publish'], ['settings', '#/account'], ['rules', '#/rules'], ['app', '#/app/mako-music'], ['get', '#/get'], ['library', '#/library']]) { await go(p, h); const t = await words(); assert.doesNotMatch(t, /server is off|resting|does not answer|undefined|\[object/i, n); await snap(p, `v-${n}`); } assert.deepEqual(p.errors, []); });
await test('every link on every page leads somewhere', async () => {
  const seen = new Set(), todo = ['#/']; while (todo.length) { const h = todo.pop(); if (seen.has(h)) continue; seen.add(h); await go(p, h); assert.doesNotMatch(await words(), /This page is not here|did not open/, h); for (const a of await p.locator('a[href^="#/"]').evaluateAll((l) => l.map((x) => x.getAttribute('href')))) if (!seen.has(a)) todo.push(a); }
  assert.ok(seen.size > 8, [...seen].join(' ')); });
await test('a game becomes one file, and the GitHub robot can read all of it', async () => {
  await go(p, '#/publish'); await p.getByRole('link', { name: 'Add a game' }).click(); await p.waitForSelector('form.editor'); assert.equal(await p.getByText('Add programs').count(), 0);
  const game = zip({ 'hop/index.html': '<!doctype html><title>Bubble Hop</title><meta name="description" content="Jump from bubble to bubble"><canvas></canvas><script>onkeydown=()=>1</script>', 'hop/a.txt': 'x'.repeat(5000) });
  await p.setInputFiles('.pfile input[type=file]', { name: 'hop.zip', mimeType: 'application/zip', buffer: Buffer.from(game) }); await p.waitForFunction(() => [...document.querySelectorAll('form.editor input')].some((x) => x.value === 'Bubble Hop'));
  await p.getByLabel('Description').fill('Hop from bubble to bubble before they pop.'); await p.getByLabel(/I made this/).check(); await snap(p, 'v-form');
  await p.setInputFiles('input[multiple]', { name: 's.png', mimeType: 'image/png', buffer: await p.screenshot() }); await p.waitForSelector('.apic img');
  await p.getByRole('button', { name: 'Prepare the file' }).click(); await p.waitForSelector('dialog .steps'); await snap(p, 'v-ready');
  const link = await p.getByRole('link', { name: 'Open the form' }).getAttribute('href'); assert.match(link, /template=submit-app\.yml&title=%5BApp%5D%20Bubble%20Hop$/);
  const [d] = await Promise.all([p.waitForEvent('download'), p.locator('dialog a[download]').click()]); assert.equal(d.suggestedFilename(), 'bubble-hop-for-mako.zip'); const file = new Uint8Array(readFileSync(await d.path()));
  assert.deepEqual((await listZip(file)).map((e) => e.name), ['index.html', 'a.txt', 'mako/listing.json', 'mako/icon.png', 'mako/shot-1.jpg']);
  const url = 'https://github.com/user-attachments/files/1/bubble-hop-for-mako.zip', r = await inspect({ body: `### Game file\n\n[f](${url})\n\n### Please confirm\n\n- [X] I made this, or I am allowed to share everything in it\n- [ ] It needs the internet`, user: { login: 'mei' } }, async () => file);
  assert.deepEqual(r.errors, []); assert.equal(r.listing.name, 'Bubble Hop'); assert.equal(r.listing.tagline, 'Jump from bubble to bubble'); assert.equal(r.version, '1.0'); assert.equal(r.icon.type, 'png'); assert.equal(r.shots.length, 1); assert.deepEqual((await listZip(r.zip)).map((e) => e.name), ['index.html', 'a.txt']);
});
await test('the owner opens a prepared file, and it has its own name and icon', async () => {
  const { packParcel } = await import('../shared/parcel.js'), { patternIcon } = await import('../tools/intake.mjs'), { joined } = await import('../shared/zip.js'), file = joined(await packParcel(zip({ 'index.html': '<h1 id="hi">Ready</h1>' }), { name: 'Paper Boat' }, patternIcon('Paper Boat'), [])); await go(p, '');
  const [c] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'Open a file' }).first().click()]); await c.setFiles({ name: 'paper-boat-for-mako.zip', mimeType: 'application/zip', buffer: Buffer.from(file) }); await p.waitForURL(/player\.html\?id=my-paper-boat/); await go(p, '#/library'); assert.ok(await p.locator('.library li', { hasText: 'Paper Boat' }).locator('img').evaluate((i) => i.naturalWidth === 256));
});
await test('pages also change while the window is hidden behind another one', async () => { const q = await open(); await q.addInitScript(() => { document.startViewTransition = (f) => { let done; const d = new Promise((ok) => { done = ok; }); return { ready: d, finished: d, updateCallbackDone: d, skipTransition: () => { f(); done(); } }; }; }); await go(q, ''); await q.evaluate(() => { location.hash = '#/rules'; }); await q.getByRole('heading', { name: 'Rules and privacy' }).waitFor({ timeout: 4000 }); });
await test('the same on a phone, and nothing sticks out', async () => { const q = await open({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true }); for (const [n, h] of [['home', ''], ['publish', '#/publish'], ['new', '#/publish/new'], ['settings', '#/account'], ['rules', '#/rules'], ['app', '#/app/mako-music']]) { await go(q, h); assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} is too wide`); await snap(q, `p-${n}`); } assert.deepEqual(q.errors, []); });
await b.close(); console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
