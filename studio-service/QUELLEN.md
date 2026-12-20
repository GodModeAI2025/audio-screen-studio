# AufnahmeStudio für macOS und Studiodienst · Quellen

Der eigene Code steht unter der [MIT-Lizenz](https://github.com/GodModeAI2025/audio-screen-studio/blob/main/LICENSE). Das Gestaltungselement aus farbigen Wellen, das App-Symbol und die Testsignale entstehen im Projekt. Das GitHub-Zeichen verlinkt auf das Repository. Für die Marke gilt das [GitHub Brand Toolkit](https://brand.github.com/).

Die Funktionsbeschreibung dient als Produktanforderung. Es sind keine Frameworks, Dateien, Medien, Gestaltungselemente oder Anmeldedienste von Riverside enthalten. Die Bezeichnung des lokalen CLI und das optional registrierbare URL-Schema dienen der Bedienung. Es besteht keine Verbindung zum gleichnamigen Dienst.

## npm-Pakete

Die Tabelle dokumentiert die 52 Auflösungen aus der [Lockdatei](https://github.com/GodModeAI2025/audio-screen-studio/blob/main/studio-service/package-lock.json), einschließlich der alternativen esbuild-Plattformen. Pro Rechner wird die passende Variante installiert. Beim Bau liest `notices.mjs` die tatsächlich vorhandenen Lizenztexte ein. Der Build scheitert, wenn einer fehlt oder die Version abweicht.

- **Mac-App** · Einstellungen → Lizenzen des Medienfensters öffnen. Die neun in die Webansichten eingebundenen Pakete stehen außerdem in `Contents/Resources/Bridge/Lizenzen.txt`.
- **Browser** · Im Fußbereich öffnet **Lizenzen** dieselben Texte unter `/Lizenzen.txt`.
- **Dienst** · `dist/Service-Lizenzen.txt` enthält die Lizenztexte der beim Bau installierten Pakete. Im Übergabepaket liegt zusätzlich eine Kopie neben der App. Die npm-Pakete für den Dienst werden bei der Ersteinrichtung separat installiert.

| Paket und Original | Version | Lizenz | Einsatz |
| --- | --- | --- | --- |
| [@esbuild/aix-ppc64](https://www.npmjs.com/package/@esbuild/aix-ppc64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/android-arm](https://www.npmjs.com/package/@esbuild/android-arm/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/android-arm64](https://www.npmjs.com/package/@esbuild/android-arm64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/android-x64](https://www.npmjs.com/package/@esbuild/android-x64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/darwin-arm64](https://www.npmjs.com/package/@esbuild/darwin-arm64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/darwin-x64](https://www.npmjs.com/package/@esbuild/darwin-x64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/freebsd-arm64](https://www.npmjs.com/package/@esbuild/freebsd-arm64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/freebsd-x64](https://www.npmjs.com/package/@esbuild/freebsd-x64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-arm](https://www.npmjs.com/package/@esbuild/linux-arm/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-arm64](https://www.npmjs.com/package/@esbuild/linux-arm64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-ia32](https://www.npmjs.com/package/@esbuild/linux-ia32/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-loong64](https://www.npmjs.com/package/@esbuild/linux-loong64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-mips64el](https://www.npmjs.com/package/@esbuild/linux-mips64el/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-ppc64](https://www.npmjs.com/package/@esbuild/linux-ppc64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-riscv64](https://www.npmjs.com/package/@esbuild/linux-riscv64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-s390x](https://www.npmjs.com/package/@esbuild/linux-s390x/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/linux-x64](https://www.npmjs.com/package/@esbuild/linux-x64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/netbsd-arm64](https://www.npmjs.com/package/@esbuild/netbsd-arm64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/netbsd-x64](https://www.npmjs.com/package/@esbuild/netbsd-x64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/openbsd-arm64](https://www.npmjs.com/package/@esbuild/openbsd-arm64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/openbsd-x64](https://www.npmjs.com/package/@esbuild/openbsd-x64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/openharmony-arm64](https://www.npmjs.com/package/@esbuild/openharmony-arm64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/sunos-x64](https://www.npmjs.com/package/@esbuild/sunos-x64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/win32-arm64](https://www.npmjs.com/package/@esbuild/win32-arm64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/win32-ia32](https://www.npmjs.com/package/@esbuild/win32-ia32/v/0.28.2) | 0.28.2 | MIT | Build |
| [@esbuild/win32-x64](https://www.npmjs.com/package/@esbuild/win32-x64/v/0.28.2) | 0.28.2 | MIT | Build |
| [@lukeed/csprng](https://www.npmjs.com/package/@lukeed/csprng/v/1.1.0) | 1.1.0 | MIT | Dienst |
| [@lukeed/uuid](https://www.npmjs.com/package/@lukeed/uuid/v/2.0.1) | 2.0.1 | MIT | Gästezugang und Mac |
| [@types/debug](https://www.npmjs.com/package/@types/debug/v/4.1.13) | 4.1.13 | MIT | Dienst |
| [@types/events](https://www.npmjs.com/package/@types/events/v/3.0.3) | 3.0.3 | MIT | Dienst · installiert als `@types/events-alias` |
| [@types/ms](https://www.npmjs.com/package/@types/ms/v/2.1.0) | 2.1.0 | MIT | Dienst |
| [awaitqueue](https://www.npmjs.com/package/awaitqueue/v/3.3.1) | 3.3.1 | ISC | Gästezugang und Mac |
| [data-uri-to-buffer](https://www.npmjs.com/package/data-uri-to-buffer/v/4.0.1) | 4.0.1 | MIT | Dienst |
| [debug](https://www.npmjs.com/package/debug/v/4.4.3) | 4.4.3 | MIT | Gästezugang und Mac |
| [esbuild](https://www.npmjs.com/package/esbuild/v/0.28.2) | 0.28.2 | MIT | Build |
| [events](https://www.npmjs.com/package/events/v/3.3.0) | 3.3.0 | MIT | Gästezugang und Mac |
| [fake-mediastreamtrack](https://www.npmjs.com/package/fake-mediastreamtrack/v/2.2.1) | 2.2.1 | ISC | Gästezugang und Mac |
| [fetch-blob](https://www.npmjs.com/package/fetch-blob/v/3.2.0) | 3.2.0 | MIT | Dienst |
| [flatbuffers](https://www.npmjs.com/package/flatbuffers/v/25.9.23) | 25.9.23 | Apache-2.0 | Dienst |
| [formdata-polyfill](https://www.npmjs.com/package/formdata-polyfill/v/4.0.10) | 4.0.10 | MIT | Dienst |
| [h264-profile-level-id](https://www.npmjs.com/package/h264-profile-level-id/v/2.3.3) | 2.3.3 | ISC | Gästezugang und Mac |
| [jose](https://www.npmjs.com/package/jose/v/6.3.1) | 6.3.1 | MIT | Dienst |
| [mediasoup](https://www.npmjs.com/package/mediasoup/v/3.34.1) | 3.34.1 | ISC | Dienst |
| [mediasoup-client](https://www.npmjs.com/package/mediasoup-client/v/3.29.0) | 3.29.0 | ISC | Gästezugang und Mac |
| [ms](https://www.npmjs.com/package/ms/v/2.1.3) | 2.1.3 | MIT | Gästezugang und Mac |
| [node-domexception](https://www.npmjs.com/package/node-domexception/v/1.0.0) | 1.0.0 | MIT | Dienst |
| [node-fetch](https://www.npmjs.com/package/node-fetch/v/3.3.2) | 3.3.2 | MIT | Dienst |
| [sdp-transform](https://www.npmjs.com/package/sdp-transform/v/3.0.0) | 3.0.0 | MIT | Gästezugang und Mac |
| [supports-color](https://www.npmjs.com/package/supports-color/v/11.0.0) | 11.0.0 | MIT | Dienst |
| [tar](https://www.npmjs.com/package/tar/v/8.1.10) | 8.1.10 | BlueOak-1.0.0 | Dienst |
| [web-streams-polyfill](https://www.npmjs.com/package/web-streams-polyfill/v/3.3.3) | 3.3.3 | MIT | Dienst |
| [ws](https://www.npmjs.com/package/ws/v/8.23.4) | 8.23.4 | MIT | Dienst |

## Separat installierter Medienprozess

Das Projekt verwendet [mediasoup 3.34.1](https://www.npmjs.com/package/mediasoup/v/3.34.1) unter ISC. Dessen [Installation](https://mediasoup.org/documentation/v3/mediasoup/installation/) bezieht den zum Rechner passenden Worker oder baut ihn lokal. Das App-Archiv liefert kein Worker-Binärprogramm mit. Dessen eigene Abhängigkeiten laut den mitgelieferten Meson-Dateien unter `node_modules/mediasoup/worker/subprojects` sind hier verzeichnet.

| Komponente | Lizenz und Original |
| --- | --- |
| libuv 1.51.0 | [MIT und enthaltene Hinweise](https://raw.githubusercontent.com/libuv/libuv/v1.51.0/LICENSE) |
| OpenSSL 3.5.9 | [Apache-2.0](https://raw.githubusercontent.com/openssl/openssl/openssl-3.5.9/LICENSE.txt) |
| libsrtp 3.0.0-beta-2fc078db | [BSD-3-Clause](https://raw.githubusercontent.com/versatica/libsrtp/v3.0.0-beta-2fc078db/LICENSE) |
| unordered_dense 5.3.2 | [MIT](https://raw.githubusercontent.com/martinus/unordered_dense/v5.3.2/LICENSE) |
| FlatBuffers 24.3.25 | [Apache-2.0](https://raw.githubusercontent.com/google/flatbuffers/v24.3.25/LICENSE) |
| Catch2 3.16.0, Tests des Workers | [BSL-1.0](https://raw.githubusercontent.com/catchorg/Catch2/v3.16.0/LICENSE.txt) |
| wingetopt 1.00, Windows | [Hinweise von Todd C. Miller und NetBSD, CMake-Datei gemeinfrei](https://raw.githubusercontent.com/alex85k/wingetopt/v1.00/LICENSE) |

## Plattform und Tests

- Die [Apple-Frameworks](https://developer.apple.com/documentation/) kommen aus dem installierten SDK bzw. macOS. Dazu gehören SwiftUI, AVFoundation, Core Audio, App Intents, ScreenCaptureKit, WebKit, File Provider, Security, CryptoKit und optional Foundation Models. Es werden keine Apple-Frameworks aus einer fremden App übernommen.
- [SQLite](https://sqlite.org/copyright.html) ist gemeinfrei. Der Dienst verwendet die Schnittstelle von [Node.js](https://github.com/nodejs/node/blob/main/LICENSE). Die App verwendet die Systembibliothek.
- [XcodeGen](https://github.com/yonaskolb/XcodeGen/blob/master/LICENSE) · MIT. [Playwright](https://github.com/microsoft/playwright/blob/main/LICENSE) · Apache-2.0. [axe-core](https://github.com/dequelabs/axe-core/blob/develop/LICENSE) · MPL-2.0. [FFmpeg und ffprobe](https://ffmpeg.org/legal.html) · je nach lokaler Konfiguration LGPL oder GPL. Diese Werkzeuge werden separat verwendet.
- Für die Quellformatierung wurden [swift-format](https://github.com/swiftlang/swift-format/blob/main/LICENSE.txt) aus Xcode und [Prettier](https://github.com/prettier/prettier/blob/main/LICENSE) unter MIT verwendet. Für den temporären TLS-Test dient das macOS-Kommando `openssl` aus LibreSSL mit den jeweiligen [OpenBSD- und Drittanbieterhinweisen](https://www.openbsd.org/policy.html). Diese Werkzeuge werden nicht mitgeliefert.
- Die eigenständige HTML-App führt ihr [eigenes Quellenverzeichnis](https://github.com/GodModeAI2025/audio-screen-studio/blob/main/docs/QUELLEN.md). Der dortige JavaScript-MP3-Encoder ist kein Bestandteil der Mac-App und ihres Dienstes.
