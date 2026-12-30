// Requests from an AI assistant that wait for the user's OK in the approval pop-up.
// They live in memory only: quitting the app drops them, and nothing happens.
import { randomUUID } from 'node:crypto';
import { audit } from '../db.js';

const EXPIRE_MS = Number(process.env.HSA_APPROVAL_MS) || 10 * 60 * 1000;
const MAX_WAITING = 5;
const requests = new Map();
let showPopup = null; // set by electron.js; without it there is nowhere to ask

export const onApprovalsChange = fn => { showPopup = fn; };
const changed = () => showPopup?.(waiting().length);

// Checking a record and then changing it are two steps. Taking turns keeps an assistant's
// change from landing between them.
let turn = Promise.resolve();
export function inTurn(fn) {
  const mine = turn.then(fn);
  turn = mine.catch(() => { });
  return mine;
}

const expire = r => { if (r.status === 'waiting' && Date.now() - r.at > EXPIRE_MS) finish(r, 'expired'); };
export function waiting() {
  for (const r of requests.values()) expire(r);
  return [...requests.values()].filter(r => r.status === 'waiting' || r.status === 'working');
}

function finish(r, status, result) {
  Object.assign(r, { status, result, doneAt: Date.now() });
  r.waiters.splice(0).forEach(f => f());
  audit('assistant_request', { assistant: r.assistant, action: r.action, ids: r.ids, outcome: status, ...(status === 'failed' && { error: result }) });
}

/**
 * Queue a request. `view()` is what the pop-up shows; `check` returns a fingerprint of the
 * records it describes, so an OK never applies to something that has changed since.
 */
export function ask({ assistant, action, ids, same, view, check, run }) {
  if (!showPopup) throw new Error('Approvals need the HSA Tracker desktop app. Ask the user to open it.');
  const already = waiting().find(r => r.same === same); // the assistant asked again
  if (already) return already;
  if (waiting().length >= MAX_WAITING) throw new Error('Several requests are already waiting for the user. Wait for those first.');
  for (const r of requests.values()) if (r.doneAt && Date.now() - r.doneAt > EXPIRE_MS) requests.delete(r.id);
  const r = { id: randomUUID(), at: Date.now(), status: 'waiting', assistant, action, ids, same, view, check, run, print: check(), waiters: [] };
  requests.set(r.id, r);
  setTimeout(() => { expire(r); changed(); }, EXPIRE_MS + 50).unref();
  changed();
  return r;
}

export const decide = (id, ok) => inTurn(() => decideNow(id, ok));
async function decideNow(id, ok) {
  const r = requests.get(id);
  if (r) expire(r);
  if (!r || r.status !== 'waiting') throw Object.assign(new Error('This request is no longer waiting.'), { status: 409 });
  if (!ok) finish(r, 'declined');
  else if (r.check() !== r.print) finish(r, 'failed', 'These records changed while the request was waiting, so nothing was done. Look them up again.');
  else {
    r.status = 'working';
    try { finish(r, 'approved', await r.run()); } catch (e) { finish(r, 'failed', e.message); }
  }
  setTimeout(changed, 150); // after the pop-up has its answer
  return r;
}
/** The pop-up was closed without an answer: that's a no. */
export const declineAll = () => Promise.all(waiting().filter(r => r.status === 'waiting').map(r => decide(r.id, false)));

/** Waits up to `ms` for the user's answer. */
export async function answer(id, ms) {
  const r = requests.get(id);
  if (!r) return null;
  expire(r);
  if (r.status === 'waiting' || r.status === 'working') {
    await new Promise(done => { r.waiters.push(done); setTimeout(done, ms).unref(); });
  }
  return { id, status: r.status === 'working' ? 'waiting' : r.status, result: r.result };
}
