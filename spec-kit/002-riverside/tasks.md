# Prüfplan und Abnahme

**AufnahmeStudio 0.1.0** · [Anforderungen](spec.md) · [Architektur](plan.md) · [Dienst](../../studio-service/README.md) · [Erste Aufnahme](../../macOS/START.md)

Die automatisierten Prüfungen nutzen erzeugte Bild- und Tonsignale, eigene lokale Dienstinstanzen und temporäre Datenverzeichnisse. Sie benötigen keine persönlichen Aufnahmen, Anmeldedaten oder Gerätezustimmungen. Echte Apple-Hardware, öffentliche Netzwege und produktive Dienste brauchen eigene Abnahmen.

## Gesamtlauf wiederholen

Der Aufruf erfolgt im Hauptordner des Repositorys. Verwendet wurden ein Mac mit Apple Silicon, Xcode 27.2 mit macOS-SDK, XcodeGen 2.45.4, Node.js 24.19 mit npm, Google Chrome, Playwright 1.66.1, axe-core 4.14.1 sowie `ffmpeg`, `ffprobe` und `openssl`. Für den WebA-Import wird ein FFmpeg-Build mit libopus benötigt. Für die Mac-Videoprüfung muss der gewählte Browser H.264 in MP4 aufzeichnen können. Das Programm baut die native App, öffnet eigene Testfenster und beendet in den Abbruchproben ausschließlich seine eigenen Testprozesse.

```sh
tools="$(mktemp -d)"
npm install --prefix "$tools" --no-fund --no-audit --ignore-scripts playwright@1.66.1 axe-core@4.14.1
export NODE_PATH="$tools/node_modules"
export CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$tools/node_modules/.bin/playwright" install chromium webkit
macOS/Scripts/verify.sh
```

[verify.sh](../../macOS/Scripts/verify.sh) gibt am Anfang sein neues Verzeichnis aus. Es enthält `Pruefungen.tsv`, ein Protokoll je Schritt, Ansichten der Testdaten und bei Erfolg das geprüfte `AufnahmeStudio-Mac.zip`. Bei einem Fehler endet der Lauf mit einem Verweis auf das betreffende Protokoll. Die Verzeichnisse enthalten lokale Pfade und Testdaten. Sie sind für die eigene Auswertung gedacht.

## Was die 29 Schritte belegen

