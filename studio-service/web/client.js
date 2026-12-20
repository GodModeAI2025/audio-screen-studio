import { showLevel, clearLevel } from './preview.js';
import { Line } from './line.js';
import { grid } from './grid.js';
import { Recorder } from './record.js';
import { keepForUpload, recoverSeat, holdSeat } from './recovery.js';

const $ = (id) => document.getElementById(id);
let stream,
  share,
  line,
  seat,
  state,
  rec,
  joined = false,
  ready = false,
  origin = location.origin,
  unlock;
let updates = Promise.resolve(),
  previousChat = -1,
  previousRoster = '',
  began;
let repair, releaseRepair;
const copies = [];
const sources = new Map(),
  urls = [];
const match = /^#invite=([a-f0-9-]{36})\.([a-zA-Z0-9_-]{43})$/.exec(location.hash);
const guest = !!match,
  identity = 'aufnahmestudio.' + (guest ? match[1] : 'owner');
const err = (e) => {
  const target = $('lobby').hidden ? $('error') : $('previewError');
  target.hidden = false;
  target.textContent = e?.message || String(e);
};
function action(id, fn, event = 'click') {
  $(id).addEventListener(event, async (e) => {
    e.preventDefault();
    $('error').textContent = '';
    $('previewError').hidden = true;
    try {
      await fn(e);
    } catch (error) {
      err(error);
    }
  });
}
async function api(route, body, headers = {}, token = seat?.token) {
  // A stalled TCP connection must not keep the entire persistent upload queue busy.
  const timeout = body instanceof ArrayBuffer && body.byteLength > 1024 * 1024 ? 60000 : 15000;
  const res = await fetch('/v1/' + route, {
    signal: AbortSignal.timeout(timeout),
    method: !body ? 'GET' : body instanceof ArrayBuffer ? 'PUT' : 'POST',
    headers: { ...headers, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    redirect: 'error',
    body: !body ? undefined : body instanceof ArrayBuffer ? body : JSON.stringify(body),
  });
  const obj = await res.json();
  if (!res.ok) throw Object.assign(Error(obj.error || 'Keine Verbindung zum Studio.'), { code: res.status });
  return obj;
}
function notice(kind, message) {
  $('status').textContent = message;
  ready = kind === 'ready';
  if (kind === 'ended') {
    stopDevices();
    rec.stop(true).catch(err);
  }
  if (kind === 'error') err(message);
  actions();
}
function stopDevices() {
  clearLevel();
  for (const t of sources.values()) t.stop();
  stream = null;
  share = null;
  sources.clear();
}
$('privacy').textContent =
  'Der Dienst auf ' +
  location.host +
  ' speichert die übertragenen Spuren. Deine eigene Kopie bleibt in diesem Browserprofil. Bleib bis zur Bestätigung im Studio.';
if (guest) {
  $('owner').hidden = true;
  $('welcome').textContent = 'Du bist eingeladen';
  $('intro').textContent = 'Prüfe zuerst dein Bild und deinen Ton. Die Leitung lässt dich anschließend ein.';
  $('mac').hidden = false;
  $('mac').href = 'aufnahmestudio://studio/join?origin=' + encodeURIComponent(origin) + location.hash;
  $('privacy').textContent +=
    ' Bei ausstehender Übertragung kannst du in diesem Browser mit demselben Link fortfahren.';
  offerRecovery().catch(err);
  showHistory().catch(err);
}
action('check', async () => {
  if (stream) {
    stopDevices();
    $('self').srcObject = null;
    $('join').disabled = true;
    $('check').textContent = 'Vorschau starten';
    $('selfState').textContent = 'Vorschau ausgeschaltet';
    $('camera').disabled = false;
    return;
  }
  $('check').disabled = true;
  try {
    if (
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder ||
      !window.RTCPeerConnection ||
      !window.indexedDB ||
      !navigator.locks
    )
      throw Error('Öffne diese Einladung in einem aktuellen Browser über HTTPS oder lokal auf diesem Gerät.');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true },
      video: $('camera').checked
        ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }
        : false,
    });
    for (const t of stream.getTracks()) {
      sources.set(t.kind, t);
      t.onended = () => {
        if (rec?.live) {
          void rec.stop(true).catch(err);
          if (state?.active) void stopSession().catch(err);
        }
        if (!$('lobby').hidden) {
          stopDevices();
          $('self').srcObject = null;
          $('join').disabled = true;
          $('camera').disabled = false;
          $('check').textContent = 'Vorschau starten';
          $('selfState').textContent = 'Vorschau ausgeschaltet';
          err(
            'Ein Gerät wurde getrennt. Schließe es wieder an oder schalte die Kamera aus und starte die Vorschau erneut.',
          );
          return;
        }
        err('Ein Aufnahmegerät wurde getrennt. Prüfe die lokal gespeicherten Abschnitte.');
      };
    }
    $('self').srcObject = stream;
    $('camera').disabled = true;
    showLevel(stream);
    $('selfState').textContent = sources.has('video') ? 'Vorschau · nur bei dir' : 'Mikrofon bereit';
    $('check').textContent = 'Vorschau beenden';
    $('join').disabled = false;
  } catch (error) {
    if (['NotAllowedError', 'NotReadableError', 'NotFoundError', 'OverconstrainedError'].includes(error.name)) {
      throw Error(
        'Kein Zugriff auf ' +
          ($('camera').checked
            ? 'Mikrofon oder Kamera. Prüfe die Browserfreigabe und das Gerät. Du kannst es auch ohne Kamera erneut versuchen.'
            : 'das Mikrofon. Prüfe die Browserfreigabe und schließe ein Mikrofon an.'),
      );
    }
    throw error;
  } finally {
    $('check').disabled = false;
  }
});
function actions() {
  const mine = state?.people?.find((p) => p.id === state.me);
  const host = mine?.role === 'host',
    admitted = !!mine;
  $('production').hidden = !mine || !['host', 'producer'].includes(mine.role);
  $('mute').disabled = !sources.has('audio');
  $('production').querySelector('button').disabled = !ready;
  $('record').hidden = !host || !!state?.active;
  const seated = state?.people?.filter((p) => p.admitted) || [];
  $('record').disabled = !ready || !seated.every((p) => p.consent && p.online && p.mediaReady);
  $('limits').hidden = !host || !state.people.some((p) => !p.admitted) || (!state.active && seated.length < 4);
  $('limits').textContent = state?.active
    ? 'Neue Personen können erst nach der Aufnahme teilnehmen.'
    : 'Alle vier Plätze sind belegt. Entferne zuerst eine Person, um Platz zu schaffen.';
  $('stop').hidden = !rec?.live && !state?.active;
  $('stop').textContent = host ? 'Aufnahme beenden' : 'Aufnahme für alle beenden';
  $('share').hidden =
    (!ready && !share) ||
    !admitted ||
    !state?.flags?.includes('screen') ||
    !navigator.mediaDevices?.getDisplayMedia;
  $('share').textContent = share ? 'Freigabe beenden' : 'Bildschirm teilen';
  $('share').disabled = !share && !!rec?.live?.parts.screen;
  $('share').title = $('share').disabled ? 'Pro Aufnahme ist eine Bildschirmspur möglich.' : '';
  $('ready').hidden = !mine || mine.consent || !!state?.active;
  $('send').querySelector('button').disabled = !ready || !admitted;
  $('leave').disabled = !!rec?.live;
  $('actionHint').textContent = state?.waiting
    ? 'Die Leitung lässt dich ein. Bis dahin bleiben dein Bild und Ton bei dir.'
    : !state?.active && host && $('record').disabled
      ? 'Der Start wird möglich, sobald alle verbunden sind und zugestimmt haben.'
      : $('share').disabled && share == null
        ? 'Für eine weitere Bildschirmspur ist eine neue Aufnahme nötig.'
        : '';
  $('backup').hidden = !rec?.own?.some((t) => t.closed && Object.keys(t.parts).length);
}
async function snapshot(s) {
  state = s;
  $('episode').textContent = s.title;
  $('brand').textContent = s.branding || '';
  $('brand').hidden = !s.branding;
  const mine = s.people?.find((p) => p.id === s.me);
  if (mine) $('selfState').textContent = mine.name + ' · ' + (sources.get('audio')?.enabled ? 'Du' : 'Stumm');
  $('role').textContent =
    mine?.role === 'producer' ? 'Produktion' : mine?.role === 'host' ? 'Leitung' : s.waiting ? 'Warteraum' : 'Gast';
  if (document.activeElement !== $('label') && !$('label').dataset.changed) $('label').value = s.branding || '';
  if (s.waiting) {
    actions();
    return;
  }
  const fingerprint = JSON.stringify([s.people, !!s.active]);
  if (previousRoster !== fingerprint) {
    previousRoster = fingerprint;
    $('people').replaceChildren(
      ...s.people.map((p) => {
        const li = document.createElement('li');
        const status = !p.online
          ? 'getrennt'
          : !p.admitted
            ? 'wartet'
            : !p.mediaReady
              ? 'verbindet Medien …'
              : p.consent
                ? 'bereit'
                : 'noch keine Zustimmung';
        li.textContent = p.name + (p.role === 'producer' ? ' · Produktion' : '') + ' · ' + status;
        if (!p.admitted && seat.role === 'host') {
          for (const [role, title, label] of [
            ['guest', 'Einlassen', ' einlassen'],
            ['producer', 'Als Produktion', ' als Produktion einlassen'],
          ]) {
            const button = document.createElement('button');
            button.textContent = title;
            button.setAttribute('aria-label', p.name + label);
            button.disabled = !!s.active || s.people.filter((x) => x.admitted).length >= 4 || !p.online;
            if (button.disabled && p.online) button.setAttribute('aria-describedby', 'limits');
            button.onclick = () => line.act('admit', { id: p.id, role }).catch(err);
            li.append(button);
          }
        }
        if (p.role !== 'host' && seat.role === 'host' && !s.active) {
          const button = document.createElement('button');
          button.textContent = 'Entfernen';
          button.setAttribute('aria-label', p.name + ' entfernen');
          button.onclick = () => {
            if (
              p.pendingMedia &&
              !confirm(
                'Für ' +
                  p.name +
                  ' laufen noch Übertragungen. Nach dem Entfernen können keine weiteren Abschnitte ankommen. Die bereits empfangenen Teile bleiben als Teilaufnahme erhalten. Trotzdem entfernen?',
              )
            )
              return;
            line.act('remove', { id: p.id, finishPartial: !!p.pendingMedia }).catch(err);
          };
          li.append(button);
        }
        return li;
      }),
    );
  }
  if (previousChat !== (s.chat.at(-1)?.id || 0)) {
    previousChat = s.chat.at(-1)?.id || 0;
    $('chat').replaceChildren(
      ...s.chat.map((c) => {
        const row = document.createElement('div'),
          b = document.createElement('b');
        b.textContent = c.name;
        row.append(b, document.createTextNode(c.text));
        return row;
      }),
    );
    $('chat').scrollTop = $('chat').scrollHeight;
  }
  if (rec.live && rec.live.id !== s.active?.id) {
    await rec.stop();
    $('clock').textContent = 'Aufnahme beendet. Empfang abwarten.';
  }
  if (s.active && !rec.live && sources.size) {
    const mine = s.people.find((p) => p.id === s.me);
    if (mine?.consent && $('consent').checked) {
      began = performance.now() - (s.serverTime - s.active.start);
      await rec.begin(s.active, sources, s.serverTime - s.active.start);
    }
  }
  if (!s.active && joined) {
    joined = false;
    await line.act('consent', { yes: true });
  }
  actions();
}
action(
  'enter',
  async () => {
    if (!$('consent').checked || !stream) return;
    const name = $('name').value.trim();
    if (!name) throw Error('Bitte gib einen Namen ein.');
    $('join').disabled = true;
    try {
      const previous = sessionStorage.getItem(identity);
      let known = previous ? JSON.parse(previous) : null;
      if (known && known.name === name) {
        try {
          const own = await api('seat', null, {}, known.token);
          if (known.member !== own.member || known.room !== own.room)
            throw Error('Dieser Zugang passt nicht zum Studio.');
        } catch (error) {
          if (error.code !== 403) throw error;
          known = null;
        }
      } else known = null;
      seat =
        known ||
        (await (guest
          ? api('join', { room: match[1], invite: match[2], name })
          : api('rooms', { title: $('title').value, name }, {}, $('secret').value.trim())));
      unlock = await holdSeat(seat.member);
      const recovery = guest ? await keepForUpload(seat.room, seat.member, match[2], seat.token) : null;
      sessionStorage.setItem(identity, JSON.stringify({ ...seat, name }));
      $('secret').value = '';
      rec = new Recorder(
        seat.member,
        api,
        (message, kind) => {
          $('saved').textContent = message;
          actions();
          if (kind === 'fatal') void stopSession().catch(err);
        },
        recovery,
      );
      if (guest) rec.scope = await Recorder.scope(match[1], match[2]);
      await rec.restore();
      joined = true;
      line = new Line({
        origin,
        token: seat.token,
        status: notice,
        state: (s) => {
          updates = updates.then(() => snapshot(s)).catch(err);
        },
        remote: grid($('grid'), $('listen')),
      });
      for (const [kind, t] of sources) await line.set(kind, t);
      $('local').append($('preview'));
      $('selfState').textContent = name + ' · Du';
      $('lobby').hidden = true;
      $('room').hidden = false;
      $('role').textContent = guest ? 'Gast' : 'Leitung';
      if (seat.invite) {
        $('inviteArea').hidden = false;
        $('invite').value = origin + '/#invite=' + seat.room + '.' + seat.invite;
      }
      line.open();
    } catch (error) {
      unlock?.();
      unlock = null;
      throw error;
    } finally {
      $('join').disabled = false;
    }
  },
  'submit',
);
action('copy', async () => {
  await navigator.clipboard.writeText($('invite').value);
  $('copy').textContent = 'Kopiert';
});
action('record', () => line.act('start'));
action('ready', () => line.act('consent', { yes: true }));
async function stopSession() {
  if (!state?.active) return;
  try {
    await line.act('stop', { take: state.active.id });
  } catch (e) {
    await rec.stop(true);
    stopDevices();
    actions();
    throw Error('Lokal beendet. Nach Wiederverbindung auch das Studio beenden.');
  }
}
action('stop', stopSession);
action('mute', () => {
  const t = sources.get('audio');
  if (!t) return;
  t.enabled = !t.enabled;
  $('mute').textContent = t.enabled ? 'Stummschalten' : 'Mikrofon einschalten';
  $('mute').setAttribute('aria-pressed', String(!t.enabled));
  const ownLabel = state?.people?.find((p) => p.id === state.me)?.name || $('name').value.trim();
  $('selfState').textContent = ownLabel + ' · ' + (t.enabled ? 'Du' : 'Stumm');
});
async function endShare() {
  if (!share) return;
  share.stop();
  share = null;
  sources.delete('screen');
  await rec.stopLane('screen');
  await line.set('screen', null);
  actions();
}
action('share', async () => {
  if (share) return endShare();
  const shown = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
    selfBrowserSurface: 'exclude',
  });
  share = shown.getVideoTracks()[0];
  sources.set('screen', share);
  share.onended = () => endShare().catch(err);
  try {
    if (rec.live) rec.capture('screen', share);
    await line.set('screen', share);
  } catch (e) {
    await endShare();
    throw e;
  }
  actions();
});
$('label').addEventListener('input', () => {
  $('label').dataset.changed = 'yes';
});
action(
  'production',
  async () => {
    const text = $('label').value.trim();
    await line.act('brand', { label: text });
    if ($('label').value.trim() === text) {
      delete $('label').dataset.changed;
      $('label').value = text;
    }
  },
  'submit',
);
action(
  'send',
  async () => {
    const text = $('text').value;
    if (!text.trim()) throw Error('Schreibe zuerst eine Nachricht.');
    await line.act('chat', { text });
    if ($('text').value === text) $('text').value = '';
  },
  'submit',
);
async function showHistory() {
  const scope = await Recorder.scope(match[1], match[2]);
  const list = (await Recorder.history()).filter((t) => t.scope === scope && t.complete && t.closed);
  if (!list.length) return;
  $('history').hidden = false;
  for (const t of list.sort((a, b) => b.created - a.created)) {
    const row = document.createElement('div'),
      title = document.createElement('strong'),
      when = document.createElement('p');
    const links = document.createElement('div'),
      load = document.createElement('button'),
      remove = document.createElement('button');
    const name = (t.title || 'Aufnahme') + ' · ' + t.id.slice(0, 8);
    const bytes = Object.values(t.parts).reduce((n, p) => n + p.bytes, 0),
      blobs = [];
    row.className = 'saved-file';
    links.className = 'links';
    remove.className = 'erase';
    title.textContent = name;
    when.textContent =
      (t.interrupted ? 'Teilaufnahme · ' : '') +
      new Date(t.created).toLocaleString('de-DE') +
      ' · ' +
      (bytes / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 2 }) +
      ' MB';
    load.textContent = 'Spuren anzeigen';
    load.setAttribute('aria-label', 'Spuren anzeigen für ' + name);
    load.setAttribute('aria-expanded', 'false');
    function clear() {
      for (const src of blobs) URL.revokeObjectURL(src);
      blobs.length = 0;
      links.replaceChildren();
    }
    load.onclick = async () => {
      if (load.disabled) return;
      load.disabled = true;
      try {
        $('fileStatus').textContent = '';
        if (blobs.length) {
          clear();
        } else {
          for (const [file, data] of await new Recorder(t.member).copies(t)) {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(data);
            blobs.push(a.href);
            a.download = t.id.slice(0, 8) + '-' + file;
            a.textContent = a.download;
            links.append(a);
          }
          if (!blobs.length) $('fileStatus').textContent = 'Es ist keine abspielbare Spur gespeichert.';
        }
        load.textContent = blobs.length ? 'Spuren ausblenden' : 'Spuren anzeigen';
        load.setAttribute('aria-label', load.textContent + ' für ' + name);
        load.setAttribute('aria-expanded', String(!!blobs.length));
      } catch {
        clear();
        $('fileStatus').textContent = 'Die Kopie ist in diesem Browser nicht mehr vollständig verfügbar.';
      } finally {
        load.disabled = false;
      }
    };
    remove.textContent = 'Kopie löschen';
    remove.setAttribute('aria-label', 'Kopie löschen für ' + name);
    remove.onclick = async () => {
      if (
        load.disabled ||
        !confirm(
          '„' + name + '“ von diesem Gerät löschen? Beim Dienst und bei der Leitung bleiben die Spuren erhalten.',
        )
      )
        return;
      remove.disabled = load.disabled = true;
      try {
        const deleted = await Recorder.forget(t);
        clear();
        row.remove();
        $('fileStatus').textContent = deleted ? 'Lokale Kopie gelöscht.' : 'Diese Kopie ist nicht mehr verfügbar.';
        $('history').querySelector('summary').focus();
      } catch (error) {
        $('fileStatus').textContent = error.message;
        remove.disabled = load.disabled = false;
      }
    };
    row.append(title, when, load, remove, links);
    $('past').append(row);
  }
}
async function addCopies(recorder, target, links) {
  for (const url of links) URL.revokeObjectURL(url);
  links.length = 0;
  target.replaceChildren();
  for (const t of recorder.own.filter((t) => t.closed)) {
    for (const [name, blob] of await recorder.copies(t)) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      links.push(a.href);
      a.download = t.id.slice(0, 8) + '-' + name;
      a.textContent = a.download;
      target.append(a);
    }
  }
}
action('backup', () => addCopies(rec, $('downloads'), urls));
action('leave', () => {
  if (rec.live) return;
  if (rec.own.some((t) => !t.complete) && !confirm('Es sind noch Abschnitte offen. Wirklich verlassen?')) return;
  line.stop();
  stopDevices();
  unlock?.();
  if (!rec.own.some((t) => !t.complete)) sessionStorage.removeItem(identity);
  location.reload();
});
setInterval(() => {
  if (rec?.live)
    $('clock').textContent = 'Aufnahme läuft · ' + Math.floor((performance.now() - began) / 1000) + ' s';
  rec?.flush().catch(err);
}, 1800);
window.addEventListener('beforeunload', (event) => {
  if (rec?.own?.some((t) => !t.complete)) {
    event.preventDefault();
    event.returnValue = true;
  }
});
async function offerRecovery() {
  for (const t of await Recorder.history()) {
    if (!(await recoverSeat(t, match[1], match[2]))) continue;
    $('recovery').hidden = false;
    $('recover').onclick = async () => {
      $('recover').disabled = true;
      $('recovered').textContent = 'Prüfe die gespeicherten Abschnitte …';
      try {
        const token = await recoverSeat(t, match[1], match[2]);
        if (!token) throw Error('Das ist eine andere Einladung.');
        releaseRepair = await holdSeat(t.member);
        const scoped = (route, body, headers) => api(route, body, headers, token);
        const prepared = new Recorder(t.member, scoped, (message) => {
          $('recovered').textContent = message;
          if (prepared.own.every((x) => x.complete)) {
            releaseRepair?.();
            repair = releaseRepair = null;
            $('recover').hidden = true;
          }
        });
        await prepared.restore();
        repair = prepared.own.every((x) => x.complete) ? null : prepared;
        await addCopies(prepared, $('rescued'), copies);
      } catch (error) {
        releaseRepair?.();
        repair = releaseRepair = null;
        $('recover').disabled = false;
        $('recovered').textContent = error.message;
      }
    };
    return;
  }
}
setInterval(() => repair?.flush().catch(err), 1800);
