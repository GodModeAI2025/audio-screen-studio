// Use a real AppKit sheet inside our own test app. After operating its controls,
// measure the actual WAV so that same-name guests cannot be confused.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const app = resolve(process.argv[2]);
const dir = join(app, 'Contents/MacOS');
const root = mkdtempSync(join(process.argv[3] || tmpdir(), 'studio-voices-'));
assert.ok(existsSync(join(dir, 'AufnahmeStudio.debug.dylib')));
console.log('Testordner:', root);
const child = spawn(join(dir, 'AufnahmeStudio'), ['--studio-test', '--studio-voices-test'], {
  env: { ...process.env, STUDIO_TEST_ROOT: root },
  stdio: ['ignore', 'inherit', 'inherit'],
});
const ended = once(child, 'exit');
try {
  const result = await Promise.race([ended, delay(45000, 'timeout', { ref: false })]);
  assert.deepEqual(result, [0, null]);
  assert(existsSync(join(root, 'success')));
  const cuts = readdirSync(root, { recursive: true }).filter(
    (p) => p.endsWith('.wav') && p.includes('Mischung · '),
  );
  assert.equal(cuts.length, 1);
  const bytes = readFileSync(join(root, cuts[0]));
  const rate = bytes.readUInt32LE(24);
  const count = bytes.readUInt32LE(40) / 2;
  assert.equal(rate, 48000);
  assert.equal(count, 14400);
  assert.equal(bytes.length, 44 + 2 * count);
  const amps = [310, 460, 690, 880].map((hz) => {
    let x = 0,
      y = 0;
    for (let i = 0; i < count; i++) {
      const n = bytes.readInt16LE(44 + 2 * i) / 32767;
      const p = (2 * Math.PI * hz * i) / rate;
      x += n * Math.sin(p);
      y += n * Math.cos(p);
    }
    return Number(((Math.hypot(x, y) * 2) / count).toFixed(6));
  });
  assert(amps.slice(0, 3).every((n) => Math.abs(n - 0.0575) < 0.001));
  assert(amps[3] < 0.0001);
  console.log(
    'PASS Vier Stimmen, vier Regler, Stopp der einzelnen Stimmen, gesperrte Regler und Rückkehr zum Ausgangspegel.',
  );
  console.log('PASS Alex · 2 stumm, Alex · 1 und beide anderen Stimmen im exportierten WAV nachgewiesen.', amps);
} finally {
  if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
}
