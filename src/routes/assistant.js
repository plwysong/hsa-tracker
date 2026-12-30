// What an AI assistant can ask for beyond looking things up and adding receipts.
// The rule: if it changes the tax-free amount or can't be undone, the user approves it
// in a pop-up; anything else is simply done. Both go through the same routes as the app's
// own buttons, so there is one set of rules for what is valid.
import { Router } from 'express';
import { db, getSetting, establishedDate, isRecordOnly, countsSql, localToday, cents, audit } from '../db.js';
import { ask, answer, decide, inTurn, waiting } from '../lib/approvals.js';
import { APP_HEADER, NAME_HEADER, appKey } from '../lib/lock.js';
import { nameOf, listAssistants, connect, disconnect } from '../lib/assistants.js';
import { backupStatus, listBackups } from '../lib/backup.js';
import { duplicatesOf, isValidDate, isValidAmount, TAX_RATES } from './api.js';

export const assistant = Router(); // mounted at /api

const money = n => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fail = msg => { throw Object.assign(new Error(msg), { status: 400 }); };
const sum = rows => cents(rows.reduce((n, r) => n + r.amount, 0));

// ---------- Reading what was asked ----------
function idsOf(v) {
  if (!Array.isArray(v) || !v.length || v.length > 200 || v.some(i => !Number.isInteger(i))) fail('Give 1 to 200 ids, as whole numbers.');
  return [...new Set(v)];
}
const getExpense = db.prepare('SELECT * FROM expenses WHERE id = ?');
const expensesOf = v => idsOf(v).map(id => getExpense.get(id) || fail(`There is no expense with id ${id}.`));

const TEXT = ['description', 'provider', 'notes', 'payment_method', 'order_ref'];
function fieldsOf(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (TEXT.includes(k)) out[k] = typeof v === 'string' && v.length <= 500 ? v.trim() : fail(`${k} must be text, up to 500 characters.`);
    else if (k === 'category') out[k] = getSetting('categories', []).includes(v) ? v : fail(`category must be one of: ${getSetting('categories', []).join(', ')}.`);
    else if (k === 'date') out[k] = isValidDate(v) ? v : fail('date must be YYYY-MM-DD.');
    else if (k === 'amount') out[k] = typeof v === 'number' && isValidAmount(v) ? cents(v) : fail('amount must be a number above zero.');
    else if (k === 'hsa_card') out[k] = typeof v === 'boolean' ? v : fail('hsa_card must be true or false.');
    else fail(`${k} can't be changed.`);
  }
  if ('description' in out && !out.description) fail('description can’t be empty.');
  return out;
}

// ---------- What it does to the tax-free amount ----------
const worth = e => (e && e.status === 'approved' && !isRecordOnly(e) && !e.reimbursed ? e.amount : 0);
const taxFree = () => cents(db.prepare(`SELECT COALESCE(SUM(amount), 0) AS n FROM expenses WHERE ${countsSql()} AND reimbursed = 0`).get().n);
function effect(rows, after) {
  const from = taxFree(), to = cents(from + rows.reduce((n, r) => n + worth(after(r)) - worth(r), 0));
  return from === to ? `Your tax-free amount stays at ${money(from)}.` : { from: money(from), to: money(to) };
}
const line = (e, amount = money(e.amount)) => ({ item: e.description || 'Expense', detail: [e.provider, day(e.date)].filter(Boolean).join(' · '), amount, receipt: e.receipt_id });

// ---------- The actions ----------
// Each returns { now } to simply do it, or a pop-up: { title, rows, effect, notes, button, danger, call }.
const setStatus = (word, action, status) => a => {
  const rows = expensesOf(a.ids).filter(r => r.status !== status);
  if (!rows.length) fail('Nothing to change: they already are.');
  const call = ['POST', '/expenses/bulk', { ids: rows.map(r => r.id), action }];
  if (!rows.some(r => r.status === 'approved')) return { rows, now: ['POST', call[1], { ...call[2], unless_approved: true }] };
  return {
    rows, call, title: `${word[0]} ${many(rows.length, 'expense')}${word[1]}`, lines: rows.map(r => line(r)),
    effect: effect(rows, r => ({ ...r, status })), notes: [rows.length === 1 ? 'You approved this earlier.' : 'You approved some of these earlier.'], button: word[2],
  };
};

