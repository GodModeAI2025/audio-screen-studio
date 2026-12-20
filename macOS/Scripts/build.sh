#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
repo="$PWD"
derived="${STUDIO_BUILD_ROOT:-$repo/macOS/build/DerivedData}"
config="${CONFIGURATION:-Release}"
case "$config" in
  Debug|Release) ;;
  *) echo "Für CONFIGURATION wird Debug oder Release erwartet." >&2; exit 2 ;;
esac
for cmd in node npm xcodegen xcodebuild; do
  command -v "$cmd" >/dev/null || { echo "Bitte $cmd installieren." >&2; exit 2; }
done
node -e 'const [major,minor]=process.versions.node.split(".").map(Number); if(major<24||(major===24&&minor<14)){console.error("Node 24.14 oder neuer erforderlich.");process.exit(2)}'
(
  cd studio-service
  if [[ "${STUDIO_KEEP_DEPS:-0}" != 1 ]]; then
    npm ci --no-fund --no-audit
  fi
  npm run build
)
cd macOS
xcodegen generate
buildArgs=(-project AufnahmeStudio.xcodeproj -scheme AufnahmeStudio -configuration "$config" -derivedDataPath "$derived")
if [[ "$config" == Release ]]; then
  buildArgs+=(-destination 'generic/platform=macOS' ONLY_ACTIVE_ARCH=NO 'ARCHS=arm64 x86_64')
else
  buildArgs+=(-destination "platform=macOS,arch=$(uname -m)" ONLY_ACTIVE_ARCH=YES)
fi
xcodebuild -quiet "${buildArgs[@]}" "$@" build
app="$derived/Build/Products/$config/AufnahmeStudio.app"
main="$app/Contents/MacOS/AufnahmeStudio"
cli="$app/Contents/MacOS/riverside"
drive="$app/Contents/PlugIns/StudioDrive.appex/Contents/MacOS/StudioDrive"
codesign --verify --deep --strict "$app"
for target in "$main" "$cli" "$drive"; do
  test -x "$target"
  if [[ "$config" == Release ]]; then
    arches=" $(lipo -archs "$target") "
    [[ "$arches" == *" arm64 "* && "$arches" == *" x86_64 "* ]] || {
      echo "Die Universal-Architekturen für $target fehlen." >&2; exit 1
    }
  fi
done
cmp "$repo/studio-service/dist/Bridge/call.js" "$app/Contents/Resources/Bridge/call.js"
test -s "$app/Contents/Resources/Bridge/Lizenzen.txt"
test -s "$app/Contents/Resources/Editor/index.html"
test -s "$app/Contents/Resources/AufnahmeStudio.sdef"
"$cli" --help
printf 'AufnahmeStudio ist gebaut und die Paketsignatur stimmt.\n%s\n' "$app"
