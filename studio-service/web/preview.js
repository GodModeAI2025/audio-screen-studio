// Same ribbon as the Mac studio. This placeholder never starts the microphone.
// Once enabled, the analyser reads the existing input and has no speaker output.
const canvas = document.getElementById('ribbon');
const preview = document.getElementById('preview');
const meter = document.getElementById('meter');
const caption = document.getElementById('level');
const line = canvas.getContext('2d');
const width = canvas.width,
  height = canvas.height;
const gradient = line.createLinearGradient(0, 0, width, height / 4);
gradient.addColorStop(0, '#4fd9cf');
gradient.addColorStop(0.52, '#938cff');
gradient.addColorStop(1, '#ffab85');
line.lineWidth = 1.6;
line.strokeStyle = gradient;
for (let i = 0; i < 38; i++) {
  const p = i / 37;
  line.globalAlpha = 0.16 + 0.69 * p;
  line.beginPath();
  for (let n = 0; n <= 210; n++) {
    const x = n / 210;
    const a = 2 * Math.PI * (x * 1.52 - 0.31 + p * 0.26);
    const b = Math.sin((x * 0.66 + p * 0.54) * Math.PI);
    const y = 0.43 + (0.14 + p * 0.09) * Math.sin(a) * Math.sin(x * Math.PI) + 0.13 * b + (p - 0.5) * 0.18;
    line.lineTo(width * x, height * y);
  }
  line.stroke();
}
let context, timer;
export function clearLevel() {
  clearInterval(timer);
  if (context) void context.close().catch(() => {});
  context = null;
  preview.classList.remove('has-picture');
  meter.value = 0;
  caption.hidden = true;
}
export function showLevel(input) {
  clearLevel();
  if (input.getVideoTracks().length) preview.classList.add('has-picture');
  if (!window.AudioContext) return;
  try {
    context = new AudioContext();
    const src = context.createMediaStreamSource(input),
      analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    src.connect(analyser);
    const waveform = new Float32Array(analyser.fftSize);
    const sample = () => {
      analyser.getFloatTimeDomainData(waveform);
      let peak = 0;
      for (const value of waveform) peak = Math.max(peak, Math.abs(value));
      const dB = peak ? Math.round(20 * Math.log10(peak)) : -60;
      meter.value = Math.min(0, Math.max(-60, dB));
      meter.setAttribute('aria-valuetext', dB <= -60 ? 'Kein Pegel' : dB + ' Dezibel');
    };
    void context
      .resume()
      .then(() => {
        if (context?.state !== 'running' || context !== analyser.context) return;
        caption.hidden = false;
        timer = setInterval(sample, 100);
        sample();
      })
      .catch(() => {});
  } catch {
    clearLevel();
  }
}
