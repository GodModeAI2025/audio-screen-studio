import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const app = resolve(process.argv[2]),
  root = mkdtempSync(join(process.argv[3] || tmpdir(), 'studio-desktop-'));
const dir = join(app, 'Contents', 'MacOS');
const command = join(dir, 'riverside');
const env = { ...process.env, STUDIO_TEST_ROOT: root };
const execute = join(dir, 'AufnahmeStudio');
assert.ok(existsSync(join(dir, 'AufnahmeStudio.debug.dylib')), 'Nur für Debug-Build mit Testsignalen');
const args = ['--studio-test'];
console.log('Testordner:', root);
const child = spawn(execute, args, { env, stdio: ['ignore', 'inherit', 'inherit'] });
const exit = new Promise((r) => child.on('exit', (code, signal) => r({ code, signal })));
const times = {};
function control(action, expected, code = 0) {
  const before = performance.now();
  const cmd = spawnSync(command, [action], { env, timeout: 6000, encoding: 'utf8' });
  const delta = Math.ceil(performance.now() - before);
  assert.equal(cmd.status, code, action + ' ' + cmd.stdout + cmd.stderr);
  assert.match(cmd.stdout, expected);
  if (code === 0) times[action] = delta;
}
async function wait(name) {
  for (let i = 0; i < 1000; i++) {
    if (existsSync(join(root, name))) return;
    if (child.exitCode !== null || child.signalCode) break;
    await delay(25);
  }
  throw Error(
    'Ausstehend ' +
      name +
      ' ' +
      (existsSync(join(root, 'failure')) ? readFileSync(join(root, 'failure'), 'utf8') : ''),
  );
}
function send(name) {
  writeFileSync(join(root, name), 'ok');
}
try {
  await wait('locked');
  control('status', /idle audible open/);
  control('start', /Erlaube die Steuerung/, 1);
  const other = spawnSync(execute, args, { env, timeout: 6500, encoding: 'utf8' });
  assert.equal(other.status, 0, other.stderr);
  send('release');
  await wait('ready');
  control('start', /recording audible open/);
  await delay(640);
  control('mute', /recording muted open/);
  await delay(690);
  control('unmute', /recording audible open/);
  await wait('shares');
  await delay(610);
  control('stop', /idle audible open/);
  control('start', /Erlaube die Steuerung/, 1);
  send('intents');
  await wait('success');
  const result = await Promise.race([exit, delay(8000, 'timeout', { ref: false })]);
  assert.deepEqual(result, { code: 0, signal: null });
  const base = join(root, 'Studios');
  const waves = readdirSync(base, { recursive: true }).filter((x) => x.endsWith('.wav') && !x.includes('Schnitt'));
  assert.equal(waves.length, 2);
  const audio = waves.map((x) => readFileSync(join(base, x))).sort((a, b) => b.length - a.length);
  function check(data) {
    assert.equal(data.toString('ascii', 0, 4), 'RIFF');
    const samples = (data.length - 44) / 2;
    let zero = 0,
      peak = 0,
      maxZero = 0,
      firstSilent = null;
    for (let i = 0; i < samples; i++) {
      const n = data.readInt16LE(44 + 2 * i);
      zero = n === 0 ? zero + 1 : 0;
      if (zero >= 12000 && firstSilent == null) firstSilent = i;
      maxZero = Math.max(zero, maxZero);
      peak = Math.max(peak, Math.abs(n));
    }
    assert.ok(maxZero >= 12000 && peak > 1000 && firstSilent > 18000);
    return { samples, maxZero, peak };
  }
  const recordings = audio.map(check);
  assert.ok(
    audio[0].subarray(-4800).some((b) => b !== 0),
    'Nach dem Einschalten fehlt das Signal.',
  );
  const intents = JSON.parse(readFileSync(join(root, 'timings.json')));
  console.log({ cliMS: times, intentMS: intents, recordings, screenSegments: '>=2', cutSamples: 14400 });
  for (const ms of [...Object.values(times), ...intents]) assert.ok(ms < 500, 'Zeitgrenze 500 ms');
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
}
