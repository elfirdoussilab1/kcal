#!/bin/bash
# Builds the Windows version of kcal from macOS or Linux:
#   dist/kcal.exe        the app (one file, the page is embedded)
#   dist/kcal-setup.exe  the installer to share
#
#   ./windows/build.sh [version]     e.g. ./windows/build.sh 1.0.0
#
# Needs Go (brew install go) and NSIS (brew install makensis / apt install nsis).
set -euo pipefail

cd "$(dirname "$0")"
VERSION="${1:-$(cat VERSION 2>/dev/null || echo 1.0.0)}"
VERSION="${VERSION#v}"

command -v go >/dev/null || { echo "Go is required: brew install go"; exit 1; }
command -v makensis >/dev/null || { echo "NSIS is required: brew install makensis"; exit 1; }

echo "→ kcal for Windows ${VERSION}"
rm -rf static dist build
mkdir -p dist build
cp -R ../static static                       # embedded into the exe

go run ./tools/genres -icon ../assets/icon.png -version "$VERSION" \
  -syso rsrc_windows_amd64.syso -ico build/kcal.ico

GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath \
  -ldflags "-H windowsgui -s -w -X main.version=${VERSION}" -o dist/kcal.exe .

makensis -V2 -DVERSION="$VERSION" installer.nsi

rm -rf static
echo "✓ $(pwd)/dist/kcal-setup.exe ($(du -h dist/kcal-setup.exe | cut -f1))"
