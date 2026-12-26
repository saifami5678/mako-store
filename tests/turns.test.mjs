// Python games on browsers that cannot pause Python: the rewriter must keep every program's order and results.
import test from 'node:test'; import assert from 'node:assert/strict'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const py = ['python3', 'python'].find((p) => /^Python 3\.(1[1-9]|[2-9]\d)/.test(spawnSync(p, ['--version']).stdout?.toString() || ''));
test('rewritten Python programs behave like the originals', { skip: py ? false : 'Python 3.11 or newer is not installed' }, () => { const r = spawnSync(py, [fileURLToPath(new URL('turns_check.py', import.meta.url))], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /\n2\d passed/); });