const ACTIONS = {
  approve(a) {
    const rows = expensesOf(a.ids).filter(r => r.status !== 'approved');
    if (!rows.length) fail('These are already approved.');
    const twins = rows.filter(r => duplicatesOf(r).length);
    if (twins.length && a.not_duplicate !== true) {
      fail(`Nothing was asked yet: ${twins.map(r => `"${r.description}" (id ${r.id})`).join(', ')} may already be recorded, with the same date, amount and provider as ${twins.flatMap(r => duplicatesOf(r)).map(d => `id ${d.id}`).join(', ')}. Ask the user. If they are separate purchases, call again with not_duplicate true; otherwise leave them out.`);
    }
    const early = rows.filter(r => establishedDate() && r.date < establishedDate());
    const rejected = rows.filter(r => r.status === 'rejected').length;
    return {
      rows, title: `approve ${many(rows.length, 'expense')}, ${money(sum(rows))}`, lines: rows.map(r => line(r)),
      effect: effect(rows, r => ({ ...r, status: 'approved', pre_hsa_override: 0 })), button: 'Approve',
      notes: [
        twins.length && `${twins.length === 1 ? 'One looks' : `${twins.length} look`} like something already recorded. Check before approving.`,
        rejected && `${rejected === 1 ? 'One was' : `${rejected} were`} rejected earlier.`,
        early.length && `${early.length === 1 ? 'One is' : `${early.length} are`} dated before your HSA was opened, so ${early.length === 1 ? 'it' : 'they'} won’t count. ${early.length === 1 ? 'It' : 'They'} will be kept as a record only.`,
      ],
      call: ['POST', '/expenses/bulk', { ids: rows.map(r => r.id), action: 'approve', pre_hsa: 'record', not_duplicate: twins.length > 0 }],
    };
  },
  withdrawn(a) {
    const undo = a.undo === true;
    const rows = expensesOf(a.ids).filter(r => !!r.reimbursed === undo);
    if (!rows.length) fail(undo ? 'None of these are marked as withdrawn.' : 'These are already marked as withdrawn.');
    if (!undo && rows.some(r => r.status !== 'approved')) fail('Only approved expenses can be marked as withdrawn. Get the others approved first.');
    const date = a.date ?? localToday();
    if (!isValidDate(date)) fail('date must be YYYY-MM-DD.');
    return {
      rows, title: `mark ${many(rows.length, 'expense')} as ${undo ? 'not ' : ''}withdrawn, ${money(sum(rows))}`, lines: rows.map(r => line(r)),
      effect: effect(rows, r => ({ ...r, reimbursed: undo ? 0 : 1 })), button: undo ? 'Mark as not withdrawn' : 'Mark as withdrawn',
      notes: [`This only updates your records${undo ? '' : `, dated ${day(date)}`}. It doesn’t move any money.`],
      call: ['POST', '/expenses/bulk', { ids: rows.map(r => r.id), action: undo ? 'unreimburse' : 'reimburse', date_reimbursed: date }],
    };
  },
  change(a) {
    const [e] = expensesOf([a.id]);
    const f = fieldsOf(a.fields);
    for (const k of Object.keys(f)) if (k === 'hsa_card' ? f[k] === !!e[k] : f[k] === (e[k] ?? '')) delete f[k];
    if (!Object.keys(f).length) fail('Nothing to change: it already says that.');
    const call = ['PATCH', `/expenses/${e.id}`, f];
    if (e.status !== 'approved') return { rows: [e], now: ['PATCH', call[1], { ...f, unless_approved: true }] };
    const NAMES = { description: 'Item', provider: 'Provider', notes: 'Notes', payment_method: 'Paid with', order_ref: 'Order number', category: 'Category', date: 'Date', amount: 'Amount', hsa_card: 'Paid with HSA card' };
    const show = (k, v) => k === 'amount' ? money(v) : k === 'date' ? day(v) : k === 'hsa_card' ? (v ? 'Yes' : 'No') : v || 'blank';
    return {
      rows: [e], title: 'change an expense you approved', call, button: 'Make the change',
      lines: [line(e), ...Object.keys(f).map(k => ({ item: NAMES[k], detail: `${show(k, e[k])} → ${show(k, f[k])}` }))],
      effect: effect([e], r => ({ ...r, ...f, reimbursed: 'hsa_card' in f ? +f.hsa_card : r.reimbursed })),
      notes: ['hsa_card' in f && (f.hsa_card ? 'It will be marked as withdrawn on the day of the expense.' : 'It will no longer be marked as withdrawn.')],
    };
  },
  add(a) {
    const f = fieldsOf(a.fields);
    if (!f.date || !f.description || !f.amount) fail('An expense needs a date, a description and an amount.');
    const twins = duplicatesOf({ ...f, receipt_id: null });
    if (twins.length && a.not_duplicate !== true) fail(`Nothing was asked yet: this looks like expense id ${twins[0].id}, with the same date, amount and provider. Ask the user. If it is a separate purchase, call again with not_duplicate true.`);
    const early = !!establishedDate() && f.date < establishedDate();
    const row = { ...f, amount: 0, status: 'pending_review' };
    return {
      rows: [], title: `add an expense without a receipt, ${money(f.amount)}`, button: 'Add expense',
      lines: [line(f), ...[['category', 'Category'], ['payment_method', 'Paid with'], ['order_ref', 'Order number'], ['notes', 'Notes']].filter(([k]) => f[k]).map(([k, item]) => ({ item, detail: f[k] }))],
      effect: effect([row], () => ({ ...f, status: 'approved', reimbursed: f.hsa_card ? 1 : 0 })),
      notes: ['The IRS expects a receipt, so keep one if you have it.', f.hsa_card && 'It will be marked as paid with your HSA card.', twins.length && 'It looks like something already recorded. Check before adding.', early && 'It’s dated before your HSA was opened, so it won’t count. It will be kept as a record only.'],
      call: ['POST', '/expenses', { ...f, pre_hsa: 'record', not_duplicate: twins.length > 0 }],
    };
  },
  reject: setStatus(['reject', '', 'Reject'], 'reject', 'rejected'),
  review: setStatus(['move', ' back to Review', 'Move to Review'], 'reopen', 'pending_review'),
  delete_expenses(a) {
    const rows = expensesOf(a.ids);
    return {
      rows, title: `delete ${many(rows.length, 'expense')}, ${money(sum(rows))}`, lines: rows.map(r => line(r)), effect: effect(rows, () => null),
      notes: ['This can’t be undone. Any receipt files stay in HSA Tracker.'], button: 'Delete for good', danger: true,
      call: ['POST', '/expenses/bulk', { ids: rows.map(r => r.id), action: 'delete' }],
    };
  },
  delete_receipt(a) {
    const r = Number.isInteger(a.id) && db.prepare('SELECT id, original_name, filename, provider, doc_date FROM receipts WHERE id = ?').get(a.id);
    if (!r) fail(`There is no receipt with id ${a.id}.`);
    const rows = db.prepare('SELECT * FROM expenses WHERE receipt_id = ? ORDER BY id').all(r.id);
    return {
      rows, extra: r, ids: [r.id], title: `delete a receipt${rows.length ? ` and its ${many(rows.length, 'expense')}` : ''}`,
      lines: [{ item: r.original_name || r.filename || 'Receipt', detail: [r.provider, r.doc_date && day(r.doc_date)].filter(Boolean).join(' · '), receipt: r.id }, ...rows.map(e => line(e))],
      effect: effect(rows, () => null), notes: ['This can’t be undone. The file is removed too.'], button: 'Delete for good', danger: true,
      call: ['DELETE', `/receipts/${r.id}`],
    };
  },
  count_before_hsa(a) {
    if (typeof a.count !== 'boolean') fail('count must be true or false.');
    const est = establishedDate();
    const rows = expensesOf(a.ids).filter(r => !!r.pre_hsa_override !== a.count);
    if (!rows.length) fail('Nothing to change: they already are.');
    if (rows.some(r => r.status !== 'approved' || !est || r.date >= est)) fail('This is only for approved expenses dated before the HSA was opened.');
    return {
      rows, title: `${a.count ? 'count' : 'stop counting'} ${many(rows.length, 'expense')} from before your HSA, ${money(sum(rows))}`, lines: rows.map(r => line(r)),
      effect: effect(rows, r => ({ ...r, pre_hsa_override: +a.count })), button: a.count ? 'Count them' : 'Stop counting',
      notes: [a.count && 'The IRS only counts expenses from after your HSA was opened, unless you moved money over from an earlier HSA.'],
      call: rows.map(r => ['POST', `/expenses/${r.id}/pre-hsa`, { count: a.count }]),
    };
  },

  // ---- Settings and backups ----
  settings(a) {
    const s = { ...a }, bk = backupStatus(), was = establishedDate(), lines = [], notes = [], calls = [];
    for (const k of Object.keys(s)) if (!['hsa_opened', 'tax_rate', 'automatic_backups', 'readable_copies'].includes(k)) fail(`${k} can only be changed in HSA Tracker’s Settings.`);
    for (const k of ['automatic_backups', 'readable_copies']) if (k in s && typeof s[k] !== 'boolean') fail(`${k} must be true or false.`);
    let change = null, asks = false;
    if ('hsa_opened' in s && s.hsa_opened !== was) {
      const d = s.hsa_opened;
      if (d !== '' && !isValidDate(d)) fail('hsa_opened must be YYYY-MM-DD, or empty for no date.');
      if (d > localToday()) fail('hsa_opened can’t be in the future.');
      const approved = db.prepare("SELECT * FROM expenses WHERE status = 'approved' AND reimbursed = 0").all();
      const from = taxFree(), to = cents(approved.reduce((n, r) => n + (isRecordOnly(r, d) ? 0 : r.amount), 0));
      change = from === to ? null : { from: money(from), to: money(to) };
      lines.push({ item: 'Date your HSA was opened', detail: `${was ? day(was) : 'Not set'} → ${d ? day(d) : 'Not set'}` });
      notes.push(d ? 'Expenses before this date are kept as records, not counted.' : 'With no date, every approved expense counts.');
      calls.push(['PUT', '/settings', { hsa_established: d }]);
      asks = true;
    }
    if ('tax_rate' in s && s.tax_rate !== getSetting('tax_rate')) {
      if (!TAX_RATES.includes(s.tax_rate)) fail(`tax_rate must be one of: ${TAX_RATES.join(', ')}.`);
      calls.push(['PUT', '/settings', { tax_rate: s.tax_rate }]);
      lines.push({ item: 'Tax rate', detail: `${getSetting('tax_rate') ? `${getSetting('tax_rate')}%` : 'Not set'} → ${s.tax_rate}%` });
    }
    for (const [k, key, item, off] of [['automatic_backups', 'auto', 'Back up automatically', 'New changes will no longer be backed up by themselves.'], ['readable_copies', 'plain', 'Also keep readable copies', 'Copies you can open without HSA Tracker will stop being updated.']]) {
      if (!(k in s) || s[k] === bk[key]) continue;
      calls.push(['PUT', '/backup/settings', { [key]: s[k] }]);
      lines.push({ item, detail: s[k] ? 'Off → On' : 'On → Off' });
      if (!s[k]) { notes.push(off); asks = true; }
    }
    if (!calls.length) fail('Nothing to change: it already says that.');
    if (!asks) return { rows: [], now: calls };
    return { rows: [], extra: [was, bk.auto, bk.plain, getSetting('tax_rate')], title: `change ${lines.length === 1 ? 'a setting' : `${lines.length} settings`}`, lines, notes, call: calls, button: lines.length === 1 ? 'Make the change' : 'Make the changes', effect: change || `Your tax-free amount stays at ${money(taxFree())}.` };
  },
  backup_now: () => ({ rows: [], now: ['POST', '/backup/now'], tell: st => ({ backed_up_at: st.lastAt, where: st.folder }) }),
  restore(a) {
    const b = a.backup; // looked up by the route below, never taken from the assistant
    if (!b) fail('There is no backup with that name. Use check_settings_and_backups to see the list.');
    const now = db.prepare("SELECT (SELECT COUNT(*) FROM expenses WHERE status = 'approved') AS expenses, (SELECT COUNT(*) FROM receipts) AS receipts").get();
    const holds = c => c.expenses == null ? 'Still in iCloud, so its contents aren’t known yet' : `${many(c.expenses, 'approved expense')} · ${many(c.receipts, 'receipt')}`;
    return {
      rows: [], extra: [b.file, now], title: 'replace everything with a backup',
      lines: [{ item: `Backup from ${new Date(b.at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`, detail: holds(b) }, { item: 'What you have now', detail: holds(now) }],
      effect: 'Your tax-free amount becomes what it was in that backup.', notes: ['Everything in HSA Tracker is replaced. What you have now is saved as a backup first, so you can go back.'],
      button: 'Restore this backup', danger: true, call: ['POST', '/backup/restore', { file: b.file }],
    };
  },

  // ---- Things the app does without asking, too ----
  receipt(a) {
    const DO = { read_again: ['retriage'], nothing_to_add: ['dismiss'], unlink_payment: ['unlink'], record_payment: ['record-payment'], link_payment: ['link', { receipt_id: a.itemized_receipt_id }] };
    if (!Object.hasOwn(DO, a.do)) fail(`do must be one of: ${Object.keys(DO).join(', ')}.`);
    if (!Number.isInteger(a.id) || !db.prepare('SELECT 1 FROM receipts WHERE id = ?').get(a.id)) fail(`There is no receipt with id ${a.id}.`);
    if (a.do === 'link_payment' && !Number.isInteger(a.itemized_receipt_id)) fail('Give the itemized_receipt_id it paid for.');
    const [route, body] = DO[a.do];
    // Reading it again replaces its items in Review, and changes made to them can't be brought back.
    const edited = a.do !== 'read_again' ? [] : db.prepare("SELECT * FROM expenses WHERE receipt_id = ? AND status = 'pending_review' AND source_type != 'manual' AND updated_at IS NOT NULL").all(a.id);
    if (edited.length) {
      return {
        rows: edited, ids: [a.id], title: 'read a receipt again', lines: edited.map(e => line(e)), effect: effect([], r => r), button: 'Read it again',
        notes: [`${edited.length === 1 ? 'This item was' : 'These items were'} changed in Review. Reading the receipt again replaces ${edited.length === 1 ? 'it' : 'them'}, and those changes are lost.`],
        call: ['POST', `/receipts/${a.id}/retriage`, {}],
      };
    }
    return { rows: [], ids: [a.id], now: ['POST', `/receipts/${a.id}/${route}`, body || {}], ...(a.do === 'read_again' && { tell: () => ({ note: 'It is being read again. Look for its items in a moment.' }) }) };
  },
  put_back: a => ({ rows: [], ids: idsOf([a.id]), now: ['POST', `/discarded/${a.id}/requeue`, {}], tell: r => ({ new_expense_id: r.id }) }),
  // Asks, because it takes away the warning the user would otherwise see when approving.
  not_duplicate(a) {
    const [e] = expensesOf([a.id]), twins = duplicatesOf(e);
    if (!twins.length) fail('Nothing to change: it isn’t marked as a possible duplicate.');
    return {
      rows: [e, ...twins], ids: [e.id], title: 'mark an expense as not a duplicate', lines: [e, ...twins].map(r => line(r)), effect: effect([], r => r), button: 'Not a duplicate',
      notes: ['These have the same date, amount and provider. Only say yes if they are separate purchases.'],
      call: ['POST', `/expenses/${e.id}/not-duplicate`, {}],
    };
  },
  check_email: () => {
    if (!getSetting('email_enabled')) fail('Checking email isn’t turned on. The user can set it up in HSA Tracker’s Settings, under Getting receipts in.');
    return { rows: [], now: ['POST', '/email/check', {}], tell: r => ({ new_messages: r.processed, could_not_be_read: r.skipped }) };
  },
};

