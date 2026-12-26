// Publishing an app, and the owner's review desk.
import { state, call, send, file, authHeaders, privatePic, formLink, reload } from './api.js';
import { h, toast, size, day, capsule, ask, sheet, busy } from './ui.js';
import { CATEGORIES, PLATFORMS, LIMITS, checkWeb, checkListing, cleanVersion } from '../shared/rules.js';
import { inflate, install } from './install.js';
import { asZip, zipOf } from './open.js';
import * as db from './db.js';

const refresh = () => dispatchEvent(new Event('mako:refresh'));
const cap = (a, extra) => { const c = capsule(a, null, extra); privatePic(a.icon).then((u) => u && c.append(h('img', { src: u, alt: '' }))); return c; };

/** Makes a picture a sensible size before it is sent. This also removes hidden data such as the place a photo was taken. */
async function shrink(f, icon) {
  const img = await createImageBitmap(f).catch(() => { throw new Error('That picture could not be opened. Use PNG, JPG or WebP.'); }), c = document.createElement('canvas'), g = c.getContext('2d');
  if (icon) { const s = Math.min(img.width, img.height); if (s < 96) throw new Error('The icon is too small. Use at least 96 by 96.'); c.width = c.height = Math.min(512, s); g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, c.width, c.height); }
  else { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); g.drawImage(img, 0, 0, c.width, c.height); }
  return new Promise((ok) => c.toBlob(ok, icon ? 'image/png' : 'image/jpeg', 0.86));
}
const reportView = (r) => h('div', { class: 'report' }, r.errors?.length ? h('ul', { class: 'bad' }, r.errors.map((x) => h('li', {}, x))) : null, r.warnings?.length ? h('ul', { class: 'warn' }, r.warnings.map((x) => h('li', {}, x))) : null, r.ok && !r.warnings?.length ? h('p', { class: 'good' }, 'No problems found.') : null, r.scan?.clean ? h('p', { class: 'good' }, `${r.scan.by[0].toUpperCase() + r.scan.by.slice(1)} found nothing dangerous.`) : null);

export async function publishPage() {
  const intro = [h('h1', {}, 'Publish an app'), h('p', { class: 'lede' }, 'Share a game or app you made. It is free, and the store owner checks everything before it goes up.')];
  const rules = h('section', {}, h('h2', {}, 'What you need'), h('ul', { class: 'plain' }, h('li', {}, 'You made it, or you are allowed to share it. That includes the pictures and music in it.'), h('li', {}, 'For a game: a .zip, .html or .py file. In a zip, name the start file index.html or main.py.'), h('li', {}, 'For a program: an .exe, .apk, .dmg or .AppImage file.'), h('li', {}, 'A square icon and a screenshot or two.')), h('p', {}, h('a', { href: `https://github.com/${state.config.repo}/blob/main/docs/PUBLISHING.md`, target: '_blank', rel: 'noopener' }, 'Read the full guide')));
  if (!state.server) return [...intro, h('section', { class: 'narrow' }, h('h2', {}, 'Send it through GitHub'), h('p', {}, 'The personal server is off right now, so uploads go through a form on GitHub. You need a free GitHub account, and files can be up to 25 MB.'), h('a', { class: 'btn', href: formLink(), target: '_blank', rel: 'noopener' }, 'Open the upload form')), rules];
  if (!state.me) return [...intro, h('p', {}, h('a', { class: 'btn', href: '#/account' }, 'Sign in to publish')), rules];
  const { apps } = await call('GET', 'api/mine');
  return [...intro, h('p', {}, h('a', { class: 'btn', href: '#/publish/new' }, 'Add an app')), apps.length ? h('section', {}, h('h2', {}, 'My apps'), h('ul', { class: 'mine' }, apps.map(mineRow))) : null, rules];
}
const stateText = (a) => (a.state === 'removed' ? 'Taken down' : a.waiting ? 'Waiting for the store owner' : a.note ? 'Needs changes' : a.live ? 'In the store' : 'Not sent yet');
function mineRow(a) {
  return h('li', {}, cap(a), h('div', {}, h('h3', {}, a.name), h('p', { class: `status ${a.note ? 'bad' : ''}` }, stateText(a)), a.note ? h('blockquote', {}, a.note) : null,
    h('div', { class: 'row' }, a.state === 'removed' ? null : a.waiting ? h('button', { class: 'btn quiet', type: 'button', onclick: async () => { await call('POST', `api/apps/${a.id}/takeback`); refresh(); } }, 'Take back') : h('a', { class: 'btn', href: `#/publish/${a.id}` }, a.live ? 'Update' : 'Edit and send'), a.builds.web ? tryButton(a, 'publish') : null,
      h('button', { class: 'link', type: 'button', onclick: async () => { if (await ask(`Delete ${a.name}?`, 'It disappears from the store, with its files and ratings. This cannot be undone.', 'Delete')) { await call('DELETE', `api/apps/${a.id}`); await reload(); refresh(); } } }, 'Delete'))));
}
function tryButton(a, from) { const b = h('button', { class: 'btn quiet', type: 'button', onclick: () => busy(b, 'Getting it ready…', async () => { await install({ ...a, libId: `try-${a.id}`, base: state.server, headers: authHeaders(), trusted: false }); location.href = `player.html?id=try-${encodeURIComponent(a.id)}&from=${from}`; }) }, 'Try it'); return b; }

