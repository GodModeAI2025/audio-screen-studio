import * as mediasoup from 'mediasoup';
import { WebSocketServer } from 'ws';
import { check, clean, Fault } from './store.mjs';

const codecs = [
  { kind: 'audio', mimeType: 'audio/opus', clockRate: 48000, channels: 2 },
  { kind: 'video', mimeType: 'video/VP8', clockRate: 90000 },
  {
    kind: 'video',
    mimeType: 'video/H264',
    clockRate: 90000,
    parameters: {
      'level-asymmetry-allowed': 1,
      'packetization-mode': 1,
      'profile-level-id': '42e01f',
    },
  },
];
function send(socket, data) {
  if (socket.readyState !== 1) return;
  if (socket.bufferedAmount > 1024 * 1024) return socket.terminate();
  socket.send(JSON.stringify(data));
}
export async function makeSFU(server, store, access, cfg) {
  const worker = await mediasoup.createWorker({ logLevel: 'error' });
  const info = {
    ip: cfg.mediaIP || '127.0.0.1',
    ...(cfg.announcedAddress ? { announcedAddress: cfg.announcedAddress } : {}),
  };
  // WKWebView and Chromium on the same Mac can select different IP families.
  // Never broaden a loopback-only server to an external interface.
  const addresses = [info];
  if (info.ip === '127.0.0.1' && !info.announcedAddress) addresses.push({ ip: '::1', flags: { ipv6Only: true } });
  else if (cfg.mediaV6)
    addresses.push({
      ip: cfg.mediaV6,
      flags: { ipv6Only: true },
      ...(cfg.announceV6 ? { announcedAddress: cfg.announceV6 } : {}),
    });
  const media = await worker.createWebRtcServer({
    listenInfos: addresses.flatMap((a) =>
      ['udp', 'tcp'].map((protocol) => ({ protocol, ...a, port: cfg.mediaPort || 0 })),
    ),
  });
  const links = new Map(),
    rooms = new Map();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin;
    if (req.url !== '/v1/signal' || (origin && origin !== 'null' && origin !== cfg.origin && origin !== 'file://'))
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws));
  });
  const online = (room) =>
    new Set([...links.values()].filter((l) => l.room === room && l.ws.readyState === 1).map((l) => l.id));
  const sources = new Map();
  function tell(room, packet, except) {
    for (const l of links.values()) if (l.room === room && l.id !== except && l.admitted) send(l.ws, packet);
  }
  // A socket alone proves neither live sound nor a working return path.
  function mediaReady(l) {
    if (!l?.admitted || l.ws.readyState !== 1) return false;
    const up = (direction) =>
      [...l.transports.values()].some(
        (t) =>
          t.appData.direction === direction &&
          !t.closed &&
          t.dtlsState === 'connected' &&
          ['completed', 'connected'].includes(t.iceState),
      );
    const tracks = [...l.producers.values()];
    if (
      !up('send') ||
      !tracks.some((t) => t.kind === 'audio') ||
      !tracks.every((t) => t.appData.flowing && !t.closed)
    )
      return false;
    const incoming = list(l);
    return (
      !incoming.length ||
      (up('recv') &&
        incoming.every((s) =>
          [...l.consumers.values()].some(
            (c) => c.producerId === s.id && c.appData.flowing && !c.closed && !c.paused,
          ),
        ))
    );
  }
  function command(m, a) {
    if (a.op === 'start') {
      const members = store.state(m, online(m.room)).people;
      check(
        members?.filter((p) => p.admitted).every((p) => mediaReady(links.get(p.id))),
        409,
        'Warte auf die Medienverbindung aller Teilnehmenden.',
      );
    }
    const result = store.act(m, a, online(m.room), access.owner(m));
    sync(m.room);
    return result;
  }
  function firstPacket(track, l, kind) {
    async function sample() {
      if (track.closed || links.get(l.id) !== l) return;
      try {
        const stats = await track.getStats();
        if (stats.some((s) => s.type === kind && s.packetCount > 0)) {
          track.appData.flowing = true;
          if (!track.closed && links.get(l.id) === l) sync(l.room);
          return;
        }
      } catch {
        if (track.closed) return;
      }
      setTimeout(sample, 330).unref();
    }
    setTimeout(sample, 120).unref();
  }
  function sync(room) {
    for (const l of links.values())
      if (l.room === room) {
        try {
          const m = store.member(l.token, true);
          l.admitted = m.admitted;
          const data = store.state(m, online(room));
          if (!data.waiting) {
            data.flags = access.owner(m) ? access.flags : [];
            for (const person of data.people) person.mediaReady = mediaReady(links.get(person.id));
          }
          send(l.ws, { event: 'state', data });
        } catch {
          l.ws.close(4003, 'Entfernt');
        }
      }
  }
  function list(l) {
    return [...sources.values()].filter((x) => x.room === l.room && x.member !== l.id).map((x) => x.meta);
  }
  function drop(l) {
    for (const t of l.transports.values()) t.close();
    l.transports.clear();
    if (links.get(l.id) === l) {
      links.delete(l.id);
      if (!online(l.room).size) {
        const router = rooms.get(l.room);
        rooms.delete(l.room);
        router?.then((r) => r.close()).catch(() => {});
      }
      sync(l.room);
    }
  }
  function still(l) {
    check(links.get(l.id) === l && l.ws.readyState === 1, 409, 'Die Verbindung wurde ersetzt.');
  }
  async function rpc(l, op, b) {
    still(l);
    if (op === 'clock') {
      store.member(l.token, true);
      return { serverTime: Date.now() };
    }
    const m = store.member(l.token);
    if (op === 'act') {
      return command(m, b);
    }
    if (!rooms.has(l.room)) rooms.set(l.room, worker.createRouter({ mediaCodecs: codecs }));
    const router = await rooms.get(l.room);
    still(l);
    switch (op) {
      case 'capabilities':
        return router.rtpCapabilities;
      case 'list':
        return list(l);
      case 'transport': {
        check(['send', 'recv'].includes(b.direction) && l.transports.size < 2);
        const t = await router.createWebRtcTransport({
          webRtcServer: media,
          appData: { direction: b.direction },
          enableUdp: true,
          enableTcp: true,
          preferUdp: true,
          initialAvailableOutgoingBitrate: 2500000,
        });
        if (links.get(l.id) !== l) {
          t.close();
          throw new Fault(409, 'Getrennt.');
        }
        l.transports.set(t.id, t);
        cfg.transportProbe?.(t, m.role);
        t.on('icestatechange', () => sync(l.room));
        t.on('dtlsstatechange', (s) => {
          if (s === 'closed' || s === 'failed') l.ws.close(4011, 'Medienverbindung verloren');
          else sync(l.room);
        });
        return {
          id: t.id,
          iceParameters: t.iceParameters,
          iceCandidates: t.iceCandidates,
          dtlsParameters: t.dtlsParameters,
        };
      }
      case 'connect':
        await check(l.transports.get(b.id)).connect({ dtlsParameters: b.dtlsParameters });
        return {};
      case 'produce': {
        const t = check(l.transports.get(b.id)),
          track = clean(b.track, 12);
        check(
          t.appData.direction === 'send' &&
            ['audio', 'video', 'screen'].includes(track) &&
            (track === 'audio' ? 'audio' : 'video') === b.kind &&
            !Array.from(l.producers.values()).some((p) => p.appData.track === track),
        );
        if (track === 'screen') check(access.flags.includes('screen') && access.owner(m), 403);
        const p = await t.produce({ kind: b.kind, rtpParameters: b.rtpParameters, appData: { track } });
        if (links.get(l.id) !== l) {
          p.close();
          throw new Fault(409, 'Getrennt.');
        }
        const meta = { member: l.id, id: p.id, name: m.name, track };
        sources.set(p.id, { room: l.room, member: l.id, meta });
        l.producers.set(p.id, p);
        p.observer.once('close', () => {
          l.producers.delete(p.id);
          sources.delete(p.id);
          tell(l.room, { event: 'removed', data: meta }, l.id);
          if (links.get(l.id) === l) sync(l.room);
        });
        tell(l.room, { event: 'added', data: meta }, l.id);
        sync(l.room);
        firstPacket(p, l, 'inbound-rtp');
        return { id: p.id };
      }
      case 'unpublish':
        l.producers.get(b.id)?.close();
        return {};
      case 'consume': {
        const t = check(l.transports.get(b.id)),
          s = check(sources.get(b.producerId), 404);
        check(
          s.room === l.room && s.member !== l.id && t.appData.direction === 'recv' && l.consumers.size < 12,
          403,
        );
        check(
          router.canConsume({ producerId: b.producerId, rtpCapabilities: b.rtpCapabilities }),
          409,
          'Dieses Medienformat ist nicht verfügbar.',
        );
        const c = await t.consume({ producerId: b.producerId, rtpCapabilities: b.rtpCapabilities, paused: true });
        l.consumers.set(c.id, c);
        c.observer.once('close', () => l.consumers.delete(c.id));
        firstPacket(c, l, 'outbound-rtp');
        return { id: c.id, producerId: c.producerId, kind: c.kind, rtpParameters: c.rtpParameters };
      }
      case 'resume':
        await check(l.consumers.get(b.id), 404).resume();
        return {};
      default:
        throw new Fault(400, 'Unbekannte Anforderung.');
    }
  }
  sockets.on('connection', (ws) => {
    let link,
      alive = true,
      chain = Promise.resolve();
    const hello = setTimeout(() => ws.terminate(), 8000);
    const pulse = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 6500);
    ws.on('pong', () => (alive = true));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearInterval(pulse);
      clearTimeout(hello);
      if (link) drop(link);
    });
    ws.on('message', (raw) => {
      chain = chain.then(async () => {
        if (ws.readyState !== 1) return;
        let id, operation;
        try {
          const msg = JSON.parse(raw);
          operation = msg.op;
          id = msg.id;
          check(Number.isSafeInteger(id) && msg.data && typeof msg.data === 'object');
          if (!link) {
            check(msg.op === 'auth', 401);
            const token = clean(msg.data.token, 96),
              m = store.member(token, true);
            clearTimeout(hello);
            link = { ...m, ws, token, transports: new Map(), producers: new Map(), consumers: new Map() };
            const old = links.get(m.id);
            links.set(m.id, link);
            if (old) {
              drop(old);
              old.ws.close(4009, 'Anderes Fenster aktiv');
            }
            send(ws, { id, result: { id: m.id, serverTime: Date.now() } });
            sync(m.room);
          } else {
            send(ws, { id, result: await rpc(link, msg.op, msg.data) });
          }
        } catch (e) {
          cfg.onRefusal?.(operation, e.status || 400);
          send(ws, {
            id,
            error: e instanceof Fault ? e.message : 'Verbindung konnte nicht hergestellt werden.',
            code: e.status || 400,
          });
          if (!link) ws.close(4003);
        }
      });
    });
  });
  worker.once('died', () => {
    for (const ws of sockets.clients) ws.terminate();
    server.close();
    process.exitCode = 1;
  });
  return {
    sync,
    command,
    close() {
      for (const l of links.values()) drop(l);
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
      worker.close();
    },
  };
}
