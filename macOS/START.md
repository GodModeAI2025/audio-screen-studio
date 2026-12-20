# AufnahmeStudio für den Mac

**0.1.0 · Lokale Testfassung ab macOS 15**

Bring für einen ersten Durchlauf etwa fünf Minuten, Kopfhörer und mindestens 2 GB freien Speicher **zusätzlich** zum Platz für die Aufnahme mit. Der Mac speichert die Originalabschnitte und die fertigen Spurdateien getrennt.

Die App ist lokal gebaut und ad hoc signiert. Eine Freigabe mit Apple Developer ID und eine Notarisierung stehen aus. Falls macOS eine aus dem Internet geladene Kopie sperrt, kannst du sie aus dem [Quellcode](https://github.com/GodModeAI2025/audio-screen-studio/tree/main/macOS) selbst bauen.

## Eine Folge allein aufnehmen

1. Öffne **AufnahmeStudio.app** und wähle **Allein**. Trage deinen Namen und den Studionamen ein. Für eine Einzelaufnahme brauchst du weder Konto noch Dienst.
2. Wähle dein Mikrofon und die gewünschte Bildqualität. Für eine reine Tonaufnahme wähle **Nur Ton**. Nutze zum Mithören Kopfhörer.
3. Klicke **Vorschau starten**. Erlaube die ausgewählten Geräte und prüfe den Ausschlag beim Sprechen. Die Vorschau läuft nur auf deinem Mac.
4. Bestätige die Aufnahme und klicke **Studio öffnen**. Gib der Folge einen Titel und wähle **Aufnahme starten**. Für eine eigene Bildschirmspur nutze das Monitorsymbol.
5. Wähle **Aufnahme stoppen**. Unter **Aufnahmen** findest du die einzelnen Spuren. Über **Im Finder zeigen** erreichst du die Dateien und `Spuren.json` mit Zeitversatz und Dauer. **Im Editor öffnen** erstellt einen Ausschnitt als neue Datei. Ein erneuter Export lässt von dir bearbeitete Medien stehen.

## Stimmen mischen und schneiden

1. Öffne eine Folge unter **Aufnahmen → Im Editor öffnen**. Für eine gemeinsame Tondatei wähle **Ganze Folge · Mischung** und **Nur Ton · WAV**. Die Farbe am Namen zeigt die passende Wellenform. Bei gleichen Anzeigenamen ergänzt das Studio eine Nummer. Aufnahmen beginnen entsprechend ihrem gespeicherten Zeitversatz.
2. Stelle die Lautstärke für jede Person ein. Das Lautsprechersymbol schaltet eine Stimme stumm und wieder an. **Zurücksetzen** stellt alle Stimmen auf 100 %. Der Mix reserviert für jede Stimme denselben Anteil am Gesamtpegel.
3. Wähle bei Bedarf eine Kamera oder die Bildschirmspur als Bildquelle. Für ein Bild während des gesamten Ausschnitts setze **Von** und **Bis** innerhalb des angegebenen Bildzeitraums. Mit **Ausschnitt abspielen** kannst du den Schnitt vorher anhören.
4. **Schnitt exportieren** speichert eine neue WAV-Datei mit 48 kHz und 16 Bit in Mono oder einen MOV-Film mit dem gewählten Bild und den Stimmen. **Export teilen** übergibt das Ergebnis an die macOS-Teilen-Funktion. Die Regler gelten für das offene Schnittfenster. Exportiere deinen Mix vor dem Schließen.
5. Für einen Ausschnitt aus nur einer Quelle wähle die einzelne Spur. Bei einem im Browser erzeugten Format, das dein Mac nicht lesen kann, bleibt die Originaldatei verfügbar.

## Einen Gast auf demselben Mac ausprobieren

1. Lass den Ordner **Dienst** neben **Studio-Dienst starten.command**. Öffne die Befehlsdatei. Benötigt werden Node.js ab 24.14 und npm. Bei der Ersteinrichtung lädt das Skript die im Projekt festgelegten Pakete und den Medienprozess herunter. Lass das Terminalfenster geöffnet.
2. Öffne **Einstellungen** in der App und wähle **Lokal verbinden**, dann **Zum Studio**. Der Zugangsschlüssel wird aus deiner lokalen Dienstablage gelesen.
3. Öffne **Mit Gästen** wie oben beschrieben. Kopiere mit **Einladung kopieren** den privaten Link. Öffne ihn für den Test in einem Browser desselben Macs. Verwende getrennte Aufnahmegeräte oder probiere nur den Ton aus. Schalte eines der Mikrofone nach dem Einlass stumm, um Rückkopplungen zu vermeiden.
4. Der Gast startet die Vorschau, stimmt zu und klickt **Studio betreten**. Wähle in der App **Einlassen** und die passende Rolle. Die Produktion kann auch die Studiomarke ändern. Bis zu vier Personen einschließlich der Leitung können an einer Aufnahme teilnehmen.
5. Im Browser kann jeder Gast einmal pro Folge eine Bildschirmspur starten. Die Mac-App unterstützt auch eine erneute Freigabe.
6. Sobald alle verbunden sind und zugestimmt haben, kann die Leitung starten. Jede teilnehmende Person kann die Aufnahme für alle beenden. Bitte vor einer weiteren Aufnahme erneut zustimmen.
7. Lass den Gast im Studio, bis **Empfang bestätigt** erscheint. Auf dem Mac signalisiert **Alle Spuren empfangen** den vollständigen Empfang. Teile nur die gewünschten Spuren. Beende den lokalen Dienst anschließend im Terminal mit Ctrl+C.

**Für Gäste an anderen Orten** benötigt die Leitung einen erreichbaren [HTTPS-Studiodienst mit Medienport](https://github.com/GodModeAI2025/audio-screen-studio/tree/main/studio-service). Eine Adresse mit `127.0.0.1` ist nur auf diesem Mac erreichbar. Der separate [Audio-Podcast im Browser](https://godmodeai2025.github.io/audio-screen-studio/#podcast) verwendet einen eigenen Einladungsweg.

## Ablauf und Wiederherstellung

- **Ablauf** speichert deine Notizen im Projekt. Der Teleprompter liegt über deiner Ansicht. Die Mac-Bildschirmaufnahme schließt die Fenster dieser App aus. Inhalte anderer geteilter Fenster können sichtbar sein.
- Bei Netzverlust weiter aufnehmen und das Studio offen lassen. Bereits gesicherte Abschnitte werden nachgeliefert. **Empfang prüfen** stößt einen neuen Abgleich an.
- Nach einem Absturz die Mac-App erneut öffnen und den Dienst unter derselben Adresse mit seiner bisherigen Datenablage starten. Die App versucht ausstehende Bestätigungen nachzuholen. Sie aktiviert keine Kamera und kein Mikrofon von selbst.
- Hat ein Gast den Tab vorzeitig geschlossen, den ursprünglichen Link im selben Browserprofil erneut öffnen und **Übertragung fortsetzen** wählen. Lösche vorher keine Websitedaten. Ein anderer Browser oder ein anderer Rechner hat keinen Zugriff auf die lokale Kopie.
- Öffne den ursprünglichen Link auch nach einer bestätigten Aufnahme. Unter **Meine Kopien auf diesem Gerät → Spuren anzeigen** kannst du Ton, Kamera und Bildschirm einzeln herunterladen. **Kopie löschen** entfernt nur die bestätigte Folge aus diesem Browserprofil. Die Dateien der Leitung und des Dienstes bleiben erhalten.
- **Teilaufnahme** bedeutet, dass nur bereits gesicherte Abschnitte verfügbar sind. Noch nicht geschriebene Samples oder Bilder können fehlen. Entferne niemanden mit einem offenen Upload, solange sein Gerät noch senden kann.
- Das lokale Projektverzeichnis erreichst du auch unter **Einstellungen → Projektordner öffnen**. Sichere wichtige Dateien auf einem zweiten Laufwerk. Bei gemeinsamen Sitzungen liegen Kopien auf dem jeweiligen Gerät, beim Betreiber des Dienstes und nach erfolgreichem Empfang auf dem Mac der Leitung.

## Was diese Testfassung voraussetzt

Die Finder-Seitenleiste benötigt eine gemeinsam mit der App signierte File-Provider-Erweiterung. Der Projektordner, der Import und der Export funktionieren auch direkt. SSO, Rechte und der Aktualisierungsdienst brauchen die Konfiguration des eigenen Betreibers. Für die Textassistenz wird ein verfügbares lokales Apple-Modell benötigt. Die manuelle Planung steht unabhängig davon zur Verfügung.

[Quellcode, Lizenzhinweise und Prüfung](https://github.com/GodModeAI2025/audio-screen-studio)
