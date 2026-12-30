// What kind of file a receipt is, and how to read or show it — so nobody has to convert one.
// The kind comes from the file's contents first (phones and websites often get the name
// wrong), then its name. Conversions use tools that come with every Mac (sips, textutil,
// tiffutil, unzip) on temporary copies: the stored receipt is never changed.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const LIMITS = { timeout: 60000, maxBuffer: 60 * 1024 * 1024 };

const extOf = name => path.extname(name || '').slice(1).toLowerCase();
const RAW = 'dng cr2 cr3 crw nef nrw arw srf sr2 raf orf rw2 pef srw 3fr fff iiq rwl raw dcr erf mrw mos'.split(' ');
const PHOTO = [...RAW, ...'heic heif heics avif avci jp2 j2k jpf jxl psd tga ico icns svg pict pct exr dcm mpo pbm pgm ppm'.split(' ')];
const WORD = ['doc', 'docx', 'docm', 'dotx', 'odt', 'rtf', 'webarchive'];
const TEXT = 'txt text csv tsv md log json xml'.split(' ');
// For email, where attachments also include calendar invites, signatures and logos.
const RECEIPT_EXTS = new Set(['pdf', 'jpg', 'jpeg', 'jfif', 'png', 'webp', 'bmp', 'gif', 'tif', 'tiff', ...PHOTO, ...WORD,
  'xlsx', 'xlsm', 'pages', 'numbers', 'txt', 'csv', 'eml', 'html', 'htm'].filter(x => !['svg', 'ico', 'icns'].includes(x)));

/** Whether an email attachment is worth taking in as a receipt. */
export function isReceiptAttachment(mime, name = '') {
  return RECEIPT_EXTS.has(extOf(name)) || mime === 'application/pdf' || /^image\/(?!svg|x-icon|vnd)/i.test(mime || '');
}

