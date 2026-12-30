#!/bin/bash
# Builds "HSA Tracker Test": the app as it is now, but with its own name, address and
# made-up data, so it can be tried beside the installed app without touching real records.
# Everything goes in dist/Test version (gitignored). Running it again keeps the test data.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$PWD/dist/Test version"
APP="$OUT/mac-arm64/HSA Tracker Test.app"
# Until it has been pointed at its own data, a build would open the real records: never leave one behind.
DONE=
trap '[ -n "$DONE" ] || { rm -rf "$APP"; echo "✗ The test copy was not built." >&2; }' EXIT
mkdir -p "$OUT/iCloud stand-in" "$OUT/Print stand-in"

npx electron-builder --mac dir -c.directories.output="$OUT" -c.productName="HSA Tracker Test" -c.appId=local.hsa-tracker.test \
  -c.extraMetadata.name=hsa-tracker-test # its own "already open" check, apart from the installed app's

OUT="$OUT" node - "$APP/Contents/Resources/app" <<'JS'
const fs = require('node:fs'), path = require('node:path');
const app = process.argv[2], out = process.env.OUT;
const edit = (file, from, to) => {
  const p = path.join(app, file), s = fs.readFileSync(p, 'utf8');
  if (!s.includes(from)) throw new Error(`${file} changed: update make-test-copy.sh`);
  fs.writeFileSync(p, s.replace(from, () => to));
};
const env = { PORT: '8399', HSA_CONNECTOR_NAME: 'hsa-tracker-test', HSA_DATA_DIR: path.join(out, 'data'), HSA_ICLOUD_DIR: path.join(out, 'iCloud stand-in'), HSA_PDF_SERVICES_DIR: path.join(out, 'Print stand-in') };
edit('electron.js', 'const __dirname =', `Object.assign(process.env, ${JSON.stringify(env)}); // test copy\nconst __dirname =`);
edit('connector/server.mjs', 'const DATA_DIR = ', `process.env.HSA_DATA_DIR = ${JSON.stringify(env.HSA_DATA_DIR)}; // test copy\nconst DATA_DIR = `);
edit('public/index.html', '<title>HSA Tracker</title>', '<title>HSA Tracker Test (made-up data)</title>');
edit('public/index.html', 'tax-free, documented', 'TEST COPY · made-up data');
edit('public/approve.js', '</span>HSA Tracker<span', '</span>HSA Tracker Test<span');
JS

# Never send made-up receipts to anyone's AI key.
HSA_DATA_DIR="$OUT/data" node --no-warnings -e "import('./src/db.js').then(d => d.setSetting('ai_provider', 'keywords'))"

IDENTITY=$(security find-identity -v -p codesigning | awk '/"Developer ID Application:|"Apple Development:/ { print $2; exit }')
[ -n "$IDENTITY" ] || { echo "✗ No signing certificate in the keychain." >&2; exit 1; }
node scripts/sign-app.mjs "$APP" "$IDENTITY"
codesign --verify --deep --strict "$APP"
DONE=1
echo "✓ Done: $APP"
