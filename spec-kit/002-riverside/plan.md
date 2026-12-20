# Aufbau und Ausfallverhalten

**AufnahmeStudio 0.1.0** · [Szenarien](spec.md) · [Dienstvertrag](api.md) · [Prüfung](tasks.md) · [Quellen](research.md)

## Eine Folge vom Mikrofon bis zum Schnitt

Die Mac-App arbeitet im Modus **Allein** vollständig lokal. Für **Mit Gästen** verbindet sich die Leitung mit einem eigenen Dienst. Der bereitgestellte Browserzugang und weitere Mac-Apps verwenden denselben Dienst. Die bestehende [HTML-Anwendung](../../README.md) mit ihren Audioeinladungen bleibt ein eigenständiges Angebot.

```mermaid
flowchart TD
    devices["Mikrofon, Kamera, Display am Mac"] --> capture["Native Erfassung"]
    capture --> local["SQLite auf dem Mac"]
    capture --> call["Medienfenster"]
    guest["Geräte des Browsergasts"] --> browser["MediaRecorder und IndexedDB"]
    guest <--> router["WebRTC und mediasoup"]
    call <--> router
    local -->|Abschnitte| service["Studiodienst mit Archiv"]
    browser -->|Abschnitte| service
    service -->|Quittung| browser
    service -->|Quittung und Spuren| local
    local --> files["Studios und Folgen im Projektordner"]
    files --> edit["Vorschau, Aussteuerung und Schnitt"]
    edit --> result["Neue WAV- oder MOV-Datei"]
    finder["Optionale Finder-Erweiterung"] <--> files
```

1. **Einrichtung.** [StudioModel](../../macOS/Studio/StudioModel.swift) verwaltet die Auswahl und die Lebensdauer des Studios. Eine gespeicherte Vorlage enthält Gerätekennungen, Auflösung, Abtastrate, Abhörwunsch, Layout und Studiomarke. Die Vorschau startet erst auf Anforderung. Die Zustimmung zur Aufnahme gilt für eine Folge.
2. **Teilnahme.** Einladungen verweisen auf eine Studio-ID und ein Geheimnis im URL-Fragment. Der Dienst legt eine getrennte Berechtigung pro Person an. Ein neuer Platz bleibt im Warteraum. Die Leitung lässt die Person als Gast oder Produktion ein. Vor dem Start prüft der Dienst die Rollen, Zustimmungen und den Medienfluss. [Die Signalisierung](../../studio-service/sfu.mjs) überträgt auch Chat und Aufnahmezustand.
3. **Livebild.** [Das Medienfenster](../../macOS/Studio/CallBridge.swift) verbindet die native Aufnahme mit dem WebRTC-Client. Der Mac liefert ihm eine kleinere Bildvorschau und Audiodaten. Die Webansicht benötigt keinen zweiten Zugriff auf die Geräte. Der Router verteilt die Live-Medien an die anderen zugelassenen Personen. Das private Skript und die Pegelanzeigen gelangen auf diesem Weg nicht in den Anruf.
4. **Originale.** [Die Geräteschicht](../../macOS/Studio/Devices.swift) nimmt den ersten Mikrofonkanal über AVAudioEngine ab. Der Echtzeitpfad schreibt nur in einen [vorab reservierten Ringpuffer](../../macOS/Ring/StudioRing.c) mit einem Erzeuger und einem Leser. Ein separater Leser stellt die Abtastrate ein und leert den Konverter an Aufnahme- und Stummgrenzen. Die Kamera und ScreenCaptureKit liefern Bildpuffer an getrennte Warteschlangen. Ein ruhendes Bildschirmbild wird für die Dauer der Freigabe weitergeführt. Die App schließt ihre eigenen Fenster aus der Bildschirmspur aus.
5. **Zeitbezug.** Der Dienst teilt den gemeinsamen Startzeitpunkt mit. Die Teilnehmer schätzen die Dienstzeit über Nachrichten mit Laufzeitmessung. Für die laufende Aufnahme gelten monotone Uhren bzw. Sample-Zähler. Jede Spur behält ihren Beginn relativ zur Folge. Die Synchronisation ersetzt keine gemeinsame Hardwareuhr. Netzlatenz, Eingabepuffer und Drift können bei langen Aufnahmen weiterhin Versatz verursachen.
6. **Ablage.** [Die Mac-Aufnahme](../../macOS/Core/MediaWriter.swift) schreibt Mono-WAV mit 16 Bit je Sekunde und H.264 in eigenständig lesbaren MOV-Abschnitten von ungefähr zwei Sekunden. Der letzte Abschnitt darf kürzer sein. Der [Browser](../../studio-service/web/record.js) legt die vom jeweiligen MediaRecorder gelieferten Blobs pro Spur in IndexedDB ab. Mehrere Blobs können dort einen einzigen Container bilden.
7. **Übergabe.** Zuerst wird jeder Abschnitt zusammen mit seinen Metadaten gesichert. Dann kann ihn der [Abgleich](../../macOS/Core/Transfer.swift) übertragen. Die Quittung gilt für genau eine Nummer, Länge und Prüfsumme. Beim Abschluss vergleicht der Dienst die Anzahl und Länge der eingegangenen Abschnitte je Spur. Die Leitung holt die Spuren und die Abschlussinformationen aller Beteiligten ab.
8. **Projekt.** [MediaExport](../../macOS/Core/MediaExport.swift) erzeugt je Person und Quelle eine Datei und schreibt `Spuren.json`. Ein erneuter Export darf bereits bearbeitete Medien nicht überschreiben. Der [Schnitt](../../macOS/Core/PodcastMix.swift) richtet jede Stimme am gemeinsamen Anfang aus. Start und Ende werden auf die nächste 48-kHz-Abtastposition gerundet. Für den Mix verarbeitet der [Renderer](../../macOS/Core/VoiceRender.swift) immer nur einen Ausschnitt je Stimme. Eine Kamera oder die Bildschirmspur kann das Bild liefern. Der endgültige Export erhält einen neuen Dateinamen.