const wrap = fn => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (!e.status) console.error(e);
    res.status(e.status || 500).json({ error: e.message });
  }
};

assistant.post('/assistant/do', wrap(async (req, res) => {
  const { action, args } = req.body || {};
  if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) fail('HSA Tracker doesn’t know that request.');
  const who = nameOf(req.headers[NAME_HEADER]), a = args && typeof args === 'object' ? { ...args } : {};
  delete a.backup;
  if (action === 'restore') a.backup = (await listBackups()).find(b => b.file === a.file);
  const base = `http://127.0.0.1:${req.socket.localPort}/api`;
  // One call, or several made one after another.
  const send = async calls => {
    if (typeof calls[0] === 'string') return sendOne(calls);
    let last, done = 0;
    for (const c of calls) {
      last = await sendOne(c).catch(e => { throw done ? new Error(`Only part of this was done. ${e.message}`) : e; });
      done++;
    }
    return last;
  };
  const sendOne = async ([method, route, body]) => {
    const r = await fetch(base + route, { method, headers: { 'content-type': 'application/json', [APP_HEADER]: appKey }, body: body && JSON.stringify(body) });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error);
    return out;
  };
  const act = async () => {
    const p = ACTIONS[action](a), ids = p.ids || p.rows.map(r => r.id);
    if (!p.now) return { p, ids };
    const out = await send(p.now).catch(e => fail(e.message));
    audit('assistant_did', { assistant: who, action, ids });
    return { done: { status: 'done', ids, ...p.tell?.(out) } };
  };
  // These two can take a while and touch no expense, so they don't hold up the user's answer.
  const { p, ids, done } = await (['backup_now', 'check_email'].includes(action) ? act() : inTurn(act));
  if (done) return res.json(done);
  const r = ask({
    assistant: who, action, ids, same: JSON.stringify([who, action, a]),
    // Worked out each time it's shown: approving one request changes the totals in the next.
    view: () => {
      let now = p;
      try { const again = ACTIONS[action](a); if (again.title) now = again; } catch { /* the records changed; answering will say so */ }
      const { title, lines, effect: change, button, danger, notes = [] } = now;
      return { title, lines, effect: change, notes: notes.filter(Boolean), button, danger: !!danger };
    },
    // Compared again when the user answers. The notes cover what the request doesn't name:
    // a new duplicate, a changed HSA date.
    check: () => { try { const { rows, extra, notes, call } = ACTIONS[action](a); return JSON.stringify([rows, extra, notes, call]); } catch (e) { return e.message; } },
    run: () => send(p.call),
  });
  res.json({ status: 'waiting', id: r.id });
}));

