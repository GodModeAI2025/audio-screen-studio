# Grundsätze für AufnahmeStudio

1. **Eine HTML-Datei.** Die App enthält Oberfläche, Logik und die für den Export benötigten Komponenten. Beim Öffnen lädt sie keine externen Skripte oder Schriften.
2. **Bewusste Freigabe.** Mikrofon und Bildschirm starten durch Benutzeraktionen. Solo-Aufnahmen bleiben im Browser. Im Podcast müssen alle Beteiligten dem Gespräch und der Übertragung an den Host zustimmen. Nur der Host lässt Gäste ein und startet die gemeinsame Aufnahme.
3. **Lokale Erkennung.** Die App nutzt nur die lokale Spracherkennung. Sie übergibt keine Tonspur an einen externen Sprachdienst. Fehlende Unterstützung lässt die Tonaufnahme und manuelle Texteingabe verfügbar.
4. **Transparente Speicherung.** Podcast-Verbindungen verwenden externe Vermittlung, WebRTC und optional einen eigenen TURN-Dienst. Empfangsbestätigungen beziehen sich auf lokal gespeicherte Daten. Unterbrechungen bleiben sichtbar. Die Gastkopie kann unabhängig exportiert und gelöscht werden.
5. **Bedienung.** Beide Studiomodi unterstützen eine helle und eine dunkle Darstellung, schmale Bildschirme, Tastaturbedienung und reduzierte Bewegung. Status und Fehler sind auch als Text verfügbar.
6. **Lizenzen.** Der eigene Anwendungscode steht unter der MIT-Lizenz. Für den separat austauschbaren [MP3-Encoder](../docs/lamejs/README.md) gelten die dort dokumentierten Bedingungen.
