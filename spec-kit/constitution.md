# Constitution — AufnahmeStudio (audio-screen-studio)

## Leitprinzipien
1. **Zero-Dependency & Single-File:** Reine Standard-Web-APIs (`MediaRecorder`, `Web Audio API`, `Web Speech API`, `Canvas 2D`, `IndexedDB`) in einer einzigen `index.html`.
2. **Privacy-by-Design:** Audio- und Bildschirmaufnahmen verlassen den Browser nicht. Keine Cloud-Uploads, keine externen Transkriptions-APIs.
3. **Graceful Degradation:** Wenn ein Browser keine `Web Speech API` oder kein `getDisplayMedia` bietet, bleibt der manuelle zeitgestempelte Editor und die lokale Bibliothek voll nutzbar.
4. **House Design System:** Konsistentes Light-First-Design (`#f8f8fb`, `#ffffff`, `#221e32`, `#613bd6`, `#12624e`, `#ab2450`), responsiv und druckbar.
5. **MIT-Lizenz:** 100 % eigenständiger Code ohne Drittbibliotheken oder Markenrechte.
