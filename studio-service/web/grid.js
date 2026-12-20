const subscriptions = new WeakMap();
export function grid(target, listen) {
  subscriptions.get(target)?.();
  const media = new Map(),
    silent = new Set();
  // Safari can pause muted autoplay while the studio window is covered.
  // Resume only live tiles, and leave an explicit control for blocked playback.
  const playing = new WeakSet(),
    manual = new WeakSet();
  async function play(node) {
    if (!node.isConnected || !node.srcObject || playing.has(node)) return;
    playing.add(node);
    try {
      await node.play();
      silent.delete(node);
      manual.delete(node);
    } catch (error) {
      if (error.name === 'NotAllowedError') manual.add(node);
      if (node.isConnected && node.srcObject) silent.add(node);
    } finally {
      playing.delete(node);
      listen.hidden = !silent.size;
    }
  }
  function resume() {
    if (!document.hidden) for (const node of media.values()) if (node.paused && !manual.has(node)) void play(node);
  }
  listen.onclick = () => {
    for (const node of media.values()) if (node.paused) void play(node);
  };
  document.addEventListener('visibilitychange', resume);
  const showing = new IntersectionObserver((entries) => {
    for (const entry of entries)
      if (entry.isIntersecting && entry.target.paused && !manual.has(entry.target)) void play(entry.target);
  });
  subscriptions.set(target, () => {
    showing.disconnect();
    document.removeEventListener('visibilitychange', resume);
    for (const node of media.values()) node.srcObject = null;
    target.replaceChildren();
    listen.hidden = true;
  });
  return (info, track) => {
    const key = info.member + (info.track === 'screen' ? '-screen' : '');
    const old = media.get(info.id);
    if (old) {
      const fig = old.parentElement;
      showing.unobserve(old);
      old.srcObject = null;
      old.pause();
      silent.delete(old);
      old.remove();
      media.delete(info.id);
      if (!fig.querySelector('audio,video')) fig.remove();
      listen.hidden = !silent.size;
    }
    if (!track) return;
    let item = target.querySelector('[data-id="' + CSS.escape(key) + '"]');
    if (!item) {
      item = document.createElement('figure');
      item.dataset.id = key;
      if (info.track === 'screen') item.className = 'shared';
      const first = document.createElement('strong');
      first.textContent = [...info.name][0].toLocaleUpperCase();
      first.setAttribute('aria-hidden', 'true');
      const name = document.createElement('figcaption');
      name.textContent = info.name + (info.track === 'screen' ? ' · Bildschirm' : '');
      item.append(first, name);
      target.append(item);
    }
    const node = document.createElement(track.kind);
    node.playsInline = true;
    node.muted = track.kind === 'video';
    node.srcObject = new MediaStream([track]);
    node.dataset.track = info.track;
    item.insertBefore(node, item.lastChild);
    media.set(info.id, node);
    node.addEventListener('pause', () => {
      if (node.isConnected && node.srcObject) {
        silent.add(node);
        listen.hidden = false;
      }
    });
    node.addEventListener('playing', () => {
      silent.delete(node);
      listen.hidden = !silent.size;
    });
    // A receiver starts paused on the SFU until the local decoder is attached.
    // Once the first decoded video frame arrives, give layout a turn to settle.
    node.addEventListener(
      'loadeddata',
      () => {
        if (track.kind === 'video')
          setTimeout(() => {
            if (node.paused && !document.hidden && !manual.has(node)) void play(node);
          }, 240);
      },
      { once: true },
    );
    showing.observe(node);
    void play(node);
  };
}
