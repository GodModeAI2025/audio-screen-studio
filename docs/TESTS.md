# Test- & Verifikationsplan — AufnahmeStudio

## 1. Statische Prüfungen
- [x] Die App läuft als einzelne `index.html`. Die Tests werden separat mit Playwright ausgeführt.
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

## Deutsche Transkription

### Reproduzierbare Browserprüfungen

Mit Node.js, Playwright, Chromium und WebKit im Projektordner ausführen. `CHROMIUM_PATH` kann auf eine lokale Chrome-Installation zeigen.

```sh
node tests/verify.cjs
node tests/transcription.cjs
```

Der zweite Lauf verwendet den echten MediaRecorder mit synthetischen Ton- und Bildspuren. Deterministische Testdoubles steuern die Sprachpakete und die Reihenfolge der Sprachereignisse.

- Vor dem Start werden fehlende, blockierte, nicht unterstützte, laufende und abgebrochene Einrichtungen geprüft. Eine API ohne lokale Verarbeitung darf nicht starten.
- Ein Endergebnis kommt erst 160 ms nach dem Stopp an. Die alte Aufnahme darf während dieser Zeit nicht exportiert werden. Der Text der neuen Aufnahme muss nach dem Neuladen und in SRT, WebVTT und Markdown vorliegen.
- Weitere Fälle prüfen Pause und Fortsetzen, Neustart nach einem Sitzungsende, Doppelmeldungen, Verwerfen, eingefrorene Erkennung, Entwurfsmarkierung, Bildschirmton mit und ohne Mikrofon und fehlenden Ton. In Chromium unterbricht der Test den Ton und setzt die gemeldete Sprachzeit auf null zurück. Die zweite Untertitelzeile muss beim erneuten Signal beginnen.
- Bei verfügbarer Medienwiedergabe über `captureStream()` werden Abbruch, Übernahme und eine im zweiten Fenster hinzugefügte Zeile getestet. Bei fehlender Unterstützung muss die App den lokalen Alternativweg erklären.

### Echte lokale Erkennung in Chrome

Der separate Test benötigt einen Chrome mit lokaler deutscher Spracherkennung und eine kurze synthetische WAV-Datei mit den Worten „deutsche Spracherkennung“ und „schönen Tag“ am Ende. Der ausdrückliche Schalter `--install-de` erlaubt den Download des Sprachpakets in ein isoliertes temporäres Profil. Der Test entfernt dieses Profil anschließend. Die folgenden Befehle verwenden macOS mit der installierten deutschen Stimme Anna (Premium) und FFmpeg. Das Ende der WAV-Datei wird für diese Prüfung bewusst nicht mit Stille verlängert.

```sh
fixture_dir=$(mktemp -d)
say -v "Anna (Premium)" -r 154 -o "$fixture_dir/test.aiff" "Guten Morgen. Dies ist ein Test für die deutsche Spracherkennung. Heute treffen wir uns um zehn Uhr im Büro. Ich wünsche dir einen schönen Tag."
ffmpeg -loglevel error -i "$fixture_dir/test.aiff" -ar 48000 -ac 1 -c:a pcm_s16le "$fixture_dir/test.wav"
CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/native-transcription.cjs --install-de "$fixture_dir/test.wav"
```

Die Schaltfläche **Deutsch installieren** richtet das Sprachpaket ein. Danach ist der Seitenkontext offline. Chrome erkennt die gesprochene Testphrase in einer simulierten Mikrofonaufnahme, im geteilten Ton einer synthetischen Bildschirmaufnahme, bei einer nachträglich verarbeiteten Aufnahme und beim Öffnen einer Datei. Der Test prüft die Textexporte, die wieder heruntergeladene Originaldatei auf Bytegleichheit und den gespeicherten Stand nach dem Neuladen. Für diese Prüfung werden weder ein physisches Mikrofon noch eine echte Bildschirmfreigabe verwendet. Die WebKit-Prüfungen belegen die Bedienung und den Umgang mit fehlender lokaler Erkennung.
