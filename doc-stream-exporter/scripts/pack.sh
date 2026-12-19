#!/usr/bin/env bash
set -euo pipefail
SOURCE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$SOURCE_DIR/.." && pwd)"
INSTALL_DIR="$REPO_ROOT/Doc-Stream-Exporter-v2.0.0-chrome-install"
DIST_DIR="$SOURCE_DIR/dist"
BUILD_DIR="$(mktemp -d)"
trap 'rm -rf "$BUILD_DIR"' EXIT

cp "$SOURCE_DIR/manifest.json" "$SOURCE_DIR/shared.js" "$SOURCE_DIR/background.js" \
  "$SOURCE_DIR/options.html" "$SOURCE_DIR/options.js" "$SOURCE_DIR/popup.html" \
  "$SOURCE_DIR/popup.js" "$SOURCE_DIR/icon.png" "$SOURCE_DIR/README.md" "$BUILD_DIR/"
cp -R "$SOURCE_DIR/content" "$BUILD_DIR/content"
cp -R "$SOURCE_DIR/icons" "$BUILD_DIR/icons"

if [ ! -d "$INSTALL_DIR" ]; then
  echo "ERROR: checked-in Chrome install folder is missing." >&2
  exit 1
fi

if ! diff -qr "$BUILD_DIR" "$INSTALL_DIR"; then
  echo "ERROR: checked-in Chrome install folder differs from authoritative source." >&2
  exit 1
fi

echo "Verified source/package parity: $INSTALL_DIR"
mkdir -p "$DIST_DIR"
rm -f "$DIST_DIR/doc-stream-exporter.zip"
(cd "$INSTALL_DIR" && zip -qr "$DIST_DIR/doc-stream-exporter.zip" .)
echo "Built distributable: $DIST_DIR/doc-stream-exporter.zip"
