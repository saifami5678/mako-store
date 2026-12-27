// A parcel is a game's zip with its store page inside: mako/listing.json, mako/icon.png and mako/shot-1.jpg and so on.
// The store makes one before an upload through GitHub, so people drop a single file there instead of filling in a form.
import { asSource, entryBytes, listZip, rezip } from './zip.js';
import { webFiles } from './rules.js';

const AT = 'mako/', enc = new TextEncoder();
/** zip: the game. listing: { name, tagline, about, category, version, notes, internet }. icon and shots: bytes. Gives back the parts of the new zip. */
export async function packParcel(zip, listing, icon, shots) {
  const src = asSource(zip), { files } = await webFiles(src);
  return rezip(src, files.filter((e) => !e.path.startsWith(AT)).map((e) => ({ entry: e, name: e.path })), [{ name: `${AT}listing.json`, data: enc.encode(JSON.stringify(listing, null, 2)) }, { name: `${AT}icon.png`, data: icon }, ...shots.map((data, i) => ({ name: `${AT}shot-${i + 1}.jpg`, data }))]);
}
/** The store page inside a zip, and the zip without it. null when the zip is an ordinary one. */
export async function openParcel(zip) {
  const src = asSource(zip), all = await listZip(src), one = (n, max) => { const e = all.find((x) => x.name === AT + n); return e && e.size <= max && !e.locked && !e.link ? entryBytes(src, e) : null; }, text = await one('listing.json', 2e5); if (!text) return null;
  let listing; try { listing = JSON.parse(new TextDecoder().decode(text)); } catch { return null; } if (!listing || typeof listing !== 'object') return null;
  const shots = []; for (let i = 1; i <= 12; i++) { const d = await one(`shot-${i}.jpg`, 12e6); if (!d) break; shots.push(d); }
  return { listing, icon: await one('icon.png', 12e6), shots, parts: await rezip(src, all.filter((e) => !e.dir && !e.name.startsWith(AT)).map((e) => ({ entry: e, name: e.name }))) };
}
