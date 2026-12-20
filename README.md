# AufnahmeStudio

Mit [AufnahmeStudio](https://godmodeai2025.github.io/audio-screen-studio/) nimmst du allein oder mit Gästen auf. Der Modus **Solo** unterstützt Mikrofon, Bildschirm und Transkription. Im Modus **Podcast** erhält der Host eine eigene Tonspur pro Person.

## Auch für macOS

Die [native Mac-App](macOS/README.md) ergänzt das Browserstudio um Video. Du kannst einen Videoanruf mit bis zu vier Personen aufnehmen, eigene Kamera-, Ton- und Bildschirmspuren sichern und die Stimmen zu einer Folge mischen. Die [Kurzanleitung](macOS/START.md) erklärt die erste Aufnahme, den Gastlink und die Wiederherstellung.

Eine Einzelaufnahme läuft lokal ab macOS 15. Für gemeinsame Videositzungen brauchst du den [eigenen Studiodienst](studio-service/README.md). Der Dienst speichert die übertragenen Spuren, bis der Betreiber sie entfernt. Gäste öffnen seinen Link im Browser oder auf dem Mac. Die Einladungscodes der Audioversion gehören zu einem eigenen System.

[Funktionsumfang und Grenzen](spec-kit/002-riverside/spec.md) · [Prüfprotokoll](spec-kit/002-riverside/tasks.md) · [Lizenzen für App und Dienst](studio-service/QUELLEN.md)

## Podcast mit Gästen aufnehmen

Öffne das [Podcast-Studio](https://godmodeai2025.github.io/audio-screen-studio/#podcast). Ein Host kann bis zu drei Gäste aufnehmen. Nutzt pro Person ein eigenes Mikrofon und Kopfhörer. So hört man die anderen Stimmen möglichst wenig auf der eigenen Spur.

1. **Raum öffnen.** Als Host gibst du den Titel und deinen Namen ein. Klicke auf **Mikrofon testen**, prüfe den Pegel und spiele den Testton ab. Nach der Zustimmung öffnest du den Raum.
2. **Einladen.** Teile den Link, den Einladungscode oder den QR-Code privat. Gäste können auch **Mit Code beitreten** wählen. Jede Person prüft selbst den Ton, entscheidet über die lokale deutsche Transkription und stimmt der Aufnahme und Übertragung zu. Ein Gast hört das Gespräch erst nach **Einlassen**. Der Link allein startet weder Mikrofon noch Aufnahme.
3. **Aufnehmen.** Warte, bis alle bereit sind. **Aufnahme starten** beginnt einen gemeinsamen Countdown. Du kannst ihn abbrechen und neu starten. Während der Aufnahme kannst du Kapitel setzen. Wer das Mikrofon stummschaltet, ist auch auf der eigenen Spur stumm. Die Kopfhörerregler ändern nur das Abhören.
4. **Sichern.** Wähle als Host **Stoppen und sichern**. Alle lassen das Studio offen, bis der Empfang bestätigt ist. Die Einzelspuren und der zugehörige Text werden beim Host im Browser gespeichert. Jede Person behält zusätzlich ihre eigene Gastkopie, bis sie diese unter **Auf diesem Gerät** löscht oder die Browserdaten entfernt.
5. **Exportieren.** Unter **Spuren bearbeiten** kannst du den Mix abhören, Lautstärke und Versatz einzelner Stimmen ändern, den Ausschnitt festlegen und Texte oder Kapitel bearbeiten. **Folge als ZIP sichern** liefert je eine ausgerichtete WAV pro vorhandener Spur, den Mix als WAV und MP3, ein Markdown-Transkript mit Sprecherzuordnung und Kapitel als JSON. Der Ausschnitt und der Versatz gelten auch für die Einzelspuren. Deren Pegel bleibt unverändert. **Bearbeitung zurücksetzen** stellt den ganzen Zeitraum und die ursprünglichen Mixeinstellungen wieder her. Deine Texte bleiben erhalten.

### Verbindung und Sicherung

- Der Raum braucht eine Internetverbindung. Erst beim Öffnen oder Beitreten verwendet die App PeerJS Cloud zur Vermittlung und Google STUN zur Verbindungssuche. Diese Dienste erhalten Netzwerkdaten. Ton und Spurendaten laufen über verschlüsselte WebRTC-Verbindungen. Die App hat keinen zentralen Aufnahmespeicher. Wer Zugriff auf die Browserdaten hat, kann auf die lokalen Aufnahmen zugreifen.
- Wenn der Beitritt scheitert, prüft den Code und versucht es mit Chrome auf mindestens einem Gerät. Für manche Netze und Browserpaare braucht ihr einen eigenen [TURN-Server](https://webrtc.org/getting-started/turn-server). Tragt die Angaben vor dem Beitritt unter **Verbindung und Datenschutz** ein. Der Link enthält keine TURN-Zugangsdaten.
- Lasst die Fenster während der Aufnahme geöffnet und die Geräte entsperrt. Bei einem Verbindungsabbruch läuft die Gastaufnahme im selben Fenster bis zu 60 Sekunden lokal weiter. Die App versucht, fehlende Abschnitte nachzusenden. Schließen oder Neuladen beendet die laufende Verbindung. Ohne Web Locks kann die lokale Folge nach einem unerwarteten Ende noch rund 30 Sekunden als aktiv erscheinen. Wählt dann **Status prüfen**.
- Fehlt eine Gastspur, wählt der Gast **Meine Spur als WAV sichern** oder später **Gastspur sichern**. Der Gast übergibt die Datei auf einem vereinbarten Weg an den Host. Dort kann **Gastkopie einsetzen** eine unterbrochene Spur ersetzen. Bei längeren Unterbrechungen vor der Weitergabe das tatsächliche Ende prüfen. Das ZIP kennzeichnet fehlende oder unterbrochene Spuren.
- Die Aufzeichnung benötigt rund **346 MB pro Stunde und Stimme** mit 48 kHz, 16 Bit, Mono. Bei vier Stimmen sind das rund **1,38 GB pro Stunde** beim Host plus Speicher für den Export. Die Schätzung im Raum basiert auf der Browserauskunft. Speichere wichtige Folgen zusätzlich als Datei, bevor du Browserdaten löschst oder das Gerät wechselst.
- Texte entstehen nur für Personen mit eingeschalteter, unterstützter Spracherkennung oder durch manuelle Ergänzungen. Im Modus **Solo** kannst du eine exportierte WAV später separat transkribieren.


## Nach einer Unterbrechung

**Solo** · Öffne die Seite im selben Browserprofil. Sobald der Browser den ersten Medienabschnitt geliefert und gespeichert hat, kann unter **Unterbrochene Aufnahmen** eine Teilaufnahme erscheinen. Wähle **Wiederherstellen** für die Bibliothek. Mit **Datei retten** kannst du zuerst die unveränderten Abschnitte herunterladen. **Verwerfen** entfernt sie nach Rückfrage. Wird die Aufnahme in einem anderen Tab noch geschrieben, lässt sie sich dort nicht übernehmen. Ohne Web Locks warte mindestens 30 Sekunden und öffne die Seite erneut.

Höre die Teilaufnahme bis zum Ende ab. Der letzte Abschnitt oder das letzte Wort kann fehlen. Bei unterstützten WebM-Dateien kannst du im Editor **Abgeschlossene WebM-Kopie speichern** wählen. Dabei bleiben die ursprünglichen Bytes in der Bibliothek erhalten. Andere Container können je nach Browser unvollständig oder unspielbar sein.

**Podcast** · Öffne beim Host die gespeicherte Folge erneut. Prüfe alle Spuren und die Kapitel. Bereits vollständig geschriebene Abschnitte bleiben auf diesem Gerät. Eine abgebrochene Aufnahme kann als **unterbrochen** oder **unvollständig** erscheinen. Bitte die Gäste um ihre lokalen WAV-Kopien, falls Abschnitte fehlen. Das neue Fenster startet weder das Mikrofon noch eine Konferenz automatisch.

Die lokalen Kopien brauchen freien Speicherplatz. Die Abschnitte und die fertige Datei können vorübergehend gleichzeitig Platz belegen. Bei einer Warnung stoppe die Aufnahme, sichere sie als Datei und prüfe sie, bevor du den Tab schließt.

## Im Modus Solo Sprache in Text umwandeln

1. Öffne AufnahmeStudio in einem aktuellen Chrome am Computer. Aktiviere **Live-Transkription auf Deutsch** vor dem Start.
2. Falls **Deutsch installieren** erscheint, klicke darauf. Für das Sprachpaket braucht der Browser einmalig Internet und freien Speicher. Warte auf **Deutsch ist bereit**.
3. Wähle **Mikrofon aufnehmen** und erlaube den Zugriff. Bei **Bildschirm + Audio aufnehmen** gib den Ton im Freigabedialog frei oder schalte vorher das Mikrofon dazu. Das Transkript enthält die aufgenommene Tonspur.
4. Sprich und prüfe die Vorschau. Klicke auf **Stoppen & Speichern**. Sobald die Erkennung den letzten Satz geliefert hat, kannst du die Zeilen prüfen, korrigieren und exportieren. Wenn der Browser die letzten Wörter nicht bestätigt, kennzeichnet die App sie als **Entwurf**.

### Vorhandene Aufnahmen

Wähle eine Aufnahme ohne Text aus und klicke unter dem Player auf **Aufnahme transkribieren**. Für eine vorhandene WAV-, MP3-, M4A-, WebM-, Ogg- oder MP4-Datei wähle **Datei transkribieren**. Der Browser muss das jeweilige Audioformat abspielen können.

Klicke auf **Transkription starten** und lass das Fenster geöffnet. Die Aufnahme läuft stumm in Echtzeit. Die App öffnet dafür kein Mikrofon. Prüfe die Vorschau und wähle **Transkript übernehmen** oder bei einer Datei **Datei und Text speichern**. Abbrechen verwirft die Vorschau. Bestehende Transkriptzeilen bleiben erhalten.

### Wenn kein Text erscheint

- Prüfe, ob die Wellenform auf Sprache reagiert und die gespeicherte Aufnahme hörbar ist. Eine Bildschirmfreigabe enthält je nach Browser und gewähltem Fenster keinen Ton.
- Unterstützt dein Browser die lokale Erkennung nicht, schalte die Live-Transkription aus. Du kannst weiterhin aufnehmen und beim Abspielen über **+ Zeile mit Zeitstempel** Text ergänzen. Für den Wechsel zu Chrome lade die **Originalaufnahme** herunter und öffne dort **Datei transkribieren**. Die Solo-Bibliothek bleibt im jeweiligen Browser.
- Nur die [lokale Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally) ist zugelassen. AufnahmeStudio sendet weder Ton noch Transkripte an einen Sprachdienst. Die Demo enthält Beispieltöne und vorgegebenen Text.

## Bedienung im Modus Solo

Unabhängige Änderungen werden pro Aufnahme und Element gespeichert. Bei Widersprüchen im Änderungsverlauf eine der erhaltenen Fassungen auswählen. Das Aufnahmeformat hängt von MediaRecorder und Browser ab. Exportiere das Original sowie die gewünschten Textformate separat. Die Bedienung mit Tastatur und kleinen Bildschirmen wird durch angepasste Beschriftungen und Rückmeldungen unterstützt.

Die Beschriftung beschreibt den Download. Der Test vergleicht die Dateigröße mit der synthetischen Aufnahme.

Der Aufnahmestatus steht als Text unter der Grafik. Die Zeichenfläche berücksichtigt die aktuelle Breite und Pixeldichte.

Die Löschaktion nennt den Zeitpunkt der Transkriptzeile. Aufnahme verwerfen erfordert eine Bestätigung.

Aufnahmen sind als Aktionen mit Zielbezug ausgezeichnet. Eingabetaste und Leertaste öffnen die Auswahl.

## Browser testen

Wähle oben **Browser testen**. Du siehst, welche Aufnahmeformate, Freigaben und Möglichkeiten zur deutschen Transkription dein Browser meldet. Der Test lädt einen Audioprozessor für den Podcast und prüft die Voraussetzungen für MP3. Er fordert weder Mikrofon- noch Bildschirmzugriff an und installiert kein Sprachpaket. Teste den echten Ton mit **Mikrofon testen** im Podcast.

Der WebRTC-Test verbindet zwei Endpunkte im selben Browser. Prüfe die Verbindung mit anderen Geräten und Netzwerken vor der gemeinsamen Sitzung separat.

**Bestanden** bedeutet, dass ein kurzer Funktionstest gelungen ist. **Erkannt** bedeutet, dass der Browser die Funktion meldet. Bei Einschränkungen findest du neben dem Ergebnis einen Hinweis. Nach einer Änderung der Einstellungen kannst du **Erneut testen** wählen. Die Speicherprobe nutzt eine eigene temporäre Datenbank.

Mit Node.js und Playwright lässt sich der Dialog in Chromium und WebKit über `node tests/browser-check.cjs` prüfen.

## Lokal öffnen

Die Datei `index.html` herunterladen und direkt in einem aktuellen Browser öffnen. Solo, Bearbeitung und Export funktionieren lokal. Für einen neuen Podcast-Raum wird eine Verbindung zur Vermittlung benötigt. Die Browserdaten hängen vom Profil und vom Speicherort ab. Dateistart und Website können getrennte Bestände haben. Vor einem Browserwechsel wichtige Daten separat sichern.

WebMCP ist deaktiviert.

## Prüfung und Lizenz

Siehe [Browserprüfungen](docs/TESTS.md), [Architektur](docs/ARCHITEKTUR.md) und [MIT-Lizenz](LICENSE). Der eingebettete MP3-Encoder hat [eigene Lizenzbedingungen und Quelltexte](docs/lamejs/README.md).

## Quellen und Lizenzen

Über **Quellen & Lizenzen** findest du die Lizenztexte auch in der heruntergeladenen HTML-Datei. Das [Quellenverzeichnis](docs/QUELLEN.md) trennt eingebettete Bestandteile, Referenzen, Dienste und Prüfwerkzeuge. Die [Testanleitung](docs/TESTS.md) erklärt die Prüfungen zur Wiederherstellung und zur Offline-Ansicht.
