# AufnahmeStudio

Mit [AufnahmeStudio](https://godmodeai2025.github.io/audio-screen-studio/) kannst du Sprache aufnehmen, auf deinem Gerät in Text umwandeln und als SRT, WebVTT oder Markdown exportieren.

## Sprache in Text umwandeln

1. Öffne AufnahmeStudio in einem aktuellen Chrome am Computer. Aktiviere **Live-Transkription auf Deutsch** vor dem Start.
2. Falls **Deutsch installieren** erscheint, klicke darauf. Für das Sprachpaket braucht der Browser einmalig Internet und freien Speicher. Warte auf **Deutsch ist bereit**.
3. Wähle **Mikrofon aufnehmen** und erlaube den Zugriff. Bei **Bildschirm + Audio aufnehmen** gib den Ton im Freigabedialog frei oder schalte vorher das Mikrofon dazu. Das Transkript enthält die aufgenommene Tonspur.
4. Sprich und prüfe die Vorschau. Klicke auf **Stoppen & Speichern**. Sobald die Erkennung den letzten Satz geliefert hat, kannst du die Zeilen prüfen, korrigieren und exportieren. Wenn der Browser die letzten Wörter nicht bestätigt, kennzeichnet die App sie als **Entwurf**.

### Vorhandene Aufnahmen

Wähle eine Aufnahme ohne Text aus und klicke unter dem Player auf **Aufnahme transkribieren**. Für eine vorhandene WAV-, MP3-, M4A-, WebM-, Ogg- oder MP4-Datei wähle **Datei transkribieren**. Der Browser muss das jeweilige Audioformat abspielen können.

Klicke auf **Transkription starten** und lass das Fenster geöffnet. Die Aufnahme läuft stumm in Echtzeit. Die App öffnet dafür kein Mikrofon. Prüfe die Vorschau und wähle **Transkript übernehmen** oder bei einer Datei **Datei und Text speichern**. Abbrechen verwirft die Vorschau. Bestehende Transkriptzeilen bleiben erhalten.

### Wenn kein Text erscheint

- Prüfe, ob die Wellenform auf Sprache reagiert und die gespeicherte Aufnahme hörbar ist. Eine Bildschirmfreigabe enthält je nach Browser und gewähltem Fenster keinen Ton.
- Unterstützt dein Browser die lokale Erkennung nicht, schalte die Live-Transkription aus. Du kannst weiterhin aufnehmen und beim Abspielen über **+ Zeile mit Zeitstempel** Text ergänzen. Für den Wechsel zu Chrome lade die **Originalaufnahme** herunter und öffne dort **Datei transkribieren**. Lokale Aufnahmen werden nicht zwischen Browsern übertragen.
- Nur die [lokale Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally) ist zugelassen. AufnahmeStudio sendet weder Ton noch Transkripte an einen Sprachdienst. Die Demo enthält Beispieltöne und vorgegebenen Text.

## Bedienung

Unabhängige Änderungen werden pro Aufnahme und Element gespeichert. Bei Widersprüchen im Änderungsverlauf eine der erhaltenen Fassungen auswählen. Das Aufnahmeformat hängt von MediaRecorder und Browser ab. Exportiere das Original sowie die gewünschten Textformate separat. Die Bedienung mit Tastatur und kleinen Bildschirmen wird durch angepasste Beschriftungen und Rückmeldungen unterstützt.

Die Beschriftung beschreibt den Download. Der Test vergleicht die Dateigröße mit der synthetischen Aufnahme.

Der Aufnahmestatus steht als Text unter der Grafik. Die Zeichenfläche berücksichtigt die aktuelle Breite und Pixeldichte.

Die Löschaktion nennt den Zeitpunkt der Transkriptzeile. Aufnahme verwerfen erfordert eine Bestätigung.

Aufnahmen sind als Aktionen mit Zielbezug ausgezeichnet. Eingabetaste und Leertaste öffnen die Auswahl.

## Lokal öffnen

Die Datei `index.html` herunterladen und direkt in einem aktuellen Browser öffnen. Für den Start wird kein Server benötigt. Die Browserdaten hängen vom Profil und vom Speicherort ab. Dateistart und Website können getrennte Bestände haben. Vor einem Browserwechsel wichtige Daten separat sichern.

WebMCP ist deaktiviert.

## Prüfung und Lizenz

Siehe [lokale Tests](docs/TESTS.md) und [Lizenz](LICENSE).
