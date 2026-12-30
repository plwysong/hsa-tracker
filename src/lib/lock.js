// Who may use the local API. The desktop app's own window holds a key that is made fresh
// at each launch and never leaves this process except on its own requests (electron.js adds
// it below the page, so not even the page sees it). Without it, a request can only reach the
// short list an AI assistant is allowed, and only with the assistant key that HSA Tracker
// writes into its data folder, readable by this Mac user alone.
// Browser mode (npm start) has no window of its own to tell apart, so it isn't locked.
import { chmodSync, writeFileSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { DATA_DIR } from '../db.js';
import { seen } from './assistants.js';

export const APP_HEADER = 'x-hsa-app', ASSISTANT_HEADER = 'x-hsa-assistant', NAME_HEADER = 'x-hsa-assistant-name';
export const appKey = randomBytes(32).toString('hex');
export const assistantKey = randomBytes(32).toString('hex');
let locked = false;
export const lockToApp = () => { locked = true; };

const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Everything else, now or added later, is refused: this is a list of what's allowed.
const ASSISTANT_MAY = [
  ['GET', /^\/(stats|expenses|receipts|jobs|discarded)$/], ['GET', /^\/expenses\/\d+$/], ['GET', /^\/receipts\/\d+\/text$/],
  ['GET', /^\/export\/(csv|pdf|receipts|zip)$/], ['GET', /^\/assistant\/(hello|about)$/],
  ['POST', /^\/upload$/], ['GET', /^\/assistant\/request\/[\w-]+$/], ['POST', /^\/assistant\/do$/],
];

/** Express middleware, mounted at /api. */
export function guard(req, res, next) {
  if (!locked || same(req.headers[APP_HEADER], appKey)) return next();
  if (!same(req.headers[ASSISTANT_HEADER], assistantKey)) return res.status(403).json({ error: 'Only HSA Tracker itself can do this.' });
  if (!seen(req.headers[NAME_HEADER])) return res.status(403).json({ error: 'The user disconnected this assistant in HSA Tracker. They can connect it again in Settings, under AI assistants.' });
  if (ASSISTANT_MAY.some(([m, re]) => m === req.method && re.test(req.path))) return next();
  res.status(403).json({ error: 'Assistants can’t do this. The user can do it in HSA Tracker.' });
}

/** Tells the connector where the app is and how to get in. Written once the server is listening. */
export function writeAssistantFile(port) {
  const file = path.join(DATA_DIR, 'assistant.json');
  writeFileSync(file, JSON.stringify({ port, key: assistantKey }), { mode: 0o600 });
  chmodSync(file, 0o600); // the mode above only applies to a new file
}
