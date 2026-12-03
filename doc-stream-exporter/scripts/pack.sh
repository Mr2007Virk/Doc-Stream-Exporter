#!/usr/bin/env bash
# Rebuild the checked-in Chrome install folder from the authoritative source,
# then create the distributable ZIP from that exact folder.
set -euo pipefail
SOURCE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$SOURCE_DIR/.." && pwd)"
INSTALL_DIR="$REPO_ROOT/Doc-Stream-Exporter-v2.0.0-chrome-install"
DIST_DIR="$SOURCE_DIR/dist"

rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR"
cp "$SOURCE_DIR/manifest.json" "$SOURCE_DIR/shared.js" "$SOURCE_DIR/background.js" \
  "$SOURCE_DIR/options.html" "$SOURCE_DIR/options.js" "$SOURCE_DIR/README.md" "$INSTALL_DIR/"
cp -R "$SOURCE_DIR/content" "$INSTALL_DIR/content"

# On CI, rebuilding must not silently repair a stale committed package. The
# generated folder should already match source in a clean checkout.
if git -C "$REPO_ROOT" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if [ -n "$(git -C "$REPO_ROOT" status --porcelain -- "$(basename "$INSTALL_DIR")")" ]; then
    echo "ERROR: checked-in Chrome install folder differs from source. Run npm run pack, then commit the regenerated folder." >&2
    exit 1
  fi
fi

mkdir -p "$DIST_DIR"
rm -f "$DIST_DIR/doc-stream-exporter.zip"
(
  cd "$REPO_ROOT"
  zip -qr "$DIST_DIR/doc-stream-exporter.zip" "$(basename "$INSTALL_DIR")"
)
echo "Synced Chrome install folder: $INSTALL_DIR"
echo "Built distributable: $DIST_DIR/doc-stream-exporter.zip"
