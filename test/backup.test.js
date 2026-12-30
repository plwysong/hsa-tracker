// Backups and restore. Everything runs against a throwaway database and a
// stand-in "iCloud Drive" folder (HSA_ICLOUD_DIR) — never the real one.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync, copyFileSync, readFileSync, truncateSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';

let db, setSetting, getSetting, RECEIPTS_DIR, runBackup, listBackups, restoreBackup, backupFolder;
const ICLOUD = mkdtempSync(path.join(tmpdir(), 'hsa-icloud-'));
const backupsDir = () => path.join(ICLOUD, 'HSA Tracker', 'Backups');

before(async () => {
  process.env.HSA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-test-'));
  process.env.HSA_ICLOUD_DIR = ICLOUD;
  process.env.HSA_DOWNLOAD_MS = '1500';
  ({ db, setSetting, getSetting, RECEIPTS_DIR } = await import('../src/db.js'));
  ({ runBackup, listBackups, restoreBackup, backupFolder } = await import('../src/lib/backup.js'));
  writeFileSync(path.join(RECEIPTS_DIR, 'receipt-a.txt'), 'Sample Pharmacy\nAllergy relief 12.50\n');
  const rid = db.prepare("INSERT INTO receipts (filename, original_name, sha256, source, raw_text, provider, doc_date) VALUES ('receipt-a.txt', 'receipt-a.txt', 'abc123', 'upload', 'x', 'Sample Pharmacy', '2026-10-20')").run().lastInsertRowid;
  db.prepare("INSERT INTO expenses (date, provider, description, amount, status, receipt_id, category) VALUES ('2026-10-20', 'Sample Pharmacy', 'Allergy relief', 12.5, 'approved', ?, 'Pharmacy')").run(rid);
  db.prepare("INSERT INTO audit_log (event, detail) VALUES ('approve', '{}')").run();
  setSetting('anthropic_api_key', 'secret-key-from-this-mac');
});

const expenses = () => db.prepare('SELECT description, amount, status FROM expenses ORDER BY id').all().map(r => ({ ...r }));

test('backups go to iCloud Drive by default', () => {
  assert.equal(backupFolder(), path.join(ICLOUD, 'HSA Tracker'));
});

test('a backup holds the records and receipt files, readable copies, and no secrets', async () => {
  const r = await runBackup();
  assert.equal(r.expenses, 1);
  assert.equal(r.receipts, 1);
  const snap = new DatabaseSync(path.join(backupsDir(), r.file), { readOnly: true });
  assert.equal(snap.prepare("SELECT value FROM settings WHERE key = 'anthropic_api_key'").get().value, '""');
  assert.equal(snap.prepare('SELECT COUNT(*) AS n FROM expenses').get().n, 1);
  snap.close();
  assert.ok(existsSync(path.join(backupsDir(), 'receipt files', 'abc123.txt')));
  const readable = path.join(ICLOUD, 'HSA Tracker', 'Readable copies');
  assert.ok(existsSync(path.join(readable, 'Tax summary.pdf')));
  assert.match(readFileSync(path.join(readable, 'All records.csv'), 'utf8'), /Allergy relief/);
  assert.ok(existsSync(path.join(readable, 'Receipts', '2026-10-20 Sample Pharmacy (#1).txt')));
  assert.ok(existsSync(path.join(ICLOUD, 'HSA Tracker', 'READ ME.txt')));
  assert.equal(readdirSync(backupsDir()).filter(f => f.endsWith('.partial')).length, 0);
  // This Mac still has its key — only the backup copy was blanked.
  assert.equal(getSetting('anthropic_api_key'), 'secret-key-from-this-mac');
});

test('restore brings back records and missing receipt files, keeps this Mac\'s keys, and saves a safety copy first', async () => {
  const [latest] = await listBackups();
  const before = expenses();
  // Things change after the backup: an edit, a new expense, a lost file, a new key.
  db.exec("UPDATE expenses SET amount = 99 WHERE description = 'Allergy relief'");
  db.prepare("INSERT INTO expenses (date, description, amount, status) VALUES ('2026-10-21', 'Added later', 5, 'pending_review')").run();
  rmSync(path.join(RECEIPTS_DIR, 'receipt-a.txt'));
  setSetting('anthropic_api_key', 'newer-key-on-this-mac');
  await new Promise(r => setTimeout(r, 1100)); // snapshot names are per-second

  const r = await restoreBackup(path.join(ICLOUD, 'HSA Tracker'), latest.file);
  assert.deepEqual(expenses(), before);
  assert.equal(r.missingFiles, 0);
  assert.ok(existsSync(path.join(RECEIPTS_DIR, 'receipt-a.txt')));
  assert.equal(getSetting('anthropic_api_key'), 'newer-key-on-this-mac');
  const safety = (await listBackups()).filter(b => b.beforeRestore);
  assert.equal(safety.length, 1);
  assert.equal(safety[0].receipts, 1);
});

