import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, statfsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { Archive, Fault, check, secret, chunkLimit, clean } from './store.mjs';
import { Access, endpoint } from './auth.mjs';
import { makeSFU } from './sfu.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
async function getBody(req, binary = false) {
  const blocks = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    check(size <= (binary ? chunkLimit : 16384), 413);
    blocks.push(part);
  }
  if (binary) return Buffer.concat(blocks);
  try {
    const body = JSON.parse(Buffer.concat(blocks));
    if (body && typeof body === 'object') return body;
  } catch {}
  throw new Fault(400, 'JSON erwartet.');
}
export async function serve(cfg) {
  cfg = { ...cfg };
  const store = new Archive(cfg.dir);
  const access = new Access(store, cfg);
  let live;
  const server = createServer({ requestTimeout: 120000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src blob:; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
    );
    const send = (data, mime = 'application/json') => {
      res.setHeader('Content-Type', mime);
      res.end(mime === 'application/json' ? JSON.stringify(data) : data);
    };
    try {
      check(!cfg.origin || !req.headers.origin || req.headers.origin === cfg.origin, 403);
      const path = req.url,
        method = req.method;
      if (path === '/favicon.ico') {
        res.statusCode = 204;
        return res.end();
      }
      if (method === 'GET' && ['/', '/client.js', '/style.css', '/Lizenzen.txt'].includes(path)) {
        const [file, mime] =
          path === '/'
            ? ['index.html', 'text/html; charset=utf-8']
            : path === '/Lizenzen.txt'
              ? ['Lizenzen.txt', 'text/plain; charset=utf-8']
              : path === '/style.css'
                ? ['style.css', 'text/css']
                : ['client.js', 'text/javascript'];
        return send(readFileSync(join(root, 'dist', file)), mime);
      }
      if (method === 'GET' && path === '/v1/config') return send(access.config());
      if (method === 'POST' && path === '/v1/login') return send(await access.login(await getBody(req)));
      if (method === 'POST' && path === '/v1/join') {
        const g = store.join(await getBody(req));
        live.sync(g.room);
        return send(g);
      }
      const token = check(
        /^Bearer ([A-Za-z0-9._~-]{16,512})$/.exec(req.headers.authorization || ''),
        401,
        'Anmeldung erforderlich.',
      )[1];
      if (path === '/v1/account' && method === 'GET') return send(access.plan(token));
      if (path === '/v1/logout' && method === 'POST') return send(access.logout(token));
      if (path === '/v1/rooms' && method === 'POST') {
        const who = access.account(token);
        check(access.enabled(who), 403, 'Der Plan erlaubt kein eigenes Studio.');
        return send(store.create(await getBody(req), who));
      }
      if (path === '/v1/seat' && method === 'GET') {
        // A waiting guest may reopen their own seat without being able to
        // access the archive, chat or the list of admitted participants.
        const m = store.member(token, true);
        return send({ room: m.room, member: m.id });
      }
      const m = store.member(token);
      if (method === 'GET' && path === '/v1/archive') return send(store.takes(m));
      if (method === 'POST' && path === '/v1/act') {
        const a = await getBody(req);
        return send(live.command(m, a));
      }
      if (method === 'POST' && path === '/v1/assets')
        return send(store.asset(m, await getBody(req), access.owner(m)));
      let hit;
      if (method === 'GET' && (hit = /^\/v1\/takes\/([\da-f-]{36})$/i.exec(path)))
        return send(store.details(m, hit[1]));
      if (method === 'POST' && (hit = /^\/v1\/finish\/([\da-f-]{36})$/i.exec(path))) {
        const r = store.finish(m, hit[1], await getBody(req));
        live.sync(m.room);
        return send(r);
      }
      if (
        method === 'PUT' &&
        (hit = /^\/v1\/chunks\/([\da-f-]{36})\/(audio|video|screen|asset)\/(\d+)$/i.exec(path))
      ) {
        const data = await getBody(req, true),
          h = req.headers,
          st = statfsSync(cfg.dir);
        check(
          st.bavail * st.bsize >= (cfg.reserve ?? 2000000000) + 2 * data.length,
          507,
          'Auf dem Server ist zu wenig Speicher verfügbar.',
        );
        return send(
          store.chunk(
            store.member(token),
            hit[1],
            hit[2],
            Number(hit[3]),
            {
              pos: Number(h['x-offset']),
              atUs: Number(h['x-time-us']),
              durationUs: Number(h['x-duration-us']),
              sha: clean(h['x-sha256']),
              format: clean(h['x-format']),
            },
            data,
          ),
        );
      }
      if (
        method === 'GET' &&
        (hit = /^\/v1\/media\/([\da-f-]{36})\/([\da-f-]{36})\/(audio|video|screen|asset)\/(\d+)$/i.exec(path))
      ) {
        const r = store.media(m, hit[1], hit[2], hit[3], Number(hit[4]));
        res.setHeader('X-SHA256', r.sha);
        return send(r.data, 'application/octet-stream');
      }
      throw new Fault(404, 'Pfad nicht gefunden.');
    } catch (e) {
      res.statusCode = e.status || 500;
      if (!(e instanceof Fault)) console.error('Studio-Anfrage fehlgeschlagen', e.code || e.name);
      send({ error: e instanceof Fault ? e.message : 'Anfrage fehlgeschlagen. Lokale Daten bleiben erhalten.' });
    }
  });
  live = await makeSFU(server, store, access, cfg);
  await new Promise((ok, no) => {
    server.once('error', no);
    server.listen(cfg.port ?? 0, cfg.bind || '127.0.0.1', ok);
  });
  const url = cfg.origin || 'http://127.0.0.1:' + server.address().port;
  cfg.origin = url;
  return {
    store,
    url,
    port: server.address().port,
    close: async () => {
      live.close();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      store.db.close();
    },
  };
}
export function configuration(env) {
  const dir = resolve(env.STUDIO_DATA || join(homedir(), '.aufnahmestudio', 'service'));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const bind = env.STUDIO_BIND || '127.0.0.1',
    mediaIP = env.STUDIO_MEDIA_IP || '127.0.0.1';
  const origin = env.STUDIO_ORIGIN ? endpoint(env.STUDIO_ORIGIN).origin : undefined;
  const external =
    bind !== '127.0.0.1' || mediaIP !== '127.0.0.1' || !!origin || !!env.STUDIO_MEDIA_V6 || !!env.STUDIO_ANNOUNCE;
  if (external && (!origin?.startsWith('https://') || !env.STUDIO_KEY || mediaIP === '127.0.0.1'))
    throw Error('Externer Betrieb erfordert STUDIO_ORIGIN mit HTTPS, STUDIO_MEDIA_IP und STUDIO_KEY.');
  const file = join(dir, 'host.key');
  let hostKey = env.STUDIO_KEY;
  if (!hostKey) {
    try {
      hostKey = readFileSync(file, 'utf8').trim();
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      hostKey = secret();
      writeFileSync(file, hostKey, { mode: 0o600, flag: 'wx' });
    }
    console.log('Lokaler Zugangsschlüssel in ' + file);
  }
  const oidc = env.STUDIO_OIDC ? JSON.parse(readFileSync(env.STUDIO_OIDC, 'utf8')) : null;
  return {
    hostKey,
    dir,
    bind,
    mediaIP,
    origin,
    oidc,
    hosts: oidc?.hosts || [],
    announcedAddress: env.STUDIO_ANNOUNCE,
    mediaV6: env.STUDIO_MEDIA_V6,
    announceV6: env.STUDIO_ANNOUNCE_V6,
    port: Number(env.STUDIO_PORT || 8787),
    mediaPort: Number(env.STUDIO_MEDIA_PORT || 44444),
    flags: (env.STUDIO_FLAGS ?? 'editor,screen,planner,assistant').split(','),
  };
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.umask(0o077);
  const app = await serve(configuration(process.env));
  console.log('AufnahmeStudio · ' + app.url);
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => app.close());
}
