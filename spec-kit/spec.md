# Produkt-Spezifikation — AufnahmeStudio

## 1. Zielsetzung
Browser-Studio für Audio- und Bildschirmaufnahmen mit Live-Visualisierung, Transkription, Kapitelmarken und offenem Dateiexport (`.webm`, `.wav`, `.srt`, `.vtt`, `.md`).

## 2. User Stories
- **US-01 Audio- & Screen-Recording:** Als Nutzer kann ich wahlweise mein Mikrofon oder meinen Bildschirm (mit Audio) aufnehmen, pausieren und beenden.
- **US-02 Live-Visualizer:** Während der Aufnahme zeigt ein HTML5-Canvas die aktuelle Wellenform oder das Frequenzspektrum über die `Web Audio API`.
- **US-03 Transkription & Kapitel** erlaubt lokale Erkennung auf Deutsch für eine laufende Aufnahme, eine gespeicherte Aufnahme ohne Text oder eine lokale Datei. Die App bietet vor dem Start die Einrichtung eines fehlenden Sprachpakets an. Erkannte und manuell ergänzte Zeilen sind mit Zeitstempeln bearbeitbar. Ein Klick springt im Player an diese Position.
- **US-04 Bibliothek & Export:** Alle Aufnahmen werden in `IndexedDB` gespeichert, lassen sich mit variabler Geschwindigkeit abspielen und als `.webm`, `.wav`, `.srt`, `.vtt` oder `.md` exportieren.
