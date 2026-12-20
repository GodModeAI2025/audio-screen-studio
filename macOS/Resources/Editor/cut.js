(() => {
  const a = document.getElementById('start'),
    b = document.getElementById('end'),
    meter = document.querySelector('span'),
    out = document.querySelector('output');
  const buttons = document.querySelectorAll('button');
  let session = '',
    duration = 0,
    full = 0,
    waiting = false;
  function show() {
    const x = a.valueAsNumber,
      y = b.valueAsNumber;
    const valid = x >= 0 && y > x && x < full && y <= duration;
    for (const button of buttons) button.disabled = !valid || waiting;
    out.textContent = waiting
      ? 'Export läuft …'
      : valid
        ? Intl.NumberFormat('de', {
            style: 'unit',
            unit: 'second',
            unitDisplay: 'long',
            maximumFractionDigits: 3,
          }).format((y === duration ? full : y) - x)
        : 'Grenzen prüfen';
    meter.style.left = (valid ? (x * 100) / duration : 0) + '%';
    meter.style.right = (valid ? 100 - (y * 100) / duration : 100) + '%';
    return valid;
  }
  function perform(action) {
    if (!show() || waiting || !session) return;
    if (action === 'export') {
      waiting = true;
      show();
    }
    window.webkit.messageHandlers.edit.postMessage({
      session,
      action,
      start: a.valueAsNumber,
      end: b.valueAsNumber === duration ? full : b.valueAsNumber,
    });
  }
  window.configure = (key, seconds) => {
    session = key;
    full = seconds;
    // The last displayed millisecond always maps to the exact original
    // duration in perform(). Avoid 8.06 becoming 8.061 through Math.ceil().
    duration = Math.max(0.001, Math.round(seconds * 1000) / 1000);
    a.max = b.max = String(duration);
    b.value = String(duration);
    show();
  };
  window.done = () => {
    waiting = false;
    show();
  };
  document.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    perform('export');
  };
  document.getElementById('listen').onclick = () => perform('preview');
  a.oninput = b.oninput = show;
  show();
})();
