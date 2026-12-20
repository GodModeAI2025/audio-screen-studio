#!/bin/bash
# Private, reproducible handoff. No account data, Node installation, SFU worker
# binaries, credentials, signing keys or provisioning changes are bundled here.
set -euo pipefail
cd "$(dirname "$0")/../.."
repo="$PWD"
derived="${STUDIO_BUILD_ROOT:-$repo/macOS/build/DerivedData}"
app="$derived/Build/Products/Release/AufnahmeStudio.app"
out="${1:-$repo/macOS/build/AufnahmeStudio-Mac.zip}"
if [[ -e "$out" ]]; then echo "Die Zieldatei existiert bereits. Bitte einen anderen Namen wählen." >&2; exit 2; fi
if [[ ! -d "$app" ]]; then echo "Bitte zuerst macOS/Scripts/build.sh ausführen." >&2; exit 2; fi
umask 077
stage="$(mktemp -d "${TMPDIR:-/tmp}/studio-pack.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
pkg="$stage/AufnahmeStudio-Mac"
mkdir -p "$pkg/Dienst/web" "$(dirname "$out")"
codesign --verify --deep --strict "$app"
test ! -e "$app/Contents/MacOS/AufnahmeStudio.debug.dylib"
cmp "$app/Contents/Resources/Bridge/call.js" studio-service/dist/Bridge/call.js
cmp "$app/Contents/Resources/Bridge/Lizenzen.txt" studio-service/dist/Bridge/Lizenzen.txt
ditto --noextattr --norsrc "$app" "$pkg/AufnahmeStudio.app"
cp macOS/START.md LICENSE studio-service/QUELLEN.md 'studio-service/Studio-Dienst starten.command' "$pkg/"
cp studio-service/{main,sfu,store,auth,build,notices}.mjs studio-service/package{,-lock}.json "$pkg/Dienst/"
cp studio-service/web/*.{js,html,css} "$pkg/Dienst/web/"
cp studio-service/dist/Service-Lizenzen.txt "$pkg/"
mkdir -p "$pkg/Dienst/dist"
cp studio-service/dist/{client.js,index.html,style.css,Lizenzen.txt} "$pkg/Dienst/dist/"
codesign --verify --deep --strict "$pkg/AufnahmeStudio.app"
ditto -c -k --norsrc --noextattr --keepParent "$pkg" "$stage/Fassung.zip"
ditto -x -k "$stage/Fassung.zip" "$stage/Pruefung"
unpacked="$stage/Pruefung/AufnahmeStudio-Mac"
diff -qr "$pkg" "$unpacked"
test -x "$unpacked/Studio-Dienst starten.command"
codesign --verify --deep --strict "$unpacked/AufnahmeStudio.app"
mv -n "$stage/Fassung.zip" "$out"
test ! -e "$stage/Fassung.zip"
shasum -a 256 "$out"
