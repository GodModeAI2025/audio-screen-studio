// Two distinct, isolated Debug sandboxes for the host and a Mac guest.
// No actual camera, microphone, system audio, personal keychain or screen.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, existsSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { serve } from '../../studio-service/main.mjs';
import { secret, digest } from '../../studio-service/store.mjs';

const app = resolve(process.argv[2]);
assert.ok(existsSync(join(app, 'Contents/MacOS/AufnahmeStudio.debug.dylib')));
const base = mkdtempSync(join(process.argv[3] || tmpdir(), 'studio-duo-'));
const cfg = {
  dir: join(base, 'service'),
  hostKey: secret(),
  flags: ['editor', 'planner', 'screen'],
  onRefusal: (op, code) => console.log('Rejected', op, code),
};
const actors = [];
let server;
try {
  server = await serve(cfg);
  for (const role of ['host', 'guest']) {
    const root = join(base, role);
    mkdirSync(root);
    const env = { ...process.env, STUDIO_TEST_ROOT: root, TEST_SERVICE: server.url, TEST_PAIR: role };
    if (role === 'host') env.TEST_KEY = cfg.hostKey;
    const child = spawn(join(app, 'Contents/MacOS/AufnahmeStudio'), ['--studio-test', '--studio-pair-test'], {
      env,
      stdio: ['ignore', 'inherit', 'inherit'],
      timeout: 95000,
      killSignal: 'SIGKILL',
    });
    actors.push(child);
  }
  await Promise.all(
    actors.map(async (child, i) => {
      const [exit, signal] = await once(child, 'exit');
      assert.equal(exit, 0, (i ? 'Gast' : 'Leitung') + ' beendet mit ' + (exit ?? signal));
    }),
  );
  const db = server.store;
  const takes = db.list('SELECT id FROM takes ORDER BY start');
  assert.equal(takes.length, 2);
  assert.equal(db.one('SELECT count(*) n FROM members').n, 3);
  assert.equal(db.one('SELECT count(*) n FROM members WHERE revoked=1 AND role=?', 'producer').n, 1);
  assert.equal(db.one('SELECT count(*) n FROM members WHERE revoked=0 AND role=?', 'guest').n, 1);
  assert.equal(db.one('SELECT count(DISTINCT member) n FROM participants').n, 2);
  assert.equal(db.one('SELECT count(*) n FROM participants WHERE complete=1 AND interrupted=0').n, 4);
  const albums = (role) => {
    const folder = join(base, role, 'Studios');
    return readdirSync(folder, { recursive: true })
      .filter((x) => x.endsWith('Spuren.json'))
      .map((x) => {
        const dir = join(folder, x, '..');
        return { data: JSON.parse(readFileSync(join(folder, x), 'utf8')), dir };
      });
  };
  const host = albums('host'),
    guest = albums('guest');
  for (const { id } of takes) {
    const a = host.find((x) => x.data.id === id),
      b = guest.find((x) => x.data.id === id);
    assert.equal(a.data.tracks.length, 4);
    assert.equal(b.data.tracks.length, 2);
    const voice = b.data.tracks.find((t) => t.lane === 'audio');
    const original = readFileSync(join(b.dir, voice.file));
    assert.equal(original.readUInt32LE(24), 44100);
    assert.deepEqual(
      readFileSync(join(a.dir, a.data.tracks.find((t) => t.member === voice.member && t.lane === 'audio').file)),
      original,
    );
    for (const c of db.list('SELECT data,sha FROM chunks WHERE take=?', id)) assert.equal(digest(c.data), c.sha);
  }
  console.log(
    'PASS Zwei native App-Profile, zwei Folgen, identischer Gastsitz, vier Quittungen, Gastton beim Host bytegleich, erneute Zulassung nur nach Entzug und erneuter Einladung ohne Produktionsrechte.',
  );
} finally {
  for (const child of actors) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await server?.close();
  rmSync(base, { recursive: true, force: true });
}
