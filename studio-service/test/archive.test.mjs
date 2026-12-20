import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Archive, secret, digest } from '../store.mjs';
import { serve } from '../main.mjs';

test('Verlorene Quittung, Neustart, Reihenfolge, Ablehnung, privater Zugriff', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-archiv-'));
  let store = new Archive(dir);
  t.after(() => {
    store.db.close();
    rmSync(dir, { recursive: true });
  });
  const host = store.create({ name: 'Anna', title: 'Klangbild' }, 'local:admin');
  const guest = store.join({ ...host, name: 'Max' });
  const stranger = store.create({ name: 'Lea', title: 'Zweiter Raum' }, 'local:admin');
  const H = store.member(host.token),
    online = new Set([host.member, guest.member]);
  assert.throws(() => store.member(guest.token));
  assert.equal(store.state(store.member(guest.token, true), online).people, undefined);
  store.act(H, { op: 'admit', id: guest.member }, online, true);
  const G = store.member(guest.token);
  assert.throws(() => store.act(H, { op: 'start' }, online, true));
  for (const m of [H, G]) store.act(m, { op: 'consent', yes: true }, online, true);
  assert.throws(() => store.act(G, { op: 'start' }, online, true));
  assert.throws(() => store.act(G, { op: 'brand', label: 'Gast' }, online, true));
  assert.throws(() => store.act(H, { op: 'brand', label: 'Ohne Plan' }, online, false));
  store.act(H, { op: 'brand', label: 'Meine Marke' }, online, true);
  assert.equal(store.state(G, online).branding, 'Meine Marke');
  assert.throws(() => store.act(H, { op: 'start' }, new Set([H.id]), true));
  const { take } = store.act(H, { op: 'start' }, online, true);
  assert.throws(() => store.act(H, { op: 'remove', id: G.id }, online, true));
  const data = Buffer.from('abc'),
    first = { format: 'wav', atUs: 0, durationUs: 50, pos: 0, sha: digest(data) };
  const put = (m, n, p = first, d = data) => store.chunk(m, take, 'audio', n, p, d);
  const ok = put(G, 0);
  store.db.close();
  store = new Archive(dir);
  assert.deepEqual(put(G, 0), ok);
  assert.throws(() => put(G, 1, { ...first, pos: 3 }, Buffer.from('xxx')));
  assert.throws(() => put(G, 0, { ...first, atUs: 1 }));
  assert.throws(() => put(G, 0, { ...first, sha: digest('xyz') }, Buffer.from('xyz')));
  assert.throws(() => put(G, 2, { ...first, pos: 3 }));
  assert.throws(() => put(G, 1, { ...first, pos: 6 }));
  put(G, 1, { ...first, pos: 3, atUs: 50 });
  put(H, 0);
  const finish = (m, n) => store.finish(m, take, { tracks: [{ track: 'audio', n, bytes: n * 3 }] });
  assert.throws(() => finish(G, 2));
  store.act(H, { op: 'stop', take }, online, false);
  assert.throws(() => finish(G, 1));
  assert.equal(store.state(H, online).people.find((p) => p.id === G.id).pendingMedia, true);
  assert.throws(() => store.act(H, { op: 'remove', id: G.id }, online, true), /Übertragung/);
  assert.equal(store.member(guest.token).id, G.id);
  assert.throws(() => store.media(G, take, H.id, 'audio', 0));
  assert.throws(() => store.details(store.member(stranger.token), take));
  assert.equal(store.details(G, take).chunks.length, 2);
  assert.equal(store.details(H, take).chunks.length, 3);
  assert.equal(finish(G, 2).complete, true);
  assert.equal(store.state(H, online).people.find((p) => p.id === G.id).pendingMedia, false);
  assert.equal(store.details(H, take).complete, false);
  assert.equal(finish(H, 1).complete, true);
  assert.equal(store.details(H, take).complete, true);
  assert.throws(() => put(G, 2, { ...first, pos: 6, atUs: 100 }));
  assert.deepEqual(Buffer.from(store.media(H, take, G.id, 'audio', 1).data), data);
});
test('HTTP-Quittung, Import und geschützter Download nach neuem Dienststart', async (t) => {
  const cfg = { dir: mkdtempSync(join(tmpdir(), 'studio-api-')), hostKey: secret(), flags: ['screen'] };
  let app = await serve(cfg);
  t.after(async () => {
    await app.close();
    rmSync(cfg.dir, { recursive: true });
  });
  async function req(path, token, body, headers = {}, status = 200) {
    const res = await fetch(app.url + '/v1/' + path, {
      method: !body ? 'GET' : Buffer.isBuffer(body) ? 'PUT' : 'POST',
      headers: { Authorization: 'Bearer ' + token, ...headers },
      body: body && (Buffer.isBuffer(body) ? body : JSON.stringify(body)),
    });
    assert.equal(res.status, status, path);
    if (res.status !== 200) return;
    return res.headers.get('content-type').includes('json') ? res.json() : Buffer.from(await res.arrayBuffer());
  }
  await req('account', secret(), null, {}, 401);
  assert.equal((await req('account', cfg.hostKey)).host, true);
  const h = await req('rooms', cfg.hostKey, { title: 'Neu', name: 'Max' });
  const { take } = await req('assets', h.token, { id: randomUUID(), title: 'Import.wav' });
  const data = Buffer.from('Testmaterial'),
    sha = digest(data);
  const upload = () =>
    req('chunks/' + take + '/asset/0', h.token, data, {
      'X-Offset': 0,
      'X-Time-Us': 0,
      'X-Duration-Us': 0,
      'X-Format': 'wav',
      'X-SHA256': sha,
    });
  assert.equal((await upload()).sha, sha);
  await app.close();
  app = await serve(cfg);
  assert.equal((await upload()).sha, sha);
  assert.ok(
    (await req('finish/' + take, h.token, { tracks: [{ track: 'asset', n: 1, bytes: data.length }] })).complete,
  );
  const list = await req('archive', h.token);
  assert.equal(list.length, 1);
  assert.equal(list[0].complete, true);
  assert.deepEqual(await req('media/' + take + '/' + h.member + '/asset/0', h.token), data);
});
test('Bewusstes Beenden eines offenen Gastuploads erhält empfangene Teile und kennzeichnet die Lücke', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-partial-'));
  const store = new Archive(dir);
  t.after(() => {
    store.db.close();
    rmSync(dir, { recursive: true });
  });
  const host = store.create({ name: 'Anna', title: 'Klangbild' }, 'local:admin');
  const guest = store.join({ ...host, name: 'Max' });
  const H = store.member(host.token),
    online = new Set([host.member, guest.member]);
  store.act(H, { op: 'admit', id: guest.member }, online, true);
  const G = store.member(guest.token);
  for (const p of [H, G]) store.act(p, { op: 'consent', yes: true }, online, true);
  const { take } = store.act(H, { op: 'start' }, online, true);
  const data = Buffer.from('abc'),
    first = { format: 'wav', atUs: 0, durationUs: 50, pos: 0, sha: digest(data) };
  for (const p of [H, G]) store.chunk(p, take, 'audio', 0, first, data);
  assert.throws(() => store.act(H, { op: 'remove', id: G.id, finishPartial: true }, online, true));
  store.act(H, { op: 'stop', take }, online, true);
  store.finish(H, take, { tracks: [{ track: 'audio', n: 1, bytes: 3 }] });
  assert.throws(() => store.act(G, { op: 'remove', id: G.id, finishPartial: true }, online, true));
  store.act(H, { op: 'remove', id: G.id, finishPartial: true }, online, true);
  assert.throws(() => store.member(guest.token));
  const result = store.details(H, take);
  assert.equal(result.complete, false);
  assert.equal(result.people.length, 2);
  assert.equal(result.people[1].interrupted, 1);
  assert.equal(result.people[1].complete, 1);
  assert.deepEqual(Buffer.from(store.media(H, take, G.id, 'audio', 0).data), data);
});

test('Gleiche Anzeigenamen unterscheiden, ohne dem Warteraum andere Personen zu zeigen', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-label-'));
  const archive = new Archive(dir);
  t.after(() => {
    archive.db.close();
    rmSync(dir, { recursive: true });
  });
  const host = archive.create({ name: 'Amélie', title: 'Im Park' }, 'local:admin');
  const addGuest = (name) => archive.join({ ...host, name });
  const a = addGuest('Amélie · 2');
  const b = addGuest('Ame\u0301lie');
  const room = archive.state(archive.member(host.token), new Set());
  assert.deepEqual(
    room.people.map((p) => p.name.normalize()),
    ['Amélie', 'Amélie · 2', 'Amélie · 3'],
  );
  for (const seat of [a, b]) {
    const group = archive.state(archive.member(seat.token, true), new Set());
    assert(group.waiting);
    assert(!group.people && !group.chat);
  }
  const long = '🎙'.repeat(24);
  addGuest(long);
  const c = addGuest(long);
  const label = archive.member(c.token, true).name;
  assert(label.endsWith(' · 2') && label.length <= 48 && label.isWellFormed());
});
