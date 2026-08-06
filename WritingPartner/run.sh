#!/bin/bash
# run.sh — launch the writing-partner native app with its backend.
#
# Starts the core/ server (if not already running), waits for it to be healthy,
# builds the app, packages it into a minimal .app bundle, and opens it with
# `open` (which activates it as a proper foreground app — a bare Swift binary
# otherwise hides its window behind everything).
#
# Usage: ./run.sh [--release]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CORE="$ROOT/core"
APP="$ROOT/WritingPartner"
BUNDLE="$APP/.build/WritingPartner.app"
PORT="${WRITING_PARTNER_PORT:-8787}"
CONFIG="debug"
if [ "${1:-}" = "--release" ]; then CONFIG="release"; fi

# ---- 1. start the backend if it isn't up ----
if ! curl -sf "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
  echo "▶ starting writing-partner server on :$PORT …"
  (cd "$CORE" && node src/server.mjs) &
  SERVER_PID=$!
  for i in {1..30}; do
    if curl -sf "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then break; fi
    sleep 0.5
  done
  if ! curl -sf "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then
    echo "✗ server didn't come up on :$PORT. Check $CORE/server.log"; exit 1
  fi
  echo "✓ server up (pid $SERVER_PID)"
else
  echo "✓ server already running on :$PORT"
fi

# ---- 2. build ----
BUILD_FLAG=""
if [ "$CONFIG" = "release" ]; then BUILD_FLAG="-c release"; fi
echo "▶ building ($CONFIG)…"
(cd "$APP" && swift build $BUILD_FLAG) || { echo "✗ build failed"; exit 1; }
BINPATH="$(cd "$APP" && swift build --show-bin-path $BUILD_FLAG)/WritingPartner"

# ---- 3. package into a minimal .app bundle ----
# `open` activates the app as a regular foreground app and brings its window to
# the front. Launching the bare binary directly leaves the window stranded in
# the background — that was the "where is the app?" bug.
echo "▶ packaging .app bundle…"
rm -rf "$BUNDLE"
mkdir -p "$BUNDLE/Contents/MacOS"
mkdir -p "$BUNDLE/Contents/Resources"
cp "$BINPATH" "$BUNDLE/Contents/MacOS/WritingPartner"
ASSET_ICON="$CORE/extension/icons/icon.svg"
[ -f "$ASSET_ICON" ] && cp "$ASSET_ICON" "$BUNDLE/Contents/Resources/icon.svg" 2>/dev/null || true

cat > "$BUNDLE/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Writing Partner</string>
  <key>CFBundleDisplayName</key><string>Writing Partner</string>
  <key>CFBundleIdentifier</key><string>com.faraz.writing-partner</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>WritingPartner</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><false/>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

# ---- 4. open ----
echo "▶ opening Writing Partner …"
open -a "$BUNDLE"
echo "✓ launched. If the window doesn't appear, check the Dock or ⌘Tab to it."