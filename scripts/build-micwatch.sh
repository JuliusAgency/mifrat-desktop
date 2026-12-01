#!/bin/bash
# Builds build/micwatch (native/micwatch.swift) for both Mac architectures
# into one universal binary. Runs on the macOS release runner (Xcode's swiftc),
# before electron-builder packs it into the app (electron-builder.config.js
# mac.extraResources). Call detection on a Mac needs it; nothing else does.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/micwatch-tmp
for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos11" native/micwatch.swift -o "build/micwatch-tmp/$arch"
done
lipo -create build/micwatch-tmp/arm64 build/micwatch-tmp/x86_64 -output build/micwatch
rm -rf build/micwatch-tmp
chmod +x build/micwatch
file build/micwatch
