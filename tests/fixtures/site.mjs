// Opens the store in Chrome at its real address on the internet, but with the files from this folder.
// server: { address, real } makes the store use a server at `address`, which in truth runs at `real` on this computer.
import { createRequire } from 'node:module'; import { existsSync, readFileSync, statSync } from 'node:fs'; import { join } from 'node:path'; import { typeOf } from '../../shared/rules.js';
const need = createRequire(join(process.env.PLAYWRIGHT || 'node_modules', 'x')), { chromium } = (() => { try { return need('playwright'); } catch { return need('playwright-core'); } })(), ROOT = join(import.meta.dirname, '../..');
export const SITE = 'https://saifami5678.github.io/mako-store/', wait = (n) => new Promise((ok) => setTimeout(ok, n));
export async function chrome(server) {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  return { close: () => b.close(), open: async (o = {}) => {
    const c = await b.newContext({ viewport: { width: 1200, height: 820 }, serviceWorkers: 'block', acceptDownloads: true, ...o });
    await c.route('**/*', async (r) => {
      const u = r.request().url(); if (/^(blob|data):/.test(u)) return r.continue(); if (server && u.startsWith(server.address)) return r.fetch({ url: server.real + u.slice(server.address.length), timeout: 6e4 }).then((response) => r.fulfill({ response })).catch(() => r.abort().catch(() => {})); if (!u.startsWith(SITE)) return r.abort();
      const p = decodeURIComponent(new URL(u).pathname.slice('/mako-store/'.length)) || 'index.html', f = join(ROOT, p); if (server && p === 'store.config.json') return r.fulfill({ json: { ...JSON.parse(readFileSync(f)), server: server.address } });
      return existsSync(f) && statSync(f).isFile() ? r.fulfill({ body: readFileSync(f), contentType: typeOf(p) }) : r.fulfill({ status: 404, body: '' });
    });
    const p = await c.newPage(); p.errors = []; p.on('pageerror', (e) => /'serviceWorker' property/.test(e.message) && /sandboxed/.test(e.message) ? 0 : p.errors.push(e.message)); return p;   // Playwright's own way of blocking service workers complains inside the sealed frame
  } };
}
export const go = async (p, h) => { await p.goto(SITE + h); await p.waitForFunction(() => document.querySelector('main h1, main h2')); await wait(250); };
