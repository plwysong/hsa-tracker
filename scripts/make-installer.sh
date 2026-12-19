#!/bin/bash
# Builds the shareable installer: packages the app, signs it with the Developer ID
# certificate, has Apple notarize it, and wraps it in a drag-to-Applications DMG.
# Output: dist/HSA Tracker Installer.dmg
#
# Needs, once per Mac: a "Developer ID Application" certificate in the keychain, and
#   xcrun notarytool store-credentials "hsa-tracker"
#
# HSA_TRIAL_DIR=<dir outside the project> makes a trial build there instead: signed
# with whatever Apple certificate is available, NOT notarized, never for sharing.
set -euo pipefail
cd "$(dirname "$0")/.."

PROFILE="hsa-tracker"
TRIAL="${HSA_TRIAL_DIR:-}"
OUT="${TRIAL:-dist}"
APP="$OUT/mac-arm64/HSA Tracker.app"
DMG="$OUT/HSA Tracker Installer.dmg"
[ -z "$TRIAL" ] || DMG="$OUT/HSA Tracker TRIAL - do not share.dmg"

# Check the prerequisites first, so a missing one fails in seconds.
find_identity() {
  security find-identity -v -p codesigning | awk -v want="\"$1" 'index($0, want) { print $2; exit }'
}
IDENTITY=$(find_identity "Developer ID Application:")
if [ -z "$IDENTITY" ] && [ -n "$TRIAL" ]; then
  IDENTITY=$(find_identity "Apple Development:")
fi
if [ -z "$IDENTITY" ]; then
  echo "✗ No \"Developer ID Application\" certificate in the keychain." >&2
  exit 1
fi
if [ -z "$TRIAL" ] && ! xcrun notarytool history --keychain-profile "$PROFILE" >/dev/null; then
  echo "✗ Can't sign in to Apple's notary service. Run: xcrun notarytool store-credentials \"$PROFILE\"" >&2
  exit 1
fi

# A build that fails partway must not leave an older installer looking like the new one.
rm -f "$DMG"

echo "→ Packaging app…"
npx electron-builder --mac dir -c.directories.output="$OUT"

# Privacy guard: the installer is shared, so nothing private or dev-only may ride
# along. (CLAUDE.local.md once did — see the build "files" exclusions in package.json.)
APP_DIR="$APP/Contents/Resources/app"
LEAKS=$(find "$APP_DIR" -maxdepth 2 \( -name 'CLAUDE*.md' -o -name 'ROADMAP.md' -o -name '.claude' \
  -o -name 'data' -o -name 'test' -o -name '*.db' -o -name '*.db-wal' -o -name 'seed-data.json' \) -not -path '*/node_modules/*')
if [ -n "$LEAKS" ]; then
  echo "✗ Refusing to build: private or dev-only files are inside the app:" >&2
  echo "$LEAKS" >&2
  exit 1
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# Sends a file to Apple and waits. notarytool can exit 0 on a rejected file, so
# the status itself is checked, and Apple's reasons are printed on failure.
notarize() {
  local result="$WORK/result.plist" status id
  xcrun notarytool submit "$1" --keychain-profile "$PROFILE" --wait --output-format plist > "$result" || true
  status=$(plutil -extract status raw -o - "$result" 2>/dev/null || true)
  if [ "$status" != "Accepted" ]; then
    echo "✗ Apple did not accept $(basename "$1") (status: ${status:-unknown})" >&2
    cat "$result" >&2
    id=$(plutil -extract id raw -o - "$result" 2>/dev/null || true)
    [ -z "$id" ] || xcrun notarytool log "$id" --keychain-profile "$PROFILE" >&2 || true
    exit 1
  fi
}

echo "→ Signing…"
node scripts/sign-app.mjs "$APP" "$IDENTITY"
codesign --verify --deep --strict "$APP"

if [ -z "$TRIAL" ]; then
  # The app gets its own ticket, so it opens cleanly even offline once it has
  # been dragged out of the DMG.
  echo "→ Notarizing the app (usually a few minutes)…"
  ditto -c -k --keepParent "$APP" "$WORK/app.zip"
  notarize "$WORK/app.zip"
  xcrun stapler staple "$APP"
fi

echo "→ Building DMG…"
STAGE="$WORK/dmg-stage"
mkdir -p "$STAGE"
ditto "$APP" "$STAGE/HSA Tracker.app"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "HSA Tracker" -srcfolder "$STAGE" -ov -format UDZO -quiet "$WORK/installer.dmg"
codesign --sign "$IDENTITY" --timestamp "$WORK/installer.dmg"

if [ -z "$TRIAL" ]; then
  echo "→ Notarizing the installer…"
  notarize "$WORK/installer.dmg"
  xcrun stapler staple "$WORK/installer.dmg"

  echo "→ Checking that macOS will open both without a block…"
  spctl --assess --type execute --verbose "$APP"
  spctl --assess --type open --context context:primary-signature --verbose "$WORK/installer.dmg"
fi

# Only a build that passed everything gets the real name.
mv "$WORK/installer.dmg" "$DMG"
echo "✓ Done: $DMG"
