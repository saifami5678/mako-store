// Starts the server and gives it a temporary https address, so phones and friends can reach it. Uses Cloudflare's free quick tunnel.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { startServer } from './server.mjs';

const port = Number(process.env.PORT || 8080), { repo } = JSON.parse(readFileSync(new URL('../store.config.json', import.meta.url)));
try { await startServer({ port, dataDir: process.env.MAKO_DATA || undefined }); } catch (e) { console.error(e.code === 'EADDRINUSE' ? '\n  The server is already running in another window. Close that one first.\n' : e); process.exit(1); }
const t = spawn(process.env.CLOUDFLARED || 'cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
t.on('error', () => console.log('\n  To go online you need Cloudflare\'s small free helper program. No account is needed.\n  Open a new Command Prompt, type the next line and press Enter, then start this again:\n\n      winget install --id Cloudflare.cloudflared\n\n  Until then the server works on this computer only.\n'));
let shown = false; const read = (d) => {
  const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(String(d))?.[0]; if (!url || shown || url.includes('//api.')) return; shown = true;
  const [owner, name] = repo.split('/');
  console.log(`\n  Your server is online:\n\n      ${url}\n\n  Send this link to people who want to use accounts and uploads:\n\n      https://${owner}.github.io/${name}/#/connect?server=${url}\n\n  The address changes every time you start this window.\n`);
};
t.stdout.on('data', read); t.stderr.on('data', read); t.on('exit', (c) => { if (shown) console.log(`\n  The online address has stopped (${c}). Start this again to get a new one.\n`); });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { t.kill(); process.exit(0); }); process.on('exit', () => t.kill());
