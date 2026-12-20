#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d "${TMPDIR:-/tmp}/studio-swift-test.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
xcrun clang -mmacosx-version-min=15 -c -std=c11 -O2 Ring/StudioRing.c -o "$tmp/ring.o"
extra=()
if [[ "$1" == DriveTest || "$1" == DriveSyncTest ]];then extra+=(StudioDrive/*.swift);fi
if [[ "$1" == CallTest ]];then extra+=(Studio/CallBridge.swift);fi
xcrun swiftc -target "$(uname -m)-apple-macosx15.0" -swift-version 5 -parse-as-library -import-objc-header Ring/StudioRing.h "$tmp/ring.o" Core/*.swift ${extra[@]+"${extra[@]}"} Tests/Signal.swift "Tests/$1.swift" -o "$tmp/Test"
if [[ "$1" == CallTest ]]; then
  node ../studio-service/test/native.mjs "$tmp/Test"
elif [[ "$1" == DriveSyncTest ]]; then
  node ../studio-service/test/drive.mjs "$tmp/Test"
elif [[ "$1" == HybridTest ]]; then
  node ../studio-service/test/hybrid.mjs "$tmp/Test" "${2:-60}"
else
  "$tmp/Test" "${2:-$tmp/result}"
fi