## Was dauerhaft gespeichert wird

| Begriff | Umsetzung |
| --- | --- |
| Studio | `rooms` für Kennung, Anzeigenamen, Rollenbezug und Dienstursprung. Der macOS-Schlüsselbund enthält die Zugänge |
| RecordingSession | `takes` und `roster` halten Titel, Zeit, Zustand, Personen und gegebenenfalls den Grund einer Unterbrechung fest |
| UploadChunk | `parts` enthält die Bytes, Spur, Nummer, Dateiposition, Zeit, Länge, Format, SHA-256, Quittung, Zahl der Versuche und nächsten Versuch |
| Project und DriveItem | Ordner pro Studio und Folge. Die Erweiterung bildet Studio, Aufnahme und Dateien mit stabilen Kennungen und Änderungsständen ab |
| StudioPreset | `Preset` und pro Studio gesicherte Einstellungen. Die Geräteauswahl speichert keine dauerhafte Einwilligung |

Die App nutzt die [Systembibliothek SQLite](../../macOS/Core/Database.swift) mit WAL, synchronen Commits und Schreibtransaktionen. Der [Dienst](../../studio-service/store.mjs) führt ein eigenes SQLite-Archiv. Für die Finder-Variante greifen App und [Erweiterung](../../macOS/StudioDrive/Extension.swift) auf denselben Gruppencontainer und eine eigene gemeinsame Keychain-Gruppe zu. Die lokale Standardfassung hat einen separaten Datenbereich. Die Browserfassung nutzt die Websitedaten des jeweiligen Gastprofils.

## Wie sich das Studio bei einer Störung verhält

| Ereignis | Verhalten und Wiederaufnahme |
| --- | --- |
| Kurzzeitiger Ausfall des Dienstes oder blockierte Signalisierung | Die lokale Erfassung läuft weiter. Bei der Rückkehr verbinden sich die Clients neu und senden offene Abschnitte. Der Anruf ist während dieses Zeitraums eingeschränkt oder unterbrochen |
| Quittung geht verloren | Die Wiederholung desselben Abschnitts ist zulässig. Eine abweichende Fassung derselben Nummer wird abgewiesen |
| Stopp während des Ausfalls | Die eigene Aufnahme endet. Der ausstehende gemeinsame Stopp wird beim Abgleich nachgereicht. Entfernte Teilnehmer können den Stopp erst bei wiederhergestellter Verbindung erhalten |
| Absturz der Mac-App | Beim nächsten Start markiert [das Journal](../../macOS/Core/Journal.swift) laufende Aufnahmen als unterbrochen. Fertige Abschnitte bleiben erhalten. Die App holt ausstehende Bestätigungen nach und startet kein Gerät |
| Gast-Tab schließt vor der letzten Quittung | [Wiederherstellung](../../studio-service/web/recovery.js) über den ursprünglichen Link im selben Profil. Während des Versands schützt eine Websperre gegen parallele Wiederherstellung. Unvollständige Medien können je nach Container nicht abspielbar sein |
| Zu wenig Speicher | Der Mac prüft die Reserve von 2 GB vor dem Start und beim Schreiben. Bei einem Fehler wird die Aufnahme geschützt beendet. Der Dienst lehnt weitere Abschnitte bei knapper Reserve mit HTTP 507 ab. Browser haben eigene Quoten |
| Wechsel oder Trennung des Mikrofons | Beim geplanten Wechsel läuft das neue Mikrofon zunächst stumm an. Die bisherige Quelle wird bis zur Übergabe ausgelesen. Fällt ein aktives Gerät aus oder liefert es keine Samples mehr, wird der bisherige Stand gesichert und die Person muss eine verfügbare Quelle wählen |
| Mehrere Starts oder Links | Eine Einzelinstanzsperre greift vor dem Öffnen des Journals. Der [lokale Steuerkanal](../../macOS/Core/LocalChannel.swift) verbindet CLI und App. Einladungen aktivieren weder Geräte noch Aufnahme |
| Finder-Import wird unterbrochen | Die [Importfunktion](../../macOS/Core/MediaImport.swift) liest nach einem Neustart ab der gesicherten Position aus einer privaten Kopie. App und Erweiterung respektieren die laufende Arbeit des jeweils anderen Prozesses. Das System entscheidet, wann die Erweiterung aktiv ist |
| Fehlende Identitäts-, Modell- oder Updatekonfiguration | Offlineaufnahme und manuelle Planung sind weiter möglich. Für gemeinsame Studios ist ein zugelassener Host nötig. Die App erläutert fehlende Voraussetzungen und installiert keine ungeprüften Aktualisierungen |

## Grenzen des Betriebs

Die Originalmedien sind für die Leitung und den Betreiber des gewählten Dienstes zugänglich. Die Vertrauensgrenzen, die Freischaltung von Konten, die Netzkonfiguration und die Aufbewahrung sind im [Betriebshandbuch](../../studio-service/README.md) beschrieben. Die [Mac-Anleitung](../../macOS/README.md) enthält den lokalen Bau, die optionale Finder-Integration und die Einrichtung signierter Updates.
