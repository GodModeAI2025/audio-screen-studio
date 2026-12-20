# Architektur-Dokumentation — AufnahmeStudio

## Browser-API-Orchestrierung
1. **Capture Layer:** `navigator.mediaDevices.getUserMedia` / `getDisplayMedia` liefern `MediaStream`-Instanzen. Bei Bildschirm+Mikrofon-Aufnahmen mischt ein `AudioContext` beide Tonspuren in einen `MediaStreamAudioDestinationNode`.
2. **Visualization Layer:** Ein `AnalyserNode` (`fftSize = 2048`) speist `requestAnimationFrame` für den Canvas-Renderer (Wellenform via `getByteTimeDomainData`, Spektrum via `getByteFrequencyData`).
3. **Lokale Erkennung** prüft für Deutsch vor der Aufnahme die Unterstützung von `processLocally` und `available()`. Nur ein aktiver Klick löst die Installation aus. `start(track)` erhält die tatsächlich aufgenommene Audiospur. Bei einer Bildschirmaufnahme können das freigegebene Audio und das zugeschaltete Mikrofon zusammen enthalten sein.
4. **Storage Layer:** `IndexedDB` (`aufnahmestudio-db`, Object Store `recordings`) speichert Objekte `{ id, title, kind, createdAt, duration, mimeType, blob, transcript: [], chapters: [] }`.
5. **Codec Layer:** Reiner JS-RIFF/WAVE-Encoder wandelt `AudioBuffer`-Daten nach `decodeAudioData` in Standard-16-Bit-PCM-`.wav` um.

## Transkription

- Die Oberfläche behandelt die Zustände des [Sprachpakets](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/available_static) getrennt. Zurückgezogene Anfragen und Ergebnisse einer vorherigen Sitzung haben keine Wirkung. Eine Sprach-API ohne lokale Ausführung bleibt ungenutzt.
- Der Live-Text besteht aus bestätigten Zeilen und einer veränderlichen Vorschau. Die Erkennung verwendet verfügbare Zeitangaben des Browsers mit dem Zeitversatz des aktuellen Aufnahmeabschnitts. Bei fehlenden Angaben oder einem Neustart der Sprachzeit nach längerer Stille berücksichtigt sie zusätzlich den Tonpegel und die Aufnahmezeit. Diese Zeitmarken sind Näherungen. Nach einer Pause beginnt ein neuer Abschnitt ohne Pausenzeit.
- Bei Pause oder Stopp darf der Browser nachträglich Ergebnisse liefern. Die App wartet höchstens 2,4 Sekunden auf das Ende. Bei einem ausbleibenden Endergebnis übernimmt sie den letzten verfügbaren Wortlaut als bearbeitbaren Entwurf. Die Medienfreigabe endet unabhängig davon beim Stoppen. Bis zur neuen Auswahl bleiben die Exporte der vorigen Aufnahme gesperrt. Verwerfen bricht die Erkennung sofort ab.
- Die Nachtranskription liest die lokale Datei über eine temporäre Blob-URL. Die stumme Wiedergabe liefert über [captureStream()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/captureStream) den Audiotrack. Ein eigener Web-Audio-Ausgang bleibt beim Dateiende noch kurz geöffnet, damit auch die letzten Audioframes die Erkennung erreichen. Die Wiedergabe ist mit keinem Lautsprecher verbunden. Das Ergebnis wird erst nach Bestätigung gespeichert. Bei vorhandenen Aufnahmen liest die Schreibtransaktion den aktuellen Datensatz, bewahrt Titel und Kapitel und bricht bei inzwischen eingetragenem Text oder gelöschter Aufnahme ab.
