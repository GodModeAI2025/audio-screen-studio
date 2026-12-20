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

## Podcast-Studio

### Tests einrichten

Nur für die Tests werden Node.js, Playwright mit Chromium und WebKit, Python 3, FFmpeg sowie einige Prüfwerkzeuge benötigt. Für die App selbst genügt die `index.html`. Aus dem Projektordner heraus kann die Testumgebung in einem separaten Verzeichnis installiert werden.

```sh
qa_dir=$(mktemp -d)
npm install --prefix "$qa_dir" --no-audit --no-fund --ignore-scripts playwright@1.66.1 pngjs@7.0.0 jsqr@1.4.0 axe-core@4.14.1
export NODE_PATH="$qa_dir/node_modules"
"$qa_dir/node_modules/.bin/playwright" install chromium webkit
node tests/podcast.cjs --full --mixed --reconnect
node tests/podcast.cjs --full --webkit-host --reconnect
node tests/podcast.cjs --file --full --mixed --reconnect
node tests/podcast-controls.cjs --axe
node tests/podcast-controls.cjs --mixed --axe
node tests/podcast-resume.cjs --mixed
node tests/podcast-faults.cjs
node tests/podcast-dialogs.cjs --axe
```

Die Standardläufe ersetzen die Mikrofone durch erzeugte Signale und die WebSocket-Vermittlung durch einen lokalen Nachrichtenaustausch. Browserprofile, WebRTC, AudioWorklets, IndexedDB und Dateiexporte sind real. Bei der ICE-Verbindungssuche kann das konfigurierte STUN-Ziel kontaktiert werden. `CHROMIUM_PATH` kann auf eine lokale Chrome-Installation zeigen. `PODCAST_OUTPUT` legt den Zielordner für Testdaten fest. Prüfbilder können temporäre Einladungen der Testläufe zeigen und bleiben lokal.

- `podcast.cjs` liest den QR-Code mit einem separaten Decoder und verbindet vier Browserprofile per Link und Code. Der vierte Gast wird abgewiesen. Die Testfrequenzen 381, 611, 891 und 1.121 Hz dienen als vier Stimmen. Das Kopfhörersignal jedes Gasts enthält die drei anderen Frequenzen. Die Aufnahme umfasst eine Stummschaltung, ein Kapitel und mit `--reconnect` einen erzwungenen Verbindungsabbruch.
- `check-podcast.py` öffnet die heruntergeladene ZIP-Datei, kontrolliert die Prüfsummen, prüft die WAV-Daten und decodiert das MP3 unabhängig mit FFmpeg. Es vergleicht Länge, Trennung der vier Frequenzen, Stille in der stummgeschalteten Spur und beide Gesamtmixe. Zusätzlich werden Wiedergabe, Änderung und Rücknahme von Schnitt, Versatz und Lautstärke, Textexport und Neuladen geprüft.
- `podcast-controls.cjs` prüft Einwilligung, Tastatur, Mikrofonwechsel, Testton, Einladungsdaten, Ablehnung, Warteraum ohne Ton, gemeinsamen Neustart nach Countdown-Abbruch und den Editor. Die Zwischenablage und das Teilen des Systems werden simuliert. Mit `--axe` werden zwölf Ansichten in zwei Größen und Farbschemata pro Lauf geprüft. Das ist keine vollständige Prüfung mit assistiven Geräten.
- `podcast-dialogs.cjs` prüft mit Chrome und WebKit, dass Einlass, Abbrechen über Schaltfläche und Escape sowie das Entfernen eines Gastes die Tonverarbeitung erhalten. Nach dem Entfernen wird der Pegel der heruntergeladenen Solospur gemessen. Mit `--live` trennt der Test zusätzlich den öffentlichen Vermittlungskanal, betätigt **Erneut verbinden** und prüft den Beitritt mit demselben Code. Der Test zum Exportabbruch löst die Abbruchschaltfläche programmgesteuert aus, bevor die kurze WAV fertig ist.
- `podcast-resume.cjs` trennt die Verbindung unmittelbar vor dem Stopp. Es prüft fortlaufende Tonblöcke bei offener Rückfrage zum Beenden und vergleicht die bestätigte Gastspur mit der WAV-Kopie, prüft eine vorzeitig beendete Aufnahme, einen ungültigen Import, die wiederhergestellte Datei nach Neuladen und die Löschung der zugehörigen Datensätze.
- `podcast-faults.cjs` prüft einen falschen Code, verweigerte Mikrofonfreigabe, ungültige TURN-Konfiguration und eine simulierte Browserquote. Erzeugte Schreibfehler betreffen die Projektanlage, den ersten Tonblock, spätere Blöcke und die Abschlussdaten. Vorhandenes Audio muss als Teilaufnahme exportierbar bleiben.

