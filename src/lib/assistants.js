// The AI assistants on this Mac: connecting and disconnecting them, and when each last
// reached the app. Kept in its own file, not the database: connections belong to this Mac,
// so they are never backed up or restored.
import { execFile } from 'node:child_process';
import { createWriteStream, existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import archiver from 'archiver';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, audit } from '../db.js';

const run = promisify(execFile);
const FILE = path.join(DATA_DIR, 'assistants.json');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONNECTOR = path.join(ROOT, 'connector', 'server.mjs');
const NAME = process.env.HSA_CONNECTOR_NAME || 'hsa-tracker'; // a test copy uses its own name
const TITLE = NAME === 'hsa-tracker' ? 'HSA Tracker' : 'HSA Tracker (test)';
const { version } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// ---------- Who's calling ----------
// Assistants introduce themselves by an internal name; the user knows them by another.
// Claude's app connects twice: as itself, and as "local-agent-mode-<our name>" for its agent chats.
// Before either, it makes a quick trial connection as "<our name>-era-probe".
const KNOWN = [[/claude|^local-agent-mode|-era-probe\b/i, 'Claude'], [/codex|chatgpt|openai/i, 'ChatGPT'], [/cursor|grok/i, 'Grok Build']];
export function nameOf(raw) {
  let s = String(raw || '');
  try { s = decodeURIComponent(s); } catch { /* not encoded */ }
  s = s.replace(/[^\w .-]/g, '').trim().slice(0, 40);
  return KNOWN.find(([re]) => re.test(s))?.[1] || s || 'An assistant';
}

const state = Object.create(null); // names come from outside: "constructor" is just a name here
try { Object.assign(state, JSON.parse(readFileSync(FILE, 'utf8'))); } catch { /* none yet */ }
// Drop an entry saved under an internal name we've since learned (v2.3.0 listed Claude's trial connection).
for (const n of Object.keys(state)) if (KNOWN.some(([re, known]) => re.test(n) && known !== n)) delete state[n];
function update(name, change) {
  state[name] = { ...state[name], ...change };
  writeFileSync(FILE + '.partial', JSON.stringify(state), { mode: 0o600 });
  renameSync(FILE + '.partial', FILE);
}

const MAX_NAMES = 20;
/** Notes that an assistant reached the app. False when the user has disconnected it. */
export function seen(raw) {
  let name = nameOf(raw);
  if (!state[name] && !Object.hasOwn(APPS, name) && Object.keys(state).length >= MAX_NAMES) name = 'An assistant';
  const s = state[name] || {};
  if (s.off) return false;
  // Once a minute is plenty, but the first contact after Connect shows at once.
  if (!s.lastUsed || Date.now() - s.lastUsed > 60_000 || s.lastUsed < (s.askedAt || 0)) update(name, { lastUsed: Date.now() });
  return true;
}

// ---------- The apps ----------
const appAt = (...names) => names.flatMap(n => [`/Applications/${n}.app`, path.join(os.homedir(), 'Applications', `${n}.app`)]).find(existsSync);
const codexIn = app => app && ['codex-cli/bin/codex', 'codex'].map(p => path.join(app, 'Contents', 'Resources', p)).find(p => existsSync(p) && statSync(p).isFile());
const grokConfig = () => path.join(os.homedir(), '.cursor', 'mcp.json');

/**
 * How an assistant starts the connector. The app's own program doubles as Node, so nothing else is needed.
 * The settings go in the command itself, through `env`: inside a chat, ChatGPT drops the separate ones, and
 * without ELECTRON_RUN_AS_NODE the whole app opens instead of the connector.
 */
export function launch() {
  const vars = [...(process.versions.electron ? ['ELECTRON_RUN_AS_NODE=1'] : []), `HSA_DATA_DIR=${DATA_DIR}`];
  return { command: '/usr/bin/env', args: [...vars, process.execPath, CONNECTOR] };
}

