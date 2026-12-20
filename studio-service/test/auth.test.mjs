import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { secret } from '../store.mjs';
import { serve } from '../main.mjs';
import { callback } from '../auth.mjs';

test('Lokaler Testanbieter, PKCE-Übergabe, Nonce, erlaubter Plan, Abmeldung und Entzug', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-login-'));
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'lokal', alg: 'ES256' };
  const verifier = secret(),
    nonce = secret(),
    client = 'studio-test';
  let issuer,
    app,
    count = 0;
  const provider = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/keys') return res.end(JSON.stringify({ keys: [jwk] }));
    const b = [];
    for await (const part of req) b.push(part);
    const form = new URLSearchParams(Buffer.concat(b).toString());
    if (
      req.url !== '/token' ||
      form.get('code_verifier') !== verifier ||
      form.get('grant_type') !== 'authorization_code' ||
      form.get('client_id') !== client ||
      form.get('redirect_uri') !== callback
    ) {
      res.statusCode = 400;
      return res.end('{}');
    }
    const sub = form.get('code') === 'A' ? 'moderation' : 'gast';
    count++;
    const id_token = await new SignJWT({ nonce })
      .setProtectedHeader({ alg: 'ES256', kid: 'lokal' })
      .setSubject(sub)
      .setIssuedAt()
      .setIssuer(issuer)
      .setAudience(client)
      .setExpirationTime('5m')
      .sign(privateKey);
    res.end(JSON.stringify({ id_token }));
  });
  await new Promise((r) => provider.listen(0, '127.0.0.1', r));
  issuer = 'http://127.0.0.1:' + provider.address().port;
  t.after(async () => {
    await app?.close();
    provider.closeAllConnections();
    provider.close();
    rmSync(dir, { recursive: true });
  });
  const oidc = {
    issuer,
    client,
    authorization: issuer + '/authorize',
    token: issuer + '/token',
    jwks: issuer + '/keys',
  };
  const options = {
    dir,
    hostKey: secret(),
    flags: ['editor', 'planner', 'unknown'],
    oidc,
    hosts: [issuer + '#moderation'],
  };
  app = await serve(options);
  async function req(path, body, token, status = 200) {
    const res = await fetch(app.url + '/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: token ? { Authorization: 'Bearer ' + token } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, status, path);
    return res.json();
  }
  assert.deepEqual((await req('config')).oidc, { issuer, client, authorization: oidc.authorization, callback });
  await req('login', { code: 'A', verifier: secret(), nonce }, null, 401);
  await req('login', { code: 'A', verifier, nonce: secret() }, null, 401);
  const host = await req('login', { code: 'A', verifier, nonce });
  const guest = await req('login', { code: 'B', verifier, nonce });
  assert.equal(count, 3);
  assert.equal(guest.host, false);
  assert.deepEqual(host.flags, ['editor', 'planner']);
  const payload = { name: 'Nia', title: 'Aufnahme' };
  await req('rooms', payload, guest.token, 403);
  await req('logout', {}, guest.token);
  await req('account', null, guest.token, 401);
  const room = await req('rooms', payload, host.token);
  await app.close();
  app = undefined;
  app = await serve({ ...options, hosts: [] });
  assert.equal((await req('account', null, host.token)).host, false);
  await req('rooms', payload, host.token, 403);
  await req('act', { op: 'newInvite' }, room.token, 403);
  app.store.run('UPDATE login SET expires=0');
  await req('account', null, host.token, 401);
});
