// "Paid with my HSA card": kept as proof, but never part of what can still be taken out.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

let base, db;
const call = (method, p, body) => fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
const stats = async () => (await call('GET', '/stats')).json();
const row = id => db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
const pending = (date, amount) => Number(db.prepare("INSERT INTO expenses (date, provider, description, amount) VALUES (?, 'Sample Clinic', 'Visit', ?)").run(date, amount).lastInsertRowid);

before(async () => {
  process.env.HSA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-test-'));
  process.env.HSA_ICLOUD_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-icloud-'));
  process.env.HSA_PDF_SERVICES_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-pdfservices-'));
  ({ db } = await import('../src/db.js'));
  const { setSetting } = await import('../src/db.js');
  setSetting('ai_provider', 'keywords');
  const { api } = await import('../src/routes/api.js');
  const { default: express } = await import('express');
  const server = express().use(express.json()).use('/api', api).listen(0, '127.0.0.1');
  server.unref();
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

test('ticked in Review, it is approved as already withdrawn, on the date of the expense', async () => {
  const card = pending('2026-03-01', 80), own = pending('2026-03-02', 50);
  await call('POST', '/expenses/bulk', { ids: [card], action: 'hsa_card', on: true });
  assert.equal((await stats()).reimbursed_total, 0); // nothing counts until it's approved
  await call('POST', '/expenses/bulk', { ids: [card, own], action: 'approve' });
  const s = await stats();
  assert.equal(s.approved_total, 130);
  assert.equal(s.unreimbursed_total, 50);
  assert.equal(row(card).date_reimbursed, '2026-03-01');
  // Correcting the date moves both.
  await call('PATCH', `/expenses/${card}`, { date: '2026-03-05' });
  assert.equal(row(card).date_reimbursed, '2026-03-05');
});

test('it can be undone, and leaves an ordinary withdrawal alone', async () => {
  const a = pending('2026-04-01', 10), b = pending('2026-04-02', 20);
  await call('POST', '/expenses/bulk', { ids: [a], action: 'hsa_card', on: true });
  await call('POST', '/expenses/bulk', { ids: [a], action: 'hsa_card', on: false });
  assert.equal(row(a).reimbursed, 0);
  await call('POST', `/expenses/${b}/approve`, {});
  await call('POST', `/expenses/${b}/reimburse`, { reimbursed: true, date_reimbursed: '2026-06-01' });
  await call('POST', '/expenses/bulk', { ids: [b], action: 'hsa_card', on: false });
  assert.equal(row(b).reimbursed, 1);
  assert.equal(row(b).date_reimbursed, '2026-06-01');
});

test('"Mark as not withdrawn" clears it', async () => {
  const a = pending('2026-05-01', 15);
  await call('PATCH', `/expenses/${a}`, { hsa_card: true });
  await call('POST', `/expenses/${a}/approve`, {});
  await call('POST', `/expenses/${a}/reimburse`, { reimbursed: false });
  assert.equal(row(a).hsa_card, 0);
  assert.equal(row(a).reimbursed, 0);
});

test('an expense added by hand can be marked too', async () => {
  const { id } = await (await call('POST', '/expenses', { date: '2026-07-01', description: 'Glasses', amount: 200, hsa_card: true })).json();
  assert.equal(row(id).reimbursed, 1);
});

test('re-checking a receipt keeps the answer', async () => {
  const { ingestDocument, listJobs } = await import('../src/lib/ingest.js');
  const idle = async () => { for (let i = 0; i < 100 && listJobs().some(j => ['queued', 'extracting', 'triaging'].includes(j.status)); i++) await new Promise(r => setTimeout(r, 50)); };
  await ingestDocument(Buffer.from('Sample Dental\n08/05/2026\nDental cleaning 90.00\nTotal 90.00\n'), { originalName: 'c.txt', mime: 'text/plain', source: 'upload', sourceDetail: {} });
  await idle();
  const first = db.prepare("SELECT * FROM expenses WHERE description LIKE '%cleaning%'").get();
  assert.ok(first);
  await call('POST', '/expenses/bulk', { ids: [first.id], action: 'hsa_card', on: true });
  await call('POST', `/receipts/${first.receipt_id}/retriage`);
  await idle();
  const again = db.prepare('SELECT * FROM expenses WHERE receipt_id = ?').all(first.receipt_id);
  assert.equal(again.length, 1);
  assert.notEqual(again[0].id, first.id);
  assert.equal(again[0].hsa_card, 1);
  assert.equal(again[0].date_reimbursed, again[0].date);
});
