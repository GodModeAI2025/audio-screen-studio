// An avc1 recording describes its picture size once. Resizing a captured
// window mid-take can otherwise make the rest of the MP4 undecodable on macOS.
// WebKit already keeps the initial encoded size. In browsers exposing insertable
// streams, keep dimensions and color space stable from the first frame onward.
// Leave the real-time track untouched. The recorder owns only the clone.
export function recordingFrames(track, onFailure) {
  const direct = { track, release() {} };
  if (
    track.kind !== 'video' ||
    !globalThis.MediaStreamTrackProcessor ||
    !globalThis.MediaStreamTrackGenerator ||
    !globalThis.OffscreenCanvas ||
    !globalThis.VideoFrame
  )
    return direct;

  const settings = track.getSettings();
  if (!settings.width || !settings.height) return direct;
  const width = Math.ceil(settings.width / 2) * 2;
  const height = Math.ceil(settings.height / 2) * 2;
  let input, output, reader, writer, ctx;
  let closed = false;
  function release() {
    if (closed) return;
    closed = true;
    input?.stop();
    void reader?.cancel().catch(() => {});
    void writer?.abort().catch(() => {});
    output?.stop();
  }
  try {
    ctx = new OffscreenCanvas(width, height).getContext('2d', { alpha: false });
    if (!ctx) return direct;
    input = track.clone();
    reader = new MediaStreamTrackProcessor({ track: input, maxBufferSize: 5 }).readable.getReader();
    output = new MediaStreamTrackGenerator({ kind: 'video' });
    writer = output.writable.getWriter();
  } catch {
    release();
    return direct;
  }

  async function pump() {
    while (!closed) {
      const { value: frame, done } = await reader.read();
      if (done) {
        if (!closed && track.readyState !== 'ended') throw Error('Bildquelle getrennt.');
        return;
      }
      let scaled;
      try {
        if (closed) return;
        const w = frame.displayWidth,
          h = frame.displayHeight;
        const scale = Math.min(width / w, height / h);
        const x = w * scale,
          y = h * scale;
        if (w !== width || h !== height) {
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(frame, (width - x) / 2, (height - y) / 2, x, y);
        scaled = new VideoFrame(ctx.canvas, { timestamp: frame.timestamp });
        await writer.write(scaled);
      } finally {
        scaled?.close();
        frame.close();
      }
    }
  }
  void pump().catch(() => {
    if (!closed) onFailure();
  });
  return { track: output, release };
}
