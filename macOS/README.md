# AufnahmeStudio für macOS

**0.1.0 · Lokale Testfassung für macOS 15 oder neuer.** Eine Person kann sofort offline aufnehmen. Für einen Anruf mit bis zu drei Gästen gibt es einen eigenen [Studiodienst](../studio-service/README.md) mit Warteraum und WebRTC. Die Audiofassung auf [GitHub Pages](https://godmodeai2025.github.io/audio-screen-studio/#podcast) bleibt unabhängig davon verfügbar.

[Erste Aufnahme](START.md) · [Architektur](../spec-kit/002-riverside/plan.md) · [Tests und Grenzen](../spec-kit/002-riverside/tasks.md) · [Lizenzen](../studio-service/QUELLEN.md)

![Mac-Editor mit vier zeitversetzten Stimmen, farblich passenden Reglern und eigenen Schnittgrenzen](Bilder/Mischung.png)

*Der Editor mit vier künstlich erzeugten Stimmen. Zwei Personen heißen Alex. Ihre Nummern bleiben bei der Wahl der Ton- und Bildspuren gleich.*

## Aus dem Repository bauen

Der Build benötigt einen Mac mit vollständigem Xcode samt macOS-SDK, XcodeGen, Node.js ab 24.14 und npm. Getestet wurden Xcode 27.2, XcodeGen 2.45.4 und Node 24.19 auf Apple Silicon. Der erste Build lädt die festgelegten npm-Abhängigkeiten und den Medienprozess herunter. Verwende das Stammverzeichnis des Repositorys als Arbeitsverzeichnis.

```sh
macOS/Scripts/build.sh
macOS/Scripts/package.sh
```

- Die universelle App liegt unter `macOS/build/DerivedData/Build/Products/Release/AufnahmeStudio.app`. Im Paket `macOS/build/AufnahmeStudio-Mac.zip` liegen außerdem der Starter für den lokalen Dienst, dessen Quellcode, die Anleitung und die Lizenztexte. Eine vorhandene ZIP-Datei bleibt erhalten. Du kannst einen neuen Zielpfad als Argument übergeben.
- Der lokale Build nutzt eine Ad-hoc-Signatur. Für die Weitergabe außerhalb deiner Umgebung sind eine eigene Developer-ID-Signatur und ein [von Apple notarisiertes Paket](https://developer.apple.com/documentation/xcode/notarizing-macos-software-before-distribution) vorgesehen. Diese Ausgabe hat beides noch nicht.
- `CONFIGURATION=Debug macOS/Scripts/build.sh` erzeugt die Test-App für die aktuelle Architektur. `STUDIO_BUILD_ROOT` legt einen anderen absoluten Pfad für die Buildprodukte fest. `STUDIO_KEEP_DEPS=1` überspringt `npm ci` nach einer passenden Installation.
- `project.yml` ist die Projektquelle. Nach dem Build lässt sich `macOS/AufnahmeStudio.xcodeproj` in Xcode öffnen. Änderungen am erzeugten Projekt werden bei der nächsten Generierung ersetzt.
- Die App enthält das eigene Medienfenster, den Editor, die Finder-Erweiterung und das CLI. Der Recorder verwendet die Systemframeworks und SQLite. Für Solo-Aufnahmen braucht der Mac weder Node noch ein Konto.

## Was wo liegt

| Ort | Inhalt |
| --- | --- |
| `~/Library/Application Support/de.godmodeai.aufnahmestudio/` | Lokale Daten der Standardfassung, einschließlich `aufnahmen.sqlite` mit Medienabschnitten, Einstellungen, Ablauf und Quittungen |
| `Studios/<Studio>/<Folge>/` in dieser Ablage | Fertige Stimmen, Kameras, Bildschirm, Importdateien, Schnittfassungen und `Spuren.json` |
| Schlüsselbund des Macs | Zugänge nach Dienst und Studio. Das Abmelden des Kontos lässt bestehende Studiozugänge für den weiteren Empfang bestehen |
| `~/.aufnahmestudio/service/` | Eigene Ablage des lokalen Studiodienstes. Dort liegen auch von Gästen übertragene Spuren |
| Website-Daten des Gastbrowsers | Die eigene Kopie des Gasts. Mit dem ursprünglichen Link lässt sich die Übertragung fortsetzen und eine bestätigte Kopie löschen |

Die Signale gelangen direkt von den gewählten Geräten in den Recorder. Er schreibt Mono-WAV mit 44,1 oder 48 kHz und H.264 in MOV. Die tatsächliche Auflösung hängt von der Kamera ab. Das verkleinerte Bild im Gespräch und die Einblendungen im Studio ändern das gespeicherte Original nicht. Bei Bildschirmfreigabe erfasst der Mac das ausgewählte Display ohne die eigenen App-Fenster. Audio anderer Apps wird dabei nicht aufgenommen.

Für eine Sicherung der Datenbank zuerst die App und gegebenenfalls die Erweiterung schließen oder die SQLite-Backup-API verwenden. Laufende Schreibvorgänge können Daten in der WAL-Datei enthalten. Sichere die Medien zusätzlich unabhängig vom Dienst. Für spätere Bearbeitungen empfiehlt sich der Export der Spurdateien. Ein im Finder gelöschter Export entfernt weder die Abschnitte im Journal noch die Kopien auf dem Server. Die Funktion **Originalspuren erneut sichern** erzeugt fehlende Dateien und schützt extern bearbeitete Fassungen.

## Steuerung

Öffne das Studio nach eigener Vorschau und Zustimmung. Aktiviere bei Bedarf unter **Sitzung → Steuerung erlauben** die Steuerung für die aktuelle Aufnahme. Sie endet mit dem Stopp oder dem Verlassen des Studios. Das CLI verwendet einen lokalen Unix-Socket im selben macOS-Benutzerkonto. Nur Status und Öffnen sind ohne diese Freigabe möglich. Einladungen wechseln zur Teilnahmeansicht und lassen Geräte und Aufnahme ausgeschaltet.

```sh
app="macOS/build/DerivedData/Build/Products/Release/AufnahmeStudio.app"
studio="$app/Contents/MacOS/riverside"
"$studio" open
"$studio" status
"$studio" start
"$studio" mute
"$studio" unmute
"$studio" stop
```

Weitere Befehle sind `toggle-mute`, `toggle-recording` und `join` mit dem vollständigen Einladungslink als einzigem weiteren Argument. Der Link ist privat. Nutze zum Einfügen vorzugsweise das Feld **Einladung**, damit kein Link im Terminalverlauf steht. Ein Status wie `OK recording muted open` bedeutet, dass die Aufnahme im geöffneten Studio läuft und das Mikrofon stumm ist. Vor einer weiteren Folge ist die Zustimmung erneut erforderlich.

Über **Kurzbefehle** stehen die App Intents *Studio öffnen*, *Mikrofon stummschalten*, *Aufnahme umschalten* und *Aufnahme stoppen* bereit. Für AppleScript beschreibt das eingebettete [Wörterbuch](Resources/AufnahmeStudio.sdef) dieselben Befehle zur Sitzungssteuerung.

```applescript
tell application id "de.godmodeai.aufnahmestudio"
    studio command "status"
end tell
```

Ein Mac-Link sieht schematisch so aus.

```text
aufnahmestudio://studio/join?origin=https%3A%2F%2Fstudio.example.org#invite=<Studio-ID>.<Einladung>
```

Für eine bestehende Integration kann der Betreiber die zweite URL-Registrierung mit `macOS/Scripts/build.sh STUDIO_COMPAT_SCHEME=riversidefm` umstellen. Die Standardfassung registriert dafür `aufnahmestudio-fm`, damit sie einer vorhandenen Installation eines anderen Anbieters keine Links wegnimmt. Auch die optionale Registrierung akzeptiert ausschließlich den oben beschriebenen eigenen Linkaufbau. Es gibt keine Verbindung zu fremden Konten, Sitzungen oder APIs.

## Finder einrichten

Projektordner, Dateiimport über das Fenster **Aufnahmen** und das Herausziehen fertiger Dateien funktionieren in der Standardfassung. Für eine eigene Seitenleiste im Finder braucht die [File-Provider-Erweiterung](https://developer.apple.com/documentation/fileprovider/nsfileproviderreplicatedextension) passende Apple-Berechtigungen.

1. Registriere App und Extension unter den IDs in `project.yml` mit deinem Team. Verwende in beiden Profilen dieselbe App-Gruppe `group.de.godmodeai.aufnahmestudio` und eine gemeinsame Keychain-Gruppe. Bei anderen IDs sind auch `StudioPaths.group`, Entitlements, OAuth-Rücksprung und die passenden Konfigurationsdateien anzupassen.
2. Setze `STUDIO_SHARED=YES`, `STUDIO_ENTITLEMENTS=Shared` und `STUDIO_ACCESS_GROUP` auf die vollständig qualifizierte freigeschaltete Keychain-Gruppe. Signiere beide Targets mit passenden Profilen und signiere das CLI mit. Verwende eigene lokale Build-Einstellungen außerhalb der Versionsverwaltung.
3. Die freigegebene Variante verwendet `StudioData` im Gruppencontainer. Bestehende Daten der Standardfassung bleiben separat. Sichere deine Aufnahmen vor dem Wechsel.
4. Öffne **Einstellungen → In Finder-Seitenleiste einbinden**. Kopiere eine Mediendatei in einen Studioordner und ziehe eine Spur aus einem Folgenordner zurück auf den Desktop. Prüfe beides erneut mit geschlossener Haupt-App. macOS bestimmt die Laufzeit der Erweiterung. Beim nächsten Start nehmen Erweiterung oder App ausstehende Importe wieder auf.

## Aktualisierungen für eigene Builds

Die Standardfassung fragt keinen Aktualisierungsserver ab. Für ein Betreiberpaket gehören die HTTPS-Adresse der signierten Beschreibung in `STUDIO_UPDATE_FEED` und der öffentliche Ed25519-Schlüssel als Base64 in `STUDIO_UPDATE_ED25519`. Bewahre den privaten Schlüssel getrennt vom Projekt und vom Webserver auf. In einem geschützten Release-Prozess erstellt folgendes Kommando die signierte Datei.

```sh
xcrun swift macOS/Scripts/sign-update.swift 2 \
  https://studio.example.org/download/AufnahmeStudio-2.zip \
  "$ARCHIV" "$GESCHUETZTE_SCHLUESSELDATEI" "$NEUE_FEEDDATEI"
```

Die Buildnummer muss mit `CFBundleVersion` der neuen App übereinstimmen. Das Werkzeug erwartet den privaten Ed25519-Schlüssel im 32-Byte-Rohformat. Es gibt ausschließlich den öffentlichen Prüfschlüssel aus. Die App prüft in **Einstellungen** Signatur, Bundle-ID, höhere Buildnummer, HTTPS-Ursprung, Länge und SHA-256 des ZIP-Archivs. Die Installation erfolgt bewusst im Finder. Der Betreiber muss das Archiv vor der Veröffentlichung separat signieren und notarisieren.

## Den Testlauf wiederholen

Der [Prüfplan](../spec-kit/002-riverside/tasks.md) enthält den vollständigen Aufruf und die offenen Prüfungen mit realen Geräten und Diensten. Die Tests verwenden eigene temporäre Profile. Die Release-App enthält weder den Testzugang noch die künstlichen Aufnahmequellen.
