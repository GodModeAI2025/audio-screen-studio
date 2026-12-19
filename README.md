# AufnahmeStudio — Browser-Audio-, Transkriptions- & Screen-Recording-Studio

Eine vollständig lokal im Browser laufende **Single-File-HTML-Anwendung** für Mikrofon-Aufnahmen, Bildschirm- & Audio-Mitschnitte, Live-Wellenform-/Frequenz-Visualisierung, Browser-Spracherkennung, zeitgestempelte Transkripte & Kapitelmarken sowie lokale Medienbibliothek in `IndexedDB`.

## In einer Minute ausprobieren
1. `index.html` direkt im Browser öffnen — eine sofort abspielbare **Demo-Aufnahme** (synthetisiertes lokales WAV-Beispiel mit Transkript & Kapitelmarken) ist bereits geladen.
2. Auf **Mikrofon-Aufnahme** oder **Bildschirm + Audio** klicken, um live mit der `MediaRecorder API` aufzuzeichnen (inkl. Canvas-Wellenform & optionaler Live-Transkription via `Web Speech API`).
3. Im **Transkript- & Kapitel-Editor** Zeitstempel anklicken (springt direkt an die Stelle im Player), neue Zeilen/Kapitel ergänzen und als **`.srt`**, **`.vtt`** oder **`.md`** exportieren.
4. Aufnahmen bleiben als echte Medien-Blobs in `IndexedDB` gespeichert und lassen sich als **`.webm`** oder **`.wav`** herunterladen.

## Funktionsumfang
- **MediaRecorder API:** Mikrofon-Audio (`getUserMedia`) sowie Bildschirm + System-/Mikrofon-Audio (`getDisplayMedia` + Web Audio Mixer), inkl. Pause/Fortsetzen.
- **Web Audio API Live-Visualizer:** HTML5-Canvas mit umschaltbarer **Wellenform**- und **Frequenzspektrum**-Ansicht in Echtzeit.
- **Web Speech API Live-Transkription:** Automatische deutsche Spracherkennung während der Aufnahme (mit sauberem Fallback, falls der Browser die API nicht unterstützt).
- **Transkript- & Kapitelmarken-Editor:** Zeitgestempelte Segmente & Kapitel, Klick-zum-Springen im Player, Wiedergabegeschwindigkeit (`0.75×` bis `2×`).
- **Offene Exportformate:** `.srt` (SubRip), `.vtt` (WebVTT), `.md` (Markdown), `.webm` (Original-Stream) und clientseitige `.wav`-Konvertierung via `AudioContext.decodeAudioData`.
- **Local-First Bibliothek:** Speichert Medien-Blobs und Transkripte direkt in `IndexedDB`; Multi-Tab-Sync via `BroadcastChannel`.

## Abgedeckte Top-100-Business-Kategorien
- Screen-Recording & Video-Tutorials
- Podcast- & Sprachnotiz-Aufnahme
- Meeting-Transkription & Untertitel-Erstellung (`.srt`/`.vtt`)
- Lokale Medien- & Kapitel-Notizen

## Datenschutz & Lizenz
Alle Aufnahmen und Transkripte verbleiben ausschließlich lokal im Browser (`IndexedDB`). Veröffentlicht unter der **MIT-Lizenz** (siehe `LICENSE`).
