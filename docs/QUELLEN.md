# AufnahmeStudio · Quellen und Lizenzen

Die Schaltfläche **Quellen & Lizenzen** öffnet die Hinweise direkt in der HTML-Datei. Der Aufruf lädt keine Ressourcen nach. Links zu den Originalquellen führen aus der Anwendung heraus.

## Eigenes Projekt

Der eigene Anwendungscode steht unter der [MIT-Lizenz](../LICENSE). Copyright (c) 2026 Mark Zimmermann / HTML-Only Business Apps Suite.

## Enthaltene Quellen

| Quelle | Lizenz | Verwendung |
| --- | --- | --- |
| [@breezystack/lamejs 1.2.7](https://github.com/shijinyu/lamejs/tree/1fb0ef5fa177413107e2e107d054a9b994e3f79c) | LGPL-3.0 | Alex Zhukov und Mitwirkende. Der MP3-Export nutzt einen lokalen Worker mit dem JavaScript-Encoder auf Grundlage von LAME. |

[LAME](https://lame.sourceforge.io/) · [Lizenztexte, Quellen und Anleitung zum Austausch des Encoders](lamejs/README.md) · [Quellarchiv](lamejs/lamejs-1.2.7-source.zip). Der getrennt ausgeführte Encoder bleibt unter seinen eigenen Bedingungen. Die Spracherkennung und das optionale Sprachpaket stellt der Browser bereit.

## Zeichen und externe Dienste

Das GitHub-Zeichen verlinkt auf das jeweilige Repository. GitHub und das GitHub-Logo sind Marken von GitHub, Inc. [GitHub Brand Toolkit](https://brand.github.com/foundations/logo).

- [PeerJS Cloud](https://peerjs.com/) · Vermittlung beim Verbindungsaufbau. Der Browser spricht das Protokoll direkt. Das PeerJS-Clientpaket ist hier nicht eingebettet. Google STUN und optional ein eigener TURN-Dienst helfen beim Verbinden.

## Orientierung, Formate und Schnittstellen

Die folgenden Projekte dienen als Referenzen für Aufbau, Gestaltung und Prüfung. Die genannten Lizenzen betreffen die jeweiligen Vorlagen. Sie werden hier getrennt von mitgelieferten Komponenten aufgeführt.

- [Echo](https://github.com/GodModeAI2025/Echo/blob/main/LICENSE) · MIT
- [CollaborationDraw](https://github.com/GodModeAI2025/CollaborationDraw/blob/main/LICENSE) · Apache-2.0
- [Apple Design Skill · Dick Wu](https://github.com/dickwu/apple-design-skill/blob/main/LICENSE) · MIT
- [Apple Design · Emil Kowalski](https://github.com/emilkowalski/skills/blob/main/LICENSE) · MIT

Technische und fachliche Referenzen. Die Links führen zu den jeweiligen Herausgebern. Die Dokumente und ihre Originaltexte sind keine mitgelieferten Bibliotheken.

- [WebRTC](https://www.w3.org/TR/webrtc/)
- [MediaStream Recording](https://www.w3.org/TR/mediastream-recording/)
- [Web Audio](https://www.w3.org/TR/webaudio/)
- [EBML · RFC 8794](https://www.rfc-editor.org/rfc/rfc8794)
- [Matroska · RFC 9559](https://www.rfc-editor.org/rfc/rfc9559)
- [WebVTT](https://www.w3.org/TR/webvtt1/)
- [Lokale Spracheingabe](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally)

## Entwicklung und Nachprüfung

Die folgenden Werkzeuge werden separat installiert. Ihre Lizenzen beziehen sich auf die Werkzeuge. Für die Benutzung der HTML-Datei ist keine Installation nötig.

- [axe-core](https://github.com/dequelabs/axe-core) · MPL-2.0
- [Playwright](https://github.com/microsoft/playwright) · Apache-2.0
- [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) · MIT und separate Komponententexte
- [FFmpeg und ffprobe](https://www.ffmpeg.org/legal.html) · LGPL-2.1-or-later oder GPL je nach Build, hier nur zur getrennten Prüfung von Aufnahmen
- [jsQR](https://github.com/cozmo/jsQR) · Apache-2.0
- [pngjs](https://github.com/pngjs/pngjs) · MIT

Zum Prüfen der lokalen Ansicht siehe [Browser- und Funktionstests](TESTS.md).

## Browserstudio und Schnitt

- [Transport aus der eigenen Projektreihe](https://github.com/GodModeAI2025/mosaikbucht/tree/1af3e040277187173f60c7da43ed26090f3ff06b) mit Anpassungen für Aufnahmen. Eigener Anwendungscode unter MIT. [Lizenztexte](TRANSPORT.txt) für @daviroo/iroh-web 0.1.2 und qrcode-generator 2.0.4 sowie [Hinweise aller eingebundenen Komponenten](RELAY-NOTICES.txt). Die Browserdatei enthält diese Texte vollständig.
- [iroh](https://docs.iroh.computer/add-a-relay) mit optionalem eigenem Dienst oder öffentlichem Testdienst. Die eingebettete Browseranbindung verwendet die MIT-Option des Projekts [iroh-web](https://github.com/daviroo/iroh-web/tree/718afeaff2f108cd4cd65779bbb99257afb572ad).
- Die Beschreibungen der [Audio-Werkzeuge](https://www.wooji-juice.com/products/ferrite/in-depth) waren eine funktionale Orientierung. Schnitt, Klangerzeugung, Oberfläche und Datenformat sind eigene Implementierungen. Keine fremden Programmteile, Vorlagen oder Bilder aus der Referenz.
- Gestaltung nach [Apple Design](https://github.com/dickwu/apple-design-skill) und [Fluid Interfaces](https://github.com/emilkowalski/skills/tree/main/skills/apple-design) als Orientierung. Systemschrift und eigene Vektorgrafik.