/** { kind, mime } — kind is pdf | image | photo | tiff | word | sheet | iwork | email | html | text | unknown. */
export function identify(buffer, mime = '', name = '') {
  const ext = extOf(name);
  const head = buffer.subarray(0, 1024).toString('latin1');
  const is = (kind, type = mime) => ({ kind, mime: type || 'application/octet-stream' });

  if (head.includes('%PDF-')) return is('pdf', 'application/pdf');
  if (head.startsWith('\xff\xd8\xff')) return is('image', 'image/jpeg');
  if (head.startsWith('\x89PNG')) return is('image', 'image/png');
  if (head.startsWith('GIF8')) return is('image', 'image/gif');
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return is('image', 'image/webp');
  if (head.startsWith('BM') && buffer.length > 26 && buffer.readUInt32LE(6) === 0) return is('image', 'image/bmp');
  if (head.slice(4, 8) === 'ftyp') {
    const brands = head.slice(8, buffer.readUInt32BE(0));
    if (/avif|avis/.test(brands)) return is('photo', 'image/avif');
    if (/hei[cxms]|hev[cx]|mif1|msf1|avci/.test(brands)) return is('photo', 'image/heic');
    if (/crx /.test(brands)) return is('photo', 'image/x-canon-cr3');
    return is('unknown'); // a video
  }
  if (/^(II\*\0|MM\0\*)/.test(head)) return RAW.includes(ext) ? is('photo', `image/x-${ext}`) : is('tiff', 'image/tiff');
  if (head.startsWith('{\\rtf')) return is('word', 'application/rtf');
  if (head.startsWith('PK\x03\x04')) {
    if (['docx', 'docm', 'dotx', 'odt'].includes(ext) || /wordprocessingml|opendocument\.text/.test(mime)) return is('word');
    if (['xlsx', 'xlsm'].includes(ext) || /spreadsheetml/.test(mime)) return is('sheet');
    if (['pages', 'numbers', 'key'].includes(ext) || /iwork|apple\.(pages|numbers|keynote)/.test(mime)) return is('iwork');
    return is('unknown');
  }
  if (head.startsWith('\xd0\xcf\x11\xe0')) return ext === 'doc' || mime === 'application/msword' ? is('word') : is('unknown');
  if (ext === 'webarchive' && head.startsWith('bplist')) return is('word', 'application/x-webarchive');
  if (ext === 'svg' || mime === 'image/svg+xml') return is('photo', 'image/svg+xml');
  if (PHOTO.includes(ext)) return is('photo', /^image\//.test(mime) ? mime : `image/x-${ext}`);

  // What's left is either writing, or something no tool here can open.
  if (!looksLikeText(buffer)) return /^image\//.test(mime) ? is('photo') : is('unknown');
  if (ext === 'eml' || mime === 'message/rfc822') return is('email', 'message/rfc822');
  if (ext === 'html' || ext === 'htm' || mime === 'text/html' || /^\s*(<!doctype html|<html)/i.test(head)) return is('html', 'text/html');
  if (TEXT.includes(ext) || /^text\//.test(mime) || !ext || !/^(application|image|video|audio)\//.test(mime)) return is('text', /^text\//.test(mime) ? mime : 'text/plain');
  return is('unknown');
}

function looksLikeText(buffer) {
  if (/^(\xff\xfe|\xfe\xff)/.test(buffer.subarray(0, 2).toString('latin1'))) return true; // UTF-16
  return !buffer.subarray(0, 4096).includes(0);
}

/** Text in whichever encoding it was saved in (spreadsheets often export UTF-16 or Windows text). */
export function decodeText(buffer) {
  const bom = buffer.subarray(0, 2).toString('hex');
  if (bom === 'fffe') return new TextDecoder('utf-16le').decode(buffer);
  if (bom === 'feff') return new TextDecoder('utf-16be').decode(buffer);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
}

/** An error whose message is written for the user, saying what to do next. */
export const plainError = message => Object.assign(new Error(message), { forUser: true });
export const CANT_OPEN = "This kind of file can't be opened here. Open it in its own app, choose File › Print › Save as PDF and add that — or add the expense by hand.";
export const LOCKED = 'This PDF is locked with a password. Open it in Preview, choose File › Export as PDF without a password and add that — or add the expense by hand.';

async function withFile(buffer, ext, fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'hsa-convert-'));
  try {
    const file = path.join(dir, `in.${ext}`);
    await writeFile(file, buffer);
    return await fn(file, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function sips(file, dir) {
  const out = path.join(dir, 'out.jpg');
  await run('/usr/bin/sips', ['-s', 'format', 'jpeg', file, '--out', out], LIMITS);
  return readFile(out);
}

/** Any photo format as a JPEG. */
export const photoToJpeg = (buffer, name) => withFile(buffer, /^[a-z0-9]+$/.test(extOf(name)) ? extOf(name) : 'heic', sips);

/** Every page of a TIFF scan or fax, as JPEGs. */
export const tiffPages = (buffer, max = 20) => withFile(buffer, 'tiff', async (file, dir) => {
  const pages = [];
  const { stdout } = await run('/usr/bin/tiffutil', ['-info', file], LIMITS);
  const count = Math.min(max, (stdout.match(/^Directory at/gm) || []).length || 1);
  if (count === 1) return [await sips(file, dir)];
  for (let i = 0; i < count; i++) {
    const page = path.join(dir, 'page.tiff');
    await run('/usr/bin/tiffutil', ['-extract', String(i), file, '-out', page], LIMITS);
    pages.push(await sips(page, dir));
  }
  return pages;
});

// -noload: a document must not reach out to the internet when it's opened.
const textutil = (buffer, name, format) => withFile(buffer, WORD.includes(extOf(name)) ? extOf(name) : 'rtf', async file =>
  (await run('/usr/bin/textutil', ['-convert', format, '-noload', '-encoding', 'UTF-8', '-stdout', file], LIMITS)).stdout);
export const wordText = (buffer, name) => textutil(buffer, name, 'txt');

const unzip = async (file, entry) => (await run('/usr/bin/unzip', ['-p', file, entry], { ...LIMITS, encoding: 'buffer' })).stdout;

/** Pictures inside a Word or OpenDocument file: a receipt is often a photo pasted into one. */
export async function wordPictures(buffer) {
  if (buffer.subarray(0, 2).toString('latin1') !== 'PK') return [];
  return withFile(buffer, 'zip', async file => {
    const { stdout } = await run('/usr/bin/unzip', ['-Z1', file], LIMITS);
    const names = stdout.split('\n').filter(n => /^(word\/media|Pictures)\/[\w.-]+\.(png|jpe?g|gif|bmp|webp)$/i.test(n)).slice(0, 10);
    const pictures = [];
    for (const n of names) pictures.push(await unzip(file, n));
    return pictures;
  });
}

/** The page picture Pages and Numbers store inside their files. */
export const iworkPreview = buffer => withFile(buffer, 'zip', async file => {
  try { return await unzip(file, 'preview.jpg'); }
  catch { throw plainError(CANT_OPEN); }
});

const unxml = s => s.replace(/<[^>]+>/g, '').replace(/&#(x?)([0-9a-f]+);/gi, (m, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const texts = xml => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unxml(m[1])).join('');

/** An Excel file's rows: [[cell, …], …], with dates written as dates. */
export const sheetRows = buffer => withFile(buffer, 'zip', async file => {
  const read = async entry => { try { return (await unzip(file, entry)).toString('utf8'); } catch { return ''; } };
  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const styles = await read('xl/styles.xml');
  const custom = new Map([...styles.matchAll(/<numFmt\s[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].map(m => [Number(m[1]), m[2].replace(/&quot;.*?&quot;|\[[^\]]*\]/g, '')]));
  const isDate = [...(styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/)?.[0] || '').matchAll(/<xf\s[^>]*?numFmtId="(\d+)"/g)]
    .map(m => Number(m[1])).map(id => (id >= 14 && id <= 17) || id === 22 || /[dy]/i.test(custom.get(id) || ''));
  const { stdout } = await run('/usr/bin/unzip', ['-Z1', file], LIMITS);
  const sheets = stdout.split('\n').filter(n => /^xl\/worksheets\/\w+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const rows = [];
  for (const s of sheets) {
    for (const [, row] of (await read(s)).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [...row.matchAll(/<c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attrs, body = '']) => {
        const type = attrs.match(/\st="(\w+)"/)?.[1];
        if (type === 'inlineStr') return texts(body);
        const v = unxml(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] || '');
        if (type === 's') return shared[Number(v)] ?? '';
        if (v && !type && isDate[Number(attrs.match(/\ss="(\d+)"/)?.[1])]) return new Date(Math.round((Number(v) - 25569) * 86400e3)).toISOString().slice(0, 10);
        return v && (!type || type === 'n') ? String(Number(Number(v).toFixed(6))) : v; // 12.990000000000002 → 12.99
      });
      if (cells.some(Boolean)) rows.push(cells);
    }
  }
  return rows;
});

// ---------- Showing a receipt ----------
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = body => `<!doctype html><meta charset="utf-8"><style>body{font:14px/1.5 -apple-system,sans-serif;margin:20px;color:#222;background:#fff;overflow-wrap:anywhere}
img{max-width:100%}table{border-collapse:collapse}td{border:1px solid #ddd;padding:4px 8px}pre{white-space:pre-wrap;font:inherit}hr{border:0;border-top:1px solid #ddd}</style>${body}`;
const picture = b => { const { kind, mime } = identify(b); return kind === 'image' ? `<p><img src="data:${mime};base64,${b.toString('base64')}"></p>` : ''; };

async function pagesToPdf(pages) {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ autoFirstPage: false });
  const chunks = [];
  const done = new Promise((resolve, reject) => { doc.on('data', c => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  for (const p of pages) {
    const img = doc.openImage(p);
    const scale = 612 / img.width;
    doc.addPage({ size: [612, img.height * scale], margin: 0 }).image(img, 0, 0, { width: 612 });
  }
  doc.end();
  return done;
}

async function emailPage(buffer) {
  const { simpleParser } = await import('mailparser');
  const m = await simpleParser(buffer);
  const others = m.attachments.filter(a => !a.related);
  return page(`<p><strong>${esc(m.subject || '(no subject)')}</strong><br>From: ${esc(m.from?.text)}<br>${esc(m.date?.toLocaleString())}</p>
    ${others.length ? `<p>Attached: ${others.map(a => esc(a.filename || a.contentType)).join(', ')}</p>` : ''}<hr>${m.html || `<pre>${esc(m.text)}</pre>`}${others.map(a => picture(a.content)).join('')}`);
}

async function build(buffer, mime, name) {
  const { kind, mime: type } = identify(buffer, mime, name);
  const html = body => ({ type: 'text/html; charset=utf-8', body, made: true });
  const jpeg = body => ({ type: 'image/jpeg', body });
  switch (kind) {
    case 'pdf': case 'image': case 'html': return { type, body: buffer };
    case 'photo': return jpeg(await photoToJpeg(buffer, name));
    case 'tiff': { const pages = await tiffPages(buffer); return pages.length > 1 ? { type: 'application/pdf', body: await pagesToPdf(pages) } : jpeg(pages[0]); }
    case 'word': return html(page((await textutil(buffer, name, 'html')).replace(/<img\b[^>]*>/gi, '') + (await wordPictures(buffer)).map(picture).join('')));
    case 'sheet': return html(page(`<table>${(await sheetRows(buffer)).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`));
    case 'iwork': return jpeg(await iworkPreview(buffer));
    case 'email': return html(await emailPage(buffer));
    case 'text': return { type: 'text/plain; charset=utf-8', body: decodeText(buffer) };
    default: return html(page(`<p>${esc(CANT_OPEN)}</p>`));
  }
}

const KEEP = 10; // recent ones stay in memory, so going back and forth between receipts is instant
const views = new Map();
/** Something the app's window can draw for any stored receipt: { type, body, made }. Never rejects for a bad file. */
export function viewable(file, mime, name) {
  let v = views.get(file);
  views.delete(file);
  if (!v) {
    v = readFile(file).then(b => build(b, mime, name)).catch(err => {
      views.delete(file);
      if (err.code === 'ENOENT' && err.path === file) throw err;
      console.error('Showing a receipt:', err.message);
      return { type: 'text/html; charset=utf-8', body: page('<p>This file is saved, but it can\'t be shown here. It may be damaged. You can still download it.</p>'), made: true };
    });
  }
  views.set(file, v);
  if (views.size > KEEP) views.delete(views.keys().next().value);
  return v;
}
/** A deleted receipt's name can be used again, so forget what it looked like. */
export const forgetView = file => views.delete(file);
