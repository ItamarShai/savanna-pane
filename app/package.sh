#!/bin/bash
# Packs a built app into a disk image to hand out: the app, a shortcut to Applications and a short
# note on opening it. Build the app first with app/build.sh, using the same BUILD_DIR.
#   BUILD_DIR=/path   where app/build.sh put the app; default: build/
# Writes <BUILD_DIR>/<name>-<version>.dmg.
set -euo pipefail
cd "$(dirname "$0")/.."
NODE="${NODE_BINARY:-$(command -v node)}"
NAME="$("$NODE" scripts/brand.js --get name)"
VERSION="$("$NODE" -p "require('./package.json').version")"
OUT="${BUILD_DIR:-build}"
APP="$OUT/$NAME.app"
[ -d "$APP" ] || { echo "No app at $APP. Run app/build.sh first (with the same BUILD_DIR)." >&2; exit 1; }

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/$NAME.app"
ln -s /Applications "$STAGE/Applications"
SIGNED=1
case "$(codesign -dv "$APP" 2>&1)" in *Signature=adhoc*) SIGNED=0 ;; esac
if [ "$SIGNED" = 0 ]; then
  cat > "$STAGE/Read Me First.txt" <<EOF
$NAME $VERSION

1. Drag $NAME to Applications.
2. Open it. This build isn't signed by Apple yet, so macOS stops it the first time:
   open System Settings > Privacy & Security, scroll down and click "Open Anyway" next to $NAME.
3. Safari opens a setup page that walks you through the rest and ends with Claude in the side panel.

$NAME lives in the menu bar. Choose Setup Guide there to see the setup page again.
EOF
fi

DMG="$OUT/$NAME-$VERSION.dmg"
rm -f "$DMG"
hdiutil create -quiet -volname "$NAME" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov "$DMG"
echo "Packed $DMG$([ "$SIGNED" = 0 ] && echo " (unsigned: see Read Me First.txt inside)")"
