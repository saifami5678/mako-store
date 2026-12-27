// The rules every upload is checked against. The server, the GitHub check and the upload form all use this file.
import { asSource, listZip, entryBytes, entryChunks, crc32 } from './zip.js';

export const CATEGORIES = { games: 'Games', learning: 'Learning', music: 'Music and art', tools: 'Tools' };
export const PLATFORMS = {
  web: { name: 'Runs in the store', files: '.zip,.html,.htm,.py', hint: 'A .zip, or one .html or .py file' },
  windows: { name: 'Windows', files: '.exe,.msi,.zip', hint: '.exe, .msi or .zip' },
  android: { name: 'Android', files: '.apk', hint: '.apk' },
  mac: { name: 'Mac', files: '.dmg,.zip', hint: '.dmg or .zip' },
  linux: { name: 'Linux', files: '.AppImage,.deb,.zip', hint: '.AppImage, .deb or .zip' },
};
/** The most the store takes. The owner can lower or raise webZip, native and perPerson at the review desk. Sizes are in bytes. */
export const LIMITS = { webZip: 2e9, native: 10e9, perPerson: 30e9, keepFree: 5e9, unpacked: 6e9, files: 30000, image: 12e6, shots: 12, saves: 200e6, piece: 16e6 };
/** Uploads through GitHub: what its form takes as an attachment, and what one game on the shelf may be. */
export const HUB = { form: 25e6, game: 500e6 };
/** What the owner may choose. A normal zip cannot pass 4 GB. */
export const HIGHEST = { webZip: 3.9e9, native: 100e9, perPerson: 1000e9 };

