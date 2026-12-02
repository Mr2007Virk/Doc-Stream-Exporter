#!/usr/bin/env bash
# Builds dist/doc-stream-exporter.zip containing only the files Chrome needs.
set -e
cd "$(dirname "$0")/.."
mkdir -p dist
rm -f dist/doc-stream-exporter.zip
zip -r dist/doc-stream-exporter.zip manifest.json shared.js background.js options.html options.js content README.md
echo "Built dist/doc-stream-exporter.zip"
