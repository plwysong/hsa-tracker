// Signs the packaged app, innermost files first, with Apple's hardened runtime
// (required for notarization). Usage: node scripts/sign-app.mjs <app> <identity hash>
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { signAsync } = createRequire(import.meta.url)('@electron/osx-sign');
const [app, identity] = process.argv.slice(2);
if (!app || !identity) {
  console.error('Usage: node scripts/sign-app.mjs <path to .app> <identity hash>');
  process.exit(1);
}

// The library would sign every binary-looking file, including hundreds of PDF font
// tables. Each signature asks Apple for a timestamp, which then starts refusing.
// Only bundles and real executables (Mach-O, recognized by their first bytes) count.
const MACH_O = new Set(['cffaedfe', 'cefaedfe', 'cafebabe', 'cafebabf']);
function isDataFile(file) {
  if (!fs.statSync(file).isFile()) return false;
  const head = Buffer.alloc(4);
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, head, 0, 4, 0); } finally { fs.closeSync(fd); }
  return !MACH_O.has(head.toString('hex'));
}

await signAsync({
  app,
  identity,
  platform: 'darwin',
  preAutoEntitlements: false,
  preEmbedProvisioningProfile: false,
  ignore: isDataFile,
  // JIT is the only exception Electron needs. Everything else stays locked down
  // (the library's defaults would also ask for camera, microphone and location).
  optionsForFile: () => ({
    hardenedRuntime: true,
    entitlements: ['com.apple.security.cs.allow-jit'],
  }),
});
