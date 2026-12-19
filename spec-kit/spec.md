# Produkt-Spezifikation — AufnahmeStudio

## 1. Zielsetzung
Browser-Studio für Audio- und Bildschirmaufnahmen mit Live-Visualisierung, Transkription, Kapitelmarken und offenem Dateiexport (`.webm`, `.wav`, `.srt`, `.vtt`, `.md`).

## 2. User Stories
- **US-01 Audio- & Screen-Recording:** Als Nutzer kann ich wahlweise mein Mikrofon oder meinen Bildschirm (mit Audio) aufnehmen, pausieren und beenden.
- **US-02 Live-Visualizer:** Während der Aufnahme zeigt ein HTML5-Canvas die aktuelle Wellenform oder das Frequenzspektrum über die `Web Audio API`.
- **US-03 Transkription & Kapitel:** Live erkannte oder manuell eingegebene Textzeilen werden mit Zeitstempeln gespeichert; ein Klick springt im Player exakt an die Position.
- **US-04 Bibliothek & Export:** Alle Aufnahmen werden in `IndexedDB` gespeichert, lassen sich mit variabler Geschwindigkeit abspielen und als `.webm`, `.wav`, `.srt`, `.vtt` oder `.md` exportieren.
