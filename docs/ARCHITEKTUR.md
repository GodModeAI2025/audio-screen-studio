# Architektur-Dokumentation — AufnahmeStudio

## Browser-API-Orchestrierung
1. **Capture Layer:** `navigator.mediaDevices.getUserMedia` / `getDisplayMedia` liefern `MediaStream`-Instanzen. Bei Bildschirm+Mikrofon-Aufnahmen mischt ein `AudioContext` beide Tonspuren in einen `MediaStreamAudioDestinationNode`.
2. **Visualization Layer:** Ein `AnalyserNode` (`fftSize = 2048`) speist `requestAnimationFrame` für den Canvas-Renderer (Wellenform via `getByteTimeDomainData`, Spektrum via `getByteFrequencyData`).
3. **Speech Layer:** `window.SpeechRecognition || window.webkitSpeechRecognition` läuft optional parallel zur Aufnahme und fügt erkannte Segmente mit aktuellem Sekunden-Zeitstempel in das Transkript ein.
4. **Storage Layer:** `IndexedDB` (`aufnahmestudio-db`, Object Store `recordings`) speichert Objekte `{ id, title, kind, createdAt, duration, mimeType, blob, transcript: [], chapters: [] }`.
5. **Codec Layer:** Reiner JS-RIFF/WAVE-Encoder wandelt `AudioBuffer`-Daten nach `decodeAudioData` in Standard-16-Bit-PCM-`.wav` um.
