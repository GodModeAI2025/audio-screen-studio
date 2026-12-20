# Mehrspur-Studio für macOS

**Zweig** `002-riverside` · **Stand** 20. Dezember 2026 · **Version** 0.1.0, lokale Testfassung

Der bisherige [HTML-Recorder](../../README.md) und seine Audiokonferenzen bleiben lauffähig. Das neue [AufnahmeStudio für den Mac](../../macOS/START.md) ist eine eigene Anwendung im gleichen Projekt. Als technische Grundlage für gemeinsame Videositzungen dient der zugehörige [Studiodienst](../../studio-service/README.md). Er stellt einen Browserzugang für Gäste bereit. Die Eigenentwicklung nutzt keine Konten, Binärdateien oder privaten Schnittstellen des im Auftrag genannten Vergleichsprodukts.

## Was eine Produktion leisten soll

### P1 · Eine Folge vor Ort oder mit Gästen aufnehmen

Die Leitung wählt Geräte, Auflösung und Abtastrate. Alle überprüfen zunächst ihre eigene Vorschau. Die Einladung öffnet den Warteraum. Die Leitung entscheidet, wer teilnehmen darf. Bis zu vier Personen einschließlich der Leitung können sich gleichzeitig sehen und hören. Bei einer reinen Tonaufnahme ist keine Kamera nötig.

Die Leitung kann nach Zustimmung und bestätigter Medienverbindung aller Eingelassenen starten. Das Original entsteht auf dem Gerät jeder Person. Der Anruf verwendet eine eigene Übertragung. Die Anwendung bestätigt eine Folge erst nach dem Empfang der zugehörigen Abschnitte. Jede eingelassene Person kann die laufende Aufnahme für alle beenden. Vor einer weiteren Folge ist die Zustimmung erneut erforderlich.

Bei einem Netzausfall soll die lokale Aufnahme weiterlaufen. Nach Rückkehr des Dienstes sollen ausstehende Daten automatisch eintreffen. Ein erzwungenes Prozessende ist davon zu unterscheiden. Es beendet die lokale Erfassung. Schon dauerhaft geschriebene Abschnitte bleiben abrufbar. Wenn der Rechner oder Tab vor der ersten Speicherung ausfällt, wird die fehlende Spur als Unterbrechung sichtbar. Es wird keine neue Aufnahme ohne Freigabe begonnen.

### P2 · Präsentieren, kommunizieren und Dateien organisieren

Die Bildschirmfreigabe erscheint im Gespräch und als eigenständige Spur. Das Mac-Studio blendet seine Fenster einschließlich des Teleprompters aus der Bildschirmspur aus. Das Skript kann gescrollt und angehalten werden. Der Wechsel zwischen Raster und Fokus verändert die Darstellung. Die Leitung oder Produktion kann die gemeinsame Studiomarke setzen. Der Chat ist erst nach Einlass verfügbar.

Die Leitung kann Aufnahmen, externe Dateien und Schnitte im Projektordner verwalten. In der Standardfassung sind Dateiimport und Ablage direkt zugänglich. Die optionale Finder-Seitenleiste benötigt eine gemeinsam signierte App und File-Provider-Extension. Ein laufender Import nutzt eine private Zwischenkopie, damit eine spätere Änderung der Quelldatei den Wiederanlauf nicht verfälscht.

### P3 · Automatisieren, planen, schneiden und den Zugang verwalten

Die Steuerung über CLI, AppleScript und App Intents erfordert für Änderungen die ausdrückliche Freigabe in der Sitzung. Ein Link öffnet die Teilnahmeansicht. Die Leitung kann den Ablauf im Projekt speichern, eine Gliederung erzeugen und bei verfügbarem lokalen Modell Interviewfragen vorschlagen lassen.

