// The AI assistant connector: what it may do alone, what waits for the user, and that
// nothing but the app's own window can approve, delete or change settings.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let db, setSetting, lock, base, server, connector, call, tools;

before(async () => {
  process.env.HSA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-test-'));
  process.env.HSA_ICLOUD_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-icloud-'));
  process.env.HSA_PDF_SERVICES_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-pdfservices-'));
  ({ db, setSetting } = await import('../src/db.js'));
  setSetting('ai_provider', 'keywords');
  // As v2.3.0 left it: Claude's trial connection saved as an assistant of its own.
  writeFileSync(path.join(process.env.HSA_DATA_DIR, 'assistants.json'), JSON.stringify({ 'HSA Tracker-era-probe': { lastUsed: 1 }, 'Some Tool': { off: true } }));
  lock = await import('../src/lib/lock.js');
  const { onApprovalsChange } = await import('../src/lib/approvals.js');
  const { api } = await import('../src/routes/api.js');
  const { assistant } = await import('../src/routes/assistant.js');
  const { default: express } = await import('express');
  lock.lockToApp();
  onApprovalsChange(() => { });
  server = express().use('/api', lock.guard).use(express.json()).use('/api', api).use('/api', assistant).listen(0, '127.0.0.1');
  server.unref();
  await new Promise(r => server.once('listening', r));
  lock.writeAssistantFile(server.address().port);
  base = `http://127.0.0.1:${server.address().port}/api`;

  connector = spawn(process.execPath, [fileURLToPath(new URL('../connector/server.mjs', import.meta.url))],
    { env: { ...process.env, HSA_CONNECTOR_WAIT_MS: '1500' }, stdio: ['pipe', 'pipe', 'inherit'] });
  const pending = new Map();
  let n = 0;
  createInterface({ input: connector.stdout }).on('line', l => { const m = JSON.parse(l); pending.get(m.id)(m); });
  const rpc = (method, params) => new Promise(r => { pending.set(++n, r); connector.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-ai', version: '1' } });
  tools = (await rpc('tools/list')).result.tools;
  call = async (name, args = {}) => {
    const { result } = await rpc('tools/call', { name, arguments: args });
    const text = result.content[0].text;
    return result.isError ? { error: text } : JSON.parse(text);
  };
});
after(() => connector.kill());
beforeEach(() => { db.exec('DELETE FROM expenses; DELETE FROM not_duplicates; DELETE FROM receipts; DELETE FROM audit_log;'); setSetting('hsa_established', ''); });

const asApp = async (route, method = 'GET', body) => {
  const r = await fetch(base + route, { method, headers: { 'x-hsa-app': lock.appKey, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return r.json();
};
const add = (o = {}) => {
  const e = { date: '2026-11-04', provider: 'Sample Dental', description: 'Cleaning', amount: 95, status: 'pending_review', reimbursed: 0, ...o };
  return Number(db.prepare('INSERT INTO expenses (date, provider, description, amount, status, reimbursed) VALUES (?, ?, ?, ?, ?, ?)').run(e.date, e.provider, e.description, e.amount, e.status, e.reimbursed).lastInsertRowid);
};
const row = id => db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
const popup = async () => {
  for (let i = 0; i < 100; i++) { const [r] = await asApp('/approvals'); if (r) return r; await new Promise(f => setTimeout(f, 10)); }
  throw new Error('no pop-up');
};
/** Runs a tool, answers its pop-up, and checks the pop-up promised the right tax-free amount. */
async function withAnswer(ok, name, args) {
  const running = call(name, args), view = await popup();
  const before = (await asApp('/stats')).unreimbursed_total;
  await asApp(`/approvals/${view.id}`, 'POST', { ok });
  const out = await running, now = (await asApp('/stats')).unreimbursed_total;
  const dollars = s => Number(s.replace(/[$,]/g, ''));
  if (!ok) assert.equal(now, before);
  else if (typeof view.effect === 'string') assert.equal(now, before);
  else assert.deepEqual([dollars(view.effect.from), dollars(view.effect.to)], [before, now]);
  return { view, out };
}

test('without the app’s key nothing gets in; the assistant key only opens its own list', async () => {
  const id = add();
  const status = async (route, method, headers) => (await fetch(base + route, { method, headers: { 'content-type': 'application/json', ...headers }, body: method === 'GET' ? undefined : '{}' })).status;
  const assistantHeader = { 'x-hsa-assistant': lock.assistantKey };
  for (const h of [{}, { 'x-hsa-app': 'x' }, { 'x-hsa-app': lock.assistantKey }, { 'x-hsa-assistant': lock.appKey }]) {
    assert.equal(await status('/stats', 'GET', h), 403);
    assert.equal(await status(`/expenses/${id}/approve`, 'POST', h), 403);
  }
  for (const [m, r] of [['POST', `/expenses/${id}/approve`], ['POST', '/expenses/bulk'], ['POST', '/expenses'], ['PATCH', `/expenses/${id}`], ['DELETE', `/expenses/${id}`],
    ['DELETE', '/receipts/1'], ['GET', '/settings'], ['PUT', '/settings'], ['POST', '/ai/key'], ['PUT', '/backup/settings'], ['POST', '/backup/restore'], ['POST', '/quit'],
    ['GET', '/approvals'], ['POST', '/approvals/x'], ['GET', '/export/json'], ['POST', '/Expenses/bulk'], ['POST', '/upload/../expenses/bulk'], ['POST', '/assistant/do/']]) {
    assert.equal(await status(r, m, assistantHeader), 403, `${m} ${r}`);
  }
  assert.equal(await status('/stats', 'GET', assistantHeader), 200);
  assert.equal(row(id).status, 'pending_review');
  assert.equal(statSync(path.join(process.env.HSA_DATA_DIR, 'assistant.json')).mode & 0o777, 0o600);
  assert.ok(!readFileSync(path.join(process.env.HSA_DATA_DIR, 'assistant.json'), 'utf8').includes(lock.appKey));
});

test('approving: happens only after the user’s OK, and the pop-up shows the right totals', async () => {
  const a = add(), b = add({ description: 'Crown', amount: 620 });
  const no = await withAnswer(false, 'approve_expenses', { ids: [a, b] });
  assert.equal(no.view.assistant, 'Claude');
  assert.equal(no.view.title, 'approve 2 expenses, $715.00');
  assert.equal(no.out.status, 'declined');
  assert.equal(row(a).status, 'pending_review');
  const yes = await withAnswer(true, 'approve_expenses', { ids: [a, b] });
  assert.equal(yes.out.status, 'approved');
  assert.equal(yes.out.now.can_withdraw_tax_free, 715);
  assert.deepEqual([row(a).status, row(b).status], ['approved', 'approved']);
});

test('a slow answer: the tool says it is still waiting, asking twice makes one pop-up, and the answer arrives later', async () => {
  const id = add();
  const first = await call('approve_expenses', { ids: [id] });
  assert.equal(first.status, 'waiting');
  const again = await call('approve_expenses', { ids: [id] });
  assert.equal(again.approval_id, first.approval_id);
  assert.equal((await asApp('/approvals')).length, 1);
  await asApp(`/approvals/${first.approval_id}`, 'POST', { ok: true });
  assert.equal((await call('check_approval', { approval_id: first.approval_id })).status, 'approved');
  assert.ok((await asApp(`/approvals/${first.approval_id}`, 'POST', { ok: true })).error); // only once
});

test('an OK does not apply to a record that changed after the pop-up was shown', async () => {
  const id = add();
  const running = call('approve_expenses', { ids: [id] }), view = await popup();
  assert.equal((await call('change_expense', { id, amount: 9500 })).status, 'done');
  assert.equal((await asApp(`/approvals/${view.id}`, 'POST', { ok: true })).status, 'failed');
  assert.match((await running).error, /changed while/);
  assert.equal(row(id).status, 'pending_review');
});

test('two requests at once: approving the first updates the totals in the second, which still works', async () => {
  const a = add({ status: 'approved' }), b = add({ status: 'approved', description: 'Crown', amount: 620 });
  const one = call('mark_withdrawn', { ids: [a] }), first = await popup();
  const two = call('change_expense', { id: b, amount: 602 });
  while ((await asApp('/approvals')).length < 2);
  await asApp(`/approvals/${first.id}`, 'POST', { ok: true });
  const [second] = await asApp('/approvals');
  assert.deepEqual(second.effect, { from: '$620.00', to: '$602.00' });
  await asApp(`/approvals/${second.id}`, 'POST', { ok: true });
  assert.deepEqual([(await one).status, (await two).status], ['approved', 'approved']);
  assert.equal(row(b).amount, 602);
});

test('details in Review change right away; an approved expense asks first', async () => {
  const p = add(), a = add({ status: 'approved', amount: 62, description: 'Prescription' });
  assert.equal((await call('change_expense', { id: p, category: 'Dental', amount: 90 })).status, 'done');
  assert.deepEqual([row(p).category, row(p).amount], ['Dental', 90]);
  const { view } = await withAnswer(true, 'change_expense', { id: a, amount: 26 });
  assert.equal(view.lines[1].detail, '$62.00 → $26.00');
  assert.equal(row(a).amount, 26);
  await withAnswer(true, 'change_expense', { id: a, hsa_card: true });
  assert.equal(row(a).reimbursed, 1);
  await withAnswer(false, 'change_expense', { id: a, notes: 'x' });
  assert.equal(row(a).notes, null);
});

test('rejecting is free in Review, but asks when it takes back an approval', async () => {
  const p = add(), a = add({ status: 'approved', description: 'Crown' });
  assert.equal((await call('reject_expenses', { ids: [p] })).status, 'done');
  assert.equal((await call('move_to_review', { ids: [p] })).status, 'done');
  await withAnswer(true, 'reject_expenses', { ids: [a] });
  assert.equal(row(a).status, 'rejected');
});

test('withdrawals, deletes and expenses without a receipt all ask', async () => {
  const a = add({ status: 'approved' }), p = add({ description: 'X-ray', amount: 48 });
  assert.match((await call('mark_withdrawn', { ids: [a, p] })).error, /Only approved/);
  await withAnswer(true, 'mark_withdrawn', { ids: [a], date: '2026-12-01' });
  assert.equal(row(a).date_reimbursed, '2026-12-01');
  await withAnswer(true, 'mark_withdrawn', { ids: [a], undo: true });
  const added = await withAnswer(true, 'add_expense', { date: '2026-03-03', description: 'Eye exam', provider: 'Sample Vision', category: 'Vision', amount: 180 });
  assert.equal(added.out.now.can_withdraw_tax_free, 275);
  const del = await withAnswer(true, 'delete_expenses', { ids: [a] });
  assert.equal(del.view.danger, true);
  assert.equal(row(a), undefined);
  const rid = Number(db.prepare("INSERT INTO receipts (original_name, mime) VALUES ('copy.txt', 'text/plain')").run().lastInsertRowid);
  db.prepare('UPDATE expenses SET receipt_id = ? WHERE id = ?').run(rid, p);
  await withAnswer(true, 'delete_receipt', { receipt_id: rid });
  assert.equal(row(p), undefined);
});

test('possible duplicates are questioned first; expenses from before the HSA stay records only', async () => {
  add({ status: 'approved' });
  const twin = add();
  assert.match((await call('approve_expenses', { ids: [twin] })).error, /may already be recorded/);
  const { view } = await withAnswer(true, 'approve_expenses', { ids: [twin], not_duplicate: true });
  assert.match(view.notes.join(), /already recorded/);
  setSetting('hsa_established', '2026-06-01');
  const early = add({ date: '2026-01-05', description: 'Filling', amount: 72 });
  const r = await withAnswer(true, 'approve_expenses', { ids: [early] });
  assert.match(r.view.notes.join(), /before your HSA was opened/);
  assert.equal(row(early).status, 'approved');
});

test('bad requests are refused in words, and no pop-up appears', async () => {
  const id = add();
  for (const [t, a] of [['approve_expenses', { ids: [] }], ['approve_expenses', { ids: ['1 OR 1=1'] }], ['approve_expenses', { ids: [99999] }], ['change_expense', { id, amount: -5 }],
    ['change_expense', { id, date: '2026-02-31' }], ['change_expense', { id, status: 'approved' }], ['change_expense', { id, category: 'Pets' }], ['change_expense', { id, notes: { a: 1 } }], ['add_expense', { description: 'x' }]]) {
    assert.ok((await call(t, a)).error, `${t} ${JSON.stringify(a)}`);
  }
  assert.equal((await asApp('/approvals')).length, 0);
  assert.equal(row(id).status, 'pending_review');
});

test('receipts: added through the connector, listed, read, and shown without running their scripts', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hsa-files-'));
  writeFileSync(path.join(dir, 'eyes.txt'), 'Sample Vision\n10/06/2026\nEye exam 110.00\nPrescription glasses 210.00\nTotal 320.00\n');
  const { receipts } = await call('add_receipts', { paths: [dir] });
  assert.deepEqual(receipts[0].items.map(i => i.category), ['Vision', 'Vision']);
  const list = await call('find_receipts', { words: 'eyes' });
  assert.match((await call('read_receipt', { receipt_id: list.receipts[0].receipt_id })).text, /Eye exam/);
  const file = await fetch(`${base}/receipts/${list.receipts[0].receipt_id}/file`, { headers: { 'x-hsa-app': lock.appKey } });
  assert.equal(file.headers.get('content-security-policy'), "sandbox; frame-ancestors 'self'");
});

test('settings: the HSA date and turning backups off ask first; the tax rate and turning them on do not', async () => {
  add({ status: 'approved', date: '2026-01-05' }); add({ status: 'approved', amount: 40 });
  const { view } = await withAnswer(true, 'change_settings', { hsa_opened: '2026-06-01', automatic_backups: false });
  assert.deepEqual(view.effect, { from: '$135.00', to: '$40.00' });
  assert.equal(view.lines.length, 2);
  let now = await call('check_settings_and_backups');
  assert.deepEqual([now.settings.hsa_opened, now.settings.automatic_backups], ['2026-06-01', false]);
  await withAnswer(false, 'change_settings', { hsa_opened: '' });
  assert.equal((await call('change_settings', { automatic_backups: true, tax_rate: 24 })).status, 'done');
  now = await call('check_settings_and_backups');
  assert.deepEqual([now.settings.hsa_opened, now.settings.automatic_backups, now.settings.tax_rate], ['2026-06-01', true, 24]);
  for (const bad of [{ tax_rate: 23 }, { hsa_opened: 'June' }, { hsa_opened: '2999-01-01' }, { anthropic_api_key: 'x' }, { backup_dir: '/tmp' }, {}]) assert.ok((await call('change_settings', bad)).error, JSON.stringify(bad));
});

test('backups: made right away, listed, and restored only after an OK', async () => {
  const id = add({ status: 'approved' });
  const made = await call('back_up_now');
  assert.ok(made.where.startsWith(process.env.HSA_ICLOUD_DIR));
  const [b] = (await call('check_settings_and_backups')).backups;
  assert.equal(b.approved_expenses, 1);
  db.prepare('DELETE FROM expenses').run();
  add({ status: 'approved', amount: 5 });
  assert.ok((await call('restore_backup', { file: '../../etc/passwd' })).error);
  const running = call('restore_backup', { file: b.file }), view = await popup();
  assert.equal(view.lines[0].detail, '1 approved expense · 0 receipts');
  await asApp(`/approvals/${view.id}`, 'POST', { ok: true });
  assert.equal((await running).now.can_withdraw_tax_free, 95);
  assert.equal(row(id).amount, 95);
});

test('older expenses count only after an OK; set-aside lines go back to Review', async () => {
  setSetting('hsa_established', '2026-06-01');
  const id = add({ status: 'approved', date: '2026-01-05' });
  await withAnswer(true, 'count_before_hsa', { ids: [id], count: true });
  assert.equal((await asApp('/stats')).unreimbursed_total, 95);
  db.prepare("INSERT INTO discarded (description, amount, reason) VALUES ('Oat milk', 4.5, 'Groceries')").run();
  const { set_aside } = await call('find_set_aside');
  const back = await call('put_back_in_review', { set_aside_id: set_aside[0].set_aside_id });
  assert.equal(row(back.new_expense_id).status, 'pending_review');
});

test('saving a copy never replaces a file that is there', async () => {
  add({ status: 'approved' });
  const dir = mkdtempSync(path.join(tmpdir(), 'hsa-out-'));
  await call('export_records', { what: 'spreadsheet', folder: dir });
  await call('export_records', { what: 'spreadsheet', folder: dir });
  await call('export_records', { what: 'tax_summary', folder: dir });
  assert.deepEqual(readdirSync(dir).sort(), ['HSA expenses 2.csv', 'HSA expenses.csv', 'HSA tax summary.pdf']);
  assert.match(readFileSync(path.join(dir, 'HSA expenses.csv'), 'utf8'), /Sample Dental/);
  assert.ok((await call('export_records', { what: 'spreadsheet', folder: '/nope' })).error);
});

test('a wrong status or field is an error, never an empty answer', async () => {
  add({ status: 'pending_review' });
  assert.equal((await call('find_expenses', { status: 'pending_review' })).found, 1);
  for (const bad of [{ status: 'in_review' }, { query: 'dental' }, { year: 26 }]) assert.ok((await call('find_expenses', bad)).error, JSON.stringify(bad));
  assert.match((await call('restore_backup', {})).error, /needs file/);
});

// ---------- Found in the safety check before release ----------
const asAssistant = async (body, name = 'claude-ai') => (await fetch(base + '/assistant/do', { method: 'POST', headers: { 'x-hsa-assistant': lock.assistantKey, 'x-hsa-assistant-name': name, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();

test('a change sent as the user clicks Approve never ends up in what was approved', async () => {
  for (let i = 0; i < 60; i++) {
    const id = add();
    const { id: ask } = await asAssistant({ action: 'approve', args: { ids: [id] } });
    const change = () => asAssistant({ action: 'change', args: { id, fields: { amount: 9500 } } });
    const ok = () => asApp(`/approvals/${ask}`, 'POST', { ok: true });
    await Promise.all(i % 2 ? [ok(), change()] : [change(), ok()]);
    const r = row(id);
    assert.ok(!(r.status === 'approved' && r.amount === 9500), `try ${i}`);
    for (const p of await asApp('/approvals')) await asApp(`/approvals/${p.id}`, 'POST', { ok: false });
    db.exec('DELETE FROM expenses');
  }
});

test('a change to an item in Review is refused if the user has just approved it in the app', async () => {
  const id = add({ status: 'approved' });
  assert.match((await asApp(`/expenses/${id}`, 'PATCH', { amount: 9500, unless_approved: true })).error, /just approved/);
  assert.match((await asApp('/expenses/bulk', 'POST', { ids: [id], action: 'reject', unless_approved: true })).error, /just approved/);
  assert.deepEqual([row(id).amount, row(id).status], [95, 'approved']);
});

test('clearing a duplicate warning asks first, so it can’t be hidden from the user', async () => {
  add({ status: 'approved' });
  const twin = add();
  const { view } = await withAnswer(false, 'not_a_duplicate', { id: twin });
  assert.equal(view.lines.length, 2);
  assert.match((await call('approve_expenses', { ids: [twin] })).error, /may already be recorded/);
  assert.match((await call('not_a_duplicate', { id: add({ amount: 1 }) })).error, /isn’t marked/);
});

test('an assistant can’t supply what the restore pop-up says', async () => {
  const fake = { file: 'HSA-backup-2020-01-01-000000.db', at: '2026-12-28T10:00:00', expenses: 412, receipts: 390 };
  assert.ok((await asAssistant({ action: ['restore'], args: { backup: fake } })).error);
  assert.ok((await asAssistant({ action: 'restore', args: { backup: fake } })).error);
  assert.equal((await asApp('/approvals')).length, 0);
});

test('reading a receipt again asks first when its items were changed in Review', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hsa-again-'));
  writeFileSync(path.join(dir, 'again.txt'), 'Sample Vision\n10/07/2026\nEye exam 111.00\nTotal 111.00\n');
  const { receipts: [{ items: [item] }] } = await call('add_receipts', { paths: [dir] });
  assert.equal((await call('fix_receipt', { receipt_id: item.receipt_id, do: 'read_again' })).status, 'done');
  let now;
  for (let i = 0; i < 100 && !(now?.id > item.id); i++) { await new Promise(r => setTimeout(r, 10)); now = db.prepare('SELECT * FROM expenses WHERE receipt_id = ?').get(item.receipt_id); }
  await call('change_expense', { id: now.id, notes: 'Left eye' });
  await withAnswer(false, 'fix_receipt', { receipt_id: item.receipt_id, do: 'read_again' });
  assert.equal(row(now.id).notes, 'Left eye');
});

test('the pop-up lists everything that would change, and survives a record changing under it', async () => {
  const s = await withAnswer(false, 'change_settings', { hsa_opened: '2026-06-01', tax_rate: 37 });
  assert.ok(s.view.lines.some(l => l.item === 'Tax rate' && l.detail.endsWith('→ 37%')));
  const add1 = await withAnswer(false, 'add_expense', { date: '2026-07-03', description: 'Eye exam', amount: 180, notes: 'Left eye' });
  assert.ok(add1.view.lines.some(l => l.detail === 'Left eye'));
  const id = add({ status: 'approved' });
  const running = call('reject_expenses', { ids: [id] }), first = await popup();
  await asApp(`/expenses/${id}/reopen`, 'POST', {});
  const view = await popup();
  assert.equal(view.title, first.title);
  await asApp(`/approvals/${view.id}`, 'POST', { ok: true });
  assert.match((await running).error, /changed while/);
});

test('Claude’s trial connection isn’t listed as another assistant, even if an older version saved it', async () => {
  const names = async () => (await asApp('/assistants')).assistants.map(a => a.name);
  assert.ok(!(await names()).some(n => /probe/.test(n)));
  await asAssistant({}, 'HSA Tracker-era-probe');
  assert.ok(!(await names()).some(n => /probe/.test(n)));
  assert.match((await asAssistant({}, 'Some Tool')).error, /disconnected/); // tidying up lets nobody back in
});

test('any name an assistant gives shows up in Settings, and names can’t pile up', async () => {
  await asAssistant({}, 'constructor');
  for (let i = 0; i < 40; i++) await asAssistant({}, `helper ${i}`);
  const { assistants } = await asApp('/assistants');
  assert.ok(assistants.some(a => a.name === 'constructor' && a.status === 'on'));
  assert.ok(assistants.length <= 25, String(assistants.length));
  const { disconnect } = await import('../src/lib/assistants.js');
  await disconnect('constructor');
  assert.match((await asAssistant({}, 'constructor')).error, /disconnected/);
});

test('Settings shows who has connected, and disconnecting shuts an assistant out at once', async () => {
  const claude = async () => (await asApp('/assistants')).assistants.find(a => a.name === 'Claude');
  assert.equal((await claude()).status, 'on');
  const { disconnect, connect } = await import('../src/lib/assistants.js');
  await disconnect('Claude');
  assert.equal((await claude()).status, 'off');
  assert.match((await call('hsa_summary')).error, /disconnected this assistant/);
  await assert.rejects(connect('Claude'), /desktop app/); // never touches the real Claude from a test
  await assert.rejects(connect('__proto__'), /doesn’t know/);
  assert.equal((await claude()).status, 'off');
  const file = path.join(process.env.HSA_DATA_DIR, 'assistants.json');
  assert.ok(JSON.parse(readFileSync(file, 'utf8')).Claude.off);
});

test('the connector says so when HSA Tracker is closed and it isn’t part of an installed app', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hsa-closed-'));
  const p = spawn(process.execPath, [fileURLToPath(new URL('../connector/server.mjs', import.meta.url))], { env: { ...process.env, HSA_DATA_DIR: dir }, stdio: ['pipe', 'pipe', 'inherit'] });
  const reply = new Promise(r => createInterface({ input: p.stdout }).once('line', l => r(JSON.parse(l))));
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'hsa_summary' } }) + '\n');
  assert.match((await reply).result.content[0].text, /not open/);
  p.kill();
});

test('all of Claude’s connections count as Claude, so Disconnect shuts them all out', async () => {
  const { nameOf, seen } = await import('../src/lib/assistants.js');
  assert.equal(nameOf('local-agent-mode-HSA Tracker'), 'Claude');
  assert.equal(nameOf('claude-ai'), 'Claude');
  assert.equal(nameOf('HSA Tracker-era-probe'), 'Claude');
  assert.equal(seen('HSA Tracker-era-probe'), false);
  assert.equal(seen('local-agent-mode-HSA Tracker'), false); // disconnected in the test above
});

test('the connector starts from its command alone, with no settings passed beside it', async () => {
  const { launch } = await import('../src/lib/assistants.js');
  const { command, args } = launch();
  const p = spawn(command, args, { env: {}, stdio: ['pipe', 'pipe', 'inherit'] });
  const reply = new Promise(r => createInterface({ input: p.stdout }).once('line', l => r(JSON.parse(l))));
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n');
  assert.equal((await reply).result.tools.length, 25);
  p.kill();
});

test('every tool says whether it changes anything', () => {
  assert.equal(tools.length, 25);
  for (const t of tools) assert.equal(typeof t.annotations.readOnlyHint, 'boolean', t.name);
});
