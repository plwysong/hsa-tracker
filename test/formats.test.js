// Any common receipt format is accepted, read and shown without converting it first.
// The files are made here from one made-up receipt, with the Mac's own tools.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const LINES = ['SAMPLE PHARMACY', 'Date: 06/12/2026', 'Ibuprofen 200mg  $13.45', 'Total paid  $13.45'];
const dir = mkdtempSync(path.join(tmpdir(), 'hsa-formats-'));
const f = n => path.join(dir, n);
const sips = (format, out, from = 'r.png') => execFileSync('/usr/bin/sips', ['-s', 'format', format, f(from), '--out', f(out)], { stdio: 'ignore' });
const zip = (name, files) => {
  const d = f(`${name}-parts`);
  for (const [p, body] of Object.entries(files)) { mkdirSync(path.dirname(path.join(d, p)), { recursive: true }); writeFileSync(path.join(d, p), body); }
  execFileSync('/usr/bin/zip', ['-qr', f(name), '.'], { cwd: d });
};
const mac = { skip: process.platform !== 'darwin' };
let db, base, extractText, identify;

function drawing(lines) {
  const c = createCanvas(1000, 700), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 1000, 700); g.fillStyle = '#000'; g.font = '40px Helvetica';
  lines.forEach((l, i) => g.fillText(l, 60, 100 + i * 80));
  return c;
}
let createCanvas;

