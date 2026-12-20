# Studiodienst für AufnahmeStudio

Eine Instanz betreut den Aufnahmeraum, die WebRTC-Verbindung, den Chat und die quittierten Dateien der [Mac-App](../macOS/README.md). Der Browsergast öffnet den Einladungslink der Leitung direkt auf diesem Dienst. Bis zum Einlass verbleiben Kamera und Mikrofon beim Gast. Nach dem Einlass kann das Gegenüber die Vorschau sehen und hören. Aufzeichnung und Übertragung der Originalspuren beginnen erst nach Zustimmung und dem Start durch die Leitung.

Für eine Solo-Aufnahme braucht der Mac keinen Dienst. Für die [reine HTML-Audioversion](https://godmodeai2025.github.io/audio-screen-studio/#podcast) gelten andere Links und Speicherorte.

## Lokal ausprobieren

1. Installiere Node.js ab 24.14 samt npm. Öffne [Studio-Dienst starten.command](Studio-Dienst%20starten.command) auf dem Mac oder verwende die folgenden Befehle im Verzeichnis `studio-service`. Der erste Build lädt die Pakete und das passende Programm für die Medienverarbeitung.
2. Öffne **Einstellungen → Lokal verbinden** in der App. Der Starter bindet ausschließlich an den eigenen Rechner. Er liest keine externen Dienstparameter aus der Shell.
3. Öffne **Mit Gästen** und den privaten Einladungslink in einem zweiten Browser auf demselben Rechner. Die Anleitung [Erste Aufnahme](../macOS/START.md) führt durch Vorschau, Einlass, Zustimmung und Export.
4. Zum Beenden erst den vollständigen Empfang prüfen, dann im Terminal Ctrl+C drücken. Für eine Wiederaufnahme müssen Adresse und Datenverzeichnis gleich bleiben.

```sh
npm ci --no-fund --no-audit
npm run build
npm test
npm start
```

`GET http://127.0.0.1:8787/v1/config` liefert in der lokalen Grundkonfiguration `{"oidc":null}`. Der lokale Schlüssel liegt mit Dateimodus 0600 in `~/.aufnahmestudio/service/host.key`. Er berechtigt zum Anlegen von Räumen. Teile ausschließlich erzeugte Einladungen mit Gästen.

## Erreichbarkeit über das Internet

Für ein Gespräch von verschiedenen Rechnern aus benötigt der Betreiber einen dauerhaft erreichbaren Rechner mit HTTPS, WebSocket-Unterstützung, einem öffentlichen Medienport und genug persistentem Speicher. Das Repository stellt keinen öffentlichen Aufnahmeserver bereit. GitHub Pages kann die statische Audioanwendung ausliefern. Für dieses Studio muss zusätzlich ein Node-Prozess laufen.

| Einstellung | Zweck und Standard |
| --- | --- |
| `STUDIO_DATA` | Separates Verzeichnis für `studio.sqlite` mit WAL, Quittungen, Chat und Mediendaten. Voreinstellung `~/.aufnahmestudio/service` |
| `STUDIO_BIND`, `STUDIO_PORT` | Bindung für die HTTP-Schnittstelle und WebSocket-Updates. Üblich hinter einem Proxy auf demselben Rechner ist `127.0.0.1` und `8787` |
| `STUDIO_ORIGIN` | Öffentliche HTTPS-Adresse ohne Unterpfad, Benutzerinfo, Suchparameter oder Fragment |
| `STUDIO_MEDIA_IP` | Lokale IPv4-Adresse für den Medienprozess. Standard `127.0.0.1` zusammen mit `::1` |
| `STUDIO_ANNOUNCE` | Vom Client erreichbare öffentliche Adresse bei NAT oder Wildcard-Bindung |
| `STUDIO_MEDIA_V6`, `STUDIO_ANNOUNCE_V6` | Optionales zusätzliches IPv6-Interface und dessen erreichbare Adresse |
| `STUDIO_MEDIA_PORT` | Ein gemeinsamer Medienport, standardmäßig `44444` für UDP und TCP. Bei Weiterleitung muss die Portnummer übereinstimmen |
| `STUDIO_KEY` | Separat bereitgestelltes zufälliges Geheimnis mit 32 bis 512 URL-sicheren Zeichen. Bei externer Konfiguration erforderlich |
| `STUDIO_OIDC` | Optionaler Pfad zu einer privaten JSON-Datei für SSO und die Liste der berechtigten Konten |
| `STUDIO_FLAGS` | Kommagetrennte Freigaben. Standard `editor,screen,planner,assistant`. Eine leere Zeichenfolge schaltet alle vier ab |

**Beispiel für einen eigenen Rechner hinter einem HTTPS-Proxy.** Ersetze die Beispieldomain und die IP-Adresse durch eigene Werte. Lege den Zugangsschlüssel über den Prozessmanager oder eine geschützte Umgebung fest. Der Starter mit Doppelklick ist für den rein lokalen Betrieb reserviert.

```sh
export STUDIO_ORIGIN=https://studio.example.org
export STUDIO_DATA=/srv/aufnahmestudio/daten
export STUDIO_MEDIA_IP=0.0.0.0
export STUDIO_ANNOUNCE=203.0.113.10
export STUDIO_MEDIA_PORT=44444
test -n "$STUDIO_KEY" && node main.mjs
```

Ein mögliches [Caddyfile](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) für den Webzugang lautet

```text
studio.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

Plane DNS, Zertifikat, die für [HTTPS](https://caddyserver.com/docs/automatic-https) erforderlichen Ports und den direkten Zugriff auf den UDP- und TCP-Medienport ein. Der Proxy muss WebSocket-Upgrades unter `/v1/signal` und PUT-Anfragen mit bis zu 16 MiB Nutzdaten durchreichen. Der [WebRTC-Server von mediasoup](https://mediasoup.org/documentation/v3/mediasoup/api/#WebRtcServer) läuft separat vom Webzugang. Wenn ein Netz den Medienport sperrt, kann der Warteraum funktionieren und der eigentliche Anruf scheitern. Ein TURN-Relay gehört nicht zum Paket.

Arbeite mit einem eigenen unprivilegierten Systemkonto. Beschränke Zugriff und Sicherungen auf die berechtigten Personen. Halte den HTTP-Port intern. Konfiguriere im vorgeschalteten Dienst passende Raten- und Speichergrenzen sowie automatischen Prozessneustart bei einem Fehler. Verwende pro Datenverzeichnis nur eine Instanz. WebSocket-Zustände und der Medienrouter liegen im jeweiligen Prozess.

Der HTTPS-Test verwendet einen lokalen TLS-Proxy mit kurzlebigem Testzertifikat in isolierten Browserprofilen. Er prüft die WebSocket-Weiterleitung und den erneuten Verbindungsaufbau. Vor einer Produktion mit externen Gästen bleibt ein Probelauf in den tatsächlich genutzten Netzen und mit einem öffentlich gültigen Zertifikat erforderlich.

## Anmeldung und Rollen

Für OpenID Connect werden die echten Endpunkte des eigenen Identitätsanbieters benötigt. Richte beim Anbieter den Rücksprung `de.godmodeai.aufnahmestudio:/oauth` ein. Beispiel für die durch `STUDIO_OIDC` referenzierte Datei mit Platzhalterwerten

```json
{
  "issuer": "https://login.example.org",
  "authorization": "https://login.example.org/authorize",
  "token": "https://login.example.org/token",
  "jwks": "https://login.example.org/keys",
  "client": "aufnahmestudio-mac",
  "hosts": ["https://login.example.org#beispiel-subjekt"]
}
```

Bei entsprechend konfigurierten Clients kann der Dienst zusätzlich `clientSecret` aus der geschützten Datei lesen. Er unterstützt den Code-Austausch mit PKCE und gegebenenfalls `client_secret_post`. Die Mac-App öffnet die Anmeldung über den Systembrowser. Die App prüft `state`. Der Dienst prüft Signatur, Aussteller, Zielgruppe, Gültigkeit und Nonce. Die eigene Konto-Sitzung läuft spätestens nach einer Stunde oder mit dem ID-Token ab. Der Plan **Studio** wird anhand der Kombination aus `issuer` und `sub` serverseitig freigegeben. Ein anderes angemeldetes Konto erhält den Plan **Gast**. Es ist kein Bezahl- oder Aboanbieter angeschlossen.

- **Leitung** erstellt das Studio, erneuert den Link, lässt Personen als Gast oder Produktion ein, entfernt sie, beginnt die Aufnahme und empfängt alle Spuren.
- **Produktion** darf zusätzlich zum Gast die Studiomarke ändern. Die Rolle gibt keinen Zugriff auf die Spuren anderer.
- **Alle Eingelassenen** können chatten, bei Freigabe den Bildschirm teilen und die Aufnahme für alle beenden. Nach dem Stopp wird die Zustimmung zurückgesetzt.
- **Warteraum** zeigt keine fremden Medien, Teilnehmerlisten oder Nachrichten. Pro Studio sind vier Plätze einschließlich Leitung und höchstens 30 wartende Anfragen vorgesehen.
- Bei gleichen Namen erhält der neu hinzukommende Platz einen freien Zusatz, etwa **Robin · 2**. Die Kennzeichnung bleibt in der Teilnehmerliste, im Chat und in den Archivdaten erhalten.
- Der Browser unterstützt je Teilnehmer und Folge eine Bildschirmfreigabe. Solange sie aktiv ist, kann sich die Fenstergröße ändern. Bei einer erneuten Freigabe in der Mac-App entsteht ein weiterer Abschnitt. Der Browser bevorzugt MP4 und AAC. Fehlt diese Unterstützung, bleiben WebM und Opus als alternative Formate. Je nach System kann der Mac-Editor sie nur als Original anbieten.
- **Link erneuern** verhindert neue Beitritte mit dem alten Link. Bestehende Plätze bleiben aktiv. Um einen Zugang zu entziehen, muss die Leitung die Person entfernen. Nach dem Widerruf erfordert eine neue Teilnahme eine neue Zulassung.
- Regeln zu Studioerstellung, Aufnahmebeginn, Dateiimport, Personen, Marke und Bildschirmfreigabe prüft der Dienst selbst. Für bestehende Medien bleiben Abruf und Nachlieferung auch nach einem Planwechsel möglich. Editor, Ablauf und lokale Textassistenz sind Clientfunktionen. Der Mac speichert deren zuletzt erhaltene Freigaben pro Studio.

## Datenhaltung und Ausfall

Der Dienst ist eine vertrauenswürdige Gegenstelle. Die Live-Verbindung läuft über den eigenen Medienrouter. Der Betreiber hat Zugriff auf die empfangenen Originalspuren und die bis zu 60 letzten Chatnachrichten eines Raums. Später eingelassene Personen sehen diesen Chat. Verwende für getrennte Produktionen getrennte Räume.

Medien liegen im normalen Dateisystem und in SQLite bzw. IndexedDB. Es gibt keine zusätzliche Ende-zu-Ende-Verschlüsselung für das Archiv. Die Zugangsdaten des Browsers für eine ausstehende Medienübertragung werden separat mit dem Einladungsgeheimnis geschützt. Mit demselben Link und Zugriff auf dasselbe Browserprofil sind dessen lokale Gastkopien erreichbar. Schütze Links und lokale Benutzerkonten entsprechend.

Bei Netzverlust bleiben neue Abschnitte lokal. Die App erkennt auch eine halb offene Signalisierungsverbindung, meldet den Ausfall und versucht es erneut. Nach einem Absturz sind zuletzt geschriebene Abschnitte verwertbar. Noch nicht abgeschlossene Abschnitte können fehlen. Wähle **Trotzdem entfernen** nur, wenn der Gast seine ausstehenden Daten nicht mehr liefern kann. Der Dienst markiert dessen Beitrag dann als unvollständig und behält die bereits bestätigten Abschnitte.

Unter 2 GB verfügbarer Reserve verweigert der Dienst neue Abschnitte mit HTTP 507. Gib am Speicherort Platz frei und starte den Abgleich erneut. Beende für eine Dateisicherung den Dienst oder verwende die SQLite-Backup-API. Es gibt keine automatische Löschfrist. Vereinbare vor dem Betrieb Aufbewahrung, Löschung einschließlich Backups und den Zugriff mit allen Beteiligten.

[HTTP- und WebSocket-Vertrag](../spec-kit/002-riverside/api.md) · [Prüfprotokoll](../spec-kit/002-riverside/tasks.md) · [Quellennachweise](QUELLEN.md)