### Optionale Verbindungs- und Langzeitprüfungen

```sh
npm install --prefix "$qa_dir" --no-audit --no-fund --ignore-scripts node-turn@0.0.6
node tests/podcast-turn.cjs
node tests/podcast-turn.cjs --chrome
PODCAST_EXTRA_SECONDS=600 node tests/podcast.cjs --full --mixed --reconnect --stream
node tests/podcast.cjs --live --full --mixed --reconnect
PODCAST_URL="https://godmodeai2025.github.io/audio-screen-studio/" node tests/podcast.cjs --live --full --mixed --reconnect
```

Der optionale TURN-Test richtet nur für den Testprozess einen lokalen UDP-Dienst auf `127.0.0.1` mit flüchtigen Zugangsdaten ein. Die Browser lassen ausschließlich Relay-Kandidaten zu. Die beiden WebKit-Profile erreichten im Test über diesen Weg den Datenaustausch. Ohne Relay kam bei dieser Kombination auf dem Testgerät kein Kanal zustande. Gemischte Paare und Chrome-Paare funktionierten direkt.

Für den Langzeitlauf mit Chrome als Host mehrere GB freien Platz einplanen. Der Test ersetzt den nativen Speicherdialog durch ein Ziel im privaten Dateisystem des isolierten Browserprofils. Er prüft die Schreibvorgänge am echten Dateistream, öffnet das Ergebnis erneut und misst die Spuren auch während und am Ende der Aufnahme.

Nur `--live` verwendet die öffentliche PeerJS-Vermittlung. `PODCAST_URL` ruft die veröffentlichte Website auf und vergleicht vor der Bedienung die gelieferte Datei mit dem lokalen Stand. Alle Teilnehmer dieses Tests laufen auf demselben Rechner. Physische Mikrofone, mobile Betriebssysteme, verschiedene Internetanschlüsse und die Freigabedialoge eines echten Geräts müssen separat geprüft werden.

### Zwei deutsche Stimmen

Zusätzlich zur synthetischen Datei `test.wav` aus der Solo-Prüfung eine zweite erzeugen. Das folgende Beispiel setzt die dort beschriebene macOS-Umgebung voraus.

```sh
say -v "Anna (Premium)" -r 150 -o "$fixture_dir/gast.aiff" "Hallo und herzlich willkommen. Wir sprechen heute über die Sommerferien. Ich fahre morgen mit dem Zug nach Berlin. Vielen Dank für die Einladung."
ffmpeg -loglevel error -i "$fixture_dir/gast.aiff" -ar 48000 -ac 1 -c:a pcm_s16le "$fixture_dir/gast.wav"
CHROMIUM_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/podcast-native.cjs --install-de "$fixture_dir/test.wav" "$fixture_dir/gast.wav"
```

Der Test verwendet zwei temporäre Chrome-Profile, erlaubt ausdrücklich die Einrichtung des deutschen Sprachpakets und weist bekannte Wörter im heruntergeladenen Markdown der richtigen Person zu. Die Sprachdaten werden synthetisch eingespielt. Das Ergebnis belegt die Zuordnung der Testphrasen. Es liefert keine allgemeine Aussage über die Erkennungsqualität bei realen Gesprächen.

## Wiederherstellung prüfen

Die Läufe verwenden isolierte Testprofile und künstlich erzeugte Medien. Chromium bricht den Renderer über `Page.crash` ab. WebKit prüft das Schließen des Tabs. Es werden weder ein echtes Mikrofon noch ein persönlicher Bildschirm aufgezeichnet.

```sh
node tests/recording-crash.cjs
node tests/recording-crash.cjs --webkit
node tests/podcast-crash.cjs
```

Die Solo-Probe kontrolliert Abschnitte von Ton- und Bildschirmaufnahmen, die lokale Wiederherstellung, Original und abgeschlossene WebM-Datei sowie den Umgang mit aktiven Tabs und der Löschbestätigung. Die Podcast-Probe vergleicht vor dem Host-Ausfall gespeicherte PCM-Samples mit den danach wirklich heruntergeladenen WAV-Spuren. Sie kontrolliert Kapitel, fehlende Abschlussmarkierung und Gastkopie. Das ist keine Aussage über beliebige Geräte oder lange Konferenzen.

## Quellen und Lizenztexte prüfen

Die beiden folgenden Läufe öffnen die Offline-Ansicht mit Touch beziehungsweise Tastatur, vergleichen die aufgeklappten Texte mit den Projektdateien und prüfen Escape, Fokusrückkehr und Linkziel. Das externe Ziel wird lokal abgefangen. Mit `--pages` als letztem Argument prüft der Test die öffentliche Seite und vergleicht die HTML-Datei byteweise.

```sh
node tests/licenses.cjs chromium
node tests/licenses.cjs webkit
```
