// A very small WebDriver client, so the store can be tested in Safari without installing anything.
//   gtk: WebKitGTK on Linux (needs webkit2gtk-driver and Xvfb)     mac: Safari on a Mac     ios: Safari in the iPhone simulator
import { spawn } from 'node:child_process';
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
export async function safari(kind, port = 4470) {
  const env = { ...process.env }, kids = [], start = (cmd, args) => { const k = spawn(cmd, args, { env, stdio: process.env.DEBUG ? 'inherit' : 'ignore' }); k.on('error', (e) => console.error(`${cmd}: ${e.message}`)); kids.push(k); };
  if (kind === 'gtk') { env.DISPLAY = ':95'; env.LIBGL_ALWAYS_SOFTWARE = '1'; env.no_proxy = 'localhost,127.0.0.1'; start('Xvfb', [':95', '-screen', '0', '1400x1000x24']); await wait(800); start('WebKitWebDriver', [`--port=${port}`]); } else start('safaridriver', ['-p', String(port)]);
  await wait(1500); const want = { gtk: { 'webkitgtk:browserOptions': { binary: process.env.MINIBROWSER || '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } }, mac: { browserName: 'safari' }, ios: { browserName: 'safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceType': 'iPhone' } }[kind];
  const rq = async (method, path, body) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(3e5) }), j = await r.json(); if (j.value?.error) throw new Error(`${j.value.error}: ${j.value.message}`); return j.value; };
  let s; for (let i = 0; ; i++) try { s = await rq('POST', '/session', { capabilities: { alwaysMatch: want } }); break; } catch (e) { if (i >= 4) throw e; console.log(`  no session yet: ${e.message.slice(0, 160)}`); await wait(8000); }
  const S = `/session/${s.sessionId}`; await rq('POST', `${S}/timeouts`, { script: 9e4, pageLoad: 9e4 }); const js = (f, ...args) => rq('POST', `${S}/execute/sync`, { script: `return (${f}).apply(null, arguments)`, args });
  return { info: s.capabilities, js, go: (url) => rq('POST', `${S}/url`, { url }), reload: () => rq('POST', `${S}/refresh`, {}), frame: (id) => rq('POST', `${S}/frame`, { id }), shot: async () => Buffer.from(await rq('GET', `${S}/screenshot`), 'base64'),
    until: async (f, ms = 3e4, ...a) => { for (const end = Date.now() + ms; ;) { const v = await js(f, ...a).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`this did not happen: ${String(f).slice(0, 140)}`); await wait(250); } },
    close: async () => { await rq('DELETE', S).catch(() => {}); for (const k of kids) k.kill(); } };
}