assistant.get('/assistant/request/:id', wrap(async (req, res) => {
  const r = await answer(req.params.id, Math.min(Number(req.query.wait) || 0, 60) * 1000);
  if (!r) return res.status(404).json({ error: 'That request is gone. HSA Tracker may have been restarted. Look the records up before asking again.' });
  res.json(r);
}));

// Lets an assistant show up as connected as soon as it starts the connector.
assistant.get('/assistant/hello', wrap((req, res) => res.json({ ok: true })));

assistant.get('/assistant/about', wrap(async (req, res) => {
  const b = backupStatus();
  res.json({
    settings: { hsa_opened: establishedDate() || null, tax_rate: getSetting('tax_rate') || null, automatic_backups: b.auto, readable_copies: b.plain, checking_email: !!getSetting('email_enabled') },
    backup: { folder: b.folder || null, last_backup: b.lastAt || null, problem: b.lastError || null },
    backups: (await listBackups()).slice(0, 100).map(x => ({ file: x.file, made: x.at, approved_expenses: x.expenses, receipts: x.receipts, ...(x.beforeRestore && { note: 'Saved just before a restore.' }) })),
  });
}));

// ---------- Settings: connecting assistants (the app's own window only) ----------
assistant.get('/assistants', wrap((req, res) => res.json(listAssistants())));
assistant.post('/assistants/connect', wrap(async (req, res) => { await connect(String(req.body?.name)); res.json(listAssistants()); }));
assistant.post('/assistants/disconnect', wrap(async (req, res) => { const r = await disconnect(String(req.body?.name)); res.json({ ...listAssistants(), ...r }); }));

// ---------- The pop-up's side (the app's own window only) ----------
assistant.get('/approvals', wrap((req, res) => res.json(waiting().map(r => ({ id: r.id, assistant: r.assistant, ...r.view() })))));
assistant.post('/approvals/:id', wrap(async (req, res) => {
  if (typeof req.body?.ok !== 'boolean') fail('ok must be true or false.');
  const r = await decide(req.params.id, req.body.ok);
  res.json({ status: r.status, ...(r.status === 'failed' && { error: r.result }) });
}));