export const gb = (n) => (n >= 1e9 ? `${+(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
const MIME = {
  html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  json: 'application/json', webmanifest: 'application/manifest+json', map: 'application/json', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', csv: 'text/csv', xml: 'application/xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', bmp: 'image/bmp',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  mp4: 'video/mp4', webm: 'video/webm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm', pdf: 'application/pdf',
};
export const typeOf = (path) => MIME[path.split('.').pop().toLowerCase()] || 'application/octet-stream';
const BAD_INSIDE_WEB = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|jar|apk|dll|sh|dmg|app|lnk|reg)$/i;
const JUNK = /(^|\/)(__MACOSX|\.git|node_modules)\/|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/;
const MINERS = /coinhive|cryptonight|coinimp|webminepool|cryptoloot|minero\.cc|deepminer/i;

/** Finds where the app starts (index.html, or main.py for Python) and returns the files that belong to it. */
export async function webFiles(src) {
  const all = (await listZip(src)).filter((e) => !e.dir && !JUNK.test(e.name));
  const deep = (e) => e.name.split('/').length, find = (re) => all.filter((e) => re.test(e.name)).sort((a, b) => deep(a) - deep(b) || a.name.length - b.name.length);
  const only = (re) => { const l = find(re), top = l.filter((e) => deep(e) === deep(l[0])); return top.length === 1 ? top[0] : null; };
  let start = find(/(^|\/)index\.html?$/i)[0], kind = 'web';
  if (!start) { start = find(/(^|\/)main\.pyw?$/i)[0] || find(/(^|\/)__main__\.py$/i)[0] || find(/(^|\/)(game|app|run|start)\.pyw?$/i)[0] || only(/\.pyw?$/i); kind = 'python'; }
  if (!start) { start = only(/\.html?$/i); kind = 'web'; }
  if (!start) return { all, files: [], root: null, kind: null };
  const root = start.name.slice(0, start.name.lastIndexOf('/') + 1);
  return { all, root, kind, entry: start.name.slice(root.length), files: all.filter((e) => e.name.startsWith(root)).map((e) => ({ ...e, path: e.name.slice(root.length) })) };
}

/** Checks a web or Python game. quick skips the checksums of big files; the server always does the full check. */
export async function checkWeb(input, { quick = false, limits = LIMITS, step } = {}) {
  const src = asSource(input), errors = [], warnings = [], hosts = new Set(), done = (extra = {}) => ({ ok: !errors.length, errors, warnings, hosts: [...hosts].sort(), ...extra });
  if (src.size > limits.webZip) { errors.push(`The zip is larger than ${gb(limits.webZip)}.`); return done(); }
  let w; try { w = await webFiles(src); } catch (e) { errors.push(e.message); return done(); }
  const { all, files, root } = w;
  for (const e of all) {
    if (e.name.startsWith('/') || /^[a-z]:/i.test(e.name) || e.name.split('/').includes('..')) errors.push(`"${e.name}" tries to leave its own folder.`);
    else if (e.link) errors.push(`"${e.name}" is a link to another file. Put the real file in the zip.`);
    else if (e.locked) errors.push(`"${e.name}" is locked with a password.`);
    else if (e.method !== 0 && e.method !== 8) errors.push(`"${e.name}" uses an unusual kind of compression. Make the zip with the normal Windows or Mac tool.`);
    else if (BAD_INSIDE_WEB.test(e.name)) errors.push(`"${e.name}" is a program. Web games can only hold web files.`);
    if (errors.length > 20) break;
  }
  if (root === null) errors.push('The store cannot tell which file starts the game. Name it index.html, or main.py for Python.');
  if (all.length > LIMITS.files) errors.push(`There are more than ${LIMITS.files.toLocaleString('en')} files in the zip.`);
  const unpacked = all.reduce((n, e) => n + e.size, 0); if (unpacked > LIMITS.unpacked) errors.push(`The files unpack to more than ${gb(LIMITS.unpacked)}.`);
  else if (unpacked > 300e6 && unpacked > src.size * 300) errors.push('The files unpack to far more than the zip suggests, which looks like a trap.');
  if (errors.length) return done({ files: all.length, unpacked });

  const seen = {}; let read = 0;
  for (const e of files) {
    const words = /\.(html?|m?js|css|json|pyw?)$/i.test(e.path) && e.size <= 40e6; let data; if (quick && !words) continue;
    try { if (words) data = await entryBytes(src, e); let crc = 0; if (words) crc = crc32(data); else for await (const c of entryChunks(src, e)) crc = crc32(c, crc); if (crc !== e.crc) { errors.push(`"${e.path}" does not match its own checksum.`); break; } } catch (err) { errors.push(err.message); break; }
    read += e.size; step?.(read / (unpacked || 1)); if (!words) continue;
    const text = new TextDecoder().decode(data);
    if (MINERS.test(text)) errors.push(`"${e.path}" contains the name of a known crypto miner.`);
    for (const m of text.matchAll(/\b(?:https?|wss?):\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) if (!/(^|\.)(w3\.org|example\.com|mozilla\.org)$/i.test(m[1])) hosts.add(m[1].toLowerCase());
    if (/\.pyw?$/i.test(e.path)) { const m = /^[ \t]*(?:from|import)[ \t]+(tkinter|customtkinter|PyQt\d|PySide\d|kivy|arcade|pyglet)\b/m.exec(text); if (m) errors.push(`"${e.path}" uses ${m[1]}, which cannot run in a browser. Python games here can use pygame, turtle or plain text.`); continue; }
    if (/\bindexedDB\b/.test(text)) seen.idb = e.path;
    if (/getUserMedia|geolocation\.(get|watch)/.test(text)) seen.senses = e.path;
    if (/(?:window\.|document\.|\b)location(?:\.href)?\s*=\s*['"`][^#'"`]/.test(text)) seen.nav = e.path;
    if (/type=["']password["']/i.test(text)) seen.password = e.path;
  }
  if (seen.password) warnings.push(`Asks for a password (${seen.password}). Make sure it is not pretending to be another website.`);
  if (seen.senses) warnings.push(`Tries to use the camera, microphone or location (${seen.senses}). The store does not give uploaded games access to them.`);
  if (seen.idb) warnings.push(`Uses IndexedDB (${seen.idb}), which is switched off for uploaded games. Saving with localStorage works.`);
  if (seen.nav) warnings.push(`Moves to another page (${seen.nav}). Uploaded games should stay on index.html.`);
  if (hosts.size) warnings.push(`Mentions ${hosts.size} web address${hosts.size > 1 ? 'es' : ''}: ${[...hosts].slice(0, 8).join(', ')}${hosts.size > 8 ? '…' : ''}`);
  return done({ files: files.length, unpacked, entry: w.entry, kind: w.kind });
}

/** Checks that a program file really is what its name says. head: first 4 KB, tail: last 512 bytes. */
export function checkNative(platform, filename, size, head, tail, names = []) {
  const errors = [], warnings = [];
  const ext = (filename.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  if (!PLATFORMS[platform]?.files.toLowerCase().split(',').includes('.' + ext)) errors.push(`${PLATFORMS[platform]?.name || platform} uploads must be ${PLATFORMS[platform]?.hint || 'a known type'}.`);
  const at = (s, o = 0, b = head) => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
  const real = { exe: at('MZ'), msi: head[0] === 0xd0 && head[1] === 0xcf, zip: at('PK'), apk: at('PK') && names.includes('AndroidManifest.xml'), dmg: at('koly', 0, tail), appimage: at('ELF', 1), deb: at('!<arch>') }[ext];
  if (real === false) errors.push(`This does not look like a real .${ext} file.`);
  warnings.push('This runs outside the store, so the store cannot limit what it does. Scan it and try it before you approve it.');
  return { ok: !errors.length, errors, warnings, hosts: [], files: 1, unpacked: size };
}

/** Finds out what kind of picture this really is. */
export function imageType(u8) {
  if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return 'png';
  if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return 'jpg';
  if (u8[0] === 0x52 && u8[1] === 0x49 && u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) return 'webp';
  return null;
}

/** Tidies and checks the words on an app's page. */
export function checkListing(x) {
  const s = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n);
  const out = { name: s(x.name, 40).replace(/\s+/g, ' '), tagline: s(x.tagline, 90).replace(/\s+/g, ' '), about: s(x.about, 4000), category: x.category, internet: !!x.internet };
  const errors = [];
  if (out.name.length < 2) errors.push('Give it a name of at least 2 letters.');
  if (out.tagline.length < 5) errors.push('Write one line that says what it is.');
  if (out.about.length < 20) errors.push('Write a description of at least 20 letters.');
  if (!CATEGORIES[out.category]) errors.push('Choose a category.');
  return { listing: out, errors };
}
export const cleanVersion = (v) => (/^[0-9a-z][0-9a-z.+_-]{0,19}$/i.test(String(v || '').trim()) ? String(v).trim() : null);
export const slug = (name) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
