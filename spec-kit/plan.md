# Technischer Umsetzungsplan — AufnahmeStudio

## Phase 1: Aufnahme- & Audio-Engine
- `getUserMedia` (Mikrofon) & `getDisplayMedia` (Bildschirm + optionaler Mikrofon-Mix via `AudioContext`).
- `MediaRecorder` mit automatischer MIME-Type-Erkennung (`video/webm`, `audio/webm`).
- `AnalyserNode` → 60-fps HTML5-Canvas-Visualizer (Wellenform & Balken-Frequenzspektrum).

## Phase 2: Transkription & Kapitelmarken
- Optionaler `SpeechRecognition`-Stream (`de-DE`) mit Interim-Anzeige und Übernahme finaler Sätze inkl. Zeitstempel.
- Manueller Editor für Transkript-Zeilen und Kapitelmarken sowie `.srt`-, `.vtt`- und `.md`-Exporter.

## Phase 3: IndexedDB-Medienbibliothek & WAV-Encoder
- Speicherung echter `Blob`-Objekte in `IndexedDB` (`aufnahmestudio-db`).
- Reiner Vanilla-JS PCM-16-Bit-WAV-Encoder sowohl für die vorinstallierte Demo-Aufnahme als auch für den `.wav`-Export aufgenommener Audios.
