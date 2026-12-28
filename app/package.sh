#!/bin/bash
# Packs a built app into a disk image to hand out: the app, a shortcut to Applications and a short
# note on opening it. Build the app first with app/build.sh, using the same BUILD_DIR.
#   BUILD_DIR=/path   where app/build.sh put the app; default: build/
#   SIGN_ID="Developer ID Application: ..."   sign the disk image too (build the app with the same one)
#   NOTARY_PROFILE=name   notarize the app and the disk image with Apple and staple the tickets, so they
#                         open without warnings. Make the profile once with:
#                         xcrun notarytool store-credentials <name> --apple-id <id> --team-id <team>
# Writes <BUILD_DIR>/<name with dashes>-<version>.dmg (no spaces, so download links stay clean).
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
notarize() {
  echo "Notarizing $(basename "$1") (this takes a few minutes)…"
  xcrun notarytool submit "$1" --keychain-profile "$NOTARY_PROFILE" --wait
}
# The app gets its own ticket first, so it opens without a network check once copied out of the image.
if [ -n "${NOTARY_PROFILE:-}" ]; then
  case "$(codesign -dv "$APP" 2>&1)" in *Signature=adhoc*) echo "The app has an ad-hoc signature: build it with SIGN_ID and TEAM_ID to notarize." >&2; exit 1 ;; esac
  ditto -c -k --keepParent "$APP" "$STAGE/app.zip"
  notarize "$STAGE/app.zip"
  xcrun stapler staple "$APP"
  rm "$STAGE/app.zip"
fi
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

DMG="$OUT/${NAME// /-}-$VERSION.dmg"
rm -f "$DMG"
hdiutil create -quiet -volname "$NAME" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov "$DMG"
if [ -n "${SIGN_ID:-}" ]; then codesign --force --timestamp -s "$SIGN_ID" "$DMG"; fi
if [ -n "${NOTARY_PROFILE:-}" ]; then
  notarize "$DMG"
  xcrun stapler staple "$DMG"
  spctl -a -t open --context context:primary-signature -v "$DMG"
fi
echo "Packed $DMG$([ "$SIGNED" = 0 ] && echo " (unsigned: see Read Me First.txt inside)")"
