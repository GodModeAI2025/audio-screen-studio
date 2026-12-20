# Technischer Umsetzungsplan — AufnahmeStudio

## Phase 1: Aufnahme- & Audio-Engine
- `getUserMedia` (Mikrofon) & `getDisplayMedia` (Bildschirm + optionaler Mikrofon-Mix via `AudioContext`).
- `MediaRecorder` mit automatischer MIME-Type-Erkennung (`video/webm`, `audio/webm`).
- `AnalyserNode` → 60-fps HTML5-Canvas-Visualizer (Wellenform & Balken-Frequenzspektrum).

## Phase 2: Transkription & Kapitelmarken
- Lokale deutsche Spracherkennung mit vorheriger Prüfung des Sprachpakets, optionaler Installation und zeitgestempelten Ergebnissen von der aufgenommenen Tonspur.
- Stumme Nachtranskription der lokalen Aufnahmen und Dateien in Echtzeit. Der Text wird erst nach Bestätigung gespeichert.
- Manueller Editor für Transkript-Zeilen und Kapitelmarken sowie `.srt`-, `.vtt`- und `.md`-Exporter.

## Phase 3: IndexedDB-Medienbibliothek & WAV-Encoder
- Speicherung echter `Blob`-Objekte in `IndexedDB` (`aufnahmestudio-db`).
- Reiner Vanilla-JS PCM-16-Bit-WAV-Encoder sowohl für die vorinstallierte Demo-Aufnahme als auch für den `.wav`-Export aufgenommener Audios.

## Phase 4 · Podcast-Raum und Einzelspuren

- Raumcode und QR-Code im Browser erzeugen. Einladungen im URL-Fragment auswerten. PeerServer für WebRTC-Signalisierung, optionales TURN und einen Warteraum mit Einlass durch den Host verwenden.
- Gespräch je Gast ohne die eigene Stimme mischen. Vor der Aufnahme die Schreibfähigkeit jedes Beteiligten bestätigen. Auf allen Geräten lokale 48-kHz-PCM-Spuren über ein AudioWorklet anlegen.
- Einzelne Tonblöcke in IndexedDB speichern, über einen geordneten Datenkanal übertragen und erst nach dem Schreiben bestätigen. Bei Wiederverbindung am letzten bestätigten Stand fortsetzen.

## Phase 5 · Mehrspur-Editor und Ausgabe

- Gemeinsame Zeitachse mit Abhörmix, Ausschnitt, Lautstärke, Stummschaltung, Zeitversatz, Kapiteln und nach Stimmen getrenntem Text.
- Lokale Gastkopie für unterbrochene Spuren übernehmen. WAV-Spuren, WAV- und MP3-Mix, Transkript und Kapitel einzeln oder als ZIP exportieren.
- Mit unabhängig erzeugten Signalen die Trennung der Spuren im Dateiexport und das Gesprächssignal jeder Person prüfen.
