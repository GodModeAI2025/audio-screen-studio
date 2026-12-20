// Run with Playwright, axe-core and synthetic streams only. No account is created.
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { serve } from '../main.mjs';
import { secret } from '../store.mjs';
import { syntheticDevices } from './media.mjs';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require('playwright');
const source = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'studio-lobby-')),
  output = process.argv[2];
if (output) mkdirSync(output, { recursive: true });
const service = await serve({ dir, hostKey: secret() });
try {
  for (const [name, engine] of [
    ['chromium', chromium],
    ['webkit', webkit],
  ]) {
    const browser = await engine.launch({ executablePath: engine === chromium ? process.env.CHROME : undefined });
    try {
      for (const width of [320, 390, 820, 1360]) {
        const page = await browser.newPage({
          viewport: { width, height: 920 },
          colorScheme: [390, 1360].includes(width) ? 'light' : 'dark',
        });
        const bad = [],
          errors = [];
        page.setDefaultTimeout(4500);
        page.on('request', (req) => {
          if (new URL(req.url()).origin !== service.url && !req.url().startsWith('data:image/'))
            bad.push(req.resourceType() + ' ' + new URL(req.url()).protocol);
        });
        page.on('pageerror', (err) => errors.push(err.message));
        await syntheticDevices(page);
        await page.goto(service.url + '/#invite=' + randomUUID() + '.' + secret());
        assert.equal(await page.evaluate(() => navigator.mediaDevices?.synthetic), true);
        await page.evaluate(source);
        await page.waitForSelector('#mac:visible');
        const inspect = async (phase) => {
          const violations = await page.evaluate(async () => {
            const nodes = [...document.querySelectorAll('button,a,input')].filter((e) => e.getClientRects().length);
            const issues = nodes
              .filter(
                (e) =>
                  e.getBoundingClientRect().right > innerWidth + 1 ||
                  e.getBoundingClientRect().left < -1 ||
                  (e.scrollWidth > e.clientWidth + 1 && e.tagName === 'BUTTON'),
              )
              .map((e) => e.id);
            if (document.documentElement.scrollWidth > innerWidth + 1) issues.push('horizontal');
            return issues.concat(
              (
                await axe.run(document, {
                  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
                })
              ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
            );
          });
          assert.deepEqual(violations, [], [name, width, phase, JSON.stringify(violations)].join(' '));
          if (output)
            await page.screenshot({
              path: join(output, name + '-' + width + '-' + phase + '.png'),
              fullPage: true,
            });
        };
        assert.equal(await page.isDisabled('#join'), true);
        await inspect('entry');
        await page.fill('#name', 'Kira');
        await page.uncheck('#camera');
        await page.focus('#check');
        await page.keyboard.press('Enter');
        await page
          .waitForFunction(() => document.querySelector('#meter').value > -60)
          .catch(async (e) => {
            console.log(
              name,
              await page.evaluate(() => ({
                detail: document.querySelector('#previewError').textContent,
                signal: document.querySelector('#meter').getAttribute('aria-valuetext'),
                source: document
                  .querySelector('#self')
                  .srcObject?.getTracks()
                  .map((t) => [t.kind, t.readyState, t.muted]),
                hidden: document.querySelector('#level').hidden,
              })),
              errors,
            );
            throw e;
          });
        assert.equal(
          await page.evaluate(() => document.querySelector('#self').srcObject.getVideoTracks().length),
          0,
        );
        await inspect('mic');
        await page.click('#join');
        assert.equal(await page.isVisible('#room'), false);
        await page.click('#check');
        assert.equal(await page.isDisabled('#join'), true);
        assert.equal(await page.isVisible('#level'), false);
        await page.check('#camera');
        await page.click('#check');
        await page.waitForFunction(() => document.querySelector('#self').videoWidth > 0);
        await inspect('video');
        await page.click('#check');
        assert.deepEqual(bad, []);
        assert.deepEqual(errors, []);
        console.log(
          'PASS',
          name,
          width,
          'px, Vorschau, Audio ohne Kamera, Pegel, Tastatur, Zustimmung, drei axe-Prüfungen.',
        );
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
  assert.equal(service.store.list('SELECT * FROM members').length, 0);
} finally {
  await service.close();
  rmSync(dir, { recursive: true });
}
