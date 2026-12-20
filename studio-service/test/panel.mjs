// Four real senders in four isolated Chromium profiles, one waiting guest.
// The microphone, camera and screen tracks are generated entirely in the test.
import { syntheticDevices } from './media.mjs';
import { createRequire } from 'node:module';
import { serve } from '../main.mjs';
import { secret, digest } from '../store.mjs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url),
  { chromium } = require('playwright');
const source = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'studio-panel-'));
const hostKey = secret(),
  errors = [],
  refused = [];
const service = await serve({ dir, hostKey, flags: ['screen'], onRefusal: (op, code) => refused.push([op, code]) });
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const pages = [];
const count = 4;
const data = (p) =>
  p.evaluate(() => ({
    status: document.querySelector('#status').textContent,
    role: document.querySelector('#role').textContent,
    messages: document.querySelector('#error').textContent,
    members: [...document.querySelectorAll('#people li')].map((e) => e.innerText),
    mainWidth: [innerWidth, document.documentElement.scrollWidth],
    tracks: [...document.querySelectorAll('#grid video,#grid audio')].map((e) => [
      e.dataset.track,
      e.currentTime > 0,
      e.videoWidth,
    ]),
    delivery: document.querySelector('#saved').textContent,
  }));
async function audit(p, label) {
  const res = await p.evaluate(async () => {
    const violations = (
      await axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      })
    ).violations;
    return violations.map((v) => [v.id, v.nodes.map((n) => n.target.join(' ')).join(',')]);
  });
  const result = await data(p);
  assert(result.mainWidth[1] <= result.mainWidth[0] + 1, label + ' überbreit ' + result.mainWidth);
  assert.deepEqual(res, [], label + ' ' + JSON.stringify(res));
}
async function open(name, width, url) {
  const p = await browser.newPage({
    viewport: { width, height: 960 },
    colorScheme: width % 2 || width === 320 ? 'light' : 'dark',
  });
  p.setDefaultTimeout(11000);
  pages.push(p);
  p.on('pageerror', (e) => errors.push(e.message));
  await syntheticDevices(p);
  await p.goto(url || service.url);
  await p.evaluate(source);
  if (!url) await p.fill('#secret', hostKey);
  await p.fill('#name', name);
  await audit(p, 'Empfang ' + name);
  await p.click('#check');
  await p.waitForFunction(() => document.querySelector('#self').videoWidth > 0);
  await p.check('#consent');
  await p.click('#join');
  await p.waitForSelector('#room:visible');
  return p;
}
async function waitPeers(p) {
  await p.waitForFunction(
    (n) => {
      const nodes = [...document.querySelectorAll('#grid video,#grid audio')];
      return (
        nodes.length === 2 * (n - 1) &&
        nodes.every((e) => e.currentTime > 0.25 && (e.tagName === 'AUDIO' || e.videoWidth > 0)) &&
        document.querySelectorAll('#grid figure').length === n - 1
      );
    },
    count,
    { timeout: 21000 },
  );
}
try {
  const host = await open('Mira', 1331);
  const invite = await host.inputValue('#invite');
  const lead = await open('Leo', 820, invite);
  await host.getByRole('button', { name: 'Leo als Produktion einlassen', exact: true }).click();
  await lead.locator('#role').getByText('Produktion', { exact: true }).waitFor();
  const a = await open('Robin', 390, invite);
  const b = await open('Robin', 320, invite);
  for (const name of ['Robin', 'Robin · 2'])
    await host.getByRole('button', { name: name + ' einlassen', exact: true }).click();
  const participants = [host, lead, a, b];
  await Promise.all(participants.map(waitPeers));
  assert.equal(await a.textContent('#selfState'), 'Robin · Du');
  assert.equal(await b.textContent('#selfState'), 'Robin · 2 · Du');
  for (const name of ['Robin', 'Robin · 2']) await host.locator('#grid').getByText(name, { exact: true }).waitFor();
  await b.click('#mute');
  assert.equal(await b.textContent('#selfState'), 'Robin · 2 · Stumm');
  await b.click('#mute');
  assert.equal(await a.isVisible('#production'), false);
  assert.equal(await lead.isVisible('#record'), false);
  await lead.fill('#label', 'Klangbild');
  await lead.click('#production button');
  await Promise.all(
    participants.map((p) => p.waitForFunction(() => document.querySelector('#brand').textContent === 'Klangbild')),
  );
  const extra = await open('Toni', 388, invite);
  await extra.waitForSelector('#role:text-is("Warteraum")');
  // A reload in the waiting room must preserve this one request and
  // still keep every track and the conversation out of that page.
  const before = service.store.one('SELECT id FROM members WHERE name=?', 'Toni').id;
  await extra.reload();
  await extra.fill('#name', 'Toni');
  await extra.click('#check');
  await extra.check('#consent');
  await extra.click('#join');
  await extra.waitForSelector('#role:text-is("Warteraum")');
  assert.deepEqual(
    service.store.list('SELECT id FROM members WHERE name=?', 'Toni').map((x) => x.id),
    [before],
  );
  const admit = host.getByRole('button', { name: 'Toni einlassen', exact: true });
  await admit.waitFor();
  assert.equal(await admit.isDisabled(), true);
  assert.equal(await extra.locator('#grid figure').count(), 0);
  await host.click('#record');
  await Promise.all(participants.map((p) => p.waitForSelector('#stop:visible')));
  await b.fill('#text', 'Vier Stimmen');
  await b.click('#send button');
  for (const p of participants) await p.getByText('Vier Stimmen', { exact: false }).first().waitFor();
  assert.equal(await extra.locator('#grid figure,#chat div').count(), 0);
  assert.match(await host.textContent('#chat'), /Robin · 2/);
  await Promise.all(participants.map((p, i) => audit(p, 'Gespräch ' + i)));
  await host.waitForTimeout(1400);
  await host.click('#stop');
  await Promise.all(
    participants.map((p) =>
      p.waitForFunction(() => document.querySelector('#saved').textContent === 'Empfang bestätigt', null, {
        timeout: 16000,
      }),
    ),
  );
  const archive = service.store;
  assert.equal(archive.list('SELECT * FROM participants WHERE complete=1 AND interrupted=0').length, count);
  const rows = archive.list('SELECT member,track,format FROM chunks GROUP BY member,track');
  assert.equal(rows.length, 2 * count);
  const seen = new Set();
  for (const [i, p] of participants.entries()) {
    await p.click('#backup');
    await p.locator('#downloads a').nth(1).waitFor();
    const links = await p.locator('#downloads a').all();
    assert.equal(links.length, 2);
    for (const link of links) {
      const kind = (await link.textContent()).split('-').at(-1).split('.')[0];
      const requested = p.waitForEvent('download');
      await link.click();
      const dl = await requested;
      const file = join(dir, i + '-' + dl.suggestedFilename());
      await dl.saveAs(file);
      const content = readFileSync(file);
      const label = ['Mira', 'Leo', 'Robin', 'Robin · 2'][i];
      const sent = archive.list(
        'SELECT c.* FROM chunks c JOIN members m ON c.member=m.id WHERE m.name=? AND c.track=? ORDER BY seq',
        label,
        kind,
      );
      assert(sent.length);
      const chunked = Buffer.concat(
        sent.map((c, n) => {
          assert.equal(n, c.seq);
          assert.equal(c.sha, digest(c.data));
          return c.data;
        }),
      );
      assert.equal(digest(chunked), digest(content));
      const frames = Number(
        execFileSync('ffprobe', [
          '-v',
          'error',
          '-count_frames',
          '-show_entries',
          'stream=nb_read_frames',
          '-of',
          'default=nk=1:nw=1',
          file,
        ]),
      );
      assert(frames > 0);
      seen.add(label + ' ' + kind);
    }
  }
  assert.equal(seen.size, 8);
  await host.getByRole('button', { name: 'Toni entfernen', exact: true }).click();
  await extra.getByText('Der Studiozugang wurde beendet.').waitFor();
  await Promise.all(participants.map(waitPeers));
  assert.deepEqual(refused, []);
  assert.deepEqual(errors, []);
  console.log(
    'PASS Vier Personen, 24 laufende Empfangsspuren, Produktion und zwei Gäste. Warteraum ohne Ton, Bild und Chat. Acht echte Downloads dekodiert und mit dem Dienst verglichen. Neun axe-Prüfungen.',
  );
} catch (error) {
  for (const p of pages) if (!p.isClosed()) console.log(await data(p));
  throw error;
} finally {
  await browser.close();
  await service.close();
  rmSync(dir, { recursive: true });
}
