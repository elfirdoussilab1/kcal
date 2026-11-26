#!/bin/bash
# Builds kcal.app, a native macOS window around the journal, and installs it in
# /Applications (or ~/Applications if /Applications isn't writable).
#
#   ./tools/build-mac-app.sh              build + install
#   ./tools/build-mac-app.sh --no-install build only (./kcal.app)
#
# Re-run it if you move the project folder: the app remembers where the project lives.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP="$PROJECT_DIR/kcal.app"
ICON_PNG="$PROJECT_DIR/assets/icon.png"

[[ -f "$ICON_PNG" ]] || { echo "missing $ICON_PNG"; exit 1; }
BUILD_PY="$(command -v python3 || true)"

echo "→ building $APP"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

# ── icon ──────────────────────────────────────────────────────────
ICONSET="$(mktemp -d)/AppIcon.iconset"
mkdir -p "$ICONSET"
for size in 16 32 128 256 512; do
  sips -z $size $size "$ICON_PNG" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) "$ICON_PNG" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
rm -rf "$(dirname "$ICONSET")"

# ── native app ────────────────────────────────────────────────────
command -v swiftc >/dev/null || {
  echo "swiftc not found. Install Apple's command line tools with: xcode-select --install"; exit 1; }
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos11.0" \
  "$PROJECT_DIR/tools/mac/kcal.swift" -o "$APP/Contents/MacOS/kcal"

# ── Info.plist ────────────────────────────────────────────────────
PLIST="$APP/Contents/Info.plist"
cat > "$PLIST" <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>kcal</string>
  <key>CFBundleDisplayName</key><string>kcal</string>
  <key>CFBundleIdentifier</key><string>local.kcal.journal</string>
  <key>CFBundleExecutable</key><string>kcal</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>2.0</string>
  <key>CFBundleVersion</key><string>2</string>
  <key>NSHumanReadableCopyright</key><string>Your personal calorie journal.</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.healthcare-fitness</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSSupportsAutomaticGraphicsSwitching</key><true/>
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict>
</plist>
XML
# Where the project (server.py, static/, data/) lives, and which python3 to use.
plutil -replace KcalProjectDir -string "$PROJECT_DIR" "$PLIST"
plutil -replace KcalPython -string "$BUILD_PY" "$PLIST"

# Ad-hoc signature keeps macOS happy about the bundle; harmless if it fails.
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true

# ── install ───────────────────────────────────────────────────────
if [[ "${1:-}" != "--no-install" ]]; then
  DEST="/Applications"
  [[ -w "$DEST" ]] || { DEST="$HOME/Applications"; mkdir -p "$DEST"; }
  rm -rf "$DEST/kcal.app"
  cp -R "$APP" "$DEST/"
  touch "$DEST/kcal.app"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST/kcal.app" >/dev/null 2>&1 || true
  echo "✓ installed $DEST/kcal.app"
else
  echo "✓ built $APP"
fi