before(async () => {
  process.env.HSA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-test-'));
  process.env.HSA_ICLOUD_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-icloud-'));
  process.env.HSA_PDF_SERVICES_DIR = mkdtempSync(path.join(tmpdir(), 'hsa-pdfservices-'));
  let setSetting;
  ({ db, setSetting } = await import('../src/db.js'));
  setSetting('ai_provider', 'keywords');
  ({ extractText } = await import('../src/lib/extract.js'));
  ({ identify } = await import('../src/lib/formats.js'));
  const { api } = await import('../src/routes/api.js');
  const { default: express } = await import('express');
  const server = express().use(express.json()).use('/api', api).listen(0, '127.0.0.1');
  server.unref();
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
  if (process.platform !== 'darwin') return;

  ({ createCanvas } = await import('@napi-rs/canvas'));
  const c = drawing(LINES);
  writeFileSync(f('r.png'), c.toBuffer('image/png'));
  writeFileSync(f('r.webp'), c.toBuffer('image/webp'));
  writeFileSync(f('page2.png'), drawing(['SECOND PAGE', 'Order 445566']).toBuffer('image/png'));
  for (const x of ['jpeg', 'heic', 'avif', 'jp2', 'gif', 'bmp', 'psd', 'tga', 'tiff', 'pdf']) sips(x, `r.${x}`);
  sips('tiff', 'page2.tiff', 'page2.png');
  execFileSync('/usr/bin/tiffutil', ['-cat', f('r.tiff'), f('page2.tiff'), '-out', f('scan.tiff')], { stdio: 'ignore' });
  writeFileSync(f('r.html'), `<p>${LINES.join('<br>')}</p>`);
  for (const x of ['docx', 'doc', 'odt', 'rtf', 'webarchive']) execFileSync('/usr/bin/textutil', ['-convert', x, f('r.html'), '-output', f(`r.${x}`)]);
  writeFileSync(f('r.txt'), LINES.join('\n'));
  writeFileSync(f('r.csv'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(LINES.join('\r\n'), 'utf16le')]));
  writeFileSync(f('r.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700"><rect width="1000" height="700" fill="#fff"/>${LINES.map((l, i) => `<text x="60" y="${100 + i * 80}" font-family="Helvetica" font-size="40">${l}</text>`).join('')}</svg>`);
  writeFileSync(f('r.eml'), `From: Shop <shop@example.com>\r\nSubject: Your receipt\r\nContent-Type: text/html\r\n\r\n<script>x</script><p>${LINES.join('<br>')}</p>`);
  zip('r.pages', { 'preview.jpg': readFileSync(f('r.jpeg')), 'Index/Document.iwa': 'x' });
  zip('photo.docx', { '[Content_Types].xml': readFileSync(f('r.docx')).length ? execFileSync('/usr/bin/unzip', ['-p', f('r.docx'), '\\[Content_Types\\].xml']) : '',
    '_rels/.rels': execFileSync('/usr/bin/unzip', ['-p', f('r.docx'), '_rels/.rels']),
    'word/document.xml': '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>',
    'word/media/image1.png': readFileSync(f('r.png')) });
  zip('r.xlsx', {
    'xl/sharedStrings.xml': '<sst><si><t>SAMPLE PHARMACY</t></si><si><r><t>Ibuprofen </t></r><r><t>200mg &amp; more</t></r></si></sst>',
    'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"><v>46185</v></c><c r="C1"/></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" s="0"><v>13.450000000000001</v></c></row></sheetData></worksheet>',
  });
});

const READABLE = ['r.png', 'r.jpeg', 'r.webp', 'r.gif', 'r.bmp', 'r.heic', 'r.avif', 'r.jp2', 'r.psd', 'r.tga', 'r.svg', 'r.tiff', 'r.pdf',
  'r.docx', 'r.doc', 'r.odt', 'r.rtf', 'r.webarchive', 'photo.docx', 'r.pages', 'r.xlsx', 'r.html', 'r.txt', 'r.csv', 'r.eml'];

for (const name of READABLE) {
  test(`${name} is read`, mac, async () => {
    const { text } = await extractText(readFileSync(f(name)), '', name);
    assert.match(text, /SAMPLE PHARMACY/i);
    assert.match(text, /13\.45/);
  });
}

test('the contents decide, not the name', mac, async () => {
  assert.equal(identify(readFileSync(f('r.heic')), 'image/jpeg', 'IMG_1.JPG').mime, 'image/heic');
  assert.match((await extractText(readFileSync(f('r.pdf')), 'application/octet-stream', 'download')).text, /13\.45/);
});

test('every page of a scan is read', mac, async () => {
  const { text } = await extractText(readFileSync(f('scan.tiff')), 'image/tiff', 'scan.tiff');
  assert.match(text, /13\.45/);
  assert.match(text, /445566/);
});

test('Excel dates are written as dates', mac, async () => {
  assert.match((await extractText(readFileSync(f('r.xlsx')), '', 'r.xlsx')).text, /2026-06-12/);
});

async function upload(name, body = readFileSync(f(name))) {
  const form = new FormData();
  form.append('files', new Blob([body]), name);
  const { jobs: [job] } = await (await fetch(`${base}/upload`, { method: 'POST', body: form })).json();
  for (let i = 0; i < 1000; i++) {
    const j = (await (await fetch(`${base}/jobs`)).json()).find(x => x.id === job.id);
    if (!j || !['queued', 'extracting', 'triaging'].includes(j.status)) return j || job;
    await new Promise(r => setTimeout(r, 20));
  }
}
const show = id => fetch(`${base}/receipts/${id}/file`);

test('every format is shown as something the window can draw, and downloads as the original', mac, async () => {
  const want = { 'r.heic': 'image/jpeg', 'r.avif': 'image/jpeg', 'r.tiff': 'image/jpeg', 'scan.tiff': 'application/pdf', 'r.pages': 'image/jpeg', 'r.png': 'image/png',
    'r.pdf': 'application/pdf', 'r.docx': 'text/html', 'photo.docx': 'text/html', 'r.xlsx': 'text/html', 'r.eml': 'text/html', 'r.csv': 'text/plain', 'r.txt': 'text/plain' };
  for (const [name, type] of Object.entries(want)) {
    const job = await upload(name);
    const res = await show(job.receiptId);
    assert.equal(res.headers.get('content-type').split(';')[0], type, name);
    assert.match(res.headers.get('content-disposition'), /^inline/);
    if (type !== 'application/pdf') assert.match(res.headers.get('content-security-policy'), /sandbox/, name);
    const body = Buffer.from(await res.arrayBuffer());
    if (type === 'image/jpeg') assert.equal(body.subarray(0, 3).toString('hex'), 'ffd8ff', name);
    if (name === 'photo.docx') assert.match(body.toString(), /data:image\/png/);
    if (name === 'r.eml') assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
    const original = Buffer.from(await (await fetch(`${base}/receipts/${job.receiptId}/file?download=1`)).arrayBuffer());
    assert.ok(original.equals(readFileSync(f(name))), `${name} downloads unchanged`);
  }
});

test('a file nothing can open is kept, says what to do, and still opens to a message', async () => {
  const job = await upload('mystery.bin', Buffer.from([0, 1, 2, 0, 9]));
  assert.match(job.detail, /Saved in Review.*Save as PDF/);
  const r = (await (await fetch(`${base}/receipts`)).json()).find(x => x.id === job.receiptId);
  assert.match(r.extract_help, /Save as PDF/);
  assert.match(await (await show(r.id)).text(), /Save as PDF/);
});

test('a damaged photo shows a message instead of failing', mac, async () => {
  const job = await upload('broken.heic', readFileSync(f('r.heic')).subarray(0, 400));
  assert.match(await (await show(job.receiptId)).text(), /can't be shown here/);
});

test('an empty file is refused', async () => {
  assert.match((await upload('empty.pdf', '')).detail, /empty/);
});

test('approving a look-alike says which purchases match and gives their receipts', async () => {
  db.exec('DELETE FROM expenses');
  const ids = ['a', 'b'].map(n => {
    const r = db.prepare("INSERT INTO receipts (filename, original_name, mime, sha256, source) VALUES (?, ?, 'image/heic', ?, 'upload')").run(`${n}.heic`, `${n}.HEIC`, n).lastInsertRowid;
    return Number(db.prepare("INSERT INTO expenses (date, provider, category, description, amount, status, receipt_id, order_ref) VALUES ('2026-06-12', 'Sample Pharmacy', 'Pharmacy', 'Tablets', 35.1, 'pending_review', ?, '1001')").run(r).lastInsertRowid);
  });
  const res = await fetch(`${base}/expenses/bulk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: [ids[0]], action: 'approve' }) });
  assert.equal(res.status, 409);
  assert.deepEqual((await res.json()).pairs, [{ id: ids[0], other: ids[1] }]);
  const { duplicates: [d] } = await (await fetch(`${base}/expenses/${ids[0]}`)).json();
  assert.equal(d.receipt_mime, 'image/heic');
  assert.equal(d.receipt_name, 'b.HEIC');
  assert.equal(d.order_ref, '1001');
});

test('outside the installed app, updating falls back to the download', async () => {
  assert.equal((await (await fetch(`${base}/update`)).json()).canUpdate, false);
  assert.equal((await fetch(`${base}/update/start`, { method: 'POST' })).status, 400);
});
