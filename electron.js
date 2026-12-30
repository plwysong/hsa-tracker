// One-piece desktop app: runs the server inside this process and shows the
// dashboard in its own window. Closing the window quits everything.
import { app, BrowserWindow, nativeImage, screen, session, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const URL = `http://localhost:${process.env.PORT || 8321}`; // PORT is for test copies

// Clicking the icon while the app is already open focuses the existing window
// instead of starting a second copy.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// Chromium registers as a system media player by default (for keyboard
// play/pause keys), which makes macOS show an "access Apple Music" permission
// prompt. This app plays no media — turn it off so the prompt never appears.
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService');

// The window IS the lifecycle here — the browser-mode idle auto-exit would fight it.
process.env.HSA_NO_AUTOEXIT = '1';

// Packaged app: the .app bundle is read-only, so data lives in the standard
// per-user location (~/Library/Application Support/HSA Tracker/data). The path
// is spelled out explicitly — Electron's userData naming varies between the
// package name and product name depending on how the app is launched. Running
// from the project folder keeps using hsa-tracker/data as before.
if (app.isPackaged && !process.env.HSA_DATA_DIR) {
  process.env.HSA_DATA_DIR = path.join(app.getPath('appData'), 'HSA Tracker', 'data');
}

// From here on only this app's own window can approve, delete or change settings.
const { lockToApp, appKey, APP_HEADER } = await import('./src/lib/lock.js');
const { onApprovalsChange, declineAll } = await import('./src/lib/approvals.js');
const { enableUpdates, swapOnQuit } = await import('./src/lib/updater.js');
lockToApp();
await import('./server.js');

let mainWin = null, askWin = null;

/** The approval pop-up: floats over whatever the user is doing, without taking the keyboard. */
function showApprovals(count) {
  if (!count) { const w = askWin; askWin = null; w?.destroy(); return; }
  if (askWin) return; // it moves on to the next request by itself
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const win = askWin = new BrowserWindow({
    width: 396, height: 320, x: area.x + area.width - 396 - 20, y: area.y + 20, useContentSize: true,
    type: 'panel', frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, show: false, acceptFirstMouse: true, title: 'HSA Tracker approval', backgroundColor: '#fcfcfb',
    webPreferences: { contextIsolation: true, sandbox: true, enablePreferredSizeMode: true, backgroundThrottling: false },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('preferred-size-changed', (e, size) => {
    if (!win.isDestroyed()) win.setContentSize(396, Math.min(size.height, area.height - 40));
  });
  win.once('ready-to-show', () => { if (!win.isDestroyed()) win.showInactive(); });
  win.on('closed', () => { if (askWin === win) { askWin = null; declineAll(); } }); // closed by hand: a no
  win.loadURL(`${URL}/approve.html`);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 720,
    minHeight: 500,
    title: 'HSA Tracker',
    backgroundColor: '#f9f9f7',
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  mainWin = win;
  win.on('closed', () => { mainWin = null; });
  win.loadURL(URL);
  return win;
}

// Every window, receipts included, only ever shows this app. A receipt can hold links, and
// an outside page inside one of our windows could reach the approval pop-up.
const isOurs = url => url === URL || url.startsWith(`${URL}/`);
app.on('web-contents-created', (e, contents) => {
  // Receipt views open in their own window (Chromium's built-in PDF viewer);
  // anything external — download links, API-key signup pages — opens in the
  // user's real browser instead of a bare Electron window.
  contents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) return { action: 'allow' };
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const stay = ev => { if (!isOurs(ev.url) && !/^(about:|chrome-extension:)/.test(ev.url)) ev.preventDefault(); };
  contents.on('will-frame-navigate', stay);
  contents.on('will-redirect', stay);
});
/** Whether a request comes from one of our own pages, rather than from something shown inside one. */
function fromOurPage({ resourceType, frame }) {
  if (resourceType === 'mainFrame') return true; // the window itself is opening one of our pages
  return (resourceType === 'subFrame' ? frame?.parent : frame)?.origin === URL;
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
    if (!icon.isEmpty()) app.dock.setIcon(icon);
  }
  // Requests from this app's windows carry its key; the page itself never holds it.
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${URL}/*`] }, (details, done) => {
    done({ requestHeaders: fromOurPage(details) ? { ...details.requestHeaders, [APP_HEADER]: appKey } : details.requestHeaders });
  });
  createWindow();
  onApprovalsChange(showApprovals);
  app.on('activate', () => { if (!mainWin) createWindow(); });
});

app.on('second-instance', () => {
  if (!app.isReady()) return;
  const win = mainWin || createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

app.on('window-all-closed', () => app.quit());
if (app.isPackaged) enableUpdates(() => app.quit());
app.on('will-quit', swapOnQuit);