export async function editPage(id, from) {
  if (!state.server || !state.me) { location.hash = '#/publish'; return []; }
  const a = id === 'new' ? null : (await call('GET', 'api/mine')).apps.find((x) => x.id === id); if (id !== 'new' && (!a || a.waiting)) { location.hash = '#/publish'; return []; }
  const f = { name: h('input', { maxlength: 40, required: true, value: a?.name || '' }), tagline: h('input', { maxlength: 90, required: true, value: a?.tagline || '' }), about: h('textarea', { rows: 7, maxlength: 4000, required: true }), category: h('select', {}, Object.entries(CATEGORIES).map(([k, v]) => h('option', { value: k, selected: k === a?.category }, v))), internet: h('input', { type: 'checkbox', checked: !!a?.internet }), rights: h('input', { type: 'checkbox' }), version: h('input', { maxlength: 20, value: '', placeholder: a?.files[0] ? `Now ${a.files[0].version}` : '1.0' }) }; f.about.value = a?.about || '';
  const local = !a && from ? await db.get('lib', from) : null; if (local) f.name.value = local.name; f.internet.checked ||= !!local?.internet;
  let iconBlob = null, shotBlobs = null; const picked = local ? { web: await zipOf(local) } : {}, preview = a ? cap(a, 'big') : capsule({ category: 'games' }, null, 'big empty'), shotRow = h('div', { class: 'thumbs' });
  if (a?.shots) for (const s of a.shots) privatePic(s).then((u) => u && !shotBlobs && shotRow.append(h('img', { src: u, alt: '' })));
  const pickIcon = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', onchange: async (e) => { const x = e.target.files[0]; if (!x) return; try { iconBlob = await shrink(x, true); preview.classList.remove('empty'); preview.replaceChildren(h('img', { src: URL.createObjectURL(iconBlob), alt: '' })); } catch (err) { toast(err.message); e.target.value = ''; } } });
  const pickShots = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, onchange: async (e) => { const list = [...e.target.files].slice(0, LIMITS.shots); if (!list.length) return; try { shotBlobs = await Promise.all(list.map((x) => shrink(x))); shotRow.replaceChildren(...shotBlobs.map((b) => h('img', { src: URL.createObjectURL(b), alt: '' }))); } catch (err) { toast(err.message); } } });
  const platform = (k) => {
    const now = a?.files.find((x) => x.platform === k), out = h('div', {}, now ? h('p', { class: 'note' }, `Now: ${now.filename}, version ${now.version}, ${size(now.size)}`) : k === 'web' && local ? h('p', { class: 'good' }, `${local.name} from your library is added.`) : null);
    return h('div', { class: 'pfile' }, h('label', {}, PLATFORMS[k].name, h('span', { class: 'note' }, PLATFORMS[k].hint), h('input', { type: 'file', accept: PLATFORMS[k].files, onchange: async (e) => {
      const x = e.target.files[0]; delete picked[k]; if (!x) return; if (k !== 'web') { picked[k] = x; return; }
      out.replaceChildren(h('p', { class: 'note' }, 'Checking the file…')); try { const z = await asZip([x]), r = await checkWeb(new Uint8Array(await z.arrayBuffer()), inflate); out.replaceChildren(reportView(r)); if (r.ok) picked.web = z; else e.target.value = ''; } catch (err) { out.replaceChildren(h('p', { class: 'bad' }, err.message)); }
    } })), out);
  };
  const go = h('button', { class: 'btn big', type: 'submit' }, 'Send for checking'), bar = h('p', { class: 'note', role: 'status' });
  const form = h('form', { class: 'editor', onsubmit: (e) => { e.preventDefault(); busy(go, 'Sending…', async () => {
    const words = { name: f.name.value, tagline: f.tagline.value, about: f.about.value, category: f.category.value, internet: f.internet.checked }, { errors } = checkListing(words); if (errors.length) throw new Error(errors[0]);
    if (!a?.icon && !iconBlob) throw new Error('Add an icon.'); if (!a?.files.length && !Object.keys(picked).length) throw new Error('Add at least one file.');
    const version = cleanVersion(f.version.value || '1.0'); if (Object.keys(picked).length && !version) throw new Error('Write the version like 1.0.'); if (Object.keys(picked).length && a?.files.length && !f.version.value.trim()) throw new Error('Give the new file a new version number.');
    if (!f.rights.checked) throw new Error('Confirm that you made it or are allowed to share it.');
    const appId = a?.id || made || (made = (await call('POST', 'api/apps', words)).id); await call('PATCH', `api/apps/${appId}`, words);
    if (iconBlob) { bar.textContent = 'Sending the icon…'; await send('PUT', `api/apps/${appId}/icon`, iconBlob); }
    if (shotBlobs) { bar.textContent = 'Sending the screenshots…'; await call('DELETE', `api/apps/${appId}/shots`); for (const s of shotBlobs) await send('POST', `api/apps/${appId}/shots`, s); }
    for (const [k, x] of Object.entries(picked)) await send('PUT', `api/apps/${appId}/builds/${k}?version=${encodeURIComponent(version)}&filename=${encodeURIComponent(x.name)}`, x, (p) => { bar.textContent = p < 1 ? `Sending ${x.name}: ${Math.round(p * 100)}%` : 'The server is checking the file…'; });
    await call('POST', `api/apps/${appId}/submit`, { rights: true }); toast('Sent. The store owner will check it.'); location.hash = '#/publish';
  }).finally(() => { bar.textContent = ''; }); } },
  h('h1', {}, a ? `Update ${a.name}` : 'Add an app'), a?.note ? h('blockquote', {}, a.note) : null,
  h('fieldset', {}, h('legend', {}, 'The page'), h('label', {}, 'Name', f.name), h('label', {}, 'One line about it', f.tagline), h('label', {}, 'Description', f.about), h('label', {}, 'Category', f.category)),
  h('fieldset', {}, h('legend', {}, 'Pictures'), h('div', { class: 'iconpick' }, preview, h('label', {}, 'Icon', h('span', { class: 'note' }, 'Square, 512 by 512 is best'), pickIcon)), h('label', {}, 'Screenshots', h('span', { class: 'note' }, `Up to ${LIMITS.shots}`), pickShots), shotRow),
  h('fieldset', {}, h('legend', {}, 'Files'), platform('web'), h('details', {}, h('summary', {}, 'Add programs for Windows, Android, Mac or Linux'), ['windows', 'android', 'mac', 'linux'].map(platform)), h('label', {}, 'Version of the new file', f.version), h('label', { class: 'tick' }, f.internet, h('span', {}, 'It needs the internet', h('span', { class: 'note' }, 'For example online play. Leave this off if it works alone. People see it on the page.')))),
  h('label', { class: 'tick' }, f.rights, h('span', {}, 'I made this, or I am allowed to share everything in it')), h('div', { class: 'row' }, go, h('a', { class: 'btn quiet', href: '#/publish' }, 'Cancel')), bar);
  let made = null; return [form];
}

