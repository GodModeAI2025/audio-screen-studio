// Standalone Playwright check. Native link targets are intercepted locally.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const pw = require('playwright');
const root = path.join(__dirname, '..');
const source = path.join(root, 'index.html');
const slug = fs.readFileSync(source, 'utf8').match(/href="https:\/\/github\.com\/GodModeAI2025\/([\w-]+)"/)[1];
const base = 'https://github.com/GodModeAI2025/' + slug;
const live = process.argv.includes('--pages');
const kind = process.argv[2] || 'chromium';
const norm = s => s.replace(/\r\n/g, '\n').trim();
const sha = data => createHash('sha256').update(data).digest('hex');
const digest = sha(fs.readFileSync(source));
const licenseFile = fs.existsSync(path.join(root, 'LICENSE')) ? 'LICENSE' : 'THIRD_PARTY.txt';
const read = f => norm(fs.readFileSync(path.join(root, f), 'utf8'));

async function view(browser, width, colorScheme) {
  const mobile = width < 500;
  const ctx = await browser.newContext({
    viewport: { width, height: mobile ? 736 : 830 }, colorScheme,
    hasTouch: mobile, isMobile: mobile, offline: !live,
    reducedMotion: 'reduce', serviceWorkers: 'block'
  });
  const errors = [], external = [], links = [];
  const page = await ctx.newPage();
  const address = live ? 'https://godmodeai2025.github.io/' + slug + '/' : pathToFileURL(source).href;
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  page.on('websocket', () => external.push('websocket'));
  ctx.on('request', req => {
    if (/^https?:/.test(req.url()) && req.url() !== address && !links.includes(req.url())) external.push(req.url());
  });
  const response = await page.goto(address);
  if (live) {
    assert.equal(response.status(), 200);
    assert.equal(sha(await response.body()), digest, 'Unterschied zur lokalen HTML-Datei');
  }
  const launcher = page.getByRole('button', {name:'Quellen & Lizenzen', exact:true});
  const box = page.getByRole('dialog', {name:'Quellen & Lizenzen', exact:true});
  await launcher.waitFor();
  assert.equal(await launcher.count(), 1);
  await launcher.scrollIntoViewIfNeeded();
  const trigger = await launcher.boundingBox();
  assert(trigger && trigger.height >= 43.9 && trigger.x >= -1 && trigger.x + trigger.width <= width + 1);
  if (mobile) await launcher.tap();
  else {
    await launcher.focus();
    await page.keyboard.press('Enter');
  }
  await box.waitFor();
  const close = box.getByRole('button', {name:'Quellen und Lizenzen schließen'});
  assert(await close.evaluate(el => document.activeElement === el));
  assert.equal(await box.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
    el.querySelector('.src-scroll').scrollWidth <= el.querySelector('.src-scroll').clientWidth + 1), true);
  const a = await box.getByRole('link').evaluateAll(anchors => anchors.map(el =>
    [el.href, el.target, el.rel, el.textContent.trim()]));
  assert(a.length >= 2 && a.every(([href, target, rel, name]) =>
    href.startsWith('https://') && target === '_blank' && rel.includes('noreferrer') &&
    rel.includes('noopener') && name));
  const destination = base + '/blob/main/docs/QUELLEN.md';
  assert(a.some(([u]) => u === destination));
  assert(read('docs/QUELLEN.md').includes('GitHub'));
  const viewed = [];
  for (const part of await box.locator('details[data-src]').all()) {
    const name = await part.getAttribute('data-src');
    const summary = part.locator('summary');
    if (mobile) await summary.tap();
    else {
      await summary.focus();
      await page.keyboard.press('Space');
    }
    const pre = part.locator('pre');
    await pre.waitFor();
    await page.waitForFunction(id => document.querySelector('#sourceInfo details[data-src="' + id + '"] pre').textContent.length > 200, name);
    const value = norm(await pre.textContent());
    if (name === 'third-party' || name === 'sourceMIT') assert.equal(sha(value), sha(read(licenseFile)));
    if (name === 'sourceRelay') assert.equal(sha(value),sha(read('docs/RELAY-NOTICES.txt')));
    if (name === 'sourceNoble') assert.equal(sha(value),sha(read('docs/NOBLE-LIZENZEN.txt')));
    if (name === 'pdfLicense' || name === 'sourceICC') assert(read('docs/PDF-LIZENZEN.txt').includes(value));
    if (name === 'sourceLame') assert(value.includes(read('docs/lamejs/LGPL-3.0-only.txt')));
    if (name === 'sourceGpl') assert.equal(sha(value),sha(read('docs/lamejs/GPL-3.0-only.txt')));
    if (slug === 'schachsalon' && name === 'third-party') assert(/chess-openings[^]*CC0 1.0 Universal/.test(value));
    assert(await pre.evaluate(el => el.clientWidth > 100 && el.scrollWidth <= el.clientWidth + 1));
    await summary.click();
    assert.equal(await pre.isVisible(), false);
    viewed.push({ name, sha256:sha(value) });
  }
  assert(viewed.length > 0);
  await page.keyboard.press('Escape');
  await box.waitFor({state:'hidden'});
  assert(await launcher.evaluate(el => document.activeElement === el));
  await launcher.click();
  await box.waitFor();
  assert.equal(await box.locator('details[open]').count(), 0);
  await ctx.route(destination, route => {
    links.push(route.request().url());
    return route.fulfill({ contentType:'text/html', body:'<title>Lokale Zielkontrolle</title>' });
  });
  // Confirm the link without opening a network connection to GitHub.
  links.push(destination);
  const popup = page.waitForEvent('popup');
  await box.getByRole('link', {name:'Alle Quellen im Projekt', exact:true}).click();
  const doc = await popup;
  await doc.waitForLoadState();
  assert.equal(doc.url(), destination);
  assert.equal(await doc.title(), 'Lokale Zielkontrolle');
  assert.equal(await doc.evaluate(() => window.opener), null);
  await doc.close();
  await page.bringToFront();
  if (mobile) await close.tap();
  else await close.click();
  await box.waitFor({state:'hidden'});
  assert(await launcher.evaluate(el => document.activeElement === el));
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(JSON.stringify({ slug, digest, live, kind, width, colorScheme, links:a.length, viewed, closed:true, external }));
  await ctx.close();
}
(async()=>{
  const browser = await pw[kind].launch(kind==='chromium' && process.env.CHROMIUM_PATH ?
    { executablePath:process.env.CHROMIUM_PATH } : {});
  try {
    await view(browser, 320, 'light');
    await view(browser, 1360, 'dark');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
