// Checks an uploaded file on the server: the shared rules, then the virus scanner this computer has.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { LIMITS, checkWeb, checkNative } from '../shared/rules.js';
import { listZip, useCrc } from '../shared/zip.js';

useCrc(crc32);
/** Reads any part of a file on disk, so a big one is never held in memory. */
export async function fileSource(path) { const f = await open(path), { size } = await f.stat(); return { size, close: () => f.close(), read: async (a, b) => { const n = Math.max(0, Math.min(b, size) - a), buf = Buffer.allocUnsafe(n); let at = 0; while (at < n) { const { bytesRead } = await f.read(buf, at, n - at, a + at); if (!bytesRead) break; at += bytesRead; } return new Uint8Array(buf.buffer, buf.byteOffset, at); } }; }
const run = (cmd, args, ms) => new Promise((ok) => execFile(cmd, args, { timeout: ms, windowsHide: true }, (err, out) => ok({ code: err ? (typeof err.code === 'number' ? err.code : null) : 0, out: String(out) })));

/** Microsoft Defender on Windows, ClamAV elsewhere. MAKO_SCANNER can name another program that exits 0 for clean and non-zero for infected. */
export async function virusScan(file, size = 0) {
  const ms = Math.round(180e3 + size / 1e9 * 180e3);
  if (process.env.MAKO_SCANNER) { const own = process.env.MAKO_SCANNER, r = await (/\.m?js$/.test(own) ? run(process.execPath, [own, file], ms) : run(own, [file], ms)); return { by: 'the scanner', clean: r.code === null ? null : r.code === 0 }; }
  if (process.platform === 'win32') {
    const exe = join(process.env.ProgramFiles || 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe');
    if (existsSync(exe)) { const r = await run(exe, ['-Scan', '-ScanType', '3', '-File', file, '-DisableRemediation'], ms); return { by: 'Microsoft Defender', clean: r.code === 0 ? true : r.code === 2 && /threat|found/i.test(r.out) ? false : null }; }
  }
  const r = await run('clamscan', ['--no-summary', '--max-filesize=4000M', '--max-scansize=4000M', file], ms);
  return r.code === 0 || r.code === 1 ? { by: 'ClamAV', clean: r.code === 0 } : { by: null, clean: null };
}

export async function checkBuild(platform, filename, file, { limits = LIMITS, step } = {}) {
  const { size } = await stat(file), src = await fileSource(file); let report;
  try {
    if (platform === 'web') report = await checkWeb(src, { limits, step });
    else { let names = []; if (/\.apk$/i.test(filename)) try { names = (await listZip(src)).map((e) => e.name); } catch { /* checkNative says so */ } report = checkNative(platform, filename, size, await src.read(0, 4096), await src.read(Math.max(0, size - 512), size), names); }
  } finally { await src.close(); }
  if (report.ok) {
    step?.(1, 'Scanning for viruses'); const scan = await virusScan(file, size); report.scan = scan;
    if (scan.clean === false) { report.ok = false; report.errors.push(`${scan.by} says this file is dangerous.`); } else if (scan.clean === null) report.warnings.push('No virus scanner ran on this file.');
  }
  return report;
}
