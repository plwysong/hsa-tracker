// Document text extraction: PDF text layer via pdfjs, OCR fallback via tesseract.js.
// formats.js says what kind of file it is and converts the ones these can't read directly.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { identify, isReceiptAttachment, photoToJpeg, tiffPages, wordText, wordPictures, iworkPreview, sheetRows, decodeText, plainError, CANT_OPEN, LOCKED } from './formats.js';

/** Readable text from an HTML document or email body: styles/scripts dropped, tags collapsed. */
export function htmlToText(html) {
  return String(html || '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]{2,}/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

export async function extractPdfText(buffer) {
  const doc = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const parts = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    // Group items by line (y position) so amounts stay next to their descriptions
    const lines = new Map();
    for (const item of content.items) {
      if (!item.str) continue;
      const y = Math.round(item.transform[5]);
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y).push({ x: item.transform[4], str: item.str });
    }
    const sorted = [...lines.entries()].sort((a, b) => b[0] - a[0]);
    for (const [, items] of sorted) {
      items.sort((a, b) => a.x - b.x);
      parts.push(items.map(i => i.str).join(' ').trim());
    }
    parts.push('');
  }
  await doc.destroy();
  return parts.join('\n').trim();
}

/** Rasterize the first pages of a scanned PDF and OCR them. */
async function ocrPdf(buffer, maxPages = 3) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const doc = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const parts = [];
  const pages = Math.min(doc.numPages, maxPages);
  for (let i = 1; i <= pages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = createCanvas(viewport.width, viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    parts.push(await ocrImage(canvas.toBuffer('image/png')));
  }
  await doc.destroy();
  return parts.join('\n');
}

// The English model ships with the app (@tesseract.js-data/eng) so OCR never
// downloads anything. 4.0.0_best_int is the variant tesseract.js requests for
// its default LSTM-only mode.
//
// tesseract.js decides whether `langPath` is a URL or a directory by sniffing
// its environment, and inside Electron (even in a worker thread) it reports
// "electron", treats the path as a URL, and hands it to node-fetch — which
// throws "Only absolute URLs are supported". Its cache lookup, however, is a
// plain file read in every environment, so we stage the bundled model under
// the exact name the cache expects (`eng.traineddata`; gzip is auto-detected)
// and load it via `cachePath` in read-only mode.
let ocrModelDir = null;
async function ensureOcrModel() {
  if (ocrModelDir) return ocrModelDir;
  const { createRequire } = await import('node:module');
  const path = await import('node:path');
  const os = await import('node:os');
  const fs = await import('node:fs/promises');
  const src = path.join(
    path.dirname(createRequire(import.meta.url).resolve('@tesseract.js-data/eng/package.json')),
    '4.0.0_best_int', 'eng.traineddata.gz');
  const dir = path.join(os.tmpdir(), 'hsa-tracker-ocr');
  const dest = path.join(dir, 'eng.traineddata');
  const want = (await fs.stat(src)).size;
  const have = await fs.stat(dest).then((s) => s.size).catch(() => -1);
  if (have !== want) {
    await fs.mkdir(dir, { recursive: true });
    await fs.copyFile(src, dest);
  }
  ocrModelDir = dir;
  return dir;
}

export async function ocrImage(buffer) {
  const { createWorker } = await import('tesseract.js');
  const cachePath = await ensureOcrModel();
  // Without an errorHandler, tesseract.js rethrows worker failures as an
  // uncaught exception — which takes down the whole app. Route them into a
  // rejection instead so the upload fails with a message and nothing else.
  let failWorker;
  const failed = new Promise((_, reject) => { failWorker = reject; });
  const errorHandler = (err) => failWorker(new Error(`OCR failed: ${err}`));
  const worker = await Promise.race([
    createWorker('eng', undefined, { cachePath, cacheMethod: 'readOnly', gzip: true, errorHandler }),
    failed,
  ]);
  try {
    const { data } = await Promise.race([worker.recognize(buffer), failed]);
    return (data.text || '').trim();
  } finally {
    await worker.terminate();
  }
}

/** Reads several pictures (scan pages, photos in a document) as one text. */
async function ocrAll(pictures) {
  const parts = [];
  for (const p of pictures) parts.push(await ocrImage(p));
  return parts.join('\n').trim();
}

/**
 * Extract text from a receipt document of any kind.
 * Returns { text, method }, e.g. 'pdf-text' | 'pdf-ocr' | 'ocr' | 'word' | 'plain'.
 */
export async function extractText(buffer, mime, filename = '') {
  switch (identify(buffer, mime, filename).kind) {
    case 'pdf': {
      let text;
      try { text = await extractPdfText(buffer); }
      catch (err) { throw err.name === 'PasswordException' ? plainError(LOCKED) : err; }
      if (text.length >= 30) return { text, method: 'pdf-text' };
      // Scanned PDFs have no text layer — rasterize the first pages and OCR them.
      try {
        const ocrText = await ocrPdf(buffer);
        if (ocrText.trim().length >= 30) return { text: ocrText, method: 'pdf-ocr' };
      } catch { /* rasterization unavailable — fall through with what we have */ }
      return { text, method: 'pdf-text-sparse' };
    }
    case 'image': return { text: await ocrImage(buffer), method: 'ocr' };
    case 'photo': return { text: await ocrImage(await photoToJpeg(buffer, filename)), method: 'ocr' };
    case 'tiff': return { text: await ocrAll(await tiffPages(buffer)), method: 'ocr' };
    case 'iwork': return { text: await ocrImage(await iworkPreview(buffer)), method: 'ocr' };
    case 'word': {
      const text = (await wordText(buffer, filename)).replace(/\ufffc/g, '').trim();
      if (text.length >= 30) return { text, method: 'word' };
      const inPictures = await ocrAll(await wordPictures(buffer)); // a photo pasted into a document
      return { text: [text, inPictures].filter(Boolean).join('\n'), method: 'word' };
    }
    case 'sheet': return { text: (await sheetRows(buffer)).map(r => r.join('  ').trim()).join('\n'), method: 'sheet' };
    // A saved email: same treatment as one the poller fetches — headers, the body
    // as text, and the contents of any readable attachment in turn.
    case 'email': {
      const { simpleParser } = await import('mailparser');
      const parsed = await simpleParser(buffer);
      const parts = [`Email from: ${parsed.from?.text || ''}\nSubject: ${parsed.subject || ''}\nDate: ${parsed.date || ''}`];
      const body = parsed.text || htmlToText(parsed.html);
      if (body?.trim()) parts.push(body.trim());
      for (const att of parsed.attachments || []) {
        if (!isReceiptAttachment(att.contentType, att.filename || '')) continue;
        try {
          const inner = await extractText(att.content, att.contentType, att.filename || '');
          if (inner.text?.trim()) parts.push(`--- Attachment: ${att.filename || att.contentType} ---\n${inner.text.trim()}`);
        } catch { /* one unreadable attachment shouldn't sink the email */ }
      }
      return { text: parts.join('\n\n'), method: 'eml' };
    }
    case 'html': return { text: htmlToText(decodeText(buffer)), method: 'html' };
    case 'text': return { text: decodeText(buffer), method: 'plain' };
    default: throw plainError(CANT_OPEN);
  }
}
