// Optional browser seat. Persist handed-off media before attempting the network.
// A MediaRecorder blob is a byte range of a single stream, never an independent movie.
import { recordingFrames } from './framing.js';
let connection;
function db() {
  return (connection ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('aufnahmestudio-sitz', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('takes', { keyPath: 'key' });
      req.result.createObjectStore('parts', { keyPath: ['key', 'track', 'seq'] });
    };
    req.onblocked = () => reject(Error('Speicher wird von einem anderen Fenster blockiert.'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}
async function txn(name, mode, fn) {
  const database = await db();
  return new Promise((ok, no) => {
    const transaction = database.transaction(name, mode);
    const req = fn(transaction.objectStore(name));
    transaction.oncomplete = () => ok(req.result);
    transaction.onabort = transaction.onerror = () =>
      no(transaction.error || Error('Der lokale Speicher ist nicht verfügbar.'));
  });
}
const save = (name, p) => txn(name, 'readwrite', (s) => s.put(p));
const get = (name, k) => txn(name, 'readonly', (s) => s.get(k));
const hash = async (b) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');

export class Recorder {
  constructor(member, api, status, recovery = null) {
    this.recovery = recovery;
    this.member = member;
    this.api = api;
    this.status = status;
    this.streams = new Map();
    this.queue = Promise.resolve();
    this.live = null;
  }
  static async history() {
    return txn('takes', 'readonly', (s) => s.getAll());
  }
  // This is a local lookup key, never an access token. Keep it separate
  // from the wrapped credential, which is erased after confirmation.
  static async scope(room, invitation) {
    return hash(new TextEncoder().encode(JSON.stringify([location.origin, room, invitation])));
  }
  static async forget(t) {
    const database = await db();
    return new Promise((ok, no) => {
      const x = database.transaction(['takes', 'parts'], 'readwrite');
      const takes = x.objectStore('takes'),
        parts = x.objectStore('parts'),
        row = takes.get(t.key);
      let deleted = false;
      row.onsuccess = () => {
        const saved = row.result;
        if (
          !saved ||
          !saved.complete ||
          !saved.closed ||
          saved.member !== t.member ||
          saved.id !== t.id ||
          saved.scope !== t.scope
        )
          return;
        // Bound by the full take key. Never delete another seat or recording.
        parts.delete(IDBKeyRange.bound([t.key, '', 0], [t.key, '\uffff', Number.MAX_SAFE_INTEGER]));
        takes.delete(t.key);
        deleted = true;
      };
      x.oncomplete = () => ok(deleted);
      x.onabort = () => no(x.error || Error('Die lokale Kopie konnte nicht entfernt werden.'));
    });
  }
  async restore() {
    const list = await Recorder.history();
    this.own = list.filter((t) => t.member === this.member);
    for (const t of this.own) {
      if (!t.closed) {
        // A reload cannot recreate frames that were never delivered by MediaRecorder.
        t.interrupted = true;
        t.closed = true;
        t.stopPending = true;
        await save('takes', t);
      }
    }
    if (this.own.some((t) => !t.complete)) void this.flush();
    else this.describe();
  }
  async begin(active, sources, delta = 0) {
    if (this.live || this.own.some((t) => t.id === active.id)) return;
    const t = {
      key: this.member + '.' + active.id,
      id: active.id,
      member: this.member,
      created: Date.now(),
      recovery: this.recovery,
      scope: this.scope,
      title: active.title,
      started: performance.now(),
      parts: {},
      closed: false,
      complete: false,
      interrupted: false,
      delta: Math.max(0, delta),
    };
    await save('takes', t);
    this.live = t;
    this.own.push(t);
    try {
      for (const [name, track] of sources) this.capture(name, track);
    } catch (error) {
      await this.stop(true);
      throw error;
    }
  }
  capture(name, track) {
    const t = this.live;
    if (!t || this.streams.has(name)) return;
    if (t.parts[name]) throw Error('Diese Spur ist bereits beendet. Starte dafür eine neue Aufnahme.');
    const formats =
      name === 'audio'
        ? ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus']
        : ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp8'];
    const mimeType = formats.find((x) => MediaRecorder.isTypeSupported(x));
    if (!mimeType)
      throw Error('Dieses Aufnahmeformat fehlt im Browser. Öffne den Link in einem aktuellen Browser.');
    const source = recordingFrames(track, () => {
      t.interrupted = true;
      this.status('Die Bildspur wurde unterbrochen. Die gesicherten Abschnitte bleiben erhalten.', 'fatal');
    });
    let rec;
    try {
      rec = new MediaRecorder(new MediaStream([source.track]), {
        mimeType,
        ...(name === 'audio'
          ? { audioBitsPerSecond: 192000 }
          : { videoBitsPerSecond: 7000000, videoKeyFrameIntervalDuration: 900 }),
      });
    } catch (error) {
      source.release();
      throw error;
    }
    const p = (t.parts[name] = {
      n: 0,
      bytes: 0,
      sent: 0,
      end: Math.round((performance.now() - t.started + t.delta) * 1000),
      format: mimeType.includes('webm') ? (name === 'audio' ? 'weba' : 'webm') : name === 'audio' ? 'm4a' : 'mp4',
    });
    let stopped;
    const done = new Promise((r) => (stopped = r));
    this.streams.set(name, { rec, done });
    rec.ondataavailable = (ev) => {
      if (!ev.data.size) return;
      const end = Math.round((performance.now() - t.started + t.delta) * 1000);
      this.queue = this.queue
        .then(async () => {
          const step = 4 * 1024 * 1024;
          for (let i = 0; i < ev.data.size; i += step) {
            const data = await ev.data.slice(i, i + step).arrayBuffer();
            const part = {
              key: t.key,
              track: name,
              seq: p.n,
              sha: await hash(data),
              format: p.format,
              pos: p.bytes,
              at: p.end,
              duration: i + step >= ev.data.size ? Math.max(0, end - p.end) : 0,
              data,
            };
            const database = await db();
            await new Promise((ok, no) => {
              const x = database.transaction(['takes', 'parts'], 'readwrite');
              x.objectStore('parts').add(part);
              p.end += part.duration;
              p.bytes += data.byteLength;
              p.n++;
              x.objectStore('takes').put(t);
              x.oncomplete = ok;
              x.onabort = () => {
                p.end -= part.duration;
                p.bytes -= data.byteLength;
                p.n--;
                no(x.error);
              };
            });
          }
          void this.flush();
        })
        .catch((e) => {
          t.interrupted = true;
          this.status('Speicherfehler. Aufnahme unvollständig. ' + e.message, 'fatal');
        });
    };
    rec.onstop = () => {
      source.release();
      this.streams.delete(name);
      stopped();
    };
    rec.onerror = () => {
      t.interrupted = true;
      this.status('Aufnahmefehler bei ' + name + '.', 'fatal');
    };
    try {
      rec.start(1000);
    } catch (error) {
      source.release();
      this.streams.delete(name);
      delete t.parts[name];
      stopped();
      throw error;
    }
  }
  async stopLane(name) {
    const s = this.streams.get(name);
    if (!s) return;
    if (s.rec.state !== 'inactive') s.rec.stop();
    await s.done;
  }
  async stop(interrupted = false) {
    const t = this.live;
    if (!t) return;
    this.live = null;
    await Promise.all([...this.streams.keys()].map((k) => this.stopLane(k)));
    await this.queue;
    t.closed = true;
    // A very fast stop, a revoked device or a failed encoder can produce zero
    // bytes. Settle the incomplete seat so the other tracks remain usable.
    t.interrupted ||= interrupted || !t.parts.audio?.n || Object.values(t.parts).some((p) => !p.n);
    t.stopPending = !!t.interrupted;
    await save('takes', t);
    void this.flush();
  }
  async flush() {
    if (this.busy || !this.own) return;
    this.busy = true;
    try {
      for (const t of this.own) {
        if (t.complete) continue;
        if (t.stopPending) {
          const record = await this.api('takes/' + t.id);
          if (record.stop === null) await this.api('act', { op: 'stop', take: t.id });
          t.stopPending = false;
          await save('takes', t);
        }
        for (const [name, p] of Object.entries(t.parts)) {
          while (p.sent < p.n) {
            const part = await get('parts', [t.key, name, p.sent]);
            const receipt = await this.api('chunks/' + t.id + '/' + name + '/' + p.sent, part.data, {
              'X-Format': p.format,
              'X-Time-Us': part.at,
              'X-Duration-Us': part.duration,
              'X-Offset': part.pos,
              'X-SHA256': part.sha,
            });
            if (receipt.seq !== p.sent || receipt.sha !== part.sha || receipt.bytes !== part.data.byteLength)
              throw Error('Bestätigung stimmt nicht.');
            p.sent++;
            await save('takes', t);
          }
        }
        const all = Object.entries(t.parts).filter(([, p]) => p.n);
        if (t.closed && (all.length || t.interrupted) && all.every(([, p]) => p.n === p.sent)) {
          const r = await this.api('finish/' + t.id, {
            tracks: all.map(([track, p]) => ({ track, n: p.n, bytes: p.bytes })),
            interrupted: t.interrupted,
          });
          if (!r.complete) throw Error('Abschluss noch offen.');
          t.complete = true;
          delete t.recovery;
          try {
            await save('takes', t);
          } catch (error) {
            t.complete = false;
            throw error;
          }
        }
      }
      this.describe();
    } catch {
      this.status('Lokale Sicherung bleibt hier. Die Übertragung wird erneut versucht.');
    } finally {
      this.busy = false;
    }
  }
  describe() {
    const t = this.own.find((t) => !t.complete) ?? this.own.at(-1);
    if (!t) return;
    const num = (key) => Object.values(t.parts).reduce((a, p) => a + p[key], 0);
    this.status(
      (t.interrupted ? 'Unterbrochen · ' : '') +
        (t.complete ? 'Empfang bestätigt' : num('sent') + ' von ' + num('n') + ' Abschnitten bestätigt'),
    );
  }
  async copies(t) {
    const result = [];
    for (const [name, p] of Object.entries(t.parts)) {
      const blocks = [];
      for (let i = 0; i < p.n; i++) blocks.push((await get('parts', [t.key, name, i])).data);
      if (blocks.length) result.push([name + '.' + p.format, new Blob(blocks)]);
    }
    return result;
  }
}
