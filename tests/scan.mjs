// Asks the computer's own virus scanner about a clean file and about the harmless test file that every scanner must recognise (eicar.org).
import { mkdtempSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import { virusScan } from '../server/checks.mjs';
const d = mkdtempSync(join(tmpdir(), 'mako-scan-')), clean = join(d, 'clean'), bad = join(d, 'test'); writeFileSync(clean, 'Just some words. '.repeat(200)); const a = await virusScan(clean, 3400); console.log('clean file:', JSON.stringify(a));
// Put together here, so that this project itself is not reported.
writeFileSync(bad, ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR', '-STANDARD-', 'ANTIVIRUS-', 'TEST-FILE!', '$H+H*'].join('')); const b = await virusScan(bad, 68).catch((e) => ({ error: e.message })); console.log('test file: ', JSON.stringify(b));
if (a.clean === false) { console.log('A clean file was called dangerous.'); process.exit(1); } if (a.by && b.clean === true) { console.log('The test file was called clean.'); process.exit(1); } if (!a.by) console.log('No scanner answered on this computer. The review desk then says so.');
