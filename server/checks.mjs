// Checks an uploaded file on the server: the shared rules, then the virus scanner this computer has.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { open, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { checkWeb, checkNative } from '../shared/rules.js';
import { listZip } from '../shared/zip.js';

export const inflate = (bytes, size) => new Uint8Array(inflateRawSync(bytes, { maxOutputLength: Math.max(size, 1) }));
const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 180e3, windowsHide: true }, (err, out) => ok({ code: err ? (typeof err.code === 'number' ? err.code : null) : 0, out: String(out) })));

/** Microsoft Defender on Windows, ClamAV elsewhere. MAKO_SCANNER can name another program that exits 0 for clean and non-zero for infected. */
export async function virusScan(file) {
  if (process.env.MAKO_SCANNER) { const r = await run(process.env.MAKO_SCANNER, [file]); return { by: 'the scanner', clean: r.code === null ? null : r.code === 0 }; }
  if (process.platform === 'win32') {
    const exe = join(process.env.ProgramFiles || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe');
    if (existsSync(exe)) { const r = await run(exe, ['-Scan', '-ScanType', '3', '-File', file, '-DisableRemediation']); return { by: 'Microsoft Defender', clean: r.code === 0 ? true : r.code === 2 && /threat|found/i.test(r.out) ? false : null }; }
  }
  const r = await run('clamscan', ['--no-summary', file]);
  return r.code === 0 || r.code === 1 ? { by: 'ClamAV', clean: r.code === 0 } : { by: null, clean: null };
}

export async function checkBuild(platform, filename, file) {
  const { size } = await stat(file);
  let report;
  if (platform === 'web') report = await checkWeb(new Uint8Array(await readFile(file)), inflate);
  else {
    const f = await open(file), head = Buffer.alloc(4096), tail = Buffer.alloc(512);
    await f.read(head, 0, 4096, 0); await f.read(tail, 0, 512, Math.max(0, size - 512)); await f.close();
    let names = []; if (/\.apk$/i.test(filename) && size <= 1e9) try { names = listZip(new Uint8Array(await readFile(file))).map((e) => e.name); } catch { /* checkNative says so */ }
    report = checkNative(platform, filename, size, head, tail, names);
  }
  if (report.ok) {
    const scan = await virusScan(file); report.scan = scan;
    if (scan.clean === false) { report.ok = false; report.errors.push(`${scan.by} says this file is dangerous.`); }
    else if (scan.clean === null) report.warnings.push('No virus scanner ran on this file.');
  }
  return report;
}
