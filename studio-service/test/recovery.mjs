import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { serve } from '../main.mjs';
import { secret, digest } from '../store.mjs';
import { syntheticDevices } from './media.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const cfg = { dir: mkdtempSync(join(tmpdir(), 'studio-recovery-')), hostKey: secret(), flags: ['screen'] };
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
let service = await serve(cfg);
cfg.port = Number(new URL(service.url).port);
const errors = [];
async function enter(page, name, url) {
  page.setDefaultTimeout(15500);
  page.on('pageerror', (e) => errors.push(e.message));
  await syntheticDevices(page);
  try {
    await page.goto(url);
  } catch {
    throw Error('Studio nicht erreichbar');
  }
  if (!url.includes('#')) await page.fill('#secret', cfg.hostKey);
  await page.fill('#name', name);
  await page.click('#check');
  await page.check('#consent');
  await page.click('#join');
  await page.waitForSelector('#room:visible');
}
async function recover(url) {
  const next = await ctx.newPage();
  next.setDefaultTimeout(13000);
  await next.addInitScript(() => {
    window.openedInputs = 0;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        ++window.openedInputs;
        throw Error('Geräte angefordert');
      },
    });
  });
  next.on('pageerror', (e) => errors.push(e.message));
  try {
    await next.goto(url);
  } catch {
    throw Error('Wiederanlauf nicht erreichbar');
  }
  return next;
}
try {
  const host = await browser.newPage({ viewport: { width: 1320, height: 850 } });
  const guest = await ctx.newPage();
  await enter(host, 'Mac-Test', service.url);
  const link = await host.inputValue('#invite');
  await enter(guest, 'Sam', link);
  await host.getByRole('button', { name: 'Sam einlassen' }).click();
  await host.click('#record');
  await guest.waitForSelector('#stop:visible');
  await delay(2800);
  const id = service.store.one("SELECT id FROM members WHERE role='guest'").id;
  const another = await recover(link);
  await another.click('#recover');
  await another.waitForFunction(() => document.querySelector('#recovered').textContent.includes('anderen Tab'));
  assert.equal(await another.evaluate(() => window.openedInputs), 0);
  assert.equal(service.store.one('SELECT stop FROM takes').stop, null);
  await another.close();
  const wrong = await recover(link.replace(/\.[\w-]{43}$/u, '.' + secret()));
  await wrong.waitForTimeout(500);
  assert(!(await wrong.isVisible('#recover')));
  await wrong.close();
  console.log('PASS Zweiter Tab schützt die aktive Aufnahme und ein fremder Link bietet keinen Zugriff.');
  const previous = service.store.list('SELECT sha FROM chunks WHERE member=?', id);
  assert(previous.length > 0);
  await service.close();
  service = null;
  await delay(4750);
  const local = await guest.evaluate(async () => {
    const db = await new Promise((r) => {
      const o = indexedDB.open('aufnahmestudio-sitz');
      o.onsuccess = () => r(o.result);
    });
    const parts = await new Promise((r) => {
      const q = db.transaction('parts').objectStore('parts').getAll();
      q.onsuccess = () => r(q.result);
    });
    return parts
      .map(({ track, seq, sha }) => ({ track, seq, sha }))
      .sort((a, b) => a.track.localeCompare(b.track) || a.seq - b.seq);
  });
  assert(local.length > previous.length);
  await guest.close({ runBeforeUnload: false });
  service = await serve(cfg);
  const next = await recover(link);
  assert.equal(await next.evaluate(() => sessionStorage.length), 0);
  await next.click('#recover');
  await next.waitForFunction(
    () => document.getElementById('recovered').textContent === 'Unterbrochen · Empfang bestätigt',
  );
  assert.equal(await next.evaluate(() => window.openedInputs), 0);
  await host.waitForFunction(() => document.getElementById('saved').textContent === 'Empfang bestätigt');
  const rows = service.store.list('SELECT * FROM chunks WHERE member=? ORDER BY track,seq', id);
  assert.deepEqual(
    rows.map(({ track, seq, sha }) => ({ track, seq, sha })),
    local,
  );
  assert.equal(service.store.one('SELECT interrupted FROM participants WHERE member=?', id).interrupted, 1);
  await next.waitForFunction(() => document.querySelectorAll('#rescued a').length === 2);
  for (const name of ['audio', 'video']) {
    const download = next.waitForEvent('download');
    await next.locator('#rescued a', { hasText: name }).click();
    const path = await (await download).path();
    const file = readFileSync(path);
    const original = Buffer.concat(rows.filter((r) => r.track === name).map((r) => r.data));
    assert.equal(digest(file), digest(original));
    const frames = Number(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-count_frames',
        '-show_entries',
        'stream=nb_read_frames',
        '-of',
        'default=nk=1:nw=1',
        path,
      ]),
    );
    console.log(name, file.length, 'Bytes aus dem neuen Tab,', frames, 'dekodierte Frames');
    assert.ok(frames >= (name === 'video' ? 54 : 144), 'Zu wenig nutzbare Mediendaten');
  }
  await next.reload();
  await next.waitForTimeout(500);
  assert(!(await next.isVisible('#recover')));
  await next.click('#history summary');
  assert.equal(await next.locator('#past .saved-file').count(), 1);
  await next.click('#past button:not(.erase)');
  await next.locator('#past a').nth(1).waitFor();
  assert.equal(await next.locator('#past a').count(), 2);
  const dl = next.waitForEvent('download');
  await next.locator('#past a', { hasText: 'audio' }).click();
  const original = Buffer.concat(rows.filter((r) => r.track === 'audio').map((r) => r.data));
  assert.equal(digest(readFileSync(await (await dl).path())), digest(original));
  assert.equal(await next.evaluate(() => window.openedInputs), 0);
  const foreign = await recover(link.replace(/\.[\w-]{43}$/u, '.' + secret()));
  await foreign.waitForTimeout(380);
  assert(!(await foreign.isVisible('#history')));
  await foreign.close();
  next.once('dialog', (d) => d.dismiss());
  await next.click('#past button.erase');
  assert.equal(await next.locator('#past a').count(), 2);
  next.once('dialog', (d) => d.accept());
  await next.click('#past button.erase');
  await next.getByText('Lokale Kopie gelöscht.').waitFor();
  assert.deepEqual(
    await next.evaluate(async () => {
      const db = await new Promise((r) => {
        const o = indexedDB.open('aufnahmestudio-sitz');
        o.onsuccess = () => r(o.result);
      });
      return Promise.all(
        ['parts', 'takes'].map(
          (s) =>
            new Promise((r) => {
              const q = db.transaction(s).objectStore(s).count();
              q.onsuccess = () => r(q.result);
            }),
        ),
      );
    }),
    [0, 0],
  );
  assert.equal(service.store.list('SELECT sha FROM chunks WHERE member=?', id).length, local.length);
  await next.reload();
  await next.waitForTimeout(400);
  assert(!(await next.isVisible('#history')));
  assert.equal(await next.evaluate(() => window.openedInputs), 0);
  console.log(
    'PASS Bestätigte Gastkopie nach Neustart herunterladen, Abbruch, Löschung nur in diesem Profil. Andere Einladung ohne Zugriff.',
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS Browsergast nach Tabverlust im Netzausfall.',
    local.length,
    'Abschnitte bestätigt, davon',
    local.length - previous.length,
    'nachgeliefert. Keine neue Kamera- oder Mikrofonanforderung.',
  );
} finally {
  await browser.close();
  if (service) await service.close();
  rmSync(cfg.dir, { recursive: true });
}