| Nachweis | Prüfung und messbare Bedingung |
| --- | --- |
| Debug | XcodeGen, Medienfenster, Projekt, CLI und Erweiterung bauen. Signatur und Ressourcen prüfen |
| Dienst | [Diensttests](../../studio-service/test/) für Archiv, Rollen, Identität, Freigaben, Medienzustände, Zeitbezug und Wiederholung bereits bestätigter Abschnitte |
| Empfang | [Gasteinstieg](../../studio-service/test/lobby.mjs) in Chromium und WebKit mit 320, 390, 820 und 1360 Pixeln. Sichtbarkeit, Höhe, Tastatur, Vorschau, Pegel und 24 automatisierte Zugänglichkeitsproben |
| Besetzung | [Vier Teilnehmende](../../studio-service/test/panel.mjs) mit echten WebRTC-Verbindungen, zwei gleichnamigen Gästen, Produktion und fünftem Warteplatz. 24 empfangene Mediensignale und acht heruntergeladene Ton- und Bilddateien. Kein fremder Chat und keine Medien im Warteraum |
| Gastneustart | [Tab-Abbruch](../../studio-service/test/recovery.mjs) mit offenen Blöcken. Neue Seite ohne Sitzungsspeicher, ursprüngliche Einladung, Nachlieferung ohne Gerätezugriff, bytegleicher Download und Kennzeichnung der Teilaufnahme |
| Bildformat | [AVFoundation-Prüfer](../../macOS/Tests/ResizeProbe.swift) für die tatsächlich zusammengesetzte Browser-Bildschirmspur bauen |
| Dienstneustart-Chromium und Dienstneustart-WebKit | Je zwei getrennte [Browserprofile](../../studio-service/test/conversation.mjs), ein Chat, Stummschalten, Freigabe und 30 Sekunden gestoppter Dienst. Nach dem Wiederverbinden fünf decodierbare Spuren und drei identische Gastkopien |
| Netzstillstand-Chromium und Netzstillstand-WebKit | Lokaler HTTPS-Proxy hält die Signalisierungsverbindungen offen und verwirft 30 Sekunden Daten. Ausfallanzeige, erneuter Einlass in denselben Anruf und neuer Chat. Bildschirm von 640 × 360 über 400 × 580 auf 960 × 540 ändern. Die Mac-Prüfung liest die drei Farbsignale in Reihenfolge bis zum Ende |
| RateTest | [Acht Durchgänge](../../macOS/Tests/RateTest.swift) mit unterschiedlichen Blocklängen und 44,1, 48 oder 96 kHz Eingang. Anzahl und Signal nach der Wandlung prüfen |
| WriterTest | [Ringpuffer und Dateiausgabe](../../macOS/Tests/WriterTest.swift) mit 192.000 Samples, davon 48.000 stumm, 120 decodierten Bildern, 72.000 Samples im Ausschnitt, Lückenerkennung und erneuter Öffnung |
| QualityTest | [720p, 1080p und 2160p](../../macOS/Tests/QualityTest.swift) mit je 78 nummerierten Kamerabildern, 39 Bildschirmbildern in 1080p und 124.800 Tonwerten. Bildnummern, Auflösung und Zeitstempel im exportierten Film auslesen |
| MixTest | [Mischung](../../macOS/Tests/MixTest.swift) mit zwei Abtastraten, versetzten Stimmen, Pegel, Stummschaltung, spätem Schnitt und dem letzten Tonwert. Ein Versatz von 1,7 ms muss bei 48 kHz zu 82 leeren und 144.000 Nutzsamples führen |
| UpdateTest | [Temporärer Ed25519-Schlüssel](../../macOS/Tests/UpdateTest.swift). Prüfung von Signatur, Version, Quelle, Dateilänge und verändertem Inhalt |
| DriveTest | [Anbietermodell](../../macOS/Tests/DriveTest.swift) mit Wiederöffnung, Änderungsständen, Freiplatzgrenze, blockierten Pfaden, explizitem Abbruch und Schutz bearbeiteter Exporte |
| DriveSyncTest | [Getrennte Prozesse](../../macOS/Tests/DriveSyncTest.swift) bei geschlossener Haupt-App. Wiederanlauf nach dem ersten von drei Abschnitten, geändertes Original und Import von Opus in WebA. Heruntergeladene Dateien müssen bytegleich bleiben |
| CallTest | [Zwei native WebKit-Ansichten](../../macOS/Tests/CallTest.swift) mit mediasoup, jeweils empfangenem Ton und Kamera, Bildschirm, Chat und gemeinsamem Aufnahmestart |
| HybridTest | [Zwei lokale Journale](../../macOS/Tests/HybridTest.swift) mit kontrolliertem Start nach Ablehnung eines Starts ohne Medien. 60 Sekunden gestoppter Dienst und erzwungener Prozessabbruch vor dem vollständigen Hochladen. 208 Abschnitte, je 3.312.000 bitgleiche Tonwerte und 1.035 decodierte Bilder. Dies ist ein gezielter Test der Aufnahme- und Speicherpfade |
| Steuerung | [Gestartete Debug-App](../../macOS/Tests/desktop.mjs) mit zweiter Instanz, gesperrter und erlaubter CLI, Apple Events, direkten Intent-Aufrufen, mehrfacher Bildschirmfreigabe und Schnitt. Gemessene Befehlszeiten jeweils unter 500 ms. Stumme Abschnitte und 14.400 Samples im Schnitt aus der Datei lesen |
| VierStimmen | [Mischpult](../../macOS/Tests/voices.mjs) mit vier unterschiedlichen Frequenzen und zwei gleichnamigen Personen. Im eigenen App-Fenster jeden Stummschalter und Regler bedienen, Sperre und Rückstellung prüfen. Der WAV-Export muss genau die zweite gleichnamige Stimme ausblenden |
| ZweiMacProfile | [Zwei native Prozesse](../../macOS/Tests/duo.mjs) auf einem Mac, getrennte Daten, zwei Folgen, erneute Zustimmung, Rechteentzug und erneute Zulassung. Gastton auf beiden Seiten bytegleich |
| FrueherAbbruch und LaufenderAbbruch | [Prozessende der Leitung](../../macOS/Tests/guest.mjs) vor dem ersten Hostblock und mitten in der Aufnahme. Geordnete Kennzeichnung als Teilaufnahme, keine ungefragte Wiederaufnahme. Bereits gesicherte Blöcke nach dem Neustart genau einmal beim Dienst |
| Gemeinsam | Native Leitung und Chrome-Gast über echten Medienrouter. Chat, Fokus, Raster, privater Text, bewegte Farbsignale, Bildschirmspur, 60 Sekunden Dienstausfall, erneuter Empfang, fünf Spuren im wieder geöffneten Projekt, Vorschau und Export |
| Episodenmix | Beide Stimmen der gerade erzeugten langen Aufnahme am Anfang und Ende nachweisen. Die ganze AAC-Gastspur viermal lesen und die Länge jeweils mit dem Einzelspur-Decoder abgleichen. Die letzten 72.000 Abtastpositionen mit einem getrennten Endschnitt vergleichen. Bei AAC sind einzelne Rundungsabweichungen um höchstens eine 16-Bit-Stufe zulässig. Zwei Kameras und eine Bildschirmspur jeweils mit beiden Stimmen als 3,2-Sekunden-Film exportieren |
| Universal | App, CLI und Erweiterung für arm64 und x86_64 bauen, Signatur und eingebettete Ressourcen prüfen |
| Paket | [ZIP](../../macOS/Scripts/package.sh) erstellen, neu entpacken und mit dem Ausgangsbestand vergleichen. Kein Testzugang und keine Schlüssel oder Aufnahmeprofile enthalten |
| Freigabewerkzeug | [Signierprogramm](../../macOS/Scripts/sign-update.swift) mit dem Swift-Compiler prüfen. Im Test werden keine Betreiber- oder Apple-Schlüssel verwendet |