export async function deskPage() {
  if (state.me?.role !== 'owner') { location.hash = '#/account'; return []; } const d = await call('GET', 'api/desk');
  const act = async (id, what, body = {}) => { await call('POST', `api/desk/${id}/${what}`, body); await reload(); refresh(); };
  const withNote = (title, label, yes, job) => { const t = h('textarea', { rows: 4, maxlength: 600 }), go = h('button', { class: 'btn', type: 'button', onclick: () => busy(go, 'Saving…', async () => { await job(t.value); s.close(); }) }, yes), s = sheet(title, h('label', {}, label, t), h('div', { class: 'row' }, go, h('button', { class: 'btn quiet', type: 'button', onclick: () => s.close() }, 'Cancel'))); };
  const waiting = (a) => { const yes = h('button', { class: 'btn', type: 'button', onclick: () => busy(yes, 'Approving…', async () => { await act(a.id, 'approve', { seen: a.files.filter((x) => x.state === 'new').map((x) => x.sha256) }); toast(`${a.name} is in the store.`); }) }, 'Approve');
    const shots = h('div', { class: 'thumbs' }); a.shots.forEach((s) => privatePic(s).then((u) => u && shots.append(h('img', { src: u, alt: '' }))));
    return h('li', { class: 'case' }, cap(a, 'big'), h('div', {}, h('h3', {}, a.name), h('p', {}, a.tagline), h('p', { class: 'note' }, `By ${a.developer}, ${CATEGORIES[a.category]}${a.internet ? ', asks to use the internet' : ''}`), h('p', { class: 'para' }, a.about), shots,
      a.files.map((x) => h('div', { class: 'onefile' }, h('strong', {}, `${PLATFORMS[x.platform].name}, version ${x.version}`), h('span', { class: 'note' }, `${x.filename}, ${size(x.size)}${x.state === 'live' ? ', already in the store' : ''}`), reportView(x.report), x.platform === 'web' ? null : h('div', { class: 'row' }, h('a', { href: `https://www.virustotal.com/gui/file/${x.sha256}`, target: '_blank', rel: 'noopener noreferrer' }, 'Look it up on VirusTotal'), h('button', { class: 'link', type: 'button', onclick: (e) => busy(e.target, 'Downloading…', async () => { const r = await fetch(file(`files/build/${x.id}/x`), { headers: authHeaders() }), u = URL.createObjectURL(await r.blob()); h('a', { href: u, download: x.filename }).click(); setTimeout(() => URL.revokeObjectURL(u), 6e4); }) }, 'Download to test')))),
      h('div', { class: 'row' }, a.builds.web ? tryButton(a, 'desk') : null, yes, h('button', { class: 'btn quiet', type: 'button', onclick: () => withNote(`Send ${a.name} back`, 'What needs to change?', 'Send back', (note) => act(a.id, 'reject', { note })) }, 'Send back')))); };
  const why = { copied: 'Uses work that belongs to someone else', harmful: 'Harmful or not suitable', broken: 'Does not work', other: 'Something else' };
  const exp = h('button', { class: 'btn', type: 'button', onclick: () => busy(exp, 'Copying…', async () => { const r = await call('POST', 'api/desk/export'); toast(`${r.copied} app${r.copied === 1 ? '' : 's'} copied. Now push the folder with GitHub Desktop.${r.skipped.length ? ` Too large for GitHub: ${r.skipped.join(', ')}.` : ''}`); }) }, 'Copy to the GitHub folder');
  return [h('h1', {}, 'Review desk'), h('section', {}, h('h2', {}, `Waiting for you (${d.waiting.length})`), d.waiting.length ? h('ul', { class: 'cases' }, d.waiting.map(waiting)) : h('p', { class: 'empty' }, 'Nothing is waiting.')),
    h('section', {}, h('h2', {}, `Reports (${d.reports.length})`), d.reports.length ? h('ul', { class: 'mine' }, d.reports.map((r) => h('li', {}, h('div', {}, h('h3', {}, h('a', { href: `#/app/${r.app}` }, r.app)), h('p', { class: 'status bad' }, why[r.reason]), r.text ? h('blockquote', {}, r.text) : null, h('p', { class: 'note' }, day(r.created)), h('button', { class: 'btn quiet', type: 'button', onclick: async () => { await call('POST', `api/desk/reports/${r.id}/close`); refresh(); } }, 'Mark as done'))))) : h('p', { class: 'empty' }, 'No reports.')),
    h('section', {}, h('h2', {}, 'Uploaded apps in the store'), d.live.length ? h('ul', { class: 'mine' }, d.live.map((a) => h('li', {}, cap(a), h('div', {}, h('h3', {}, a.name), h('p', { class: 'note' }, `By ${a.developer}. ${stateText(a)}.`), a.state === 'removed' ? h('button', { class: 'btn quiet', type: 'button', onclick: () => act(a.id, 'restore') }, 'Put back') : h('button', { class: 'btn quiet', type: 'button', onclick: () => withNote(`Take down ${a.name}?`, 'Reason, shown to the person who made it', 'Take down', (note) => act(a.id, 'remove', { note })) }, 'Take down'))))) : h('p', { class: 'empty' }, 'None yet.')),
    h('section', { class: 'narrow' }, h('h2', {}, 'Keep them online'), h('p', {}, 'Apps on this server are only there while it is on. Copy the approved ones to the GitHub folder and push it, and they stay in the store day and night.'), exp)];
}
