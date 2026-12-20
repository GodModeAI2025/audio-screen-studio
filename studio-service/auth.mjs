import { createRemoteJWKSet, jwtVerify } from 'jose';
import { secret, digest, clean, check } from './store.mjs';

export const callback = 'de.godmodeai.aufnahmestudio:/oauth';
export function endpoint(raw) {
  const u = new URL(raw);
  if (
    u.username ||
    u.password ||
    u.hash ||
    !(
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname))
    )
  )
    throw Error('Für externe Dienste ist HTTPS erforderlich.');
  return u;
}
export class Access {
  constructor(store, { hostKey, oidc, hosts = [], flags = [] }) {
    this.db = store;
    check(
      typeof hostKey === 'string' && /^[A-Za-z0-9._~-]{32,512}$/.test(hostKey),
      400,
      'STUDIO_KEY benötigt 32 bis 512 URL-sichere Zeichen.',
    );
    this.key = digest(hostKey);
    this.flags = flags.filter((f) => ['screen', 'planner', 'assistant', 'editor'].includes(f));
    this.hosts = new Set(hosts);
    this.oidc = oidc;
    if (oidc) {
      for (const field of ['issuer', 'authorization', 'token', 'jwks']) endpoint(oidc[field]);
      this.keys = createRemoteJWKSet(new URL(oidc.jwks));
    }
  }
  config() {
    const x = this.oidc;
    return { oidc: x ? { issuer: x.issuer, client: x.client, authorization: x.authorization, callback } : null };
  }
  enabled(subject) {
    return subject === 'local:admin' || this.hosts.has(subject);
  }
  owner(m) {
    return this.enabled(this.db.one('SELECT owner FROM rooms WHERE id=?', m.room).owner);
  }
  account(token) {
    if (digest(token) === this.key) return 'local:admin';
    const row = this.db.one('SELECT subject FROM login WHERE session=? AND expires>?', digest(token), Date.now());
    return check(row, 401, 'Sitzung abgelaufen. Erneut anmelden.').subject;
  }
  logout(token) {
    this.db.run('DELETE FROM login WHERE session=?', digest(token));
    return { ok: true };
  }
  plan(token) {
    const who = this.account(token),
      host = this.enabled(who);
    return { host, flags: host ? this.flags : [], plan: host ? 'Studio' : 'Gast' };
  }
  async login(a) {
    const cfg = check(this.oidc, 403, 'Für diesen Dienst ist keine Anmeldung eingerichtet.');
    const code = clean(a.code, 4096),
      verifier = clean(a.verifier, 128),
      nonce = clean(a.nonce, 256);
    check(/^[\w.~-]{43,128}$/.test(verifier) && nonce.length >= 32);
    const reply = await fetch(cfg.token, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        redirect_uri: callback,
        client_id: cfg.client,
        ...(cfg.clientSecret ? { client_secret: cfg.clientSecret } : {}),
      }),
    });
    check(reply.ok, 401, 'Anmeldung abgelehnt.');
    const { id_token } = await reply.json();
    let claims;
    try {
      ({ payload: claims } = await jwtVerify(id_token, this.keys, {
        issuer: cfg.issuer,
        audience: cfg.client,
        algorithms: ['RS256', 'ES256', 'EdDSA'],
        requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
        maxTokenAge: '10m',
      }));
    } catch {
      check(false, 401, 'Anmeldung konnte nicht bestätigt werden.');
    }
    check(
      claims.nonce === nonce &&
        (!Array.isArray(claims.aud) || claims.aud.length < 2 || claims.azp === cfg.client) &&
        (!claims.azp || claims.azp === cfg.client),
      401,
    );
    const token = secret(),
      expires = Math.min(claims.exp * 1000, Date.now() + 3600000);
    this.db.run('DELETE FROM login WHERE expires<=?', Date.now());
    this.db.run(
      'INSERT INTO login VALUES(?,?,?)',
      digest(token),
      cfg.issuer + '#' + clean(claims.sub, 256),
      expires,
    );
    return { token, expires, ...this.plan(token) };
  }
}
