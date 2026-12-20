// File and signalling state belong to this deployment. Session secrets never enter SQLite.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const secret = () => randomBytes(32).toString('base64url');
export const digest = (b) => createHash('sha256').update(b).digest('hex');
export class Fault extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function check(value, code = 400, why = 'Ungültige Eingabe') {
  if (!value) throw new Fault(code, why);
  return value;
}
export function clean(value, max = 80) {
  check(typeof value === 'string' && value.trim() && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value));
  return value.trim();
}
function integer(v) {
  return Number.isSafeInteger(v) && v >= 0;
}
export const chunkLimit = 16 * 1024 * 1024;
export const formats = {
  audio: ['wav', 'weba', 'm4a'],
  video: ['mov', 'webm', 'mp4'],
  screen: ['mov', 'webm', 'mp4'],
  asset: ['mov', 'webm', 'weba', 'mp4', 'wav', 'mp3', 'm4a', 'aac', 'flac', 'aif', 'caf', 'aiff', 'm4v', 'ogg'],
};
export class Archive {
  constructor(dir) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(dir, 'studio.sqlite'));
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=10000;
      CREATE TABLE IF NOT EXISTS rooms(
        id TEXT PRIMARY KEY, title TEXT NOT NULL, owner TEXT NOT NULL, invite TEXT UNIQUE,
        preset TEXT, branding TEXT, active TEXT, revision INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS members(
        id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(id), name TEXT NOT NULL,
        role TEXT NOT NULL, access TEXT UNIQUE NOT NULL, admitted INTEGER DEFAULT 0,
        consent INTEGER DEFAULT 0, revoked INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS takes(
        id TEXT PRIMARY KEY, room TEXT REFERENCES rooms(id), title TEXT, start INTEGER, stop INTEGER, kind TEXT);
      CREATE TABLE IF NOT EXISTS participants(
        take TEXT REFERENCES takes(id), member TEXT REFERENCES members(id),
        complete INTEGER DEFAULT 0, interrupted INTEGER DEFAULT 0, PRIMARY KEY(take,member));
      CREATE TABLE IF NOT EXISTS chunks(
        take TEXT, member TEXT, track TEXT, seq INTEGER, pos INTEGER, size INTEGER,
        atUs INTEGER, durationUs INTEGER, format TEXT, sha TEXT, data BLOB NOT NULL,
        PRIMARY KEY(take,member,track,seq), FOREIGN KEY(take,member) REFERENCES participants(take,member));
      CREATE TABLE IF NOT EXISTS messages(
        id INTEGER PRIMARY KEY, room TEXT, name TEXT, text TEXT, sent INTEGER);
      CREATE TABLE IF NOT EXISTS login(
        session TEXT PRIMARY KEY, subject TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS byroom ON members(room);
      CREATE INDEX IF NOT EXISTS bytake ON takes(room,start);
      CREATE INDEX IF NOT EXISTS chats ON messages(room,id);
      CREATE INDEX IF NOT EXISTS unfinished ON participants(member,complete);
    `);
  }
  one(sql, ...values) {
    return this.db.prepare(sql).get(...values);
  }
  list(sql, ...values) {
    return this.db.prepare(sql).all(...values);
  }
  run(sql, ...values) {
    return this.db.prepare(sql).run(...values);
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const x = fn();
      this.db.exec('COMMIT');
      return x;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  member(token, allowWaiting = false) {
    const who = this.one(
      'SELECT id,room,name,role,admitted,consent FROM members WHERE access=? AND revoked=0',
      digest(token),
    );
    check(who && (allowWaiting || who.admitted), 403, 'Kein Zugang zu diesem Studio.');
    return who;
  }
  create({ name, title, preset = '1080p', branding = '' }, owner) {
    const room = randomUUID(),
      invite = secret(),
      token = secret(),
      id = randomUUID();
    check(['audio', '720p', '1080p', '2160p'].includes(preset));
    this.transaction(() => {
      this.run(
        'INSERT INTO rooms(id,title,owner,invite,preset,branding) VALUES(?,?,?,?,?,?)',
        room,
        clean(title),
        owner,
        digest(invite),
        preset,
        branding ? clean(branding, 36) : '',
      );
      this.run(
        "INSERT INTO members(id,room,name,role,access,admitted) VALUES(?,?,?,'host',?,1)",
        id,
        room,
        clean(name, 48),
        digest(token),
      );
    });
    return { room, member: id, token, role: 'host', invite };
  }
  join({ room, invite, name }) {
    check(
      typeof room === 'string' &&
        typeof invite === 'string' &&
        this.one('SELECT id FROM rooms WHERE id=? AND invite=?', room, digest(invite)),
      403,
      'Die Einladung ist ungültig.',
    );
    check(
      this.one('SELECT count(*) n FROM members WHERE room=? AND revoked=0 AND admitted=0', room).n < 30,
      409,
      'Der Warteraum ist voll.',
    );
    // Keep a stable studio label when guests share a name. The admission
    // controls, WebRTC tiles, chat and archived tracks all refer to this person.
    const normalized = (value) => value.normalize('NFC').replace(/\s+/gu, ' ').toLowerCase();
    const used = new Set(
      this.list('SELECT name FROM members WHERE room=? AND revoked=0', room).map((m) => normalized(m.name)),
    );
    const requested = clean(name, 48);
    let shown = requested;
    for (let i = 2; used.has(normalized(shown)); i++) {
      const suffix = ' · ' + i;
      let stem = requested;
      while (stem.length + suffix.length > 48) stem = Array.from(stem).slice(0, -1).join('');
      shown = stem.trimEnd() + suffix;
    }
    const token = secret(),
      id = randomUUID();
    this.run(
      "INSERT INTO members(id,room,name,role,access) VALUES(?,?,?,'guest',?)",
      id,
      room,
      shown,
      digest(token),
    );
    this.bump(room);
    return { room, member: id, token, role: 'guest' };
  }
  bump(room) {
    this.run('UPDATE rooms SET revision=revision+1 WHERE id=?', room);
  }
  participants(take) {
    return this.list(
      'SELECT m.id,m.role,m.name,p.complete,p.interrupted FROM participants p JOIN members m ON m.id=p.member WHERE p.take=? ORDER BY m.rowid',
      take,
    );
  }
  hasPending(id) {
    return !!this.one(
      'SELECT 1 FROM participants p JOIN takes t ON t.id=p.take WHERE p.member=? AND p.complete=0 AND t.stop IS NOT NULL LIMIT 1',
      id,
    );
  }
  state(m, online) {
    const room = this.one('SELECT id,title,preset,branding,active,revision FROM rooms WHERE id=?', m.room);
    if (!m.admitted) return { title: room.title, waiting: true, me: m.id, serverTime: Date.now() };
    const people = this.list(
      "SELECT id,name,role,admitted,consent FROM members WHERE room=? AND revoked=0 AND (admitted=1 OR ?='host') ORDER BY rowid",
      m.room,
      m.role,
    ).map((p) => ({
      ...p,
      online: online.has(p.id),
      ...(m.role === 'host' ? { pendingMedia: this.hasPending(p.id) } : {}),
    }));
    const active = room.active ? this.one('SELECT id,start,title FROM takes WHERE id=?', room.active) : null;
    const chat = this.list(
      'SELECT id,name,text,sent FROM messages WHERE room=? ORDER BY id DESC LIMIT 60',
      m.room,
    ).reverse();
    return { me: m.id, waiting: false, ...room, active, people, chat, serverTime: Date.now() };
  }
  act(m, a, online, canHost) {
    const host = m.role === 'host';
    const room = this.one('SELECT * FROM rooms WHERE id=?', m.room);
    const changed = this.transaction(() => {
      switch (a.op) {
        case 'admit':
        case 'remove': {
          check(host && canHost, 403);
          check(!room.active, 409, 'Während der Aufnahme bleibt die Besetzung gleich.');
          const g = this.one(
            "SELECT * FROM members WHERE room=? AND id=? AND role!='host' AND revoked=0",
            m.room,
            clean(a.id),
          );
          check(g, 404);
          if (a.op === 'remove') {
            if (this.hasPending(g.id)) {
              check(
                a.finishPartial === true,
                409,
                'Die Übertragung ist noch nicht abgeschlossen. Warte auf die Bestätigung oder sichere ausdrücklich eine Teilaufnahme.',
              );
              // The host can free a seat even after irreversible device loss. Never
              // discard confirmed bytes or claim that a truncated take is complete.
              this.run('UPDATE participants SET complete=1, interrupted=1 WHERE member=? AND complete=0', g.id);
            }
            this.run('UPDATE members SET revoked=1, consent=0 WHERE id=?', g.id);
          } else {
            check(
              !g.admitted &&
                this.one('SELECT COUNT(*) n FROM members WHERE room=? AND admitted=1 AND revoked=0', m.room).n < 4,
              409,
              'Höchstens vier Personen pro Studio.',
            );
            this.run(
              'UPDATE members SET admitted=1,role=? WHERE id=?',
              a.role === 'producer' ? 'producer' : 'guest',
              g.id,
            );
          }
          break;
        }
        case 'consent': {
          check(!room.active, 409, 'Aufnahme läuft bereits.');
          check(typeof a.yes === 'boolean');
          this.run('UPDATE members SET consent=? WHERE id=?', Number(a.yes), m.id);
          break;
        }
        case 'start': {
          check(host && canHost, 403, 'Nur die Leitung darf aufnehmen.');
          check(!room.active, 409, 'Eine Aufnahme läuft bereits.');
          const present = this.list(
            'SELECT id,consent FROM members WHERE room=? AND admitted=1 AND revoked=0',
            m.room,
          );
          check(
            present.every((p) => online.has(p.id) && p.consent),
            409,
            'Alle müssen verbunden sein und zustimmen.',
          );
          const take = randomUUID(),
            start = Date.now();
          this.run(
            "INSERT INTO takes VALUES(?,?,?,?,NULL,'record')",
            take,
            m.room,
            a.title ? clean(a.title) : room.title,
            start,
          );
          for (const p of present) this.run('INSERT INTO participants(take,member) VALUES(?,?)', take, p.id);
          this.run('UPDATE rooms SET active=? WHERE id=?', take, m.room);
          return { take, start };
        }
        case 'stop': {
          // Participants can always withdraw consent, even after an entitlement expires.
          check(room.active && room.active === a.take, 409, 'Die angegebene Aufnahme läuft nicht mehr.');
          const stop = Date.now();
          this.run('UPDATE takes SET stop=? WHERE id=?', stop, room.active);
          this.run('UPDATE rooms SET active=NULL WHERE id=?', m.room);
          this.run('UPDATE members SET consent=0 WHERE room=?', m.room);
          return { take: room.active, stop };
        }
        case 'brand': {
          check(
            (host || m.role === 'producer') && canHost,
            403,
            'Nur Leitung und Produktion dürfen die Studiomarke ändern.',
          );
          const label = a.label === '' ? '' : clean(a.label, 36);
          this.run('UPDATE rooms SET branding=? WHERE id=?', label, m.room);
          break;
        }
        case 'chat': {
          const text = clean(a.text, 800);
          this.run('INSERT INTO messages(room,name,text,sent) VALUES(?,?,?,?)', m.room, m.name, text, Date.now());
          this.run(
            'DELETE FROM messages WHERE room=? AND id NOT IN (SELECT id FROM messages WHERE room=? ORDER BY id DESC LIMIT 60)',
            m.room,
            m.room,
          );
          break;
        }
        case 'newInvite': {
          check(host && canHost, 403);
          const invite = secret();
          this.run('UPDATE rooms SET invite=? WHERE id=?', digest(invite), m.room);
          return { invite };
        }
        default:
          throw new Fault(400, 'Unbekannte Aktion.');
      }
      return { ok: true };
    });
    this.bump(m.room);
    return changed;
  }
  asset(m, a, allowed) {
    check(allowed && m.role === 'host', 403);
    const take = clean(a.id),
      title = clean(a.title, 180),
      now = Date.now();
    check(/^[0-9a-f-]{36}$/i.test(take));
    this.transaction(() => {
      const previous = this.one('SELECT * FROM takes WHERE id=?', take);
      if (previous)
        return check(previous.room === m.room && previous.kind === 'asset' && previous.title === title, 409);
      this.run("INSERT INTO takes VALUES(?,?,?,?,?,'asset')", take, m.room, title, now, now);
      this.run('INSERT INTO participants(take,member) VALUES(?,?)', take, m.id);
    });
    return { take };
  }
  entry(m, take) {
    return check(
      this.one(
        'SELECT t.*,p.complete FROM takes t JOIN participants p ON p.take=t.id WHERE t.id=? AND t.room=? AND p.member=?',
        take,
        m.room,
        m.id,
      ),
      404,
      'Die Aufnahme gehört nicht zu diesem Zugang.',
    );
  }
  chunk(m, take, track, seq, { pos, atUs, durationUs, format, sha }, data) {
    const e = this.entry(m, take);
    check(
      integer(seq) &&
        integer(pos) &&
        integer(atUs) &&
        integer(durationUs) &&
        seq < 1000000 &&
        atUs < 864000000000 &&
        durationUs <= 864000000000,
    );
    check(
      Object.hasOwn(formats, track) &&
        formats[track].includes(format) &&
        (e.kind === 'asset') === (track === 'asset'),
    );
    check(data.length > 0 && data.length <= chunkLimit && digest(data) === sha, 422, 'Die Prüfsumme stimmt nicht.');
    const receipt = { seq, sha, bytes: data.length };
    return this.transaction(() => {
      const last = this.one(
        'SELECT seq,pos,size,format,atUs FROM chunks WHERE take=? AND member=? AND track=? ORDER BY seq DESC LIMIT 1',
        take,
        m.id,
        track,
      );
      if (last && seq <= last.seq) {
        const prev = this.one(
          'SELECT sha,pos,size,atUs,durationUs,format FROM chunks WHERE take=? AND member=? AND track=? AND seq=?',
          take,
          m.id,
          track,
          seq,
        );
        check(
          prev &&
            prev.sha === sha &&
            prev.pos === pos &&
            prev.atUs === atUs &&
            prev.durationUs === durationUs &&
            prev.format === format,
          409,
          'Dieser Abschnitt hat bereits einen anderen Inhalt.',
        );
        return receipt;
      }
      check(
        !e.complete &&
          seq === (last ? last.seq + 1 : 0) &&
          pos === (last ? last.pos + last.size : 0) &&
          (!last || (last.format === format && atUs >= last.atUs)),
        409,
        'Abschnitt fehlt oder passt nicht zur Spur.',
      );
      this.run(
        'INSERT INTO chunks VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        take,
        m.id,
        track,
        seq,
        pos,
        data.length,
        atUs,
        durationUs,
        format,
        sha,
        data,
      );
      return receipt;
    });
  }
  finish(m, take, a) {
    const e = this.entry(m, take);
    check(e.stop !== null, 409, 'Die Sitzung läuft noch.');
    const totals = this.list(
      'SELECT track,count(*) n,sum(size) bytes FROM chunks WHERE take=? AND member=? GROUP BY track',
      take,
      m.id,
    );
    // A crash before the first durable microphone block is still a final,
    // interrupted take. It must not block retrieval of everyone else's tracks.
    const partial = a.interrupted === true && e.kind === 'record';
    check(
      Array.isArray(a.tracks) &&
        totals.length === a.tracks.length &&
        (partial || totals.length > 0) &&
        totals.every((t) => a.tracks.some((c) => c && t.track === c.track && t.bytes === c.bytes && t.n === c.n)),
      409,
      'Die Aufnahme ist unvollständig.',
    );
    check(partial || e.kind === 'asset' || totals.some((t) => t.track === 'audio'), 409, 'Tonspur fehlt.');
    this.run(
      'UPDATE participants SET complete=1, interrupted=max(interrupted,?) WHERE take=? AND member=?',
      a.interrupted === true ? 1 : 0,
      take,
      m.id,
    );
    return { complete: true };
  }
  details(m, take, includeParts = true) {
    const e = this.entry(m, take);
    const people = this.participants(take).filter((p) => m.role === 'host' || p.id === m.id);
    const chunks = includeParts
      ? this.list(
          "SELECT member,track,seq,pos,size,sha,atUs,durationUs,format FROM chunks WHERE take=? AND (member=? OR ?='host') ORDER BY member,track,seq",
          take,
          m.id,
          m.role,
        )
      : undefined;
    return { ...e, complete: !!e.stop && people.every((p) => p.complete === 1 && !p.interrupted), people, chunks };
  }
  takes(m) {
    return this.list(
      'SELECT t.id FROM takes t JOIN participants p ON t.id=p.take WHERE t.room=? AND p.member=? ORDER BY start DESC',
      m.room,
      m.id,
    ).map((t) => this.details(m, t.id, false));
  }
  media(m, take, member, track, seq) {
    this.entry(m, take);
    check(m.role === 'host' || m.id === member, 403);
    return check(
      this.one(
        'SELECT data,sha FROM chunks WHERE take=? AND member=? AND track=? AND seq=?',
        take,
        member,
        track,
        seq,
      ),
      404,
    );
  }
}
