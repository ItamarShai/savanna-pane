#!/bin/bash
# Builds <BUILD_DIR>/<name>.app from the engine in this repository. The name and identifiers come from brand.json.
#   NODE_BINARY=/path/to/node   an official Node build (18 or newer) to put inside the app; default: the node on PATH
#   SIGN_ID="Developer ID Application: ..."   sign for distribution; default: ad-hoc signature for local use
#   BUILD_DIR=/path   where to build; default: build/. Use a folder outside iCloud-synced Desktop or Documents,
#                     which keep tagging the app and make codesign refuse it.
#   TEAM_ID=XXXXXXXXXX   your Apple team ID, for a signed build's app group; default: a local-only group
set -euo pipefail
cd "$(dirname "$0")/.."
NODE="${NODE_BINARY:-$(command -v node)}"
brand() { "$NODE" scripts/brand.js --get "$1"; }
fill() { "$NODE" scripts/brand.js --fill "$@"; }
NAME="$(brand name)"
BUNDLE_ID="$(brand bundleId)"
OUT="${BUILD_DIR:-build}"
mkdir -p "$OUT"
APP="$OUT/$NAME.app"
ARCH="$(lipo -archs "$NODE")"
VERSION="$("$NODE" -p "require('./package.json').version")"
SIGN="${SIGN_ID:--}"
# The app and its Safari extension share a folder through this app group. It must start with the team ID.
if [ -n "${TEAM_ID:-}" ]; then APPGROUP="$TEAM_ID.$BUNDLE_ID"; else APPGROUP="group.$BUNDLE_ID"; fi

rm -rf "$APP" "$OUT/icon.iconset"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Helpers" "$APP/Contents/Resources/engine"

# The app can only run on the architectures its Node has.
TARGETS=()
for a in $ARCH; do
  swiftc -O -target "$a-apple-macos13" -o "$OUT/$NAME-$a" app/main.swift
  TARGETS+=("$OUT/$NAME-$a")
done
lipo -create "${TARGETS[@]}" -output "$APP/Contents/MacOS/$NAME"
rm -f "${TARGETS[@]}"

# The Safari extension: a toolbar button that opens this app. It must be sandboxed.
EXT="$APP/Contents/PlugIns/SafariAppExtension.appex"
mkdir -p "$EXT/Contents/MacOS" "$EXT/Contents/Resources"
TARGETS=()
for a in $ARCH; do
  swiftc -O -target "$a-apple-macos13" -parse-as-library -application-extension -module-name SafariAppExtension \
    -Xlinker -e -Xlinker _NSExtensionMain -o "$OUT/ext-$a" app/extension/Handler.swift
  TARGETS+=("$OUT/ext-$a")
