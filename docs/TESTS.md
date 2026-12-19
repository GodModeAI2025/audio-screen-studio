# Test- & Verifikationsplan — AufnahmeStudio

## 1. Statische Prüfungen
- [x] Alle 9 Projektdateien vorhanden.
- [x] JS-Syntaxprüfung via `new Function(script)` fehlerfrei.
- [x] Null externe CDN-Referenzen.

## 2. Funktionale Tests
- **Demo-Aufnahme:** Beim ersten Öffnen ist eine Demo-Aufnahme in der Bibliothek; Play, Geschwindigkeitswechsel (`1.5×`) und Klick auf Kapitelmarken funktionieren sofort.
- **Transkript-Export:** Export als `.srt`, `.vtt` und `.md` erzeugt valide Zeitstempel-Dateien.
- **Audio-Export:** Download als `.wav` erzeugt eine abspielbare PCM-WAV-Datei.
- **Live-Aufnahme:** Mikrofon- oder Bildschirm-Aufnahme starten → Live-Canvas animiert, Stop speichert neuen Eintrag dauerhaft in `IndexedDB`.
