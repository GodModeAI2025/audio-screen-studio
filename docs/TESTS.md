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

## Aufnahmespuren freigeben und lokale Spracherkennung verlangen

Die optionale Transkription benötigt ein installiertes deutsches Sprachpaket und bestätigte lokale Browserunterstützung. Die Tests erzeugen Ton und Video lokal. Für reale Aufnahmen müssen Hardware und Berechtigungen separat geprüft werden.

Mit Node.js und Playwright, installierten Browsern Chromium und WebKit, node tests/verify.cjs im Projektordner ausführen. Die Prüfung verwendet eine temporäre Kopie mit lokalem Testzugriff, getrennte Browserkontexte und synthetische Daten. Die Prüfung ersetzt keine Abnahme auf physischen Geräten.

## Aufnahmeende und Zeitmarken absichern

Pausen, das Ende der Bildschirmfreigabe und das Verwerfen einer Aufnahme werden mit synthetischen Spuren geprüft. Exportierte Textsegmente sind nach Startzeit sortiert und auf die Aufnahmedauer begrenzt.

Mit Node.js und Playwright, installierten Browsern Chromium und WebKit, node tests/verify.cjs im Projektordner ausführen. Die Prüfung verwendet eine temporäre Kopie mit lokalem Testzugriff, getrennte Browserkontexte und synthetische Daten. Die Prüfung ersetzt keine Abnahme auf physischen Geräten.

## Titel, Kapitel und Transkript in mehreren Tabs erhalten

Unabhängige Änderungen werden pro Aufnahme und Element gespeichert. Bei Widersprüchen im Änderungsverlauf eine der erhaltenen Fassungen auswählen. Das Aufnahmeformat hängt von MediaRecorder und Browser ab. Exportiere das Original sowie die gewünschten Textformate separat. Die Bedienung mit Tastatur und kleinen Bildschirmen wird durch angepasste Beschriftungen und Rückmeldungen unterstützt.

Mit Node.js und Playwright, installierten Browsern Chromium und WebKit, node tests/verify.cjs im Projektordner ausführen. Die Prüfung verwendet eine temporäre Kopie mit lokalem Testzugriff, getrennte Browserkontexte und synthetische Daten. Die Prüfung ersetzt keine Abnahme auf physischen Geräten.

## Herunterladen der Originalaufnahme klar benennen

Die Beschriftung beschreibt den Download. Der Test vergleicht die Dateigröße mit der synthetischen Aufnahme.

Mit Node.js und Playwright, installierten Browsern Chromium und WebKit, node tests/verify.cjs im Projektordner ausführen. Die Prüfung verwendet eine temporäre Kopie mit lokalem Testzugriff, getrennte Browserkontexte und synthetische Daten. Die Prüfung ersetzt keine Abnahme auf physischen Geräten.

## Aufnahmestatus lesbar neben der Wellenform anzeigen

Der Aufnahmestatus steht als Text unter der Grafik. Die Zeichenfläche berücksichtigt die aktuelle Breite und Pixeldichte.

Mit Node.js und Playwright, installierten Browsern Chromium und WebKit, node tests/verify.cjs im Projektordner ausführen. Die Prüfung verwendet eine temporäre Kopie mit lokalem Testzugriff, getrennte Browserkontexte und synthetische Daten. Die Prüfung ersetzt keine Abnahme auf physischen Geräten.

## Aufnahme und Transkriptaktionen eindeutig benennen

Die Löschaktion nennt den Zeitpunkt der Transkriptzeile. Aufnahme verwerfen erfordert eine Bestätigung.

Mit Node.js und Playwright, installierten Browsern Chromium und WebKit, node tests/verify.cjs im Projektordner ausführen. Die Prüfung verwendet eine temporäre Kopie mit lokalem Testzugriff, getrennte Browserkontexte und synthetische Daten. Die Prüfung ersetzt keine Abnahme auf physischen Geräten.

## Aufnahmen per Tastatur öffnen

Aufnahmen sind als Aktionen mit Zielbezug ausgezeichnet. Eingabetaste und Leertaste öffnen die Auswahl.

Mit Node.js und Playwright, installierten Browsern Chromium und WebKit, node tests/verify.cjs im Projektordner ausführen. Die Prüfung verwendet eine temporäre Kopie mit lokalem Testzugriff, getrennte Browserkontexte und synthetische Daten. Die Prüfung ersetzt keine Abnahme auf physischen Geräten.

## Wiedergabe ab der gewählten Zeile deutlich beschriften

Bei gleicher angezeigter Sekunde unterscheidet der zugängliche Name die Transkriptzeile. Die Löschaktion bezieht sich auf die ausgewählte Aufnahme. Getestet mit synthetischem Ton, zwei Sprungzielen und Löschabbruch.

## Lokale Aufnahmeänderungen ohne zweite Medienkopie anzeigen

Ein synthetischer Audiostream erzeugt eine echte Testaufnahme. Der Test ändert den Titel und kontrolliert die Bibliothek sowie den Markdown-Export im zweiten Fenster. Für den Abgleich wird nur eine Änderungskennung benötigt. Beide Browser öffnen die App direkt als Datei und an einem vollständig lokal abgefangenen gemeinsamen HTTPS-Ursprung.
