// Updates the installed app in place: downloads the new version, checks it's really ours,
// and swaps it in as the app quits, so nobody has to drag anything into Applications.
// If any of that isn't possible (no permission, not installed yet), the update notice
// falls back to the download link. Records live elsewhere and are never touched.
import { execFile, spawn } from 'node:child_process';
import { accessSync, constants, createWriteStream, existsSync, renameSync, rmSync } from 'node:fs';
import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
let quit = null; // set by the desktop app; browser mode can't update itself
let state = { phase: 'idle' }; // idle | downloading {percent} | checking | ready {version} | error {message}
let reopen = false;

/** …/HSA Tracker.app, when running as an installed app. */
const bundle = () => process.execPath.match(/^(.+\.app)\/Contents\/MacOS\/[^/]+$/)?.[1] || null;
const beside = suffix => path.join(path.dirname(bundle()), `.${path.basename(bundle(), '.app')} ${suffix}.app`);

/** The desktop app calls this once at start with how to quit. Clears anything a cut-short update left. */
export function enableUpdates(quitApp) {
  quit = quitApp;
  if (canUpdate()) for (const s of ['update', 'previous']) rm(beside(s), { recursive: true, force: true }).catch(() => {});
}

export function canUpdate() {
  const app = bundle();
  // Opened straight from the installer window or Downloads, macOS runs a read-only copy.
  if (!quit || !app || /^\/Volumes\/|\/AppTranslocation\//.test(app)) return false;
  try { accessSync(path.dirname(app), constants.W_OK); accessSync(app, constants.W_OK); return true; } catch { return false; }
}

export const updateState = () => ({ ...state, canUpdate: canUpdate() });

const notarized = app => run('/usr/sbin/spctl', ['--assess', '--type', 'execute', app]).then(() => true, () => false);

/** Throws unless `app` is the expected version, signed by the same developer as the running app. */
export async function verify(app, current, version) {
  const { stdout } = await run('/usr/bin/codesign', ['-d', '-r-', current]);
  const requirement = stdout.match(/designated => (.+)/)?.[1];
  // An unsigned or locally signed app has no developer to compare with: "cdhash" would only match itself.
  if (!requirement || !requirement.includes('anchor apple')) throw new Error('This copy of the app is not signed.');
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', `-R=${requirement}`, app]);
  if (await notarized(current) && !(await notarized(app))) throw new Error('The new version is not approved by Apple.');
  const { stdout: found } = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', path.join(app, 'Contents', 'Info.plist')]);
  if (found.trim() !== version) throw new Error(`Expected version ${version}, found ${found.trim()}.`);
}

/** Downloads and checks the new version. Progress is in updateState(); it never rejects. */
export async function prepareUpdate({ url, version }) {
  if (['downloading', 'checking', 'ready'].includes(state.phase)) return;
  state = { phase: 'downloading', percent: 0 };
  let work, mount;
  const staged = beside('update');
  try {
    work = await mkdtemp(path.join(tmpdir(), 'hsa-update-'));
    const dmg = path.join(work, 'update.dmg');
    const res = await fetch(url, { headers: { 'user-agent': 'hsa-tracker' } });
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const total = Number(res.headers.get('content-length')) || 0;
    let got = 0;
    await pipeline(Readable.fromWeb(res.body), async function* (chunks) {
      for await (const c of chunks) {
        got += c.length;
        if (total) state = { phase: 'downloading', percent: Math.floor(got / total * 100) };
        yield c;
      }
    }, createWriteStream(dmg));
    if (total && got !== total) throw new Error('The download was cut short.');

    state = { phase: 'checking' };
    mount = path.join(work, 'disk');
    await mkdir(mount);
    await run('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mount, dmg]);
    const name = (await readdir(mount)).find(n => n.endsWith('.app'));
    if (!name) throw new Error('The download has no app in it.');
    await rm(staged, { recursive: true, force: true });
    await run('/usr/bin/ditto', [path.join(mount, name), staged]);
    await verify(staged, bundle(), version); // the copy that will actually run
    state = { phase: 'ready', version };
  } catch (err) {
    console.error('Update:', err.message);
    state = { phase: 'error', message: err.message };
    await rm(staged, { recursive: true, force: true }).catch(() => {});
  } finally {
    if (mount) await run('/usr/bin/hdiutil', ['detach', '-force', mount]).catch(() => {});
    if (work) await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

/** Quits, which swaps the new version in, then opens it. */
export function restartToUpdate() {
  if (state.phase !== 'ready') return false;
  reopen = true;
  setTimeout(() => quit(), 300); // let the page hear back first
  return true;
}

/**
 * Called as the app quits. A downloaded update goes in now even if the user never pressed
 * Restart. Moving a running app aside is safe; if the new one can't take its place, the
 * old one goes straight back.
 */
export function swapOnQuit() {
  if (state.phase !== 'ready') return;
  state = { phase: 'idle' };
  const app = bundle(), staged = beside('update'), old = beside('previous');
  try {
    if (!existsSync(staged)) throw new Error('the downloaded copy is gone');
    rmSync(old, { recursive: true, force: true });
    renameSync(app, old);
    try { renameSync(staged, app); } catch (err) { renameSync(old, app); throw err; }
  } catch (err) {
    console.error('Update:', err.message);
  }
  // Outlives this app: waits for it to finish, tidies up (only once an app is in place), then opens it.
  spawn('/bin/sh', ['-c', 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; [ -e "$3" ] && rm -rf "$2"; [ -z "$4" ] || open "$3"', 'sh', String(process.pid), old, app, reopen ? '1' : ''],
    { detached: true, stdio: 'ignore' }).unref();
}
