// Isolated macOS acceptance run. Never change host network settings or signal other apps.
import { serve } from '../main.mjs';
import { secret } from '../store.mjs';
import { mkdtempSync, existsSync, readdirSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'studio-break-'));
const sec = Number(process.argv[3] || 60);
assert(Number.isInteger(sec) && sec >= 3 && sec <= 120);
const cfg = { dir: join(dir, 'server'), hostKey: secret() };
let service, child;
const launch = () =>
  spawn(process.argv[2], [dir], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, TEST_KEY: cfg.hostKey, TEST_SERVICE: service.url, TEST_SECONDS: sec },
  });
async function until(file, limit) {
  const begin = performance.now();
  while (!existsSync(join(dir, file))) {
    if (child.exitCode !== null || child.signalCode || performance.now() - begin > limit)
      throw Error('Fehlende Testmarke ' + file);
    await wait(25);
  }
}
try {
  service = await serve(cfg);
  cfg.port = Number(new URL(service.url).port);
  child = launch();
  await until('mediaFixture', 15000);
  // Seed the two-journal disk fixture only after the actual HTTP guard has
  // refused socket-only clients. Real media calls are in guest.mjs and native.mjs.
  const recorder = service.store;
  const members = recorder.list('SELECT id,room,role,consent FROM members');
  assert.equal(members.length, 2);
  assert(members.every((m) => m.consent));
  assert.equal(recorder.one('SELECT count(*) n FROM takes').n, 0);
  const event = recorder.act(
    members.find((m) => m.role === 'host'),
    { op: 'start' },
    new Set(members.map((m) => m.id)),
    true,
  );
  writeFileSync(join(dir, 'take.tmp'), JSON.stringify(event));
  renameSync(join(dir, 'take.tmp'), join(dir, 'take.json'));
  await until('disconnect', 15000);
  await service.close();
  service = null;
  const start = performance.now();
  console.log('Dienst gestoppt. Beide Recorder laufen.');
  await wait(sec * 1000 + 15);
  service = await serve(cfg);
  const offline = performance.now() - start;
  console.log('Dienst wieder erreichbar nach', offline.toFixed(1), 'ms');
  assert(offline >= sec * 1000);
  await until('restart.json', 18000);
  const closed = once(child, 'exit');
  child.kill('SIGKILL');
  assert.equal((await closed)[1], 'SIGKILL');
  child = launch();
  assert.equal((await once(child, 'exit'))[0], 0);
  for (const role of ['host', 'guest']) {
    let frames = 0;
    for (const f of readdirSync(dir).filter((f) => f.startsWith(role + '-') && f.endsWith('.mov'))) {
      frames += Number(
        execFileSync('ffprobe', [
          '-v',
          'error',
          '-select_streams',
          'v',
          '-count_frames',
          '-show_entries',
          'stream=nb_read_frames',
          '-of',
          'default=nk=1:nw=1',
          join(dir, f),
        ]),
      );
    }
    assert.equal(frames, (sec + 9) * 15);
    console.log(role, frames, 'Bilder dekodiert.');
  }
} finally {
  if (child && child.exitCode === null && !child.signalCode) child.kill();
  if (service) await service.close();
  rmSync(dir, { recursive: true });
}