done
lipo -create "${TARGETS[@]}" -output "$EXT/Contents/MacOS/SafariAppExtension"
rm -f "${TARGETS[@]}"
sed -e "s/__VERSION__/$VERSION/g" -e "s/__APPGROUP__/$APPGROUP/g" app/extension/Info.plist > "$EXT/Contents/Info.plist"
fill "$EXT/Contents/Info.plist"
cp -R app/extension/web/ "$EXT/Contents/Resources/"
# The panel is the chat page, with a transport that goes through the extension.
sed 's#<script src="ui.js"></script>#<script src="transport.js"></script>\
<script src="ui.js"></script>#' src/chat.html > "$EXT/Contents/Resources/sidebar.html"
cp src/chat-ui.js "$EXT/Contents/Resources/ui.js"
cp src/page-hooks.js "$EXT/Contents/Resources/hooks.js"
sed -i '' "s/__VERSION__/$VERSION/g" "$EXT/Contents/Resources/manifest.json"
# Put the name from brand.json into the extension's pages and scripts.
for f in "$EXT"/Contents/Resources/*.js "$EXT"/Contents/Resources/*.json "$EXT"/Contents/Resources/*.html; do fill "$f"; done

cp "$NODE" "$APP/Contents/Helpers/node"
# Node's licence must travel with it. Official builds keep it next to bin/.
NODE_LICENSE="$(dirname "$(dirname "$NODE")")/LICENSE"
[ -f "$NODE_LICENSE" ] || { echo "Node's LICENSE was not found next to $NODE. Use an official Node build." >&2; exit 1; }
cp "$NODE_LICENSE" "$APP/Contents/Resources/node-LICENSE"
chmod 755 "$APP/Contents/Helpers/node"
cp -R bin src scripts package.json brand.json LICENSE THIRD_PARTY_NOTICES.md "$APP/Contents/Resources/engine/"
sed -e "s/__VERSION__/$VERSION/g" -e "s/__APPGROUP__/$APPGROUP/g" app/Info.plist > "$APP/Contents/Info.plist"
fill "$APP/Contents/Info.plist"
sed "s/__APPGROUP__/$APPGROUP/g" app/app.entitlements > "$OUT/app.entitlements"
sed "s/__APPGROUP__/$APPGROUP/g" app/extension/extension.entitlements > "$OUT/extension.entitlements"

swift app/icon.swift "$OUT/icon-1024.png"
mkdir "$OUT/icon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$OUT/icon-1024.png" --out "$OUT/icon.iconset/icon_${s}x${s}.png" > /dev/null
  d=$((s * 2))
  sips -z $d $d "$OUT/icon-1024.png" --out "$OUT/icon.iconset/icon_${s}x${s}@2x.png" > /dev/null
done
iconutil -c icns "$OUT/icon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"
mkdir -p "$EXT/Contents/Resources/icons"
for s in 48 96 128 256 512; do sips -z $s $s "$OUT/icon-1024.png" --out "$EXT/Contents/Resources/icons/icon-$s.png" > /dev/null; done
swift app/icon.swift "$OUT/toolbar-1024.png" toolbar
for s in 16 19 32 38; do sips -z $s $s "$OUT/toolbar-1024.png" --out "$EXT/Contents/Resources/icons/toolbar-$s.png" > /dev/null; done
rm -rf "$OUT/icon.iconset" "$OUT/icon-1024.png" "$OUT/toolbar-1024.png"

# The helper that sends real key presses (app/keys/main.swift). macOS ties its Accessibility
# permission to the helper's exact code, so it is rebuilt and signed only when its source, the name
# or the signing identity change: other rebuilds reuse the same signed copy, and the permission stays.
KEYS="$NAME Keys.app"
KEYS_HASH="$(cat app/keys/main.swift app/keys/Info.plist brand.json | shasum | cut -c1-12)-$(echo "$SIGN $ARCH" | shasum | cut -c1-8)"
KEYS_CACHE="$OUT/keys-cache/$KEYS_HASH"
if [ ! -d "$KEYS_CACHE/$KEYS" ]; then
  rm -rf "$OUT/keys-cache"
  mkdir -p "$KEYS_CACHE/$KEYS/Contents/MacOS"
  TARGETS=()
  for a in $ARCH; do
    swiftc -O -target "$a-apple-macos13" -o "$OUT/keys-$a" app/keys/main.swift
    TARGETS+=("$OUT/keys-$a")
  done
  lipo -create "${TARGETS[@]}" -output "$KEYS_CACHE/$KEYS/Contents/MacOS/keys"
  rm -f "${TARGETS[@]}"
  fill app/keys/Info.plist "$KEYS_CACHE/$KEYS/Contents/Info.plist"
  xattr -cr "$KEYS_CACHE/$KEYS"
  KOPTS=(--force --options runtime)
  [ "$SIGN" != "-" ] && KOPTS+=(--timestamp)
  codesign "${KOPTS[@]}" -s "$SIGN" "$KEYS_CACHE/$KEYS"
fi
ditto "$KEYS_CACHE/$KEYS" "$APP/Contents/Helpers/$KEYS"

# Copies from synced folders (Desktop, Documents) carry extended attributes that codesign refuses.
xattr -cr "$APP"
OPTS=(--force --options runtime)
[ "$SIGN" != "-" ] && OPTS+=(--timestamp)
codesign "${OPTS[@]}" --entitlements "$OUT/extension.entitlements" -s "$SIGN" "$EXT"
codesign "${OPTS[@]}" --entitlements app/node.entitlements -s "$SIGN" "$APP/Contents/Helpers/node"
codesign "${OPTS[@]}" --entitlements "$OUT/app.entitlements" -s "$SIGN" "$APP"
codesign --verify --deep --strict "$APP"
# Safari uses whichever copy of the extension macOS registered last. Keep it on the installed app,
# so a local build (often unsigned) never replaces the working toolbar button.
INSTALLED="/Applications/$NAME.app"
if [ -d "$INSTALLED" ]; then
  LSR=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
  pluginkit -r "$EXT" 2>/dev/null || true
  "$LSR" -u "$APP" 2>/dev/null || true
  pluginkit -a "$INSTALLED/Contents/PlugIns/SafariAppExtension.appex" 2>/dev/null || true
else
  # No installed copy: register this build, or Safari drops the extension from its list until the
  # rebuilt app is next opened.
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" 2>/dev/null || true
  pluginkit -a "$APP/Contents/PlugIns/SafariAppExtension.appex" 2>/dev/null || true
fi
echo "Built $APP ($VERSION, $ARCH)"
