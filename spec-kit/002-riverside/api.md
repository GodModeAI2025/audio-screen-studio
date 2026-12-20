# Öffentlicher Vertrag des eigenen Studiodienstes

Version 1. Server und beide Clients liegen in diesem Repository. Der Dienst nutzt JSON über HTTPS, HTTPS für die binären Abschnitte und einen WebSocket für die Sitzung. Das WebRTC-Signaling orientiert sich am [mediasoup-Ablauf](https://mediasoup.org/documentation/v3/communication-between-client-and-server/). Der Betreiber muss keine API eines anderen Studios bereitstellen.

## Zugänge und Zeitangaben

Der öffentliche Ursprung ist eine HTTPS-Adresse ohne Unterpfad. Für Versuche auf dem eigenen Gerät ist auch ein HTTP-Loopback-Ursprung zulässig. Der Weblink hat die Form `<Ursprung>/#invite=<Raum-UUID>.<Geheimnis>`. Das Fragment bleibt beim ersten Abruf der Seite im Browser. Erst beim Beitritt schickt der Client das Einladungsgeheimnis an `/v1/join`.

Verwende für authentifizierte HTTP-Aufrufe `Authorization: Bearer <Zugang>`. Konto- und Raumzugänge haben unterschiedliche Aufgaben. Geheimnisse gehören weder in URL-Parameter noch in Logs. UUIDs sind Zeichenketten. `start`, `stop`, `serverTime`, `sent` und `expires` zählen Millisekunden seit 1970 UTC. `atUs` und `durationUs` sind ganzzahlige Mikrosekunden relativ zum Folgenbeginn. `pos` und `size` zählen Bytes pro Person und Spur.

## HTTP

Alle Pfade in der Tabelle liegen unter `/v1`. POST verwendet UTF-8-JSON mit höchstens 16 KiB, PUT Binärdaten. Erfolgreiche Antworten haben Status 200. Fehler liefern ein Objekt mit `error`.

| Methode und Pfad | Zugang | Anfrage und Antwort |
| --- | --- | --- |
| `GET /config` | öffentlich | `oidc` ist null oder enthält `issuer`, `client`, `authorization` und `callback` |
| `POST /login` | einmaliger Anmeldecode | `code`, `verifier`, `nonce` ergeben `token`, `expires`, `plan`, `host` und `flags` |
| `GET /account` | Konto oder Betreiberschlüssel | `plan`, `host` und `flags` |
| `POST /logout` | Konto | Entfernt die SSO-Sitzung, die vorhandenen Raumzugänge bleiben getrennt |
| `POST /rooms` | Konto mit Studio-Recht | `name`, `title`, optional `preset` und `branding` ergeben `room`, `member`, `token`, `role` und `invite` |
| `POST /join` | Einladung | `room`, `invite` und `name` ergeben `room`, `member`, `token` und `role` für den Warteraum |
| `GET /seat` | eigener Platz, auch während des Wartens | Nur `room` und `member` zur Wiedererkennung. Ein entzogener Zugang liefert 403 |
| `POST /act` | eingelassene Person | Derselbe Aktionsinhalt wie `act` im WebSocket. Der Start überprüft auch bei HTTP die echte Medienverbindung aller Eingelassenen |
| `GET /archive` | eingelassene Person | Die eigenen Folgen des Raums in absteigender Startreihenfolge, ohne Einzelabschnitte |
| `GET /takes/{id}` | beteiligte Person | Metadaten, `people`, `complete` und `chunks`. Nur die Leitung sieht die Spuren der anderen |
| `POST /assets` | berechtigte Leitung | `id` als neue UUID und `title` für eine importierte Datei. Rückgabe `take` |
| `PUT /chunks/{id}/{track}/{seq}` | beteiligte Person | Genau ein Abschnitt mit den unten aufgeführten Headern. Rückgabe `seq`, `sha`, `bytes` |
| `POST /finish/{id}` | beteiligte Person | `tracks` mit `track`, `n` und `bytes` je Spur sowie `interrupted`. Erst nach Stopp. Bestätigt den eigenen Abschluss mit `complete` |
| `GET /media/{id}/{member}/{track}/{seq}` | Leitung oder eigene Spur | Inhalt als `application/octet-stream` und `X-SHA256` |

## Abschnitte und Wiederanlauf

Jede Spur beginnt mit `seq=0` und `X-Offset: 0`. Der Dienst verlangt lückenlose Reihenfolge sowie ein gleichbleibendes Dateiformat. Die nächste Position ist die bisherige Position plus Abschnittslänge. Wiederholungen mit identischen Daten und Metadaten erhalten dieselbe Quittung. Abweichende Wiederholungen ergeben 409.

| Header | Wert |
| --- | --- |
| `X-Offset` | Dateiposition der ersten Nutzdaten dieses Abschnitts |
| `X-Time-Us` | Start relativ zur gemeinsamen Aufnahme |
| `X-Duration-Us` | Abschnittsdauer. Bei Unterteilung eines einzelnen Browserblobs kann sie bis zum letzten Teil null sein |
| `X-Format` | `wav`, `m4a` oder `weba` für `audio`. `mov`, `mp4` oder `webm` für `video` und `screen`. Zulässige `asset`-Dateitypen stehen in [store.mjs](../../studio-service/store.mjs) |
| `X-SHA256` | SHA-256 der übertragenen Bytes in kleingeschriebener Hexdarstellung |

Ein Abschnitt enthält 1 Byte bis 16 MiB. Nach erfolgreicher Transaktion vergleicht der Absender Länge, Nummer und Prüfsumme der Quittung mit dem lokalen Datensatz. Bei verlorener Antwort sendet er genau diesen Abschnitt erneut. Unbestätigte Daten überleben einen Neustart. Ein HTTP-Fehler 507 bedeutet, dass zuerst Speicher auf dem Server frei werden muss.

Ein regulärer Abschluss enthält mindestens eine Tonspur. `interrupted=true` kennzeichnet eine Teilaufnahme und erlaubt im Fall eines sehr frühen Absturzes auch eine leere Spurliste. Die Bestätigung von `finish` quittiert den Beitrag einer Person. Die gesamte Folge ist erst vollständig, wenn sie beendet ist und alle Beiträge ohne Unterbrechung eingetroffen sind. Der Host überprüft zusätzlich die tatsächlich heruntergeladenen Dateien.

## Echtzeit

Öffne `wss://<Dienst>/v1/signal`. Anfragen enthalten `id` als fortlaufende Zahl, `op` und `data`. Die Antwort enthält dieselbe `id` sowie `result` oder `error` mit `code`. Ereignisse des Dienstes verwenden `event` und `data`. Die erste Anfrage muss innerhalb von acht Sekunden `auth` mit `data.token` für den Raum sein. Der Client überprüft die Verbindung regelmäßig mit `clock`. Ein neuer WebSocket für denselben Platz ersetzt den alten. Die Codes 4003 und 4009 beenden den Zugang oder die ersetzte Verbindung.

1. `state` liefert im Warteraum nur Titel, eigenen Platz, Wartezustand und Serverzeit. Mit dem Einlass folgen Teilnehmer, Chat, Marke, aktuelle Aufnahme, Freigaben und Verbindungszustände.
2. `capabilities` liefert die Fähigkeiten des Routers für `Device.load`. `transport` mit `direction` gleich `send` oder `recv` liefert die Parameter für die beiden Transporte. `connect` übergibt `id` und `dtlsParameters`.
3. `produce` übergibt `id`, `kind`, `track` und `rtpParameters`. `list` und die Ereignisse `added` und `removed` beschreiben fremde Quellen. `consume` verwendet `id` des Empfangstransports, `producerId` und `rtpCapabilities`. Nach dem lokalen Anlegen startet `resume` mit der Consumer-ID den Empfang. `unpublish` entfernt eine eigene Quelle.
4. `act` enthält die Aktion als `data.op`. Der Dienst prüft die Rolle vor jeder Änderung.

| Aktion | Weitere Felder | Wer |
| --- | --- | --- |
| `admit` | `id`, `role` als `guest` oder `producer` | Leitung vor oder nach der Aufnahme |
| `remove` | `id`, bei offenem Upload explizit `finishPartial: true` | Leitung außerhalb der Aufnahme |
| `newInvite` | gibt das neue `invite` zurück | Leitung |
| `consent` | `yes` als Boolean | Jede eingelassene Person vor dem Start |
| `start` | optional `title` | Leitung nach Einlass, bestätigtem Medienfluss und Zustimmung aller |
| `stop` | `take` der laufenden Aufnahme | Jede eingelassene Person |
| `brand` | `label`, leer zum Entfernen | Leitung und Produktion |
| `chat` | `text` bis 800 Zeichen | Jede eingelassene Person |

## Lokaler Editor

Der Mac lädt ausschließlich das eigene [Editor-Dokument](../../macOS/Resources/Editor/index.html). Die native Seite übergibt ein zufälliges Sitzungstoken und die Dauer. Nachrichten erfordern das richtige Hauptfenster, die lokale URL, das Token, die aktuelle Spur und einen gültigen Bereich. Nur `preview` und `export` sind zugelassen. Dateizugriff und Verarbeitung liegen in Swift. Der Editor benötigt keine Konto- oder Studiozugänge.
