// Home's two settings: the tax rate behind "income tax saved", and hiding "What happens next?".
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

let base, db;
const settings = async () => (await fetch(base + '/settings')).json();
const save = body => fetch(base + '/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

before(async () => {
  process.env.HSA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-test-'));
  process.env.HSA_ICLOUD_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-icloud-'));
  process.env.HSA_PDF_SERVICES_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-pdfservices-'));
  ({ db } = await import('../src/db.js'));
  const { api } = await import('../src/routes/api.js');
  const { default: express } = await import('express');
  const server = express().use(express.json()).use('/api', api).listen(0, '127.0.0.1');
  server.unref();
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

test('no tax rate is assumed until one is chosen; it can be changed and cleared', async () => {
  assert.ok(!(await settings()).tax_rate);
  assert.equal((await save({ tax_rate: 24 })).status, 200);
  assert.equal((await settings()).tax_rate, 24);
  assert.equal((await save({ tax_rate: 99 })).status, 400);
  assert.equal((await settings()).tax_rate, 24);
  await save({ tax_rate: '' });
  assert.ok(!(await settings()).tax_rate);
});

test('hiding "What happens next?" is remembered', async () => {
  assert.ok(!(await settings()).next_steps_hidden);
  await save({ next_steps_hidden: true });
  assert.equal((await settings()).next_steps_hidden, true);
});

test("Home's sum works out even when a record-only expense was paid back", async () => {
  await save({ hsa_established: '2025-01-01' });
  const add = db.prepare("INSERT INTO expenses (date, provider, description, amount, status, reimbursed) VALUES (?, 'Sample Clinic', 'Visit', ?, 'approved', ?)");
  add.run('2026-01-05', 100, 0);
  add.run('2026-02-05', 40, 1);
  add.run('2024-02-05', 25, 1); // before the HSA: never part of the counted total
  const s = await (await fetch(base + '/stats')).json();
  assert.equal(s.approved_total, 140);
  assert.equal(s.unreimbursed_total, 100);
  assert.equal(s.record_only_reimbursed_count, 1);
});