const APPS = {
  Claude: {
    app: () => appAt('Claude'),
    async connect(app) {
      // Claude installs a small package. It only points at the connector inside this app,
      // so updating HSA Tracker updates it too.
      const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'hsa-claude-')), `${TITLE}.mcpb`);
      const zip = archiver('zip'), out = createWriteStream(file);
      const written = new Promise((ok, no) => { out.on('close', ok); out.on('error', no); zip.on('error', no); });
      zip.pipe(out);
      const icon = path.join(ROOT, 'build', 'icon.png');
      if (existsSync(icon)) zip.file(icon, { name: 'icon.png' });
      zip.append(JSON.stringify({
        manifest_version: '0.3', name: NAME, display_name: TITLE, version, author: { name: 'HSA Tracker' },
        description: 'Add receipts, look things up and do your HSA paperwork from a chat. You approve anything that changes what counts.',
        ...(existsSync(icon) && { icon: 'icon.png' }),
        server: { type: 'node', entry_point: 'server/index.mjs', mcp_config: { command: 'node', args: ['${__dirname}/server/index.mjs'], env: { HSA_DATA_DIR: DATA_DIR } } },
        tools_generated: true, compatibility: { platforms: ['darwin'], runtimes: { node: '>=20' } },
      }, null, 2), { name: 'manifest.json' });
      zip.append(`import { pathToFileURL } from 'node:url';
await import(pathToFileURL(${JSON.stringify(CONNECTOR)}).href).catch(() => {
  console.error('HSA Tracker has moved or been removed. Open it, then choose Settings, AI assistants, Connect.');
  process.exit(1);
});
`, { name: 'server/index.mjs' });
      await zip.finalize();
      await written;
      await run('/usr/bin/open', ['-a', app, file]);
    },
  },
  ChatGPT: {
    app: () => { const a = appAt('ChatGPT'); return codexIn(a) ? a : undefined; },
    async connect(app) {
      const { command, args } = launch();
      await run(codexIn(app), ['mcp', 'add', NAME, '--', command, ...args], { timeout: 20_000 });
    },
    remove: app => run(codexIn(app), ['mcp', 'remove', NAME], { timeout: 20_000 }),
  },
  'Grok Build': {
    app: () => appAt('Grok Build', 'Cursor'),
    async connect(app) {
      await this.remove(); // its Install button does nothing, without a word, when our name is already there
      const config = Buffer.from(JSON.stringify(launch())).toString('base64');
      await run('/usr/bin/open', ['-a', app, `cursor://anysphere.cursor-deeplink/mcp/install?name=${NAME}&config=${encodeURIComponent(config)}`]);
    },
    async remove() {
      if (!existsSync(grokConfig())) return;
      const file = realpathSync(grokConfig()); // some people keep it elsewhere and link to it
      const all = JSON.parse(readFileSync(file, 'utf8'));
      if (!all.mcpServers?.[NAME]) return;
      delete all.mcpServers[NAME];
      writeFileSync(file + '.partial', JSON.stringify(all, null, 2) + '\n', { mode: statSync(file).mode });
      renameSync(file + '.partial', file);
    },
  },
};

/** For Settings: every known assistant, plus any other that has reached the app. */
export function listAssistants() {
  const row = (name, installed) => {
    const s = state[name] || {};
    const on = !s.off && s.lastUsed && s.lastUsed >= (s.askedAt || 0);
    return { name, installed, status: on ? 'on' : !s.off && s.askedAt ? 'waiting' : 'off', lastUsed: s.lastUsed || null };
  };
  return {
    assistants: [...Object.keys(APPS).map(n => row(n, !!APPS[n].app())), ...Object.keys(state).filter(n => !Object.hasOwn(APPS, n)).map(n => ({ ...row(n, true), other: true }))],
    setup: JSON.stringify({ [NAME]: launch() }, null, 2),
  };
}

const plain = msg => Object.assign(new Error(msg), { status: 400 });
export async function connect(name) {
  if (!Object.hasOwn(APPS, name)) {
    if (!state[name]) throw plain('HSA Tracker doesn’t know that assistant.');
    return update(name, { off: false, askedAt: Date.now() }); // it was set up by hand, so let it back in
  }
  if (!process.versions.electron) throw plain('Connecting an assistant works in the desktop app.');
  // An app opened straight from its installer or Downloads runs from a place that won't exist tomorrow.
  if (/^\/Volumes\/|\/AppTranslocation\//.test(process.execPath)) throw plain('Move HSA Tracker to your Applications folder first, open it from there, then connect.');
  const app = APPS[name].app();
  if (!app) throw plain(`${name} isn’t on this Mac.`);
  try { await APPS[name].connect(app); } catch (e) {
    console.error(e);
    throw plain(`${name} couldn’t be set up. Make sure it’s up to date, then try again.`);
  }
  update(name, { off: false, askedAt: Date.now() });
  audit('assistant_connect', { assistant: name });
}

/** Shuts an assistant out at once, then takes the connector out of its settings where that's possible. */
export async function disconnect(name) {
  const known = Object.hasOwn(APPS, name) ? APPS[name] : null;
  if (!known && !state[name]) throw plain('HSA Tracker doesn’t know that assistant.');
  update(name, { off: true, askedAt: null });
  audit('assistant_disconnect', { assistant: name });
  const app = known?.app();
  let removed = false;
  if (app && known.remove) removed = await known.remove(app).then(() => true, e => { console.error(e); return false; });
  return { removed };
}
