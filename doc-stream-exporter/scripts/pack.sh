#!/usr/bin/env bash
# Build a temporary installation tree from authoritative source, compare it
# byte-for-byte with the checked-in install folder, then ZIP the checked-in tree.
set -euo pipefail
SOURCE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$SOURCE_DIR/.." && pwd)"
INSTALL_DIR="$REPO_ROOT/Doc-Stream-Exporter-v2.0.0-chrome-install"
DIST_DIR="$SOURCE_DIR/dist"
BUILD_DIR="$(mktemp -d)"
trap 'rm -rf "$BUILD_DIR"' EXIT

cp "$SOURCE_DIR/manifest.json" "$SOURCE_DIR/shared.js" "$SOURCE_DIR/background.js" \
  "$SOURCE_DIR/options.html" "$SOURCE_DIR/options.js" "$SOURCE_DIR/README.md" "$BUILD_DIR/"
cp -R "$SOURCE_DIR/content" "$BUILD_DIR/content"

if [ ! -d "$INSTALL_DIR" ]; then
  echo "ERROR: checked-in Chrome install folder is missing." >&2
  exit 1
fi

# Compare generated source against the checked-in folder without deleting or
# rewriting tracked files. This catches missing, extra, and changed files.
if ! diff -qr "$BUILD_DIR" "$INSTALL_DIR"; then
  echo "ERROR: checked-in Chrome install folder differs from authoritative source." >&2
  echo "Regenerate the install folder from doc-stream-exporter/ and commit the result." >&2
  exit 1
fi

mkdir -p "$DIST_DIR"
rm -f "$DIST_DIR/doc-stream-exporter.zip"
(
  cd "$REPO_ROOT"
  zip -qr "$DIST_DIR/doc-stream-exporter.zip" "$(basename "$INSTALL_DIR")"
)
echo "Verified source/package parity: $INSTALL_DIR"
echo "Built distributable: $DIST_DIR/doc-stream-exporter.zip"
