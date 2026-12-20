# MP3-Encoder

Nur für MP3 und den ZIP-Export mit MP3 lädt ein lokaler Web Worker den unveränderten Encoder [@breezystack/lamejs 1.2.7](https://www.npmjs.com/package/@breezystack/lamejs/v/1.2.7) von Alex Zhukov und weiteren Mitwirkenden. Er basiert auf [LAME](https://lame.sourceforge.io/). Der Encoder unterliegt der [LGPL v3](LGPL-3.0-only.txt) mit den [GPL-v3-Bedingungen](GPL-3.0-only.txt). Die MIT-Lizenz der Anwendung bezieht sich auf den eigenen Anwendungscode. Siehe auch [Hinweis des Herstellers](UPSTREAM-LICENSE.txt).

Die [Quellen des JavaScript-Encoders samt Build-Konfiguration](lamejs-1.2.7-source.zip) stammen aus [shijinyu/lamejs, Stand 1fb0ef5](https://github.com/shijinyu/lamejs/tree/1fb0ef5fa177413107e2e107d054a9b994e3f79c). Der Quellstand enthält die Dateien für den JavaScript-Build, die verwendeten Änderungen des Paketanbieters und dessen Sperrdatei. Das Ergebnis des npm-Pakets `dist/lamejs.iife.js` ist in der HTML-Datei nur gzip-komprimiert und Base64-kodiert. Die Prüfsumme SHA-256 der entpackten JavaScript-Datei ist `0be202ec162aa3042d5c5c4e6288ad326cff8cec7312c2894a0a91ad2f9aeda1`.

## Encoder ersetzen

1. Das Quellarchiv entpacken und im Ordner `lamejs-1.2.7` mit pnpm die Abhängigkeiten über `pnpm install --frozen-lockfile` einrichten. Die Bibliothek bei Bedarf anpassen und `pnpm run build` ausführen. Alternativ eine eigene kompatible Datei verwenden, die im Worker `lamejs.Mp3Encoder` bereitstellt.
2. Im Stammordner der Anwendung den folgenden Befehl für eine lokale Kopie ausführen. Er tauscht nur den Datenblock `podEncoder` in `index.html` aus. Der Worker erhält PCM-Daten und gibt MP3-Bytes zurück.

```sh
python3 docs/lamejs/worker.py replace /pfad/zu/dist/lamejs.iife.js
```

Mit `python3 docs/lamejs/worker.py extract /pfad/zu/encoder.js` lässt sich die eingebettete Fassung wieder entpacken. Dazu ist keine Netzwerkverbindung erforderlich. Die Bibliothek und die Anwendung lassen sich unabhängig ändern und erneut zusammenführen.
