# Produkt-Spezifikation — AufnahmeStudio

## 1. Zielsetzung
Browser-Studio für Audio- und Bildschirmaufnahmen mit Live-Visualisierung, Transkription, Kapitelmarken und offenem Dateiexport (`.webm`, `.wav`, `.srt`, `.vtt`, `.md`).

## 2. User Stories
- **US-01 Audio- & Screen-Recording:** Als Nutzer kann ich wahlweise mein Mikrofon oder meinen Bildschirm (mit Audio) aufnehmen, pausieren und beenden.
- **US-02 Live-Visualizer:** Während der Aufnahme zeigt ein HTML5-Canvas die aktuelle Wellenform oder das Frequenzspektrum über die `Web Audio API`.
- **US-03 Transkription & Kapitel** erlaubt lokale Erkennung auf Deutsch für eine laufende Aufnahme, eine gespeicherte Aufnahme ohne Text oder eine lokale Datei. Die App bietet vor dem Start die Einrichtung eines fehlenden Sprachpakets an. Erkannte und manuell ergänzte Zeilen sind mit Zeitstempeln bearbeitbar. Ein Klick springt im Player an diese Position.
- **US-04 Bibliothek & Export:** Alle Aufnahmen werden in `IndexedDB` gespeichert, lassen sich mit variabler Geschwindigkeit abspielen und als `.webm`, `.wav`, `.srt`, `.vtt` oder `.md` exportieren.

## 3. Podcast

- **US-05 Raum eröffnen.** Als Host lade ich bis zu drei Gäste per Code, Link oder QR-Code ein. Ich kann die Personen einzeln einlassen, ablehnen oder vor der Aufnahme entfernen.
- **US-06 Als Gast teilnehmen.** Ich kann meinen Ton testen, mich stummschalten und der Aufnahme zustimmen. Nach dem Einlass höre ich die anderen Personen. Ich kann meine Spur vorzeitig beenden und lokal sichern.
- **US-07 Gemeinsam aufnehmen.** Der Host startet und beendet die Aufnahme für alle. Jede Stimme wird getrennt aufgezeichnet und beim Host gespeichert. Bei einem Verbindungsabbruch kann der Gast im gleichen Fenster nachsenden. Eine fehlende Spur wird als solche gekennzeichnet.
- **US-08 Folge bearbeiten.** Als Host kann ich die vier möglichen Spuren ausrichten und mischen, Kapitel und Transkript korrigieren und die Dateien gemeinsam als ZIP sichern. Die eigenen Rohaufnahmen bleiben beim Mischen unverändert.
