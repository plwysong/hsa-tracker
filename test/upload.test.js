// Regression tests from a tester's report: several receipts added at once, one was
// reviewed, and the others seemed to vanish yet were refused as "already added".
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const VISIT = 'Example Wellness Partners\n12/02/2026\nOffice visit 45 min 120.00\nVisa 120.00\nTotal 120.00\n';
const PHARMACY = 'Sample Pharmacy\n12/01/2026\nIbuprofen 200mg 9.99\nTotal 9.99\n';
const GROCERY = 'Sample Grocer\n12/03/2026\nOat milk 4.50\nTotal 4.50\n';
const AI_GROCERY = {
  provider: 'Sample Grocer', purchase_date: '2026-12-03', document_type: 'itemized', total_paid: 4.5, discounts: 0,
  items: [{ description: 'Oat milk', amount: 4.5, category: 'Other', verdict: 'not_eligible', confidence: 'High', rationale: 'Groceries.' }],
};

let db, setSetting, ingestDocument, retriageReceipt, server, base;
const get = async p => (await fetch(base + p)).json();
const post = async p => (await fetch(base + p, { method: 'POST' })).json();

before(async () => {
  process.env.HSA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-test-'));
  process.env.HSA_ICLOUD_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-icloud-'));
  process.env.HSA_PDF_SERVICES_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-pdfservices-'));
  ({ db, setSetting } = await import('../src/db.js'));
  ({ ingestDocument, retriageReceipt } = await import('../src/lib/ingest.js'));
  const { api } = await import('../src/routes/api.js');
  const { default: express } = await import('express');
  server = express().use(express.json()).use('/api', api).listen(0, '127.0.0.1');
  server.unref();
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => String(url).startsWith(base) ? realFetch(url, opts)
    : { ok: true, json: async () => ({ content: [{ text: JSON.stringify(AI_GROCERY) }] }) };
});
beforeEach(() => {
  db.exec('DELETE FROM expenses; DELETE FROM discarded; DELETE FROM receipts;');
  setSetting('ai_provider', 'keywords');
});

const add = (name, text) => ingestDocument(Buffer.from(text), { originalName: name, mime: 'text/plain', source: 'upload', sourceDetail: {} });
const finish = async (...jobs) => {
  for (let i = 0; i < 300 && jobs.some(j => ['queued', 'extracting', 'triaging'].includes(j.status)); i++) await new Promise(r => setTimeout(r, 10));
  for (const j of jobs) assert.ok(['done', 'duplicate'].includes(j.status), j.detail);
};
const expenses = () => db.prepare('SELECT * FROM expenses ORDER BY id').all();

test('the same file added again while it is still being read is recorded once', async () => {
  const a = add('a.txt', PHARMACY), b = add('a.txt', PHARMACY);
  await finish(a, b);
  assert.equal(b.status, 'duplicate');
  assert.equal(expenses().length, 1);
});

test('"Try again" pressed twice reads the receipt once', async () => {
  const a = add('a.txt', PHARMACY);
  await finish(a);
  const first = retriageReceipt(a.receiptId);
  assert.equal(retriageReceipt(a.receiptId), first);
  await finish(first);
  assert.equal(expenses().length, 1);
});

test('without AI, a line no keyword matches goes to Review; a card payment line does not', async () => {
  const jobs = [add('p.txt', PHARMACY), add('v.txt', VISIT)];
  await finish(...jobs);
  assert.deepEqual(expenses().map(e => [e.amount, e.status]).sort((x, y) => x[0] - y[0]), [[9.99, 'pending_review'], [120, 'pending_review']]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM discarded WHERE description = 'Visa'").get().n, 1);
});

test('without AI, a treatment called an adjustment is an expense; a billing adjustment is not', async () => {
  await finish(add('adj.txt', `Sample Orthodontics
08/11/2026
Orthodontic adjustment 140.00
Chiropractic Adjustment $65.00
Denture adjustment - 40.00
Insurance adjustment 30.00
Adjustment(s): $25.00
Orthodontic adjustment -20.00
Orthodontic adjustment (15.00)
Orthodontic adjustment 10.00 CR
Orthodontic adjustment discount 5.00
Total 140.00
`));
  assert.deepEqual(expenses().map(e => [e.amount, e.category]), [[140, 'Dental'], [65, 'Medical'], [40, 'Dental']]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM discarded').get().n, 0);
});

test('a receipt with every line set aside waits in Review until confirmed, and comes back if re-added', async () => {
  setSetting('ai_provider', 'anthropic-api');
  setSetting('anthropic_api_key', 'test-key');
  const a = add('g.txt', GROCERY);
  await finish(a);
  assert.equal(a.discarded, 1);
  assert.equal((await get('/stats')).attention_count, 1);
  await post(`/receipts/${a.receiptId}/dismiss`);
  assert.equal((await get('/stats')).attention_count, 0);
  const again = add('g.txt', GROCERY);
  await finish(again);
  assert.deepEqual([again.status, again.where], ['duplicate', { view: 'review' }]);
  assert.equal((await get('/stats')).attention_count, 1);
});

test('"already added" points to where the receipt is', async () => {
  await finish(add('a.txt', PHARMACY));
  const { id } = expenses()[0];
  const where = async () => { const j = add('a.txt', PHARMACY); await finish(j); return j.where; };
  assert.deepEqual(await where(), { view: 'review', expenseId: id });
  db.exec("UPDATE expenses SET status = 'approved'");
  assert.deepEqual(await where(), { view: 'ledger', status: 'approved', expenseId: id });
  db.exec("UPDATE expenses SET status = 'rejected'");
  assert.deepEqual(await where(), { view: 'ledger', status: 'rejected', expenseId: id });
  assert.equal(expenses().length, 1);
});

test('names that differ only in capitals never share a file, on disk or in the backup', async () => {
  const { runBackup } = await import('../src/lib/backup.js');
  const { sha256File } = await import('../src/db.js');
  const a = add('receipt.txt', VISIT);
  await finish(a);
  await runBackup({ plain: false });
  const b = add('RECEIPT.txt', PHARMACY);
  await finish(b);
  await runBackup({ plain: false });
  const file = id => readFileSync(path.join(process.env.HSA_DATA_DIR, 'receipts', db.prepare('SELECT filename FROM receipts WHERE id = ?').get(id).filename), 'utf8');
  assert.deepEqual([file(a.receiptId), file(b.receiptId)], [VISIT, PHARMACY]);
  const store = path.join(process.env.HSA_ICLOUD_DIR, 'HSA Tracker', 'Backups', 'receipt files');
  for (const f of readdirSync(store)) assert.equal(sha256File(readFileSync(path.join(store, f))), path.parse(f).name);
});

test('a rejected AI key is never kept with the receipt', async () => {
  const good = globalThis.fetch;
  globalThis.fetch = async (url, opts) => String(url).startsWith(base) ? good(url, opts) : { ok: false, status: 401, text: async () => '{"message":"Incorrect API key provided: sk-proj-ab***wxyz. Find yours online."}' };
  setSetting('ai_provider', 'openai-api'); setSetting('openai_api_key', 'sk-proj-abcdwxyz');
  try {
    const a = add('a.txt', PHARMACY);
    await finish(a);
    assert.match(a.detail, /your key/);
    assert.doesNotMatch(JSON.stringify([a, expenses()]), /wxyz/);
  } finally { globalThis.fetch = good; setSetting('openai_api_key', ''); }
});
