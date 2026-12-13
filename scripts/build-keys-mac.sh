#!/usr/bin/env bash
# Builds build/keys-mac (native/keys-mac.swift), the dictation key helper,
# for both Mac architectures. Runs on the macOS runner before packing.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p build/keys-tmp
for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos11" native/keys-mac.swift -o "build/keys-tmp/$arch"
done
lipo -create build/keys-tmp/arm64 build/keys-tmp/x86_64 -output build/keys-mac
rm -rf build/keys-tmp
chmod +x build/keys-mac
file build/keys-mac
