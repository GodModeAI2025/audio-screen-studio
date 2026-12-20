#!/bin/bash
# Double-click for loopback only. Public deployments use node main.mjs.
set -eu
cd "$(dirname "$0")"
umask 077
if [[ -f Dienst/main.mjs ]]; then cd Dienst; fi
if [[ ! -f main.mjs ]]; then
  echo 'Der zugehörige Ordner „Dienst“ fehlt. Bitte das vollständige Paket entpacken.' >&2
  exit 1
fi
found=''
for dir in /opt/homebrew/opt/node@24/bin /opt/homebrew/bin /usr/local/opt/node@24/bin /usr/local/bin "$HOME"/.nvm/versions/node/v*/bin "$(dirname "$(command -v node || echo /nicht/installiert)")"; do
  if [[ -x "$dir/node" && -x "$dir/npm" ]] && "$dir/node" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>24||(a===24&&b>=14)?0:1)';then
    found="$dir";break
  fi
done
if [[ -z "$found" ]]; then
  echo 'Bitte Node.js ab 24.14 mit npm installieren und diese Datei erneut öffnen.' >&2
  exit 1
fi
export PATH="$found:/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin"
unset STUDIO_BIND STUDIO_ORIGIN STUDIO_MEDIA_IP STUDIO_MEDIA_V6 STUDIO_ANNOUNCE STUDIO_ANNOUNCE_V6
unset STUDIO_PORT STUDIO_MEDIA_PORT STUDIO_KEY STUDIO_FLAGS STUDIO_OIDC STUDIO_DATA
if [[ ! -x node_modules/mediasoup/worker/out/Release/mediasoup-worker ]] || [[ ! -f dist/client.js ]];then
  echo 'Für die Ersteinrichtung werden die festgelegten npm-Pakete und der Medienprozess aus dem Internet geladen.'
  npm ci --no-fund --no-audit
  npm run build
fi
echo 'Nur auf diesem Mac. Öffne in AufnahmeStudio die Einstellungen und wähle „Lokal verbinden“.'
echo 'Lass dieses Fenster bis zum Ende der Übertragung offen. Beenden mit Ctrl+C.'
exec node main.mjs
