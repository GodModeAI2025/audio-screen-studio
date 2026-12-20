import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Line, SessionClock } from '../web/line.js';

test('Kamera aus Vorschau und Verbindungsaufbau wird gleichzeitig nur einmal veröffentlicht', async () => {
  const line = new Line({});
  const registered = [];
  const pending = Promise.withResolvers();
  line.send = {
    produce(options) {
      registered.push(options.track);
      return pending.promise;
    },
  };
  const camera = { readyState: 'live' };
  const onFrame = line.set('video', camera);
  const onConnect = line.publish('video', camera);
  pending.resolve({ id: 'c', track: camera });
  await Promise.all([onFrame, onConnect]);
  assert.deepEqual(registered, [camera]);
  assert.equal(line.pubs.get('video').id, 'c');
});

test('Die Bildschirmspur lässt sich auch während des Verbindungsaufbaus beenden', async () => {
  const line = new Line({});
  const pending = Promise.withResolvers();
  const commands = [];
  let closed = 0;
  line.send = { produce: () => pending.promise };
  line.rpc = (op, b) => commands.push([op, b.id]);
  const screen = { readyState: 'live' };
  const adding = line.set('screen', screen);
  await line.set('screen', null);
  pending.resolve({
    id: 's',
    track: screen,
    close() {
      closed++;
    },
  });
  await adding;
  assert.deepEqual(commands, [['unpublish', 's']]);
  assert.equal(line.pubs.size, 0);
  assert.equal(closed, 1);
});

test('Spuren berücksichtigen den Weg vom Server zum Client ohne die Uhr des Computers', () => {
  const clock = new SessionClock();
  assert.equal(clock.arrival(30000, 10), 30000);
  // 100 ms one-way, followed by two delayed packets and a lost probe.
  clock.measure(30100, 0, 200);
  clock.measure(30600, 300, 930);
  clock.measure(31250, 950, 1560);
  clock.measure(undefined, 1800, 3900);
  assert.equal(clock.arrival(34000, 4100), 34100);
  assert.equal(clock.arrival(34135, 4100), 34135);
  assert.equal(clock.arrival(65000, 35100), 65000);
  assert.equal(clock.arrival(134000, 4100), 134000);
  clock.measure(134050, 4050, 4052);
  assert.equal(clock.arrival(134000, 4100), 134099);
});

test('Ein später Verbindungsabbruch kann keine neuere Sitzung schließen', () => {
  const closed = [];
  const status = [];
  const line = new Line({ status: (event, msg) => status.push(event) });
  const first = {
      close() {
        closed.push(1);
      },
    },
    second = {
      close() {
        closed.push(2);
      },
    };
  const track = { readyState: 'live' };
  line.inputs.set('audio', track);
  line.socket = first;
  line.reconnect(first);
  line.socket = second;
  line.reconnect(first, 4009);
  assert.equal(line.socket, second);
  assert.equal(line.inputs.get('audio'), track);
  assert.equal(line.finished, false);
  assert.deepEqual(closed, [1]);
  assert.deepEqual(status, ['offline']);
  line.stop();
  assert.deepEqual(closed, [1, 2]);
});