Im Editor lassen sich Ausschnitte prüfen, einzelne Spuren exportieren und Stimmen mit ihrem Zeitversatz mischen. Die Mischung kann eine ausgewählte Kamera oder Bildschirmspur enthalten. Quellen bleiben beim Schnitt erhalten. Bei externen Diensten können Betreiber ihren eigenen Identitätsanbieter, die Berechtigungen und einen signierten Update-Feed einrichten.

## Erfüllungsstand

| Anforderung | In der Testfassung enthalten | Was noch extern zu prüfen ist |
| --- | --- | --- |
| FR-001 | SwiftUI-App, Mindestziel macOS 15, Universal-Build, Einzelinstanz mit zusätzlicher Prozesssperre | Ausführung auf Intel und auf macOS 15 |
| FR-002 | WebRTC über mediasoup, Anruf und unabhängige lokale Ton-, Bild- und Bildschirmaufzeichnung | Verschiedene reale Netze, lange Sitzung mit echten Geräten |
| FR-003 | Core Audio über AVAudioEngine, atomarer Ringpuffer, Geräteerkennung, Quellenwechsel und geschützter Stopp | Durchgängige physische Latenzmessung und USB-Wechsel |
| FR-004 | SQLite-Journal mit Byteposition, Zeit, Prüfsumme, Quittung und Wiederholungen. Wiederanlauf nach Prozessende | Langzeitbetrieb unter realer Plattenlast |
| FR-005 | Bildschirmspur, privater Teleprompter, Gerätevorgaben, Raster, Fokus, Marke und WebSocket-Chat | Freigabedialog von macOS, reale Bildschirme, Kopfhörer |
| FR-006 | Gebündelter File Provider mit Ordnerabgleich, Abruf, Import und Wiederaufnahme | Apple-Profile und Registrierung einer echten Finder-Domäne |
| FR-007 | CLI `riverside` im App-Paket, vier App Intents, AppleScript, `aufnahmestudio://`, optionaler Kompatibilitätsname | Apple Kurzbefehle und systemweiter Linkstart mit einer installierten Ausgabe |
| FR-008 | OAuth über OpenID Connect und PKCE, macOS-Schlüsselbund, serverseitige Plan- und Rollenprüfung | Eigener produktiver Identitätsanbieter und echtes Schlüsselbundprofil jeweils für App und Erweiterung |
| FR-009 | Signierte Beschreibung mit Ed25519, geprüfter Download, manuelle Installation und steuerbare Funktionen | Eigener Schlüssel, signiertes Paket und betriebener Feed |
| FR-010 | Lokaler eingebetteter Editor, eingeschränkte Nachrichtenbrücke, Ablauf und optionale lokale KI | Generierung mit einem auf dem Testgerät verfügbaren Apple-Modell |

## Abnahmekriterien

| Kriterium | Aussagekraft der bisherigen Nachweise |
| --- | --- |
| SC-001 | Das kontrollierte 60-Sekunden-Szenario prüft Tonwerte, Videobilder und Nachlieferung. Eine reale Internetstörung mit echten Aufnahmegeräten bleibt separat zu erproben |
| SC-002 | Die App zeigt gemeldete Gerätelatenzen. Der Grenzwert unter 20 ms für den gesamten Abhörweg wurde nicht gemessen |
| SC-003 | Das Testprogramm setzt 500 ms als Obergrenze für CLI und direkte Intent-Aufrufe im eingerichteten Studio. Der Weg über die Kurzbefehle-App ist separat |
| SC-004 | Der Provider-Test prüft Daten, Aktualisierungen und Abruf. Die sichtbare Änderung im Finder innerhalb von fünf Sekunden benötigt den signierten Test |
| SC-005 | Alle in den dokumentierten Abbruchtests ausstehenden Abschnitte wurden nachgeliefert. Eine Aussage über beliebige Ausfälle lässt sich aus dieser Stichprobe nicht ableiten |

[Architektur und Fehlerfälle](plan.md) · [API-Vertrag](api.md) · [Belege und offene Geräteabnahme](tasks.md) · [Herkunft und Quellen](research.md)
