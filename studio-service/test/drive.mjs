// Real native provider adapter, media and service, but no system domain or hardware.
import { serve } from '../main.mjs';
import { secret } from '../store.mjs';
import { mkdtempSync, rmSync, renameSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'studio-finder-'));
const cfg = { dir: join(dir, 'server'), hostKey: secret() };
let service;
try {
  service = await serve(cfg);
  cfg.port = Number(new URL(service.url).port);
  const title = 'Gastgespräch',
    name = 'Test';
  const record = await fetch(service.url + '/v1/rooms', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + cfg.hostKey },
    body: JSON.stringify({ name, title }),
  });
  assert.equal(record.status, 200);
  const seat = await record.json();
  const data = {
    room: { id: seat.room, title, member: seat.member, role: seat.role, origin: service.url, name },
    key: seat.token,
  };
  async function run(phase) {
    const child = spawn(process.argv[2], [dir, phase], { timeout: 25000, stdio: ['pipe', 'inherit', 'inherit'] });
    child.stdin.end(JSON.stringify(data));
    assert.equal((await once(child, 'exit'))[0], 0, phase);
  }
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=675:duration=45:sample_rate=48000',
    '-c:a',
    'pcm_s16le',
    join(dir, 'Intro.wav'),
  ]);
  await run('register');
  await service.close();
  service = null;
  await run('copy');
  service = await serve(cfg);
  await run('resume');
  const db = service.store;
  assert.equal(db.list('SELECT * FROM takes').length, 1);
  assert.equal(db.list('SELECT * FROM chunks').length, 3);
  const child = spawn(process.argv[2], [dir, 'interrupt'], {
    timeout: 25000,
    killSignal: 'SIGKILL',
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const ended = once(child, 'exit');
  try {
    child.stdin.end(JSON.stringify(data));
    const [stage] = await Promise.race([
      once(child.stdout, 'data'),
      ended.then(() => {
        throw Error('Kein Teilimport');
      }),
    ]);
    assert.match(stage.toString(), /Erster Abschnitt/);
    await run('parallel');
    assert.equal(db.list('SELECT * FROM chunks').length, 3);
  } finally {
    child.kill('SIGKILL');
  }
  assert.equal((await ended)[1], 'SIGKILL');
  renameSync(join(dir, 'Intro.wav'), join(dir, 'Original.wav'));
  writeFileSync(join(dir, 'Intro.wav'), 'Unabhängige Änderung');
  await run('recover');
  const chunks = db.list(
    "SELECT data FROM chunks c JOIN takes t ON c.take=t.id WHERE t.title='Fortsetzung.wav' ORDER BY seq",
  );
  assert.equal(chunks.length, 3);
  assert.deepEqual(Buffer.concat(chunks.map((x) => x.data)), readFileSync(join(dir, 'Original.wav')));
  assert.equal(readFileSync(join(dir, 'Intro.wav'), 'utf8'), 'Unabhängige Änderung');
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=761:duration=1:sample_rate=48000',
    '-c:a',
    'libopus',
    '-f',
    'webm',
    join(dir, 'Vorspann.weba'),
  ]);
  await run('webAudio');
  assert.equal(db.one("SELECT count(*) n FROM chunks WHERE track='asset' AND format='weba'").n, 1);
} finally {
  if (service) await service.close();
  rmSync(dir, { recursive: true });
}