test('a backup from an older version (missing a newer column) still restores', async () => {
  const [latest] = (await listBackups()).filter(b => !b.beforeRestore);
  const old = latest.file.replace('.db', '').replace(/(\d{6})$/, '000000') + '.db';
  copyFileSync(path.join(backupsDir(), latest.file), path.join(backupsDir(), old));
  const conn = new DatabaseSync(path.join(backupsDir(), old));
  conn.exec('ALTER TABLE expenses DROP COLUMN triage_engine');
  conn.close();
  await restoreBackup(path.join(ICLOUD, 'HSA Tracker'), old);
  assert.equal(expenses().length, 1);
  assert.equal(db.prepare('SELECT triage_engine FROM expenses').get().triage_engine, null);
});

// A named pipe stands in for a file iCloud hasn't downloaded: opening it waits until data arrives.
const asStillDownloading = p => { rmSync(p, { force: true }); execFileSync('mkfifo', [p]); };

test('listing backups never waits for a file that is still in iCloud', async () => {
  const mine = await runBackup({ plain: false });
  asStillDownloading(path.join(backupsDir(), mine.file));
  // Made on another Mac, and only in the cloud: it has a size, but nothing stored here.
  const elsewhere = 'HSA-backup-2019-01-01-000000.db';
  writeFileSync(path.join(backupsDir(), elsewhere), '');
  truncateSync(path.join(backupsDir(), elsewhere), 50_000_000);
  const list = await listBackups();
  const a = list.find(b => b.file === mine.file), b = list.find(x => x.file === elsewhere);
  assert.deepEqual([a.expenses, a.receipts], [mine.expenses, mine.receipts]);
  assert.deepEqual([b.inCloud, b.expenses, b.receipts], [true, null, null]);
  rmSync(path.join(backupsDir(), mine.file));
  rmSync(path.join(backupsDir(), elsewhere));
});

test('a restore waits for a slow download without freezing the app', async () => {
  const [latest] = (await listBackups()).filter(b => !b.beforeRestore);
  const src = path.join(backupsDir(), latest.file);
  const bytes = readFileSync(src);
  asStillDownloading(src);
  let ticks = 0;
  const pulse = setInterval(() => ticks++, 20);
  const restore = restoreBackup(path.join(ICLOUD, 'HSA Tracker'), latest.file);
  await assert.rejects(restoreBackup(path.join(ICLOUD, 'HSA Tracker'), latest.file), /already running/);
  await new Promise(r => setTimeout(r, 300));
  await writeFile(src, bytes); // the download arrives
  await restore;
  clearInterval(pulse);
  assert.ok(ticks >= 5, `the app kept running while it waited (${ticks} ticks)`);
  assert.equal(expenses().length, 1);
  rmSync(src);
  writeFileSync(src, bytes);
});

test('a download that never arrives changes nothing, and a later restore still works', async () => {
  const [latest] = (await listBackups()).filter(b => !b.beforeRestore);
  const src = path.join(backupsDir(), latest.file);
  const bytes = readFileSync(src);
  const records = expenses(), files = readdirSync(backupsDir()).length;
  asStillDownloading(src);
  await assert.rejects(restoreBackup(path.join(ICLOUD, 'HSA Tracker'), latest.file), /still downloading/);
  assert.deepEqual(expenses(), records);
  assert.equal(readdirSync(backupsDir()).length, files); // not even a safety copy was needed
  await writeFile(src, bytes); // lets the abandoned read finish
  rmSync(src);
  writeFileSync(src, bytes);
  await restoreBackup(path.join(ICLOUD, 'HSA Tracker'), latest.file);
  assert.deepEqual(expenses(), records);
});

test('older backups are thinned, not pushed out: the newest 30, one a day, one a month', async () => {
  const at = n => `HSA-backup-${n}.db`;
  const mine = () => readdirSync(backupsDir()).filter(f => f.startsWith('HSA-backup-') && !f.includes('before-restore'));
  for (const f of mine()) rmSync(path.join(backupsDir(), f));
  for (const n of ['2019-03-05-080000', '2019-03-20-080000', '2020-01-01-070000', '2020-01-02-070000']) writeFileSync(path.join(backupsDir(), at(n)), '');
  for (let i = 0; i < 35; i++) writeFileSync(path.join(backupsDir(), at(`2020-01-03-00${String(i).padStart(2, '0')}00`)), ''); // a burst in one day
  await runBackup({ plain: false });
  const left = mine();
  assert.equal(left.filter(f => f.includes('2020-01-03')).length, 29); // with today's, the newest 30
  for (const n of ['2019-03-05-080000', '2019-03-20-080000', '2020-01-01-070000', '2020-01-02-070000']) assert.ok(left.includes(at(n)), n);
  for (let d = 1; d <= 28; d++) for (const m of ['02', '03', '04']) writeFileSync(path.join(backupsDir(), at(`2020-${m}-${String(d).padStart(2, '0')}-090000`)), '');
  await runBackup({ plain: false });
  assert.deepEqual(mine().filter(f => f < at('2020-02-20')).sort(), [at('2019-03-20-080000'), at('2020-01-03-003400')]); // past two months: one a month
  assert.ok(readdirSync(backupsDir()).some(f => f.includes('before-restore')));
});

test('nothing to back up to when iCloud Drive is off and no folder was chosen', async () => {
  setSetting('backup_dir', '');
  rmSync(ICLOUD, { recursive: true, force: true }); // the stand-in iCloud Drive "turned off"
  assert.equal(backupFolder(), '');
  await assert.rejects(runBackup(), /iCloud Drive isn't turned on/);
  mkdirSync(ICLOUD, { recursive: true });
});
