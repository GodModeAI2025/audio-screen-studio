#!/bin/bash
# Runs against throwaway profiles and generated signals. The caller supplies
# Playwright and axe-core via NODE_PATH so neither ships in the application.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
repo="$PWD"
for cmd in node npm xcodegen xcodebuild ffprobe ffmpeg openssl; do
  command -v "$cmd" >/dev/null || { echo "Bitte $cmd installieren." >&2; exit 2; }
done
node -e 'require("playwright");require.resolve("axe-core/axe.min.js")'
base="${1:-${TMPDIR:-/tmp}}"
mkdir -p "$base"
out="$(mktemp -d "$(cd "$base" && pwd -P)/studio-vergleich.XXXXXXXX")"
echo "Lokaler Prüfstand $out"
export STUDIO_BUILD_ROOT="${STUDIO_BUILD_ROOT:-$out/DerivedData}"
unset STUDIO_MIX_FIXTURE
app="$STUDIO_BUILD_ROOT/Build/Products/Debug/AufnahmeStudio.app"
measure() {
  local name="$1" log="$out/$1.log"
  shift
  echo "Prüfe $name"
  if "$@" >"$log" 2>&1; then
    printf '%s\tOK\n' "$name" >>"$out/Pruefungen.tsv"
  else
    printf '%s\tFehler\n' "$name" >>"$out/Pruefungen.tsv"
    echo "Fehler in $log" >&2
    tail -n 25 "$log" >&2
    exit 1
  fi
}
measure Debug env CONFIGURATION=Debug macOS/Scripts/build.sh
measure Dienst npm --prefix studio-service test
measure Empfang node studio-service/test/lobby.mjs "$out/Empfang"
measure Besetzung node studio-service/test/panel.mjs
measure Gastneustart node studio-service/test/recovery.mjs
export STUDIO_RESIZE_PROBE="$out/ResizeProbe"
measure Bildformat xcrun swiftc -target "$(uname -m)-apple-macosx15.0" -parse-as-library macOS/Tests/ResizeProbe.swift -o "$STUDIO_RESIZE_PROBE"
for engine in Chromium WebKit; do
  options=()
  if [[ "$engine" == WebKit ]]; then options+=(--webkit); fi
  measure "Dienstneustart-$engine" node studio-service/test/conversation.mjs 30 ${options[@]+"${options[@]}"}
  measure "Netzstillstand-$engine" node studio-service/test/conversation.mjs 30 --silent --tls --resize ${options[@]+"${options[@]}"}
done
for test in RateTest WriterTest QualityTest MixTest UpdateTest DriveTest DriveSyncTest CallTest; do
  measure "$test" macOS/Scripts/swifttest.sh "$test"
done
measure HybridTest macOS/Scripts/swifttest.sh HybridTest 60
measure Steuerung node macOS/Tests/desktop.mjs "$app" "$out"
measure VierStimmen node macOS/Tests/voices.mjs "$app" "$out"
measure ZweiMacProfile node macOS/Tests/duo.mjs "$app" "$out"
measure FrueherAbbruch node macOS/Tests/guest.mjs "$app" 0 "$out" --early
measure LaufenderAbbruch node macOS/Tests/guest.mjs "$app" 0 "$out" --crash
measure Gemeinsam node macOS/Tests/guest.mjs "$app" 60 "$out"
studio="$(sed -n 's/^Testordner: //p' "$out/Gemeinsam.log" | head -n 1)"
[[ "$studio" == "$out"/studio-native-*/local ]]
album="$(find "$studio/Studios" -name Spuren.json -print -quit)"
test -f "$album"
measure Episodenmix env STUDIO_MIX_FIXTURE="$(dirname "$album")" macOS/Scripts/swifttest.sh MixTest
measure Universal env CONFIGURATION=Release STUDIO_KEEP_DEPS=1 macOS/Scripts/build.sh
measure Paket macOS/Scripts/package.sh "$out/AufnahmeStudio-Mac.zip"
measure Freigabewerkzeug xcrun swiftc -typecheck macOS/Scripts/sign-update.swift
printf 'Alle %s Läufe bestanden. Ergebnisse liegen in %s\n' "$(wc -l <"$out/Pruefungen.tsv" | tr -d ' ')" "$out"
