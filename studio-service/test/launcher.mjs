// Launch only our packaged server and isolate all host state in a temporary home.
// Existing listeners cause a failure. No requests are sent until our child is ready.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const script = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL('../Studio-Dienst starten.command', import.meta.url));
const name = mkdtempSync(join(tmpdir(), 'studio-launch-'));
const child = spawn(script, [], {
  env: {
    PATH: process.env.PATH,
    HOME: name,
    TMPDIR: tmpdir(),
    STUDIO_BIND: 'invalid',
    STUDIO_PORT: '8760',
    STUDIO_ORIGIN: 'invalid',
    STUDIO_MEDIA_IP: 'invalid',
    STUDIO_OIDC: 'invalid',
    STUDIO_KEY: 'invalid',
  },
});
let log = '';
child.stderr.on('data', (data) => {
  log += String(data).slice(0, 200);
});
const ended = once(child, 'exit');
try {
  let timer;
  try {
    await Promise.race([
      new Promise((resolve) => {
        let lines = '';
        child.stdout.on('data', (data) => {
          lines += data;
          if (lines.includes('AufnahmeStudio · http://127.0.0.1:8787')) resolve();
        });
      }),
      ended.then(() => {
        throw Error('Dienst beendet. ' + log.slice(-360));
      }),
      new Promise((_, no) => (timer = setTimeout(() => no(Error('Zeitüberschreitung beim Start.')), 180000))),
    ]);
  } finally {
    clearTimeout(timer);
  }
  const base = 'http://127.0.0.1:8787';
  const file = join(name, '.aufnahmestudio', 'service', 'host.key');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const headers = { Authorization: 'Bearer ' + readFileSync(file, 'utf8').trim() };
  const page = await fetch(base);
  assert.match(await page.text(), /Dein Studio/);
  assert.equal((await fetch(base + '/client.js')).status, 200);
  assert.deepEqual(await (await fetch(base + '/v1/config')).json(), { oidc: null });
  const account = await (await fetch(base + '/v1/account', { headers })).json();
  assert.equal(account.host, true);
  assert.deepEqual(account.flags.sort(), ['assistant', 'editor', 'planner', 'screen']);
  assert.equal((await fetch(base + '/v1/account')).status, 401);
  assert.equal(
    (
      await fetch(base + '/v1/rooms', {
        headers,
        method: 'POST',
        body: JSON.stringify({ name: 'Test', title: 'Probe' }),
      })
    ).status,
    200,
  );
  console.log('PASS Lokales Startskript, privater Testschlüssel, Rechte, Browserzugang und neues Studio.');
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGINT');
  await ended;
  rmSync(name, { recursive: true });
}