## Zusätzlich den Starter im Paket prüfen

Die lokale Standardadresse und der Medienport müssen frei sein. Verwende ein neu entpacktes Testexemplar und ersetze die erste Zeile durch das Ergebnisverzeichnis aus dem Lauf. Der Starter installiert im entpackten Testordner seine festgelegten Abhängigkeiten. [Der Test](../../studio-service/test/launcher.mjs) verwendet dafür ein eigenes temporäres Benutzerverzeichnis, überprüft die Rechte des lokalen Schlüssels und legt ein Teststudio an.

```sh
ausgabe="/Pfad/zum/Pruefverzeichnis"
ziel="$(mktemp -d)"
ditto -x -k "$ausgabe/AufnahmeStudio-Mac.zip" "$ziel"
node studio-service/test/launcher.mjs "$ziel/AufnahmeStudio-Mac/Studio-Dienst starten.command"
```

## Offene Abnahme vor dem Einsatz mit echten Gästen

- [ ] **SC-001 und SC-005** · Zwei physische Geräte in getrennten Netzen verbinden. Ein durchlaufendes Referenzsignal aufnehmen. 60 Sekunden Netztrennung, Dienstneustart und Neustart des Macs getrennt prüfen. Für jeden Versuch den letzten quittierten Abschnitt, den Wiederanlauf sowie Bilder und Tonwerte beider Dateien protokollieren. Während eines Prozessabbruchs können noch nicht dauerhaft gespeicherte Abschnitte verloren gehen.
- [ ] **SC-002** · Mit Kopfhörern und externem Loopback den tatsächlichen Versatz eines Impulses zwischen Eingang und Ausgang messen. Ziel unter 20 ms. USB-Gerät während der Aufnahme wechseln und trennen. Auf hörbare Störungen, korrekte Meldung und Erhalt der bisherigen Spuren achten. Die App zeigt nur die vom Gerät gemeldeten Zeiten an.
- [ ] **SC-003** · Nach installierter Ausgabe und Freigabe in der App die echten Apple-Kurzbefehle und AppleScript aus einem anderen Prozess verwenden. Ende zu Ende unter 500 ms messen. Die automatisierten Intent-Aufrufe messen die Aktionslogik im App-Prozess.
- [ ] **SC-004** · Mit signierter App, passender Gruppe und registrierter Finder-Domäne Dateien hinein- und herausziehen. Bei geöffneter und geschlossener App höchstens fünf Sekunden bis zur sichtbaren Änderung im Finder messen.
- [ ] **Umgebung** · Auf macOS 15 sowie auf Intel separat starten. Kamera, Mikrofon und Bildschirmfreigabe einmal erlauben und einmal ablehnen. In einer echten Aufnahme prüfen, dass das eigene Skript nicht auf der Bildschirmspur erscheint. Den Studio-Link über Launch Services testen.
- [ ] **Betrieb** · Eigenen HTTPS-Endpunkt mit Medienport, produktive SSO-Rechte, geteilten Schlüsselbund, Apple-Modell und signiertes, notarisiertes Update mit eigener Schlüsselverwaltung prüfen. Für die reale Veröffentlichung Aufbewahrung und Löschung der Medien festlegen.

Ein korrektes Prüfsignal im Test ist eine Aussage über den jeweiligen Aufbau. Es ist keine Zusicherung verlustfreien Betriebs bei beliebigen Geräten, Ausfällen oder langen Sitzungen.
