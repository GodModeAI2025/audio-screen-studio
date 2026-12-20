import { Line } from './line.js';
import { grid } from './grid.js';

const target = document.getElementById('grid');
const media = grid(target, document.getElementById('listen'));
const notice = (event, data) => window.webkit.messageHandlers.studio.postMessage({ event, data });
const status = (kind, message) => notice('status', { kind, message });
const bytes = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
let call,
  audio,
  out,
  gate,
  due = 0;
function mute(silent) {
  if (gate && audio) gate.gain.setValueAtTime(silent ? 0 : 1, audio.currentTime);
}
const feeds = new Map();
async function setPicture(name, frame) {
  if (!call) return;
  const session = call;
  if (!frame) {
    const src = feeds.get(name);
    if (!src) return;
    feeds.delete(name);
    src.track.stop();
    return session.set(name, null);
  }
  let src = feeds.get(name);
  if (!src) {
    const canvas = document.createElement('canvas');
    canvas.width = name === 'screen' ? 960 : 640;
    canvas.height = (canvas.width * 9) / 16;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const track = canvas.captureStream(16).getVideoTracks()[0];
    src = { canvas, track, ctx };
    feeds.set(name, src);
    call.set(name, track).catch((e) => status('error', e.message));
  }
  if (src.busy) return;
  src.busy = true;
  try {
    const img = new Image();
    img.src = 'data:image/jpeg;base64,' + frame;
    await img.decode();
    const { ctx, canvas } = src;
    const scale = Math.min(canvas.width / img.width, canvas.height / img.height);
    const w = img.width * scale,
      h = img.height * scale;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  } finally {
    src.busy = false;
  }
}
function pcm(payload, rate) {
  if (!audio || !call) return;
  const array = new Int16Array(bytes(payload).buffer);
  if (!array.length) return;
  const block = audio.createBuffer(1, array.length, rate),
    dst = block.getChannelData(0);
  for (let i = 0; i < array.length; ++i) dst[i] = array[i] / 32768;
  const source = audio.createBufferSource();
  source.buffer = block;
  source.connect(gate);
  if (due < audio.currentTime || due > audio.currentTime + 0.5) due = audio.currentTime + 0.065;
  source.start(due);
  due += block.duration;
}
function stop() {
  call?.stop();
  call = null;
  for (const s of feeds.values()) s.track.stop();
  feeds.clear();
  audio?.close();
  audio = out = gate = null;
  due = 0;
}
async function open({ origin, token, muted }) {
  stop();
  audio = new AudioContext();
  out = audio.createMediaStreamDestination();
  gate = audio.createGain();
  gate.connect(out);
  mute(muted);
  await audio.resume();
  call = new Line({
    handlerName: 'Safari12',
    origin,
    token,
    state: (s) => notice('state', s),
    remote: media,
    status,
  });
  await call.set('audio', out.stream.getAudioTracks()[0]);
  call.open();
}
window.bridge = {
  open,
  stop,
  mute,
  pcm,
  setPicture,
  layout: (spot) => target.classList.toggle('spotlight', spot),
  async command(params) {
    try {
      if (!call) throw Error('Studio ist geschlossen.');
      return await call.act(params.op, params);
    } catch (error) {
      status('command', error.message);
      throw error;
    }
  },
};
notice('loaded', true);
