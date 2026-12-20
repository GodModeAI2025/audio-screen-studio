// Isolated browser signals. No real microphone, camera, screen or system audio.
export async function syntheticDevices(page) {
  await page.addInitScript(() => {
    function video(screen) {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      let color = screen ? '#30557c' : '#168144';
      if (screen) {
        devices.resizeScreen = (width, height, paint) => {
          canvas.width = width;
          canvas.height = height;
          color = paint;
        };
      }
      let n = 0;
      const draw = () => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#fff';
        ctx.fillRect(n++ % 520, 60, 35, 200);
      };
      draw();
      setInterval(draw, 55);
      return canvas.captureStream(16);
    }
    // Keep an explicit JS object for the lifetime of the test. WebKit can
    // release a native wrapper and therefore drop properties added to it.
    const devices = { synthetic: true };
    Object.defineProperty(navigator, 'mediaDevices', { value: devices });
    Object.defineProperties(devices, {
      getUserMedia: {
        value: async (constraints) => {
          const a = new AudioContext(),
            osc = a.createOscillator(),
            out = a.createMediaStreamDestination();
          const vol = a.createGain();
          vol.gain.value = 0.07;
          osc.connect(vol);
          vol.connect(out);
          osc.frequency.value = location.hash ? 510 : 440;
          osc.start();
          await a.resume();
          const stream = constraints?.video === false ? new MediaStream() : video(false);
          stream.addTrack(out.stream.getAudioTracks()[0]);
          return stream;
        },
      },
      getDisplayMedia: { value: async () => video(true) },
    });
  });
}
