/* HSA Tracker frontend — no-build vanilla SPA */
'use strict';

const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];
const main = $('#main');

const money = n => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Today in the computer's own time zone (toISOString() is UTC — already tomorrow on a US evening).
const localToday = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtDate = d => {
  if (!d) return '—';
  const [y, m, day] = String(d).slice(0, 10).split('-');
  return `${Number(m)}/${Number(day)}/${y}`;
};

// Inline stroke icons (Feather-style) so glyph rendering never depends on the OS font.
const ICON_PATHS = {
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  zip: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  undo: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
  arrowRight: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
  arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
};
// Column sorting for every data table. Click a heading to sort, again to flip.
// Works on the rendered DOM (cells may carry data-v with a raw sort value) so
// each view's delegated click handlers keep working, and the choice survives
// the re-render that follows every action.
const sortState = {};
function sortable(table, key) {
  if (!table) return;
  const ths = [...table.querySelectorAll('thead th[data-sort]')];
  const apply = () => {
    const st = sortState[key];
    ths.forEach(t => t.classList.remove('sort-asc', 'sort-desc'));
    if (!st) return;
    const th = ths.find(t => t.dataset.sort === st.col);
    if (!th) return;
    const idx = [...th.parentNode.children].indexOf(th);
    const numeric = th.dataset.type === 'num';
    const tbody = table.tBodies[0];
    const rows = [...tbody.rows].filter(r => !r.querySelector('td.empty'));
    const val = r => {
      const td = r.cells[idx];
      const v = td?.dataset.v ?? td?.textContent.trim() ?? '';
      return numeric ? (parseFloat(v) || 0) : v.toLowerCase();
    };
    rows.map((r, i) => ({ r, i, v: val(r) }))
      .sort((a, b) => ((a.v < b.v ? -1 : a.v > b.v ? 1 : 0) * st.dir) || (a.i - b.i))
      .forEach(({ r }) => tbody.appendChild(r));
    th.classList.add(st.dir > 0 ? 'sort-asc' : 'sort-desc');
  };
  ths.forEach(th => {
    th.classList.add('sortable');
    th.title = 'Sort by ' + th.textContent.trim().toLowerCase();
    th.addEventListener('click', () => {
      const st = sortState[key];
      sortState[key] = st && st.col === th.dataset.sort ? { col: st.col, dir: -st.dir } : { col: th.dataset.sort, dir: 1 };
      apply();
    });
  });
  apply();
}

// Search boxes filter as you type. The view re-renders underneath, so the box
// gets focus (and the cursor) back afterwards.
let refocusSearch = null;
function liveSearch(sel, apply) {
  const box = $(sel);
  if (!box) return;
  if (refocusSearch === sel) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); refocusSearch = null; }
  let t;
  box.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { refocusSearch = sel; apply(box.value); }, 250); });
}

const icon = (name, size = 14) =>
  `<svg class="bicon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</svg>`;

async function api(path, opts = {}) {
  if (opts.body && typeof opts.body !== 'string' && !(opts.body instanceof FormData)) {
    opts.body = JSON.stringify(opts.body);
    opts.headers = { 'Content-Type': 'application/json', ...opts.headers };
  }
  let res;
  try { res = await fetch('/api' + path, opts); }
  catch { throw new Error("Couldn't reach HSA Tracker — it may have closed itself. Reopen it and try again."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `${res.status} ${res.statusText}`), { data });
  return data;
}

// ---------------- HSA establishment date ----------------
// Expenses from before the HSA existed can't be reimbursed tax-free. Approved
// ones are kept as records that don't count toward withdrawals, unless the user
// marks one as counting (e.g. money moved over from an earlier HSA).
const beforeEstablished = (e, settings) => !!settings?.hsa_established && String(e.date).slice(0, 10) < settings.hsa_established;
const isRecordOnly = (e, settings) => beforeEstablished(e, settings) && e.status === 'approved' && !e.pre_hsa_override;
function preHsaChip(e, settings) {
  if (!beforeEstablished(e, settings)) return '';
  const since = `Dated before your HSA was opened (${fmtDate(settings.hsa_established)}).`;
  if (e.status === 'approved' && e.pre_hsa_override) return `<span class="chip pre-hsa counted" title="${since} You marked it as counting toward your tax-free amount.">Before HSA · counted</span>`;
  if (isRecordOnly(e, settings) && e.reimbursed) return `<span class="chip pre-hsa" title="${since} You marked it as withdrawn from your HSA — worth checking with a tax preparer.">Withdrawn · before HSA opened</span>`;
  if (isRecordOnly(e, settings)) return `<span class="chip pre-hsa record" title="${since} Kept as a record; it doesn't count toward your tax-free amount.">Before HSA · record only</span>`;
  return `<span class="chip pre-hsa" title="${since} The IRS only counts expenses from after that date.">Before HSA opened</span>`;
}

function askPreHsa(data) {
  return new Promise(resolve => {
    openModal(`
      <h3>Dated before your HSA opened</h3>
      <p style="font-size:13.5px;line-height:1.5;margin:0 0 10px">${esc(data.error.replace(/ \(\d{4}-\d{2}-\d{2}\)\.$/, ` (${fmtDate(data.established)}).`))}</p>
      <p style="font-size:13px;color:var(--ink-2);line-height:1.5;margin:0 0 4px">You can only pay yourself back tax-free for costs from <strong>after</strong> your HSA was opened. You can still keep the receipt: <strong>Keep as record</strong> saves it in your expenses without counting it toward your tax-free amount. Choose <strong>It qualifies</strong> only if the date that applies is earlier — for example, the money came over from an earlier HSA. If the date itself is wrong, cancel and edit it.</p>
      <div class="m-actions">
        <button class="btn" data-close>Cancel</button>
        <button class="btn" id="m-pre-count">It qualifies — count it</button>
        <button class="btn primary" id="m-pre-record">Keep as record</button>
      </div>`);
    const pick = c => () => { resolve(c); closeModal(); };
    $('#m-pre-record').addEventListener('click', pick('record'));
    $('#m-pre-count').addEventListener('click', pick('count'));
    onModalClose = () => resolve(false);
  });
}

const dupLine = d => `${fmtDate(d.date)} · ${esc(d.provider || '—')} — ${esc(d.description)} · ${money(d.amount)} <span class="chip status-${d.status}">${d.status.replace('pending_review', 'to review')}</span>`;

const dupWhere = d => ({ approved: 'Already in your Expenses', pending_review: 'Also in Review' }[d.status] || '');
const cmpCard = (e, label) => `
  <div class="cmp-card">
    <div class="cmp-label">${label}</div>
    <div class="cmp-title">${esc(e.description)}</div>
    <div class="cmp-facts"><strong>${money(e.amount)}</strong> · ${fmtDate(e.date)} · ${esc(e.provider || '—')}</div>
    <div class="cmp-facts muted">${[e.order_ref && `Order ref ${esc(e.order_ref)}`, esc(e.receipt_name || e.receipt_original_name || '')].filter(Boolean).join(' · ') || '&nbsp;'}</div>
    ${e.receipt_id ? receiptViewer(e.receipt_id, e.receipt_mime, `Receipt for ${e.description}`) : '<div class="cmp-none">No receipt attached</div>'}
  </div>`;

/**
 * Puts purchases that look the same side by side, receipts included, and asks which it is.
 * groups: [{ self, others }]. Resolves 'keep' (separate purchases), 'reject' (only offered
 * when canReject), or false.
 */
function askDuplicate(groups, { canReject, approving }) {
  return new Promise(resolve => {
    openModal(`
      <h3>Is this the same purchase?</h3>
      <p class="cmp-intro">The date, amount and provider match. Compare the receipts: the same order or prescription number means it's one purchase, and keeping both would count it twice.</p>
      ${groups.map(g => `<div class="cmp">${cmpCard(g.self, 'This one')}${g.others.map(o => cmpCard(o, dupWhere(o))).join('')}</div>`).join('')}
      <div class="m-actions">
        <button class="btn" data-close>Cancel</button>
        ${canReject ? '<button class="btn danger" id="m-dup-reject">Same purchase — reject this one</button>' : ''}
        <button class="btn primary" id="m-dup-ok">${approving ? 'Separate purchases — approve' : `Separate purchases — keep ${groups.some(g => g.others.length > 1) ? 'all' : 'both'}`}</button>
      </div>`);
    const pick = c => () => { resolve(c); closeModal(); };
    $('#m-dup-ok').addEventListener('click', pick('keep'));
    $('#m-dup-reject')?.addEventListener('click', pick('reject'));
    $$('#modal .cmp').forEach(el => el.addEventListener('click', ev => {
      const file = ev.target.closest('[data-open-file]');
      if (file) window.open(`/api/receipts/${file.dataset.openFile}/file`, '_blank');
    }));
    onModalClose = () => resolve(false);
  });
}

/** Compare one expense with its possible duplicates and act on the answer. Resolves to it, or false. */
async function compareDuplicates(id) {
  const e = await api(`/expenses/${id}`);
  if (!e.duplicates?.length) return 'keep'; // settled in the meantime
  const c = await askDuplicate([{ self: e, others: e.duplicates }], { canReject: true });
  if (c === 'keep') {
    await api(`/expenses/${id}/not-duplicate`, { method: 'POST' });
    toast("Kept — it won't ask again");
  } else if (c === 'reject') {
    await api(`/expenses/${id}/reject`, { method: 'POST' });
    toast('Rejected (kept in records)');
  }
  return c;
}

/** The purchases behind a server's "possible duplicate" answer, each pair once. */
async function duplicateGroups(data, { id, draft }) {
  if (draft) return [{ self: draft, others: data.matches }];
  const seen = new Set(), groups = [];
  for (const self of id != null ? [id] : [...new Set((data.pairs || []).map(p => p.id))]) {
    const e = await api(`/expenses/${self}`);
    const others = (e.duplicates || []).filter(d => !seen.has(`${d.id}-${self}`));
    others.forEach(d => seen.add(`${self}-${d.id}`));
    if (others.length) groups.push({ self: e, others });
  }
  return groups;
}

/**
 * Runs send(opts) and answers the server's approval questions as they come:
 * a date before the HSA (keep as record or count it) and a possible duplicate
 * (not a duplicate, or reject this one). Resolves to the pre-HSA choice used
 * ('record' | 'count' | null when it didn't apply), or false if the user
 * cancelled or rejected instead. draft: an expense being added, which has no id yet.
 */
async function approveGuarded(send, { rejectId, draft } = {}) {
  const opts = {};
  for (;;) {
    try { await send(opts); return opts.pre_hsa ?? null; }
    catch (err) {
      const code = err.data?.code;
      if (code === 'before_established') {
        const c = await askPreHsa(err.data);
        if (!c) return false;
        opts.pre_hsa = c;
      } else if (code === 'possible_duplicate') {
        const c = await askDuplicate(await duplicateGroups(err.data, { id: rejectId, draft }), { canReject: rejectId != null, approving: true });
        if (!c) return false;
        if (c === 'reject') {
          await api(`/expenses/${rejectId}/reject`, { method: 'POST' });
          toast('Rejected (kept in records)');
          return false;
        }
        opts.not_duplicate = true;
      } else throw err;
    }
  }
}
const dupChip = e => e.duplicates?.length ? '<span class="chip dup">Possible duplicate</span>' : '';
// In Review the warning itself opens the comparison.
const dupButton = e => e.duplicates?.length ? `<button class="chip dup" data-act="compare" data-eid="${e.id}">Possible duplicate — compare</button>` : '';
// Items the keyword matcher judged (offline mode, or the AI engine failed) were
// never looked at by AI, so they show that instead of a confidence level. Rows
// from before triage_engine was recorded are recognized by their rationale.
const notAiChecked = e => e.triage_engine
  ? e.triage_engine.startsWith('keywords')
  : /keyword match — no AI provider configured|coarse keyword result/.test(e.rationale || '');
const confChip = e => notAiChecked(e)
  ? '<span class="chip no-ai" title="Judged by keyword matching only — check it against the receipt yourself.">Not checked by AI</span>'
  : e.confidence ? `<span class="chip conf-${esc(e.confidence)}">${esc(e.confidence)} confidence</span>` : '';

// The server turns every format into something the window can draw. Photos arrive as an
// image; documents, and TIFF scans (they can have many pages), go in a frame.
const isWebImage = mime => /^image\/(?!tiff)/i.test(mime || '');
const receiptViewer = (id, mime, title, extra = '') => isWebImage(mime)
  ? `<div class="drawer-receipt img ${extra}"><img src="/api/receipts/${id}/file" alt="${esc(title)}" title="Open full size" data-open-file="${id}"></div>`
  : `<div class="drawer-receipt ${extra}"><iframe src="/api/receipts/${id}/file#toolbar=0" title="${esc(title)}"></iframe></div>`;

// ---------------- Proof of payment ----------------
// A card slip proves an itemized receipt was paid; linked, the two are kept and
// counted together (the slip adds no expense of its own).
const paidBy = p => `${esc(p.payment_ref || 'card payment')}${p.amount_paid ? ` · ${money(p.amount_paid)}` : ''}`;
const isWaitingPayment = r => r.doc_kind === 'payment' && !r.payment_for && !r.expense_count;

/** Facts about a receipt shown above its lines: linked payment, discount, and whether the lines add up. */
function receiptFactsHtml(rc) {
  if (!rc) return '';
  const out = [];
  for (const p of rc.payments || []) {
    out.push(`<div class="g-fact good">${icon('check')} Paid by ${paidBy(p)} — proof of payment linked, counted once.
      <button class="btn small ghost" data-act="view-receipt" data-rid="${p.id}">View payment</button></div>`);
  }
  if (rc.amount_paid && rc.discounts > 0) {
    out.push(`<div class="g-fact">Paid ${money(rc.amount_paid)} after ${money(rc.discounts)} in discounts — spread across the lines, so each shows what was actually paid.</div>`);
  }
  if (rc.amount_paid && rc.lines_total > rc.amount_paid + 0.01) {
    out.push(`<div class="g-fact warn">Lines total ${money(rc.lines_total)}, but ${money(rc.amount_paid)} was paid. Check the amounts before approving — you can only pay yourself back what you actually paid.</div>`);
  }
  return out.join('');
}

// What a person would call a receipt — who it's from, when, how much — rather
// than its filename (often just IMG_0066.jpeg). Older receipts fall back to their lines.
const receiptProvider = r => r.provider || r.items_provider || '';
const receiptDate = r => r.doc_date || r.items_date || null;
const receiptAmount = r => r.amount_paid ?? r.items_total ?? null;

/** Itemized receipts a waiting payment could belong to, nearest date first. */
function linkOptions(p, receipts) {
  const when = p.doc_date || p.received_at;
  const dist = r => Math.abs(new Date(r.doc_date || r.received_at) - new Date(when)) || 0;
  return receipts.filter(r => r.doc_kind !== 'payment' && r.expense_count)
    .sort((a, b) => dist(a) - dist(b)).slice(0, 12)
    .map(r => `<option value="${r.id}">${fmtDate(r.doc_date || r.received_at)} · ${esc(receiptProvider(r) || r.original_name || r.filename)} · ${money(receiptAmount(r) ?? r.lines_total)}</option>`).join('');
}

function waitingPaymentsHtml(waiting, receipts) {
  if (!waiting.length) return '';
  return `<div class="card group">
    <div class="group-head"><span class="g-title">Proof of payment — waiting for its itemized receipt</span>
      <span class="g-meta">${waiting.length} document${waiting.length === 1 ? '' : 's'}</span></div>
    <div class="g-fact" style="margin:0 14px 6px">A card slip proves something was paid but not what was bought, so it adds nothing on its own. It links itself automatically when its itemized receipt arrives — or link it yourself.</div>
    ${waiting.map(p => `
      <div class="item">
        <div class="body">
          <div class="desc">${esc(p.provider || p.original_name || p.filename)}</div>
          <div class="meta"><span>${fmtDate(p.doc_date || p.received_at)}</span>·<span>${paidBy(p)}</span><span class="muted">${esc(p.original_name || p.filename)}</span></div>
          <div class="i-actions" style="margin-top:8px;flex-wrap:wrap">
            <button class="btn small ghost" data-act="view-receipt" data-rid="${p.id}">View</button>
            <select class="pay-link" data-pid="${p.id}"><option value="">Link to a receipt…</option>${linkOptions(p, receipts)}</select>
            <button class="btn small" data-act="record-payment" data-rid="${p.id}" title="Only if no itemized receipt will ever come">Record as expense</button>
          </div>
        </div>
        <div class="amount">${money(p.amount_paid)}</div>
      </div>`).join('')}
  </div>`;
}

// Documents that produced nothing — unreadable, or nothing found on them — wait in
// Review until you add an expense by hand, try again, say there's nothing to add,
// or delete the file. (Card slips have their own section.)
const nothingAdded = (r, busy) => r.doc_kind !== 'payment' && !r.expense_count && !r.attention_dismissed && !busy.has(r.id);
const needsAttention = (r, busy) => nothingAdded(r, busy) && !r.discarded_count;
// Receipts whose every line was judged not eligible wait too, until the user agrees —
// otherwise the whole receipt would seem to vanish.
const allSetAside = (r, busy) => nothingAdded(r, busy) && r.discarded_count > 0;

function setAsideHtml(docs, discarded) {
  if (!docs.length) return '';
  return `<div class="card group">
    <div class="group-head"><span class="g-title">Nothing eligible found</span>
      <span class="g-meta">${docs.length} receipt${docs.length === 1 ? '' : 's'} to confirm</span></div>
    ${docs.map(r => {
      const lines = discarded.filter(d => d.receipt_id === r.id);
      return `
      <div class="item">
        <div class="body">
          <div class="desc">${esc(receiptProvider(r) || r.original_name || r.filename)}</div>
          <div class="meta"><span>${fmtDate(receiptDate(r) || r.received_at)}</span>${receiptProvider(r) ? `·<span class="muted">${esc(r.original_name || r.filename)}</span>` : ''}</div>
          ${lines.map(d => `<div class="set-aside-line"><strong>${esc(d.description)}</strong> · ${money(d.amount)} <span class="muted">— ${esc(d.reason)}</span></div>`).join('')}
          <div class="i-actions" style="margin-top:8px;flex-wrap:wrap">
            <button class="btn small ghost" data-act="view-receipt" data-rid="${r.id}">${icon('eye')} View</button>
            <button class="btn small" data-act="aside-ok" data-rid="${r.id}" title="Keep the receipt and stop listing it here">${icon('check')} Agree — not eligible</button>
            <button class="btn small" data-act="aside-review" data-rid="${r.id}">${icon('undo')} It's medical — review it</button>
          </div>
        </div>
      </div>`;
    }).join('')}
  </div>`;
}

function attentionHtml(docs) {
  if (!docs.length) return '';
  return `<div class="card group">
    <div class="group-head"><span class="g-title">Needs attention</span>
      <span class="g-meta">${docs.length} document${docs.length === 1 ? '' : 's'} with nothing added yet</span></div>
    ${docs.map(r => `
      <div class="item">
        <div class="body">
          <div class="desc">${esc(receiptProvider(r) || r.original_name || r.filename)}</div>
          <div class="meta"><span>${fmtDate(receiptDate(r) || r.received_at)}</span>·<span class="${r.has_text ? '' : 'bad-text'}">${r.has_text ? 'Nothing to claim was found on it' : esc(r.extract_help || "The app couldn't read it")}</span>${receiptProvider(r) ? `<span class="muted">${esc(r.original_name || r.filename)}</span>` : ''}</div>
          <div class="i-actions" style="margin-top:8px;flex-wrap:wrap">
            <button class="btn small ghost" data-act="view-receipt" data-rid="${r.id}">${icon('eye')} View</button>
            <button class="btn small" data-act="att-add" data-rid="${r.id}">${icon('plus')} Add expense by hand</button>
            <button class="btn small" data-act="att-retry" data-rid="${r.id}">${icon('refresh')} Try again</button>
            <button class="btn small ghost" data-act="att-dismiss" data-rid="${r.id}" title="Keep the file (it stays in your backups) and stop listing it here">Nothing to add</button>
            <button class="btn small ghost danger" data-act="att-delete" data-rid="${r.id}">Delete file…</button>
          </div>
        </div>
      </div>`).join('')}
  </div>`;
}

const approvedToast = (choice, base = 'Approved') => choice === 'record' ? `${base} — kept as a record, not counted` : base;

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
const toastError = err => toast(err?.message || String(err), 7000);

// Delegated click handlers run through this: the clicked button is disabled while
// its request runs (so a double-click can't fire twice), and a failure shows a
// message instead of silently doing nothing.
const actionHandler = fn => async ev => {
  const btn = ev.target.closest('button');
  if (btn?.disabled) return;
  if (btn) btn.disabled = true;
  try { await fn(ev); }
  catch (err) { toastError(err); }
  finally { if (btn) btn.disabled = false; }
};
// Safety net for any other async action that fails.
window.addEventListener('unhandledrejection', e => toastError(e.reason));

// ---------------- Backups ----------------
// Backups go to the user's own iCloud Drive (or a folder they choose); the sidebar
// shows at a glance whether the last one worked, and Settings has the details.
const ago = iso => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
};
const whereName = st => st.isICloud ? 'iCloud Drive' : String(st.folder || '').replace(/^\/Users\/[^/]+/, '~');
const backupWhen = b => new Date(b.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const backupWhat = b => b.expenses == null ? (b.inCloud ? 'stored in the cloud — downloads when you restore it' : "can't see what's inside") : `${b.expenses} approved expense${b.expenses === 1 ? '' : 's'} · ${b.receipts} receipt${b.receipts === 1 ? '' : 's'}`;

function backupLine(st) {
  if (!st.folder) return { warn: true, text: 'Not backed up — set it up in Settings' };
  if (st.lastError) return { warn: true, text: 'Last backup failed — see Settings' };
  if (!st.lastAt && !st.hasRecords) return { warn: false, text: 'Backups start with your first receipt' };
  if (!st.lastAt) return { warn: true, text: st.auto ? 'Not backed up yet — starting shortly' : 'Not backed up yet' };
  return { warn: false, text: `Backed up to ${st.isICloud ? 'iCloud' : 'your folder'} · ${ago(st.lastAt)}` };
}

async function refreshBackupStatus() {
  const el = $('#side-backup');
  try {
    const st = await api('/backup/status');
    const line = backupLine(st);
    el.className = 'side-backup' + (line.warn ? ' warn' : '');
    el.innerHTML = `<span class="mark">${line.warn ? '!' : '✓'}</span><span>${esc(line.text)}</span>`;
    el.hidden = false;
    return st;
  } catch { return null; }
}
$('#side-backup')?.addEventListener('click', () => navigate('settings'));
setInterval(refreshBackupStatus, 60 * 1000);

/** Lets the user pick a backup to restore, then confirms. `pre` = list already fetched (from another folder). */
async function openRestorePicker(pre = null) {
  const folder = pre?.folder || '';
  const list = pre?.backups || await api('/backup/list');
  if (!list.length) {
    openModal(`<h3>No backups yet</h3>
      <p style="font-size:13px;color:var(--ink-2);line-height:1.5">There are no HSA Tracker backups in ${folder ? 'that folder' : 'your backup folder'}. If they're in another folder — say, from an older Mac — choose it.</p>
      <div class="m-actions"><button class="btn" data-close>Close</button><button class="btn primary" id="m-bk-other">Choose another folder…</button></div>`);
  } else {
    openModal(`<h3>Restore from a backup</h3>
      <p style="font-size:13px;color:var(--ink-2);line-height:1.5;margin:0 0 8px">Pick the backup to bring back. The newest is first.</p>
      <div class="bk-list">${list.map((b, i) => `
        <label><input type="radio" name="bk" value="${esc(b.file)}" ${i === 0 ? 'checked' : ''}>
          <span>${esc(backupWhen(b))}${b.beforeRestore ? ' <span class="chip">saved before a restore</span>' : ''}<span class="muted">${esc(backupWhat(b))}</span></span></label>`).join('')}
      </div>
      <div class="m-actions">
        <button class="btn ghost" id="m-bk-other" style="margin-right:auto">Choose another folder…</button>
        <button class="btn" data-close>Cancel</button>
        <button class="btn primary" id="m-bk-next">Restore…</button>
      </div>`);
    $('#m-bk-next').addEventListener('click', () => {
      const b = list.find(x => x.file === $('input[name="bk"]:checked')?.value);
      if (b) confirmRestore(b, folder);
    });
  }
  $('#m-bk-other').addEventListener('click', async () => {
    try {
      const r = await api('/backup/choose-restore-folder', { method: 'POST' });
      if (!r.cancelled) openRestorePicker(r);
    } catch (err) { toastError(err); }
  });
}

function confirmRestore(b, folder = '') {
  openModal(`
    <h3>Restore your backup from ${esc(backupWhen(b))}?</h3>
    <p style="font-size:13.5px;line-height:1.5;margin:0 0 10px">This brings back <strong>${b.expenses == null ? 'the records in that backup' : esc(backupWhat(b))}</strong> and your settings, exactly as they were when the backup was made.${b.inCloud ? ' It downloads first, which can take a few minutes.' : ''}</p>
    <ul style="font-size:13px;color:var(--ink-2);line-height:1.6;margin:0 0 4px;padding-left:18px">
      <li>Anything already on this Mac is saved as a backup first — nothing is lost.</li>
      <li>Your AI key and email password are never in backups. If this Mac has them, they're kept; otherwise enter them in Settings afterwards.</li>
    </ul>
    <div class="m-actions"><button class="btn" data-close>Cancel</button><button class="btn primary" id="m-bk-restore">Restore</button></div>`);
  $('#m-bk-restore').addEventListener('click', async ev => {
    ev.target.disabled = true;
    ev.target.textContent = 'Restoring…';
    try {
      const r = await api('/backup/restore', { method: 'POST', body: { folder, file: b.file } });
      closeModal();
      toast(`Restored — ${r.expenses} approved expense${r.expenses === 1 ? '' : 's'} and ${r.receipts} receipt${r.receipts === 1 ? '' : 's'} are back${r.missingFiles ? ` (${r.missingFiles} receipt file${r.missingFiles === 1 ? " wasn't" : "s weren't"} in the backup)` : ''}`, 7000);
      refreshBackupStatus();
      refreshEmailHint();
      navigate('dashboard');
    } catch (err) {
      ev.target.disabled = false;
      ev.target.textContent = 'Restore';
      toastError(err);
    }
  });
}

// ---------------- Router ----------------
const views = {};
let currentView = 'dashboard';

let backView = 'help'; // where the Back button on the two explainer pages goes

function navigate(view, opts = {}) {
  const explainer = v => v === 'about' || v === 'setup';
  if (explainer(view) && !explainer(currentView)) backView = currentView === 'dashboard' ? 'dashboard' : 'help';
  currentView = view;
  closePane();
  closeModal();
  main.onclick = main.onchange = null; // drop the previous view's delegated handlers
  location.hash = '#/' + view;
  window.scrollTo(0, 0);
  const navView = { discarded: 'review', about: 'help', setup: 'help' }[view] || view;
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === navView));
  views[view](opts);
  refreshBadge();
}

$$('.nav-item').forEach(b => b.addEventListener('click', () => navigate(b.dataset.view)));
window.addEventListener('hashchange', () => {
  const v = location.hash.replace('#/', '') || 'dashboard';
  if (v !== currentView && views[v]) navigate(v);
});

// The forwarding address for emailed receipts, shown in the sidebar on every
// page (only when email ingestion is set up). Click copies it.
async function refreshEmailHint() {
  const el = $('#side-email');
  if (!el) return;
  try {
    const s = await api('/settings');
    const addr = s.email_enabled && s.email_user ? String(s.email_user).trim() : '';
    el.hidden = !addr;
    el.dataset.addr = addr;
    el.innerHTML = addr ? `<div class="se-label">Forward receipts to</div><div class="se-addr">${esc(addr)}</div><div class="se-copy">${icon('copy', 12)} click to copy</div>` : '';
  } catch { /* server starting */ }
}
$('#side-email')?.addEventListener('click', async () => {
  const addr = $('#side-email').dataset.addr;
  if (!addr) return;
  try { await navigator.clipboard.writeText(addr); toast('Email address copied'); }
  catch { toast(addr); }
});

async function refreshBadge() {
  try {
    const stats = await api('/stats');
    const badge = $('#review-badge');
    const waiting = stats.pending_count + (stats.attention_count || 0) + (stats.waiting_payment_count || 0);
    badge.hidden = !waiting;
    badge.textContent = waiting;
  } catch { /* server starting */ }
}

// ---------------- Charts (hand-rolled SVG, dataviz-spec marks) ----------------
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function barChartH(data, { valueKey = 'total', labelKey = 'label', width = 520 } = {}) {
  // Horizontal bars: ≤24px thick, 4px rounded data-end, square baseline, value at tip.
  if (!data.length) return '<div class="empty">No data yet</div>';
  const max = Math.max(...data.map(d => d[valueKey]));
  const barH = 22, gap = 14, labelW = 90, valueW = 74;
  const chartW = width - labelW - valueW;
  const height = data.length * (barH + gap) - gap + 8;
  const ink2 = css('--ink-2'), muted = css('--muted');
  const colors = [css('--series-1'), css('--series-2'), css('--series-3'), css('--series-4'), css('--series-5')];
  let rows = '';
  data.forEach((d, i) => {
    const y = i * (barH + gap) + 4;
    const w = Math.max(3, (d[valueKey] / max) * chartW);
    const color = colors[i % colors.length];
    const r = Math.min(4, w / 2);
    rows += `
      <text x="${labelW - 8}" y="${y + barH / 2 + 4}" text-anchor="end" font-size="12" fill="${ink2}">${esc(d[labelKey])}</text>
      <path d="M${labelW},${y} h${w - r} a${r},${r} 0 0 1 ${r},${r} v${barH - 2 * r} a${r},${r} 0 0 1 -${r},${r} h-${w - r} z" fill="${color}">
        <title>${esc(d[labelKey])}: ${money(d[valueKey])}${d.count ? ` (${d.count} item${d.count === 1 ? '' : 's'})` : ''}</title>
      </path>
      <text x="${labelW + w + 7}" y="${y + barH / 2 + 4}" font-size="12" font-weight="600" fill="${ink2}">${money(d[valueKey])}</text>`;
  });
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Bar chart">${rows}</svg>`;
}

function columnChart(data, { valueKey = 'total', labelKey = 'label', width = 520, height = 200 } = {}) {
  // Columns: single measure over time → single hue. Value on cap, hairline baseline.
  if (!data.length) return '<div class="empty">No data yet</div>';
  const max = Math.max(...data.map(d => d[valueKey]));
  const padT = 26, padB = 24, padX = 10;
  const plotH = height - padT - padB;
  const slot = (width - padX * 2) / data.length;
  const barW = Math.min(24, slot * 0.6);
  const color = css('--series-1'), ink2 = css('--ink-2'), muted = css('--muted'), baseline = css('--baseline');
  let marks = '';
  data.forEach((d, i) => {
    const h = Math.max(3, (d[valueKey] / max) * plotH);
    const x = padX + i * slot + (slot - barW) / 2;
    const y = padT + plotH - h;
    const r = Math.min(4, barW / 2, h);
    marks += `
      <path d="M${x},${y + h} v-${h - r} a${r},${r} 0 0 1 ${r},-${r} h${barW - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${h - r} z" fill="${color}">
        <title>${esc(d[labelKey])}: ${money(d[valueKey])}</title>
      </path>
      <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${ink2}">${money(d[valueKey])}</text>
      <text x="${x + barW / 2}" y="${height - 7}" text-anchor="middle" font-size="11.5" fill="${muted}">${esc(d[labelKey])}</text>`;
  });
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Column chart">
    <line x1="${padX}" y1="${padT + plotH}" x2="${width - padX}" y2="${padT + plotH}" stroke="${baseline}" stroke-width="1"/>
    ${marks}</svg>`;
}

// ---------------- About HSAs ----------------
// What an HSA is and why receipts matter: Home before the first receipt, and "How HSAs
// work" afterwards. Tax statements here follow IRS Publication 969 and Notice 2004-50.
const introHtml = (cta = '') => `
  <div class="card intro-hero">
    <h2>Your HSA can be much more than a debit card for medical bills</h2>
    <p>A Health Savings Account lets people with an HSA-eligible health plan set money aside for medical costs, tax-free. Most people spend it as they go. But the money never expires and can be invested, so it can also grow for decades.</p>
    ${cta}
  </div>
  <div class="intro-ways">
    <div class="card">
      <div class="tag">The usual way</div>
      <h2>Spend it as you go</h2>
      <p>You pay the dentist with your HSA debit card. It's tax-free and simple, but that money is gone, so it never gets the chance to grow.</p>
      <strong>You can use this app this way too. It keeps the proof of what you spent.</strong>
    </div>
    <div class="card pick">
      <div class="tag">The long game</div>
      <h2>Save it now, pay yourself back later</h2>
      <p>You pay the dentist with your own money, save the receipt here, and leave your HSA invested. There's no deadline, so you can pay yourself back in 5 years or 30.</p>
      <strong>This is what the app is built for.</strong>
    </div>
  </div>
  <div class="card">
    <h2>What the long game can look like after 30 years</h2>
    <p>Say you put $2,000 a year into your HSA and invest it. You also pay $2,000 a year of medical costs with your own money, and save every receipt.</p>
    <div class="intro-total">About $158,000 in your HSA</div>
    <div class="intro-bar" aria-hidden="true"><span></span><span></span></div>
    <div class="intro-split">
      <div><strong>$60,000 backed by your receipts</strong><p>Tax-free, and yours to spend on anything: assisted living, a new roof, a trip.</p></div>
      <div><strong>$98,000 more</strong><p>Tax-free for future medical costs. After 65 you can spend it on anything else too, and just pay regular income tax on it.</p></div>
    </div>
    <p class="intro-more"><strong>You can keep adding money until you enroll in Medicare,</strong> which many people do at 65. After that you can't add more, but what's there is still yours to invest and use.</p>
    <div class="intro-note">An example, not a promise. It assumes 6% growth a year, and investments can also lose value.</div>
  </div>
  <div class="intro-key">
    <h2>The receipts are the key</h2>
    <p>To take money out tax-free, you need records of the medical costs behind it, even decades later. Paper fades and files get lost. This app keeps every receipt safe, backs it up to your own iCloud, and adds up how much you can take out.</p>
  </div>
  <div class="card">
    <h2>Why use an HSA for this?</h2>
    <p>Most savings accounts give you one or two of these tax breaks. An HSA gives you all three.</p>
    <div class="intro-cols">
      <div><strong>When you put money in</strong><div class="big">Not taxed</div><p>It comes out of your income before federal income tax, up to a yearly limit.</p></div>
      <div><strong>While it's invested</strong><div class="big">Not taxed</div><p>Buy and sell investments without owing tax on the gains, like in a 401(k). Dividends and interest aren't taxed either.</p></div>
      <div><strong>When you take it out</strong><div class="big">Not taxed</div><p>For medical costs, including paying yourself back for old ones.</p></div>
    </div>
  </div>
  <div class="intro-facts">
    <h2>Good to know</h2>
    <div class="intro-cols">
      <div><strong>Only costs after your HSA opened count</strong><p>You can't withdraw money tax-free for earlier medical bills.</p></div>
      <div><strong>Before 65, don't take out more than your receipts cover</strong><p>Anything extra that isn't for medical costs is taxed, plus a 20% penalty.</p></div>
      <div><strong>Some states still tax HSAs</strong><p>California is one, and that includes gains and dividends each year. The federal tax breaks are the same everywhere.</p></div>
    </div>
  </div>`;

const backButton = () => `<button class="btn" id="ex-back">${icon('arrowLeft')} ${backView === 'dashboard' ? 'Home' : 'Help'}</button>`;

views.about = function () {
  main.innerHTML = `
    <div class="page-head"><div><h1>How HSAs work</h1></div>
      <div class="actions">${backButton()}</div></div>
    <div class="intro">${introHtml('<a href="#/setup">Here\'s how to set one up</a>')}</div>`;
  $('#ex-back').addEventListener('click', () => navigate(backView));
};

// Review every year: the IRS limits, and each provider's steps and fees.
views.setup = function () {
  const step = (n, title, body) => `<li><span class="n" aria-hidden="true">${n}</span><div><h2>${title}</h2>${body}</div></li>`;
  main.innerHTML = `
    <div class="page-head">
      <div><h1>Set up an HSA</h1><div class="sub">Already have one? Start at step 4.</div></div>
      <div class="actions">${backButton()}</div>
    </div>
    <div class="intro"><div class="card"><ol class="setup">
      ${step(1, 'Check that your health plan is HSA-eligible', '<p>Look for “HSA-eligible” or “HDHP” in your plan documents, or ask your insurer or HR. You need one of these plans to add money.</p>')}
      ${step(2, 'Open the account', `<p><strong>If your employer offers one,</strong> start there. Money goes in straight from your paycheck before tax, and some employers add to it. <strong>If not,</strong> you can open your own online. Two common ways:</p>
        <div class="routes">
          <div><h3>Fidelity</h3><p>One account that holds and invests the money</p>
            <ol><li>Open a Health Savings Account at <a href="https://www.fidelity.com/investing/hsa" target="_blank">fidelity.com</a>.</li><li>Link your bank and add money.</li><li>Choose your investments in the same account.</li></ol>
            <p>No fee to open it or minimum to start investing.</p></div>
          <div><h3>Lively + Schwab</h3><p>Two accounts: the HSA at Lively, and a brokerage account at Schwab for investing</p>
            <ol><li>Open an HSA at <a href="https://livelyme.com/hsa" target="_blank">livelyme.com</a>, link your bank and add money.</li><li>In Lively, go to Investments and choose the Schwab option. It sends you to Schwab's website.</li><li>At Schwab, apply for a new Health Savings Brokerage Account. A Schwab account you already have can't be used for this.</li><li>Wait for approval, usually 1 to 3 business days.</li><li>Back in Lively, move money over to the Schwab account.</li><li>Log in to Schwab and choose your investments.</li></ol>
            <p>Lively charges a small yearly fee to invest, unless you keep a set amount in cash.</p></div>
        </div>`)}
      ${step(3, 'Add money', "<p>Up to the yearly IRS limit. For 2027 that's $4,500 for just you or $9,000 for a family, plus $1,000 if you're 55 or older. File Form 8889 with your tax return for any year money goes in. If you added it from your bank rather than your paycheck, that's also how you get the tax break. Once you enroll in Medicare, at any age, you can't add more, but you can still use what's there.</p>")}
      ${step(4, 'Invest it', '<p>This is the step people miss. The money usually sits as cash until you choose investments.</p>')}
      ${step(5, 'Pay medical bills yourself, and save the receipts here', '<p>Each one adds to what you can take out tax-free later.</p>')}
    </ol>
    <div class="intro-note">Fidelity, Lively and Schwab are examples, not recommendations, and have no connection to this app. Check their current fees and rules before you open an account.</div></div></div>`;
  $('#ex-back').addEventListener('click', () => navigate(backView));
};

// ---------------- Help ----------------
// Tax answers follow IRS Publications 969, 502 and 552, the Form 8889 instructions and Notice 2004-50.
// Review them every year along with the setup page.
const HELP_QUESTIONS = [
  ['Saving receipts', [
    ['I already pay with my HSA debit card. Should I still save receipts?', "Yes. You need to be able to show that the money went to medical costs. In Review, tick <strong>Paid with my HSA card</strong> before you approve it. The app keeps the proof and leaves it out of your tax-free amount, because your HSA has already paid for it."],
    ['What counts as a medical cost?', "<strong>Usually yes:</strong> doctor and dentist visits, prescriptions, over-the-counter medicine, glasses and contacts, and period products. <strong>Usually no:</strong> most insurance premiums, gym memberships, vitamins and cosmetic treatments. The app checks each item, and you decide. Costs for your spouse and the dependents on your tax return count too."],
    ['What makes a good receipt?', "One that shows who you paid, the date, what it was for and how much you paid. A card slip often shows only the total, so ask for an itemized receipt or bill."],
    ['Can I add old receipts?', "Yes, if the cost came after your HSA was opened, you paid it yourself, and you haven't already withdrawn money for it or deducted it on your taxes. The app keeps older ones as records, but leaves them out of your tax-free amount."],
  ]],
  ['Withdrawing money', [
    ['When should I withdraw money?', "Whenever you like, this year or in 30 years. The longer the money stays invested, the longer it has to grow, though investments can also lose value. And if you need cash, your receipts are there to back it up."],
    ['Do I send my receipts to the IRS?', "No. Keep them with your tax records, in case you're ever asked. Expenses can export a summary for your tax preparer."],
    ['What if I take out too much?', "The extra is taxed as income, and before 65 there's usually a 20% penalty too. If it was an honest mistake, ask your HSA provider soon whether you can put it back. Some allow it."],
  ]],
  ['Over the years', [
    ['What if I change jobs or health plans?', "The HSA is still yours, and so is the money. You need an HSA-eligible health plan to add more, but not to keep it invested or pay yourself back."],
    ['What changes at 65?', "You can take money out for anything without the 20% penalty. Without receipts behind it, you pay regular income tax on it. Turning 65 doesn't stop you adding money, but enrolling in Medicare does. If you sign up after 65, coverage can be backdated up to 6 months, so stop adding money before then to avoid a tax penalty."],
    ['What happens to my HSA when I die?', "If you've named your spouse as beneficiary, it becomes their HSA. For anyone else, it stops being an HSA and its value is usually taxable income to them. Check who you've named with your HSA provider."],
  ]],
  ['Your records', [
    ['Where are my records kept?', "On this Mac, with a backup in your own iCloud Drive, or another folder if you chose one in Settings. We never see them. If you've turned on AI checking, the text of each receipt is sent to the AI company you chose, using your own key. If you connect an AI assistant in Settings, whatever it looks up is shared with the company that runs it."],
    ['Do I need to keep paper receipts?', "Usually not. The IRS accepts electronic copies if they're complete and easy to read. Open the copy here and check it before you throw the paper away. For big bills, keeping the paper is a cheap extra backup."],
    ['What if I get a new Mac?', "Install HSA Tracker and sign in to the same iCloud account. The app finds your backup and offers to restore it."],
    ['What if I stop using this app?', "Your receipts are still yours. The backup folder has a Readable copies folder with every receipt, a spreadsheet and a tax summary, which open without the app."],
  ]],
];

/** `to` jumps to one part of the guide, e.g. 'withdraw'. */
views.help = function ({ to } = {}) {
  const part = (id, title, tag, items) => `<div id="help-${id}" tabindex="-1"><h3>${title}</h3><${tag}>${items.map(i => `<li>${i}</li>`).join('')}</${tag}></div>`;
  const rule = (ok, head, text) => `<div class="rule ${ok ? 'ok' : 'no'}">${icon(ok ? 'check' : 'x')}<div><strong>${head}</strong><p>${text}</p></div></div>`;
  main.innerHTML = `
    <div class="page-head"><div><h1>Help</h1></div></div>
    <div class="intro help">
      <div class="card">
        <h2>How to use this app</h2>
        <p>This app keeps your records. It can't see your HSA or move your money. Your HSA provider does that.</p>
        <div class="guide">
          ${part('bill', 'When you pay a medical bill', 'ol', [
            'Pay with your own money, not your HSA card.',
            'Add the receipt: drop a photo or PDF anywhere in this window.',
            'In <a href="#/review">Review</a>, check what the app found and approve what\'s right. It then counts toward your tax-free amount.',
            'Used your HSA card anyway? Tick <strong>Paid with my HSA card</strong> before you approve it.'])}
          ${part('withdraw', 'When you want to withdraw money', 'ol', [
            'In <a href="#/ledger">Expenses</a>, select the costs you want to pay yourself back for. The app adds them up.',
            'On your HSA provider\'s website, such as Fidelity or Lively, move that amount to your bank. If it\'s invested, you may need to sell some investments first.',
            'Come back and choose <strong>Mark as withdrawn</strong>, so those costs are never counted twice.'])}
          ${part('taxes', 'When you do your taxes', 'ul', [
            '<strong>Money went into your HSA this year?</strong> File Form 8889 with your tax return, even if it all came from your paycheck or employer.',
            '<strong>Money came out?</strong> Report it on Form 8889 too. Your HSA provider sends you a 1099-SA with the amount.',
            '<strong>Only saved receipts?</strong> There\'s nothing to report about them. Just don\'t deduct those costs on your taxes if you plan to pay yourself back.'])}
          ${part('yearly', 'Once a year', 'ul', [
            'Add money to your HSA if you can, and check that it\'s invested, not sitting in cash.',
            'Approve anything waiting in <a href="#/review">Review</a>.',
            'In <a href="#/settings">Settings</a>, check that your last backup is recent.',
            'Check who gets your HSA if you die, and make sure they know about this app and its backup.'])}
        </div>
      </div>
      <div class="intro-ways">
        <a class="card door" href="#/about"><strong>How HSAs work</strong><span>Why saving receipts now can mean tax-free money decades from now.</span></a>
        <a class="card door" href="#/setup"><strong>Set up an HSA</strong><span>Five steps, from checking your health plan to investing the money.</span></a>
      </div>
      <div class="card">
        <h2>What can I do, and not do?</h2>
        <div class="rules">
          ${rule(true, 'Take it out whenever you like', "There's no deadline. A receipt from this year still counts in ten years.")}
          ${rule(false, "Don't take out more than your receipts cover", 'Before age 65, the extra is taxed, plus a 20% penalty.')}
          ${rule(true, 'Leave it in your HSA', "It stays yours, and any growth isn't taxed while it's there.")}
          ${rule(false, "Don't count costs from before your HSA opened", 'The app keeps those as records, but leaves them out of your tax-free amount.')}
          ${rule(true, "Include your family's costs", 'Your spouse and the dependents on your tax return count too.')}
          ${rule(false, "Don't use the same cost twice", "Skip anything insurance paid for or you've already deducted.")}
        </div>
      </div>
      ${HELP_QUESTIONS.map(([group, qs]) => `<div class="card questions"><h2>${group}</h2>
        ${qs.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>`).join('')}
      <div class="intro-note">General information based on IRS publications, not tax advice. For your own situation, ask a tax professional.</div>
    </div>`;
  const target = to && $('#help-' + to);
  if (target) { target.scrollIntoView({ block: 'center' }); target.focus({ preventScroll: true }); target.classList.add('here'); }
};

// ---------------- Dashboard ----------------
// Federal income tax brackets, for the "income tax saved" estimate.
const TAX_RATES = [10, 12, 22, 24, 32, 35, 37];

function savedHtml(total, rate) {
  const about = Math.round(total * rate / 100).toLocaleString('en-US');
  return `<h2>Income tax saved</h2>
    ${rate && !total ? '<p>Your savings show here once you approve a receipt.</p>' : rate ? `<div class="saved">About $${about}</div>
      <p>by paying for ${money(total)} of medical costs with HSA money, now or later. Untaxed growth in your HSA is on top of that.</p>`
      : '<p>Choose your federal income tax rate to see what your HSA saves you.</p>'}
    <label class="rate">My tax rate <select id="dash-rate"><option value="">Choose…</option>
      ${TAX_RATES.map(t => `<option value="${t}" ${t === rate ? 'selected' : ''}>${t}%</option>`).join('')}</select></label>
    ${rate && total ? '<small>A federal estimate, if that money went into your HSA before tax.</small>' : ''}`;
}

const nextStepsHtml = first => `
  <div class="intro-key next-steps" id="dash-next">
    <div class="ns-head"><h2>${first ? 'Your first receipt is saved. What happens next?' : 'What happens next?'}</h2>
      <button class="btn small" id="dash-next-hide">Got it, hide this</button></div>
    <ol>
      <li><strong>Now: save every receipt</strong><p>Pay medical bills with your own money and add the receipts here. Each one you approve raises your tax-free amount.</p></li>
      <li><strong>For years: leave it invested</strong><p>Your HSA can grow untaxed while the receipts wait here. There's no deadline to use them.</p></li>
      <li><strong>When you want the money</strong><p>Move it to your bank on your HSA provider's website, then mark those costs as withdrawn here.</p></li>
      <li><strong>At tax time</strong><p>File Form 8889 for any year money went into or came out of your HSA. Keep your receipts here.</p></li>
    </ol>
    <p><a href="#/help">Help</a> has a step-by-step guide whenever you need it.</p>
  </div>`;
views.dashboard = async function () {
  main.innerHTML = '<div class="empty">Loading…</div>';
  const s = await api('/stats');
  const settings = await api('/settings');
  const catData = s.byCategory.map(c => ({ label: c.category, total: c.total, count: c.count }));
  const yearData = s.byYear.map(y => ({ label: y.year, total: y.total }));

  // First run: skip the wall of zeros and point at the one action that matters.
  // Only when the tracker is truly empty — no receipts stored or discarded either.
  if (!s.approved_count && !s.pending_count && !s.rejected_count && !s.receipts_count && !s.discarded_count) {
    // A new Mac: if a backup is waiting in iCloud Drive, offer it right here.
    const found = (await api('/backup/found').catch(() => ({}))).backup;
    main.innerHTML = `
      <div class="page-head"><div><h1>Home</h1></div></div>
      <div class="intro">
        ${found ? `<div class="card intro-restore">
          <h2>Used HSA Tracker before?</h2>
          <div class="found"><strong>Found a backup in your ${found.inICloud ? 'iCloud Drive' : 'backup folder'}</strong>From ${esc(backupWhen(found))} · ${esc(backupWhat(found))}</div>
          <button class="btn primary" id="dash-restore">Restore it</button>
          <button class="btn ghost" id="dash-restore-other">Choose another…</button>
        </div>` : ''}
        ${introHtml(`<div class="intro-cta"><button class="btn primary" id="dash-upload">${icon('upload')} Add your first receipt</button>
          <span class="muted">or drop a photo or PDF anywhere in this window</span></div>
          <a href="#/setup">Don't have an HSA yet? Here's how to set one up</a>`)}
      </div>`;
    $('#dash-upload').addEventListener('click', () => $('#file-input').click());
    $('#dash-restore')?.addEventListener('click', () => confirmRestore(found, found.folder));
    $('#dash-restore-other')?.addEventListener('click', () => openRestorePicker());
    return;
  }

  const waiting = s.pending_count + (s.attention_count || 0) + (s.waiting_payment_count || 0); // same as the Review badge
  const n = s.approved_count, records = s.record_only_count, plural = k => k === 1 ? '' : 's';
  // Only what came out of the counted total, so the sum always works (records only can be marked withdrawn too).
  const withdrawn = Math.round((s.approved_total - s.unreimbursed_total) * 100) / 100;
  const rate = TAX_RATES.includes(Number(settings.tax_rate)) ? Number(settings.tax_rate) : 0;
  const showNext = !settings.next_steps_hidden && n + records <= 3; // for someone new; it goes away by itself after a few

  main.innerHTML = `
    <div class="page-head">
      <div><h1>Home</h1></div>
      <div class="actions">
        <button class="btn ${waiting ? '' : 'primary'}" id="dash-upload">${icon('upload')} Add receipts</button>
        ${waiting ? `<button class="btn primary" id="dash-review">Review ${waiting} item${plural(waiting)} ${icon('arrowRight')}</button>` : ''}
      </div>
    </div>

    <div class="home-top">
      <div class="card home-balance">
        <h2>Yours tax-free, whenever you want it</h2>
        <div class="amount">${money(s.unreimbursed_total)}</div>
        <p>${!n ? 'Approve a receipt in Review and it counts here.'
          : withdrawn > 0 ? `${money(s.approved_total)} in approved expenses, minus ${money(withdrawn)} already withdrawn or paid with your HSA card`
            : `From ${n} approved expense${plural(n)}. You haven't withdrawn any of it yet.`}</p>
        ${s.unreimbursed_total > 0 ? "<p>There's no deadline, so you can leave it invested and let it grow.</p>" : ''}
        ${records ? `<p class="home-records">Not counted: <a href="#/ledger" id="dash-prehsa">${records} record${plural(records)} only (${money(s.record_only_total)})</a>, dated before your HSA was opened.</p>` : ''}
        ${s.record_only_reimbursed_count ? `<p class="home-records"><strong>${s.record_only_reimbursed_count} record${plural(s.record_only_reimbursed_count)} only ${s.record_only_reimbursed_count === 1 ? 'was' : 'were'} marked withdrawn</strong> — worth checking with a tax preparer.</p>` : ''}
        <a href="#/help" id="dash-withdraw">How do I withdraw money?</a>
      </div>
      <div class="card home-saved" id="dash-saved">${savedHtml(s.approved_total, rate)}</div>
    </div>

    ${showNext ? nextStepsHtml(n + records === 1) : ''}

    ${n ? `<div class="charts">
      <div class="card chart-card"><h3>Expenses by year</h3>${columnChart(yearData)}</div>
      <div class="card chart-card"><h3>Expenses by category</h3>${barChartH(catData)}</div>
    </div>` : ''}

    <div class="card">
      <div class="group-head"><span class="g-title">Recently approved</span>
        <span class="g-actions"><button class="btn small ghost" id="dash-ledger">All expenses ${icon('arrowRight')}</button></span></div>
      <div class="table-wrap"><table class="data" id="dash-table">
        <thead><tr><th data-sort="date">Date</th><th data-sort="provider">Provider</th><th data-sort="description">Description</th><th data-sort="category">Category</th><th class="num" data-sort="amount" data-type="num">Amount</th></tr></thead>
        <tbody>${s.recent.slice(0, 5).map(e => `
          <tr><td style="white-space:nowrap" data-v="${esc(e.date)}">${fmtDate(e.date)} ${preHsaChip(e, settings)}</td><td>${esc(e.provider)}</td><td>${esc(e.description)}</td>
          <td><span class="chip cat">${esc(e.category)}</span></td><td class="num" data-v="${e.amount}">${money(e.amount)}</td></tr>`).join('') ||
          '<tr><td colspan="5" class="empty">Nothing approved yet</td></tr>'}
        </tbody>
      </table></div>
    </div>
    <p class="inline-note section-gap">Not sure about something? <a href="#/help">See Help</a></p>`;

  $('#dash-withdraw').addEventListener('click', ev => { ev.preventDefault(); navigate('help', { to: 'withdraw' }); });
  $('#dash-saved').addEventListener('change', async ev => {
    const picked = Number(ev.target.value) || 0;
    try {
      await api('/settings', { method: 'PUT', body: { tax_rate: picked || '' } });
      $('#dash-saved').innerHTML = savedHtml(s.approved_total, picked);
      $('#dash-rate').focus();
    } catch (err) { toastError(err); }
  });
  $('#dash-next-hide')?.addEventListener('click', async () => {
    try {
      await api('/settings', { method: 'PUT', body: { next_steps_hidden: true } });
      $('#dash-next').remove();
    } catch (err) { toastError(err); }
  });
  sortable($('#dash-table'), 'dashboard');
  $('#dash-upload')?.addEventListener('click', () => $('#file-input').click());
  $('#dash-review')?.addEventListener('click', () => navigate('review'));
  $('#dash-ledger')?.addEventListener('click', () => navigate('ledger'));
  $('#dash-prehsa')?.addEventListener('click', ev => {
    ev.preventDefault();
    Object.assign(ledgerFilters, { status: 'approved', pre_hsa: '1' });
    navigate('ledger');
  });
};

// ---------------- Review queue ----------------
const reviewFilters = { confidence: '', category: '', source: '', q: '' };
const selected = new Set();
let reviewShow = null;  // opens an item in the review panel; set by each render of the queue
let reviewNext = null;  // item to open once the queue has re-rendered after a decision

views.review = async function () {
  main.innerHTML = '<div class="empty">Loading…</div>';
  const params = new URLSearchParams({ status: 'pending_review' });
  for (const [k, v] of Object.entries(reviewFilters)) if (v) params.set(k, v);
  const items = await api('/expenses?' + params);
  const settings = await api('/settings');
  const discarded = await api('/discarded');
  const discardedCount = discarded.length;
  const receipts = await api('/receipts');
  const receiptById = new Map(receipts.map(r => [r.id, r]));
  const waiting = receipts.filter(isWaitingPayment);
  // Files still being read aren't stuck — leave them out until their job finishes.
  const busy = new Set((await api('/jobs')).filter(j => ['queued', 'extracting', 'triaging'].includes(j.status)).map(j => j.receiptId));
  const attention = receipts.filter(r => needsAttention(r, busy));
  const setAside = receipts.filter(r => allSetAside(r, busy));
  selected.clear();

  // Group by receipt (or order ref, or standalone)
  const groups = new Map();
  for (const e of items) {
    const key = e.receipt_id ? `r${e.receipt_id}` : (e.order_ref ? `o${e.order_ref}` : `provider:${e.provider}`);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }

  const total = items.reduce((s, e) => s + e.amount, 0);
  // Items in on-screen order, so a decision can move straight on to the next one.
  const order = [...groups.values()].flat();

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Review</h1>
        <div class="sub">Nothing is added to your expenses without your approval. <span id="rq-total">${items.length} item${items.length === 1 ? '' : 's'} · ${money(total)}</span></div>
      </div>
      <div class="actions"><button class="btn" id="rq-upload">${icon('upload')} Add receipts</button></div>
    </div>

    ${items.length || Object.values(reviewFilters).some(Boolean) ? `
    <div class="filters">
      <input type="search" id="rq-q" placeholder="Search…" aria-label="Search items to review" value="${esc(reviewFilters.q)}">
      <select id="rq-conf" aria-label="Confidence">
        <option value="">All confidence</option>
        ${['High', 'Medium', 'Low'].map(c => `<option ${reviewFilters.confidence === c ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
      <select id="rq-cat" aria-label="Category">
        <option value="">All categories</option>
        ${(settings.categories || []).map(c => `<option ${reviewFilters.category === c ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
      <select id="rq-src" aria-label="Source">
        <option value="">All sources</option>
        <option value="upload" ${reviewFilters.source === 'upload' ? 'selected' : ''}>Added by you</option>
        <option value="email" ${reviewFilters.source === 'email' ? 'selected' : ''}>Email</option>
        <option value="import" ${reviewFilters.source === 'import' ? 'selected' : ''}>Imported</option>
      </select>
      ${items.length ? '<button class="btn small ghost" id="rq-select-all">Select all</button>' : ''}
      <span class="count">${items.length} shown</span>
    </div>` : ''}

    ${attentionHtml(attention)}
    ${setAsideHtml(setAside, discarded)}
    ${waitingPaymentsHtml(waiting, receipts)}
    ${items.length === 0 && !waiting.length && !attention.length && !setAside.length ? `<div class="card"><div class="empty"><div class="big">${icon('check', 34)}</div>All caught up — nothing to review.<br>${settings.email_enabled ? 'Add a receipt, or wait for the next email check.' : 'Add a receipt to get started.'}</div></div>` : ''}
    ${[...groups.entries()].map(([key, list]) => renderGroup(key, list, settings, receiptById.get(list[0].receipt_id))).join('')}

    ${discardedCount ? `<p class="inline-note section-gap">${discardedCount} item${discardedCount === 1 ? ' was' : 's were'} set aside as not eligible — <a href="#/discarded">view them</a>. Nothing is ever deleted.</p>` : ''}

    <div class="bulkbar" id="bulkbar" hidden>
      <span id="bulk-count"></span>
      <button class="btn small good" data-bulk="approve">${icon('check')} Approve</button>
      <button class="btn small" data-bulk="reject">${icon('x')} Reject</button>
      <span style="flex:1"></span>
      <button class="btn small ghost" id="bulk-clear" style="color:inherit">Clear</button>
    </div>`;

  $$('[data-hsa-card]').forEach(syncHsaCard);
  $('#rq-upload').addEventListener('click', () => $('#file-input').click());
  liveSearch('#rq-q', q => { reviewFilters.q = q; views.review(); });
  $('#rq-conf')?.addEventListener('change', e => { reviewFilters.confidence = e.target.value; views.review(); });
  $('#rq-cat')?.addEventListener('change', e => { reviewFilters.category = e.target.value; views.review(); });
  $('#rq-src')?.addEventListener('change', e => { reviewFilters.source = e.target.value; views.review(); });
  $('#rq-select-all')?.addEventListener('click', () => {
    const boxes = $$('.item input[type="checkbox"]');
    const allOn = boxes.every(b => b.checked);
    boxes.forEach(b => {
      b.checked = !allOn;
      const id = Number(b.dataset.id);
      b.checked ? selected.add(id) : selected.delete(id);
    });
    updateBulkbar(items);
  });

  main.onchange = e => {
    if (e.target.matches('select.pay-link') && e.target.value) {
      api(`/receipts/${e.target.dataset.pid}/link`, { method: 'POST', body: { receipt_id: Number(e.target.value) } })
        .then(() => { toast('Linked — the payment and its receipt are now kept and counted together'); views.review(); })
        .catch(err => { toastError(err); e.target.value = ''; });
      return;
    }
    if (e.target.matches('[data-hsa-card]')) {
      const ids = JSON.parse(e.target.dataset.hsaCard);
      saveHsaCard(items.filter(i => ids.includes(i.id)), e.target.checked);
      return;
    }
    if (e.target.matches('.item input[type="checkbox"]')) {
      const id = Number(e.target.dataset.id);
      e.target.checked ? selected.add(id) : selected.delete(id);
      updateBulkbar(items);
    }
  };

  // Clicking an item opens it beside the queue; clicking it again closes it. The description is
  // a real button, so screen readers announce it and Tab / Enter reach it.
  const rowFor = id => main.querySelector(`.item[data-id="${id}"]`);
  reviewShow = id => {
    const e = order.find(x => x.id === id);
    $$('.item.row-selected').forEach(r => { r.classList.remove('row-selected'); r.querySelector('.row-open')?.removeAttribute('aria-current'); });
    if (!e) { closePane(); return; }
    rowFor(id)?.classList.add('row-selected');
    rowFor(id)?.querySelector('.row-open')?.setAttribute('aria-current', 'true');
    const list = groups.get([...groups.keys()].find(k => groups.get(k).includes(e)));
    openReviewPane(e, settings, { list, order, rowFor });
  };

  main.onclick = actionHandler(async e => {
    const row = e.target.closest('.item[data-id]');
    if (row && (e.target.closest('.row-open') || !e.target.closest('input, button, a'))) {
      const id = Number(row.dataset.id);
      if (paneKey === 'review:' + id) closePane(); else reviewShow(id);
      return;
    }
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.act === 'view-receipt') window.open(`/api/receipts/${btn.dataset.rid}/file`, '_blank');
    if (btn.dataset.act === 'compare') {
      const id = Number(btn.dataset.eid), c = await compareDuplicates(id);
      if (c === 'reject' && paneKey === 'review:' + id) closePane();
      if (c) views.review();
      return;
    }
    const rid = Number(btn.dataset.rid);
    if (btn.dataset.act === 'att-add') {
      editExpenseModal(null, settings, async body => {
        const c = await approveGuarded(o => api('/expenses', { method: 'POST', body: { ...body, receipt_id: rid, ...o } }), { draft: { ...body, receipt_id: rid, receipt_mime: receiptById.get(rid)?.mime } });
        if (c === false) return;
        toast(approvedToast(c, 'Expense added with this receipt attached'));
        views.review();
      });
    }
    if (btn.dataset.act === 'att-retry') {
      await api(`/receipts/${rid}/retriage`, { method: 'POST' });
      toast('Trying again…');
      pollJobs();
      views.review();
    }
    if (btn.dataset.act === 'att-dismiss') {
      await api(`/receipts/${rid}/dismiss`, { method: 'POST' });
      toast('Kept — it stays in your backups and the All receipts export');
      views.review();
    }
    if (btn.dataset.act === 'aside-ok') {
      await api(`/receipts/${rid}/dismiss`, { method: 'POST' });
      toast('Kept as not eligible — find it any time in the set-aside list');
      views.review();
    }
    if (btn.dataset.act === 'aside-review') {
      for (const d of discarded.filter(d => d.receipt_id === rid)) await api(`/discarded/${d.id}/requeue`, { method: 'POST' });
      toast('Ready to review below');
      views.review();
    }
    if (btn.dataset.act === 'att-delete') {
      openModal(`
        <h3>Delete this file forever?</h3>
        <p style="font-size:13px;color:var(--ink-2);line-height:1.5">Nothing was added from it, so only the file goes. This can't be undone — if you might want it later, choose <strong>Nothing to add</strong> instead, which keeps it.</p>
        <div class="m-actions">
          <button class="btn" data-close>Cancel</button>
          <button class="btn" id="m-att-del" style="background:var(--critical);border-color:var(--critical);color:#fff">Delete forever</button>
        </div>`);
      $('#m-att-del').addEventListener('click', async () => {
        closeModal();
        try { await api(`/receipts/${rid}`, { method: 'DELETE' }); toast('File deleted'); } catch (err) { toastError(err); }
        views.review();
      });
    }
    if (btn.dataset.act === 'record-payment') {
      await api(`/receipts/${btn.dataset.rid}/record-payment`, { method: 'POST' });
      toast('Recorded as an expense — review it below');
      views.review();
    }
    if (btn.dataset.groupAct) {
      const ids = JSON.parse(btn.dataset.ids);
      if (!(await cardSaving)) return;
      const c = await approveGuarded(o => api('/expenses/bulk', { method: 'POST', body: { ids, action: btn.dataset.groupAct, ...o } }), { rejectId: ids.length === 1 ? ids[0] : null });
      if (c !== false) toast(`${ids.length} item${ids.length === 1 ? '' : 's'} ${btn.dataset.groupAct}${btn.dataset.groupAct === 'approve' ? 'd' : 'ed'}`);
      views.review();
    }
    if (btn.dataset.bulk) {
      const ids = [...selected];
      if (!(await cardSaving)) return;
      const c = await approveGuarded(o => api('/expenses/bulk', { method: 'POST', body: { ids, action: btn.dataset.bulk, ...o } }));
      if (c === false) return;
      toast(`${ids.length} item${ids.length === 1 ? '' : 's'} ${btn.dataset.bulk}${btn.dataset.bulk === 'approve' ? 'd' : 'ed'}`);
      selected.clear();
      views.review();
    }
    if (btn.id === 'bulk-clear') {
      selected.clear();
      $$('.item input[type="checkbox"]').forEach(b => b.checked = false);
      updateBulkbar(items);
    }
  });

  // Keep the panel in step with the queue: open the item a decision moved on to, or
  // refresh the open one — unless someone is typing in it (a background re-render
  // mustn't wipe an edit in progress).
  refreshBadge(); // the queue just changed under the badge
  const want = reviewNext ?? (paneKey?.startsWith('review:') ? Number(paneKey.slice(7)) : null);
  reviewNext = null;
  if (want != null) {
    const typing = paneKey === 'review:' + want && $('#detail-pane').contains(document.activeElement) && document.activeElement.matches('input, select, textarea');
    if (typing) rowFor(want)?.classList.add('row-selected'); else reviewShow(want);
  }

  function updateBulkbar(items) {
    const bar = $('#bulkbar');
    if (!bar) return;
    bar.hidden = selected.size === 0;
    if (selected.size) {
      const sum = items.filter(i => selected.has(i.id)).reduce((s, i) => s + i.amount, 0);
      $('#bulk-count').textContent = `${selected.size} selected · ${money(sum)}`;
    }
  }
};

// "Paid with my HSA card" saves as soon as it's ticked, on a whole receipt or one item, and
// every way of approving waits for it.
let cardSaving = Promise.resolve(true);
function saveHsaCard(list, on) {
  cardSaving = cardSaving.then(async () => {
    try {
      await api('/expenses/bulk', { method: 'POST', body: { ids: list.map(e => e.id), action: 'hsa_card', on } });
      list.forEach(e => { e.hsa_card = on ? 1 : 0; });
      return true;
    } catch (err) { toastError(err); return false; }
    finally {
      for (const e of list) {
        const box = main.querySelector(`.item[data-id="${e.id}"]`);
        if (box) box.dataset.card = e.hsa_card ? '1' : '';
        if (paneKey === 'review:' + e.id) $('#rp-hsa-card').checked = !!e.hsa_card;
      }
      $$('[data-hsa-card]').forEach(syncHsaCard);
    }
  });
  return cardSaving;
}
// A receipt's box follows its items: ticked for all of them, a dash for some.
function syncHsaCard(box) {
  const rows = [...box.closest('.group').querySelectorAll('.item')];
  const on = rows.filter(r => r.dataset.card).length;
  box.checked = on > 0 && on === rows.length;
  box.indeterminate = on > 0 && on < rows.length;
}

function renderGroup(key, list, settings, rc) {
  const first = list[0];
  const sum = list.reduce((s, e) => s + e.amount, 0);
  const ids = JSON.stringify(list.map(e => e.id));
  const unchecked = list.filter(notAiChecked).length;
  // Approving a whole receipt at once is only the obvious move when AI was sure of every line.
  const cautious = unchecked || list.some(e => e.confidence !== 'High');
  const fileName = first.receipt_id ? (first.receipt_original_name || first.receipt_filename || `Receipt #${first.receipt_id}`) : '';
  const who = (rc && receiptProvider(rc)) || first.provider;
  const when = (rc && receiptDate(rc)) || first.date;
  const title = first.receipt_id
    ? (who && who !== 'Unknown' ? `${who} · ${fmtDate(when)}` : fileName)
    : (first.order_ref ? `${first.provider} — order ${first.order_ref}` : first.provider || 'Ungrouped');
  return `
  <div class="card group">
    <div class="group-head">
      <span class="g-title">${esc(title)}</span>
      <span class="g-meta">${list.length} item${list.length === 1 ? '' : 's'} · ${money(sum)}</span>
      ${first.receipt_id ? `<button class="btn small ghost" data-act="view-receipt" data-rid="${first.receipt_id}" aria-label="View receipt" title="${esc(fileName)}">View receipt</button>` : ''}
      <span class="g-actions">
        <button class="btn small ${cautious ? '' : 'good'}" data-group-act="approve" data-ids='${ids}'>${icon('check')} Approve all</button>
        <button class="btn small" data-group-act="reject" data-ids='${ids}'>${icon('x')} Reject all</button>
      </span>
    </div>
    ${unchecked ? `<div class="g-fact warn">AI didn't check ${unchecked === list.length ? (list.length === 1 ? 'this item' : 'these items') : `${unchecked} of these items`} — only keyword matching did. Compare ${unchecked === 1 ? 'it' : 'them'} with the receipt before approving.</div>` : ''}
    ${receiptFactsHtml(rc)}
    <label class="hsa-card"><input type="checkbox" data-hsa-card='${ids}' ${list.every(e => e.hsa_card) ? 'checked' : ''}> Paid with my HSA card</label>
    ${list.map(e => `
      <div class="item row-click" data-id="${e.id}" data-card="${e.hsa_card ? '1' : ''}">
        <input type="checkbox" data-id="${e.id}" aria-label="Select ${esc(e.description)}">
        <div class="body">
          <button class="desc row-open" aria-controls="detail-pane">${esc(e.description)}</button>
          <div class="meta">
            <span>${fmtDate(e.date)}</span>·
            <span class="chip cat">${esc(e.category)}</span>
            ${confChip(e)}${preHsaChip(e, settings)}${dupButton(e)}
          </div>
        </div>
        <div class="amount">${money(e.amount)}</div>
      </div>`).join('')}
  </div>`;
}

// ---------------- Detail pane (reusable split-pane inspector) ----------------
let paneKey = null;

function openPane(key, html, wire) {
  const pane = $('#detail-pane');
  paneKey = key;
  pane.innerHTML = html;
  pane.hidden = false;
  document.querySelector('.layout').classList.add('panel-open');
  pane.querySelector('.drawer-close')?.addEventListener('click', closePane);
  if (wire) wire(pane);
}

function closePane() {
  const pane = $('#detail-pane');
  if (!pane || pane.hidden) return;
  pane.hidden = true;
  pane.innerHTML = '';
  paneKey = null;
  document.querySelector('.layout').classList.remove('panel-open');
  $$('.row-selected').forEach(r => r.classList.remove('row-selected'));
}

// Clickable rows open from the keyboard too: Tab to one, then Enter or Space.
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.row-click[tabindex]')) { e.preventDefault(); e.target.click(); }
});

// Escape closes the topmost thing: an open menu, then a dialog, then the detail pane.
document.addEventListener('keydown', e => {
  // Tab cycles within an open dialog instead of wandering into the page behind it.
  if (e.key === 'Tab' && modalOpen()) {
    const f = [...$('#modal').querySelectorAll('button, input, select, textarea, a[href]')].filter(el => !el.disabled && el.offsetParent);
    if (!f.length) return;
    const [first, last] = [f[0], f[f.length - 1]];
    if (!$('#modal').contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    return;
  }
  if (e.key !== 'Escape') return;
  const menu = document.querySelector('.menu:not([hidden])');
  if (menu) { menu.hidden = true; menu.parentElement.querySelector('[aria-expanded]')?.setAttribute('aria-expanded', 'false'); return; }
  modalOpen() ? closeModal() : closePane();
});

function expensePaneHtml(e, settings) {
  return `
  <div class="drawer-head">
    <div>
      <h2>${esc(e.description)}</h2>
      <div class="drawer-amount">${money(e.amount)} <span class="chip status-${e.status}" style="vertical-align:3px">${e.status.replace('pending_review', 'to review')}</span></div>
      ${e.list_amount != null ? `<div class="drawer-sub">What was actually paid — listed at ${money(e.list_amount)} before the receipt's discount.</div>` : ''}
    </div>
    <button class="btn small ghost drawer-close" title="Close" aria-label="Close">${icon('x')}</button>
  </div>
  <div class="drawer-body">
    <div class="drawer-meta">
      <div><div class="m-label">Date of service</div><div class="m-value">${fmtDate(e.date)} ${preHsaChip(e, settings)}</div></div>
      <div><div class="m-label">Provider</div><div class="m-value">${esc(e.provider || '—')}</div></div>
      <div><div class="m-label">Category</div><div class="m-value"><span class="chip cat">${esc(e.category)}</span></div></div>
      <div><div class="m-label">Withdrawn</div><div class="m-value">${e.hsa_card ? 'Paid with HSA card' : e.reimbursed ? `Yes — ${fmtDate(e.date_reimbursed)}` : 'Not yet'}</div></div>
      <div><div class="m-label">Source</div><div class="m-value">${esc({ upload: 'Added by you', email: 'Email', import: 'Imported', manual: 'Entered by hand' }[e.source_type] || e.source_type)}${e.payment_method ? ` · ${esc(e.payment_method)}` : ''}</div></div>
      <div><div class="m-label">AI confidence</div><div class="m-value">${notAiChecked(e) ? confChip(e) : e.confidence ? `<span class="chip conf-${esc(e.confidence)}">${esc(e.confidence)}</span>` : '—'}</div></div>
      ${e.order_ref ? `<div><div class="m-label">Order ref</div><div class="m-value mono">${esc(e.order_ref)}</div></div>` : ''}
      ${e.notes ? `<div><div class="m-label">Notes</div><div class="m-value">${esc(e.notes)}</div></div>` : ''}
    </div>
    ${e.duplicates?.length ? `<div class="pre-hsa-note dup">
      <strong>Possible duplicate.</strong> Same date, amount and provider as:
      ${e.duplicates.map(d => `<div style="margin-top:4px"><a href="#" data-goto="${d.id}">${dupLine(d)}</a></div>`).join('')}
      <div style="margin-top:8px"><button class="btn small" data-pane-act="compare">Compare receipts</button></div></div>` : ''}
    ${beforeEstablished(e, settings) ? `<div class="pre-hsa-note">${e.status !== 'approved'
      ? `Dated before your HSA was opened (${fmtDate(settings.hsa_established)}). The IRS only counts expenses from after that date — if you approve it, you'll choose whether to keep it as a record or count it.`
      : e.pre_hsa_override
        ? `Dated before your HSA was opened (${fmtDate(settings.hsa_established)}), but you marked it as counting toward your tax-free amount. Keep a note of why it qualifies — for example, the money came from an HSA you opened earlier.`
        : `Kept as a record. It's dated before your HSA was opened (${fmtDate(settings.hsa_established)}), so it doesn't count toward your tax-free amount.${e.reimbursed ? ' <strong>You marked it as withdrawn from your HSA</strong> — worth checking with a tax preparer.' : ''}`}
      ${e.status === 'approved' ? `<div style="margin-top:8px"><button class="btn small" data-pane-act="pre-hsa">${e.pre_hsa_override ? 'Make it record only' : 'It qualifies — count it'}</button></div>` : ''}</div>` : ''}
    ${e.rationale ? `<div class="drawer-section-title">Why it's eligible</div><div class="drawer-rationale">${esc(e.rationale)}</div>` : ''}
    <div class="drawer-section-title rc-head"><span>Receipt${e.receipt_original_name ? ` — ${esc(e.receipt_original_name)}` : ''}</span>
      ${e.receipt_id ? `<div class="menu-wrap">
        <button class="btn small ghost" data-rc-act="more" aria-haspopup="true" aria-expanded="false">More ▾</button>
        <div class="menu down" id="rc-menu" hidden>
          <button data-rc-act="download">${icon('download')} Download</button>
          <button data-rc-act="text">${icon('file')} Text the app read</button>
          <button data-rc-act="retriage">${icon('refresh')} Re-check with AI</button>
          <button class="danger" data-rc-act="delete-file">${icon('x')} Delete file…</button>
        </div></div>` : ''}</div>
    ${e.receipt_id
      ? receiptViewer(e.receipt_id, e.receipt_mime, 'Receipt')
      : `<p class="inline-note" style="margin:0">No receipt file attached to this entry.</p>`}
    <div id="rc-text" hidden><div class="drawer-section-title">Text the app read</div><pre class="rawtext" id="rc-text-body"></pre></div>
    <div class="drawer-confirm" id="rc-confirm" hidden></div>
    ${(e.payment_proofs || []).map(p => `
      <div class="drawer-section-title">Proof of payment — ${esc(p.name)}</div>
      <div class="g-fact good" style="margin:0 0 8px">${icon('check')} Paid by ${paidBy(p)}. Linked to this receipt and counted once.
        <button class="btn small ghost" data-rc-act="unlink" data-pid="${p.id}" title="If this payment isn't for this receipt">Unlink</button></div>
      ${receiptViewer(p.id, p.mime, 'Proof of payment', 'short')}`).join('')}
    <div class="drawer-confirm" id="pane-confirm" hidden>
      <div style="font-weight:650;font-size:13px;margin-bottom:3px">Delete this expense forever?</div>
      <div style="font-size:12.5px;color:var(--ink-2);margin-bottom:10px">It disappears from your records and totals permanently. If you're declining it as not eligible, use <strong>Reject</strong> instead — that keeps it in your records.</div>
      <button class="btn small" id="pane-delete-confirm" style="background:var(--critical);border-color:var(--critical);color:#fff">Delete forever</button>
      <button class="btn small ghost" id="pane-delete-cancel">Cancel</button>
    </div>
  </div>
  <div class="drawer-foot">
    ${e.status === 'approved'
      ? `<button class="btn primary" data-pane-act="toggle-reimb">${e.reimbursed ? 'Mark as not withdrawn' : 'Mark as withdrawn'}</button>`
      : e.status === 'pending_review'
        ? `<button class="btn good" data-pane-act="approve">${icon('check')} Approve</button>`
        : `<button class="btn primary" data-pane-act="reopen">${icon('undo')} Send back to Review</button>`}
    <button class="btn" data-pane-act="edit">Edit</button>
    ${e.receipt_id ? `<button class="btn" data-pane-act="open-receipt">${icon('eye')} Open receipt</button>` : ''}
    <span style="flex:1"></span>
    ${e.status !== 'rejected' ? `<button class="btn ghost danger" data-pane-act="reject">Reject</button>` : ''}
    <button class="btn ghost danger" data-pane-act="delete">Delete</button>
  </div>`;
}

// The receipt behind an expense: its More menu (download, the text the app read,
// re-check with AI, delete the file) and unlinking a card slip from it.
async function receiptAction(btn, e, pane, refresh) {
  const act = btn.dataset.rcAct;
  const menu = pane.querySelector('#rc-menu');
  const more = pane.querySelector('[data-rc-act="more"]');
  const closeMenu = () => { if (menu) menu.hidden = true; more?.setAttribute('aria-expanded', 'false'); };
  if (act === 'more') {
    const open = menu.hidden;
    closeMenu();
    if (open) {
      menu.hidden = false;
      more.setAttribute('aria-expanded', 'true');
      const onDoc = ev => { if (!ev.target.closest('.menu-wrap')) { closeMenu(); document.removeEventListener('click', onDoc, true); } };
      setTimeout(() => document.addEventListener('click', onDoc, true), 0);
    }
    return;
  }
  closeMenu();
  const id = e.receipt_id;
  if (act === 'download') location.href = `/api/receipts/${id}/file?download=1`;
  if (act === 'text') {
    const box = pane.querySelector('#rc-text');
    if (box.hidden) {
      const { raw_text } = await api(`/receipts/${id}/text`);
      pane.querySelector('#rc-text-body').textContent = raw_text || '(no text could be read from this file)';
    }
    box.hidden = !box.hidden;
    if (!box.hidden) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  if (act === 'retriage') {
    await api(`/receipts/${id}/retriage`, { method: 'POST' });
    toast('Re-checking this receipt — anything new will appear in Review');
    pollJobs();
  }
  if (act === 'unlink') {
    await api(`/receipts/${btn.dataset.pid}/unlink`, { method: 'POST' });
    toast("Unlinked — it's waiting in Review to be linked to the right receipt");
    refreshBadge();
    refresh(e.id);
  }
  if (act === 'delete-file') {
    // Say exactly what goes with the file before anything is deleted.
    const r = (await api('/receipts')).find(x => x.id === id);
    const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
    const goes = [];
    if (r?.approved_count) goes.push(`<strong>${n(r.approved_count, 'approved expense')}</strong>`);
    if (r && r.pending_count + r.rejected_count) goes.push(n(r.pending_count + r.rejected_count, 'other item') + ' waiting in Review or rejected');
    if (r?.discarded_count) goes.push(n(r.discarded_count, 'item') + ' set aside as not eligible');
    const box = pane.querySelector('#rc-confirm');
    box.innerHTML = `
      <div style="font-weight:650;font-size:13px;margin-bottom:3px">Delete this receipt file forever?</div>
      <div style="font-size:12.5px;color:var(--ink-2);margin-bottom:10px">The file is removed permanently${goes.length ? ', along with ' + goes.join(', ') : ''} — including this expense.
        ${r?.approved_count ? '<br><br>Approved expenses are your proof for taking money out tax-free — only delete this if the receipt was added by mistake.' : ''}
        <br><br>To decline an item as not eligible, use <strong>Reject</strong> instead — that keeps it in your records.</div>
      <button class="btn small" data-rc-act="delete-file-confirm" style="background:var(--critical);border-color:var(--critical);color:#fff">Delete file forever</button>
      <button class="btn small ghost" data-rc-act="delete-file-cancel">Cancel</button>`;
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  if (act === 'delete-file-cancel') pane.querySelector('#rc-confirm').hidden = true;
  if (act === 'delete-file-confirm') {
    await api(`/receipts/${id}`, { method: 'DELETE' });
    toast('Receipt file deleted');
    refreshBadge();
    closePane();
    refresh();
  }
}

/** Opens the inspector for an expense. `refresh(idToKeepOpen)` re-renders the host view. */
function openExpensePane(e, settings, refresh) {
  openPane('expense:' + e.id, expensePaneHtml(e, settings), pane => {
    pane.onclick = actionHandler(async ev => {
      const file = ev.target.closest('[data-open-file]');
      if (file) { window.open(`/api/receipts/${file.dataset.openFile}/file`, '_blank'); return; }
      const go = ev.target.closest('[data-goto]');
      if (go) { ev.preventDefault(); refresh(Number(go.dataset.goto)); return; }
      const rc = ev.target.closest('[data-rc-act]');
      if (rc) { await receiptAction(rc, e, pane, refresh); return; }
      const btn = ev.target.closest('button');
      if (!btn) return;
      if (btn.id === 'pane-delete-cancel') { pane.querySelector('#pane-confirm').hidden = true; return; }
      if (btn.id === 'pane-delete-confirm') {
        await api(`/expenses/${e.id}`, { method: 'DELETE' });
        toast('Expense deleted');
        closePane();
        refresh();
        return;
      }
      const act = btn.dataset.paneAct;
      if (!act) return;
      if (act === 'delete') {
        const c = pane.querySelector('#pane-confirm');
        c.hidden = false;
        c.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      if (act === 'open-receipt') window.open(`/api/receipts/${e.receipt_id}/file`, '_blank');
      if (act === 'edit') {
        editExpenseModal(e, settings, async patch => {
          await api(`/expenses/${e.id}`, { method: 'PATCH', body: patch });
          toast('Saved');
          refresh(e.id);
        });
      }
      if (act === 'approve') {
        const c = await approveGuarded(o => api(`/expenses/${e.id}/approve`, { method: 'POST', body: o }), { rejectId: e.id });
        if (c !== false) toast(approvedToast(c));
        refresh(e.id);
      }
      if (act === 'reject') { await api(`/expenses/${e.id}/reject`, { method: 'POST' }); toast('Rejected (kept in records)'); refresh(e.id); }
      if (act === 'compare' && await compareDuplicates(e.id)) refresh(e.id);
      if (act === 'pre-hsa') {
        await api(`/expenses/${e.id}/pre-hsa`, { method: 'POST', body: { count: !e.pre_hsa_override } });
        toast(e.pre_hsa_override ? 'Kept as a record — not counted' : 'Now counts toward your tax-free amount');
        refresh(e.id);
      }
      if (act === 'reopen') { await api(`/expenses/${e.id}/reopen`, { method: 'POST' }); toast('Sent back to Review'); refresh(e.id); }
      if (act === 'toggle-reimb') {
        if (e.reimbursed) {
          await api(`/expenses/${e.id}/reimburse`, { method: 'POST', body: { reimbursed: false } });
          toast('Marked as not withdrawn');
          refresh(e.id);
        } else {
          reimburseModal(async date => {
            await api(`/expenses/${e.id}/reimburse`, { method: 'POST', body: { reimbursed: true, date_reimbursed: date } });
            toast('Marked as withdrawn');
            refresh(e.id);
          });
        }
      }
    });
  });
}

// ---------------- Review panel ----------------
// The Review queue's inspector: the receipt on top, the fields to check against it
// (saved as you leave each one), and Approve / Reject, which move on to the next item.
function reviewPaneHtml(e, settings, { list, next }) {
  const pos = list.length > 1 ? ` · item ${list.indexOf(e) + 1} of ${list.length} on this receipt` : '';
  const field = (id, label, input, cls = '') => `<div class="field ${cls}"><label for="${id}">${label}</label>${input}</div>`;
  const text = (id, key, attrs = '') => `<input id="${id}" data-field="${key}" value="${esc(e[key] ?? '')}" ${attrs}>`;
  return `
  <div class="drawer-head">
    <div>
      <h2 id="rp-title">${esc(e.description)}</h2>
      <div class="drawer-amount"><span id="rp-amount">${money(e.amount)}</span> <span class="chip status-pending_review" style="vertical-align:3px">to review</span></div>
      <div class="drawer-sub">${esc(e.provider || '—')} · ${fmtDate(e.date)}${pos}</div>
    </div>
    <button class="btn small ghost drawer-close" title="Close" aria-label="Close">${icon('x')}</button>
  </div>
  <div class="drawer-body">
    ${e.receipt_id ? receiptViewer(e.receipt_id, e.receipt_mime, 'Receipt') : '<p class="inline-note" style="margin:0">No receipt file attached to this item.</p>'}
    ${e.duplicates?.length ? `<div class="pre-hsa-note dup">
      <strong>Possible duplicate.</strong> Same date, amount and provider as:
      ${e.duplicates.map(d => `<div style="margin-top:4px">${dupLine(d)}</div>`).join('')}
      <div style="margin-top:8px"><button class="btn small" data-rp-act="compare">Compare receipts</button></div></div>` : ''}
    ${beforeEstablished(e, settings) ? `<div class="pre-hsa-note">Dated before your HSA was opened (${fmtDate(settings.hsa_established)}). The IRS only counts expenses from after that date — if you approve it, you'll choose whether to keep it as a record or count it.</div>` : ''}

    <label class="hsa-card"><input type="checkbox" id="rp-hsa-card" ${e.hsa_card ? 'checked' : ''}> <span>Paid with my HSA card<small>Your HSA already paid for this, so it won't count as money you can still withdraw.</small></span></label>

    <div class="drawer-section-title">Check against the receipt</div>
    <div class="pane-fields">
      ${field('rp-date', 'Date', text('rp-date', 'date', 'type="date"'))}
      ${field('rp-amount-in', 'Amount ($)', text('rp-amount-in', 'amount', 'type="number" step="0.01" min="0"'))}
      ${field('rp-desc', 'Description', text('rp-desc', 'description'), 'full')}
      ${field('rp-provider', 'Provider', text('rp-provider', 'provider'))}
      ${field('rp-cat', 'Category', `<select id="rp-cat" data-field="category">${(settings.categories || []).map(c => `<option ${e.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`)}
    </div>
    <details class="pane-more">
      <summary>More fields (payment method, order ref, notes)</summary>
      <div class="pane-fields">
        ${field('rp-pay', 'Payment method', text('rp-pay', 'payment_method'))}
        ${field('rp-order', 'Order / receipt ref', text('rp-order', 'order_ref'))}
        ${field('rp-notes', 'Notes', `<textarea id="rp-notes" data-field="notes" rows="2">${esc(e.notes || '')}</textarea>`, 'full')}
      </div>
    </details>
    <div class="pane-save" id="rp-save" aria-live="polite"></div>

    ${e.rationale ? `<div class="drawer-section-title">Why it's eligible</div><div class="drawer-rationale">${esc(e.rationale)} ${confChip(e)}</div>` : ''}
  </div>
  <div class="drawer-foot">
    <button class="btn good" data-rp-act="approve">${icon('check')} Approve</button>
    <button class="btn danger" data-rp-act="reject" title="Kept in your records">${icon('x')} Reject</button>
    ${next ? `<button class="btn ghost small rp-next" data-rp-act="skip" title="Leave this one for later">Next: ${esc(next.description.length > 28 ? next.description.slice(0, 27) + '…' : next.description)} ${icon('arrowRight')}</button>` : ''}
  </div>`;
}

function openReviewPane(e, settings, { list, order, rowFor }) {
  const idx = order.indexOf(e);
  // After a decision this item leaves the queue: go to the one after it, else the first left.
  const next = order.slice(idx + 1)[0] || order.find(x => x !== e) || null;
  openPane('review:' + e.id, reviewPaneHtml(e, settings, { list, next }), pane => {
    const status = pane.querySelector('#rp-save');
    let saving = Promise.resolve(true);

    // Each field saves when you leave it, like Settings — no Save button to forget.
    const save = async input => {
      const key = input.dataset.field;
      let value = input.value;
      if (key === 'amount') value = Number(value);
      if ((key === 'amount' && !(value > 0)) || ((key === 'date' || key === 'description') && !String(value).trim())) {
        status.className = 'pane-save err';
        status.textContent = key === 'amount' ? 'Amount must be more than $0.' : `${key === 'date' ? 'Date' : 'Description'} is required.`;
        return false;
      }
      if (String(value) === String(e[key] ?? '')) return true;
      try {
        await api(`/expenses/${e.id}`, { method: 'PATCH', body: { [key]: value } });
      } catch (err) {
        status.className = 'pane-save err';
        status.textContent = err.message;
        return false;
      }
      e[key] = value;
      status.className = 'pane-save ok';
      status.textContent = 'Saved ✓';
      // Keep the heading and the queue row in step without re-rendering (that would steal focus).
      if (key === 'description') { pane.querySelector('#rp-title').textContent = value; rowFor(e.id)?.querySelector('.desc')?.replaceChildren(value); }
      if (key === 'amount') {
        pane.querySelector('#rp-amount').textContent = money(value);
        rowFor(e.id)?.querySelector('.amount')?.replaceChildren(money(value));
        const count = (xs, word = 'item') => `${xs.length} ${word}${xs.length === 1 ? '' : 's'} · ${money(xs.reduce((s, x) => s + x.amount, 0))}`;
        rowFor(e.id)?.closest('.group')?.querySelector('.g-meta')?.replaceChildren(count(list));
        $('#rq-total')?.replaceChildren(count(order));
      }
      return true;
    };
    pane.onchange = ev => {
      if (ev.target.id === 'rp-hsa-card') { saveHsaCard([e], ev.target.checked); return; }
      if (!ev.target.dataset.field) return;
      saving = saving.then(() => save(ev.target));
    };
    // Escape in a field leaves the field (which saves it); a second Escape closes the panel.
    pane.onkeydown = ev => {
      if (ev.key === 'Escape' && ev.target.dataset?.field) { ev.stopPropagation(); ev.target.blur(); }
    };

    const moveOn = async () => { reviewNext = next?.id ?? null; await views.review(); refreshBadge(); };
    pane.onclick = actionHandler(async ev => {
      const file = ev.target.closest('[data-open-file]');
      if (file) { window.open(`/api/receipts/${file.dataset.openFile}/file`, '_blank'); return; }
      const act = ev.target.closest('[data-rp-act]')?.dataset.rpAct;
      if (!act) return;
      if (act === 'skip') { reviewShow(next.id); return; }
      if (act === 'compare') {
        const c = await compareDuplicates(e.id);
        if (c === 'reject') await moveOn();
        if (c === 'keep') { reviewNext = e.id; await views.review(); }
        return;
      }
      if (act === 'reject') {
        await api(`/expenses/${e.id}/reject`, { method: 'POST' });
        toast('Rejected (kept in records)');
        await moveOn();
        return;
      }
      if (act === 'approve') {
        // Finish any save in progress (and the field being edited) before approving.
        const active = pane.contains(document.activeElement) && document.activeElement.dataset.field ? document.activeElement : null;
        if (active) saving = saving.then(() => save(active));
        if (!(await saving) || !(await cardSaving)) return;
        const c = await approveGuarded(o => api(`/expenses/${e.id}/approve`, { method: 'POST', body: o }), { rejectId: e.id });
        if (c === false) {
          // Cancelled stays here; "Reject this one" from the duplicate question moves on.
          if ((await api(`/expenses/${e.id}`)).status === 'rejected') await moveOn();
          return;
        }
        toast(e.hsa_card ? 'Approved, already paid from your HSA' : approvedToast(c));
        await moveOn();
      }
    });
  });
}

// ---------------- Ledger ----------------
const ledgerFilters = { q: '', category: '', year: '', status: 'approved', reimbursed: '', pre_hsa: '' };
const ledgerSelected = new Set();

views.ledger = async function ({ open } = {}) {
  main.innerHTML = '<div class="empty">Loading…</div>';
  const params = new URLSearchParams();
  const settings = await api('/settings');
  if (!settings.hsa_established) ledgerFilters.pre_hsa = '';
  for (const [k, v] of Object.entries(ledgerFilters)) if (v) params.set(k, v);
  const rows = await api('/expenses?' + params);
  const stats = await api('/stats');
  const years = [...new Set(stats.byYear.map(y => y.year))];
  const total = rows.reduce((s, e) => s + e.amount, 0);
  // The footer splits the total the same way Home does, so the two always reconcile.
  const sumWhere = f => rows.filter(f).reduce((s, e) => s + e.amount, 0);
  const recordOnlySum = sumWhere(e => isRecordOnly(e, settings));
  const notApprovedSum = sumWhere(e => e.status !== 'approved');
  const countedSum = sumWhere(e => e.status === 'approved' && !isRecordOnly(e, settings));
  const footParts = recordOnlySum || notApprovedSum
    ? [countedSum && `Counted ${money(countedSum)}`, recordOnlySum && `Records only (before HSA) ${money(recordOnlySum)}`,
      notApprovedSum && `Not approved ${money(notApprovedSum)}`].filter(Boolean).join(' · ') + ` · Total ${money(total)}`
    : `Total: ${money(total)}`;

  // Every row says "approved" when that's the filter — skip the column and give the space to descriptions.
  // When Status shows, the reimbursed date rides in it instead of a column of its own, so the table still fits.
  const showStatus = ledgerFilters.status !== 'approved';

  main.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Expenses</h1>
        <div class="sub">Everything you've approved, kept with its receipt. Click a row to see the details.</div>
      </div>
      <div class="actions">
        ${exportMenu()}
        <button class="btn primary" id="lg-add">${icon('plus')} Add expense</button>
      </div>
    </div>

    <div class="filters">
      <input type="search" id="lg-q" placeholder="Search…" aria-label="Search expenses" value="${esc(ledgerFilters.q)}">
      <select id="lg-status" aria-label="Status">
        <option value="approved" ${ledgerFilters.status === 'approved' ? 'selected' : ''}>Approved</option>
        <option value="rejected" ${ledgerFilters.status === 'rejected' ? 'selected' : ''}>Rejected</option>
        <option value="" ${ledgerFilters.status === '' ? 'selected' : ''}>All statuses</option>
      </select>
      <select id="lg-cat" aria-label="Category">
        <option value="">All categories</option>
        ${(settings.categories || []).map(c => `<option ${ledgerFilters.category === c ? 'selected' : ''}>${c}</option>`).join('')}
      </select>
      <select id="lg-year" aria-label="Year">
        <option value="">All years</option>
        ${years.map(y => `<option ${ledgerFilters.year === y ? 'selected' : ''}>${y}</option>`).join('')}
      </select>
      <select id="lg-reimb" aria-label="Withdrawn">
        <option value="">Withdrawn or not</option>
        <option value="no" ${ledgerFilters.reimbursed === 'no' ? 'selected' : ''}>Not withdrawn</option>
        <option value="yes" ${ledgerFilters.reimbursed === 'yes' ? 'selected' : ''}>Withdrawn</option>
      </select>
      ${settings.hsa_established ? `<select id="lg-prehsa" aria-label="Date">
        <option value="">Any date</option>
        <option value="1" ${ledgerFilters.pre_hsa ? 'selected' : ''}>Before HSA opened</option>
      </select>` : ''}
      <span class="count">${rows.length} rows · ${money(total)}</span>
    </div>

    <div class="card"><div class="table-wrap"><table class="data" id="lg-table">
      <thead><tr>
        <th style="width:26px"><input type="checkbox" id="lg-all" title="Select all" aria-label="Select all"></th>
        <th data-sort="date">Date</th><th class="col-extra" data-sort="provider">Provider</th><th data-sort="description">Description</th><th class="col-extra" data-sort="category">Category</th>
        <th class="num" data-sort="amount" data-type="num">Amount</th>${showStatus ? '<th data-sort="status">Status</th>' : '<th class="col-extra" data-sort="reimbursed">Withdrawn</th>'}
      </tr></thead>
      <tbody>
        ${rows.map(e => `
        <tr class="row-click ${paneKey === 'expense:' + e.id ? 'row-selected' : ''}" data-id="${e.id}" tabindex="0">
          <td><input type="checkbox" class="lg-check" data-id="${e.id}" aria-label="Select ${esc(e.description)}" ${ledgerSelected.has(e.id) ? 'checked' : ''}></td>
          <td style="white-space:nowrap" data-v="${esc(e.date)}">${fmtDate(e.date)}</td>
          <td class="col-extra">${esc(e.provider)}</td>
          <td>${esc(e.description)}${beforeEstablished(e, settings) || e.duplicates?.length ? `<div class="row-chips">${preHsaChip(e, settings)}${dupChip(e)}</div>` : ''}</td>
          <td class="col-extra"><span class="chip cat">${esc(e.category)}</span></td>
          <td class="num" data-v="${e.amount}">${money(e.amount)}</td>
          ${showStatus
            ? `<td><span class="chip status-${e.status}">${e.status.replace('pending_review', 'to review')}</span>${e.reimbursed ? `<div class="good-text" style="font-size:12px;margin-top:3px">Withdrawn ${fmtDate(e.date_reimbursed)}</div>` : ''}</td>`
            : `<td class="col-extra" data-v="${e.reimbursed ? esc(e.date_reimbursed || '9999') : ''}">${e.reimbursed ? `<span class="good-text">${icon('check')} ${fmtDate(e.date_reimbursed)}</span>` : '<span class="muted">No</span>'}</td>`}
        </tr>`).join('') || '<tr><td colspan="8" class="empty">No matching expenses</td></tr>'}
      </tbody>
      ${rows.length ? `<tfoot><tr><td colspan="99" style="text-align:right">${footParts}</td></tr></tfoot>` : ''}
    </table></div></div>

    <div class="bulkbar" id="lg-bulkbar" hidden>
      <span id="lg-bulk-count"></span>
      <button class="btn small good" data-bulk="reimburse">${icon('check')} Mark as withdrawn</button>
      <button class="btn small" data-bulk="unreimburse">Mark as not withdrawn</button>
      <button class="btn small" data-bulk="receipts">${icon('download')} Receipts</button>
      <button class="btn small" data-bulk="csv">${icon('download')} CSV</button>
      <button class="btn small" data-bulk="category">Category…</button>
      <button class="btn small" data-bulk="reject">${icon('x')} Reject</button>
      <button class="btn small danger" data-bulk="delete">Delete…</button>
      <span style="flex:1"></span>
      <button class="btn small ghost" id="lg-bulk-clear" style="color:inherit">Clear</button>
    </div>`;

  const refresh = async keepPaneId => {
    await views.ledger();
    if (!keepPaneId) return;
    try {
      const fresh = await api(`/expenses/${keepPaneId}`);
      const tr = document.querySelector(`tr[data-id="${keepPaneId}"]`);
      tr?.classList.add('row-selected');
      openExpensePane(fresh, settings, refresh);
    } catch {
      closePane();
    }
  };

  sortable($('#lg-table'), 'ledger');
  liveSearch('#lg-q', q => { ledgerFilters.q = q; refresh(); });
  $('#lg-status').addEventListener('change', e => { ledgerFilters.status = e.target.value; refresh(); });
  $('#lg-cat').addEventListener('change', e => { ledgerFilters.category = e.target.value; refresh(); });
  $('#lg-year').addEventListener('change', e => { ledgerFilters.year = e.target.value; refresh(); });
  $('#lg-reimb').addEventListener('change', e => { ledgerFilters.reimbursed = e.target.value; refresh(); });
  $('#lg-prehsa')?.addEventListener('change', e => { ledgerFilters.pre_hsa = e.target.value; refresh(); });
  wireExportMenu();
  $('#lg-add').addEventListener('click', () => {
    editExpenseModal(null, settings, async body => {
      const c = await approveGuarded(o => api('/expenses', { method: 'POST', body: { ...body, ...o } }), { draft: body });
      if (c !== false) toast(approvedToast(c, 'Expense added'));
      refresh();
    });
  });

  // Prune selections that no longer match the current filter
  const visibleIds = new Set(rows.map(r => r.id));
  for (const id of [...ledgerSelected]) if (!visibleIds.has(id)) ledgerSelected.delete(id);

  const updateBulkbar = () => {
    const bar = $('#lg-bulkbar');
    if (!bar) return;
    bar.hidden = ledgerSelected.size === 0;
    if (ledgerSelected.size) {
      const sum = rows.filter(r => ledgerSelected.has(r.id)).reduce((s, r) => s + r.amount, 0);
      $('#lg-bulk-count').textContent = `${ledgerSelected.size} selected · ${money(sum)}`;
    }
    const all = $('#lg-all');
    if (all) all.checked = rows.length > 0 && ledgerSelected.size === rows.length;
  };
  updateBulkbar();

  main.onchange = ev => {
    if (ev.target.id === 'lg-all') {
      const on = ev.target.checked;
      ledgerSelected.clear();
      if (on) rows.forEach(r => ledgerSelected.add(r.id));
      $$('.lg-check').forEach(c => c.checked = on);
      updateBulkbar();
    } else if (ev.target.classList.contains('lg-check')) {
      const id = Number(ev.target.dataset.id);
      ev.target.checked ? ledgerSelected.add(id) : ledgerSelected.delete(id);
      updateBulkbar();
    }
  };

  main.onclick = ev => {
    const bulkBtn = ev.target.closest('button[data-bulk]');
    if (bulkBtn) { handleBulk(bulkBtn.dataset.bulk); return; }
    if (ev.target.closest('#lg-bulk-clear')) {
      ledgerSelected.clear();
      $$('.lg-check').forEach(c => c.checked = false);
      updateBulkbar();
      return;
    }
    const tr = ev.target.closest('tr[data-id]');
    if (!tr || ev.target.closest('button, a, input, label')) return;
    const id = Number(tr.dataset.id);
    if (paneKey === 'expense:' + id) { closePane(); return; }
    $$('.row-selected').forEach(r => r.classList.remove('row-selected'));
    tr.classList.add('row-selected');
    const e = rows.find(x => x.id === id);
    if (e) openExpensePane(e, settings, refresh);
  };

  if (open) refresh(open);

  async function handleBulk(action) {
    const ids = [...ledgerSelected];
    if (!ids.length) return;
    const done = async msg => { ledgerSelected.clear(); toast(msg); await refresh(); };

    if (action === 'receipts') { location.href = '/api/export/receipts?ids=' + ids.join(','); return; }
    if (action === 'csv') { location.href = '/api/export/csv?ids=' + ids.join(','); return; }
    if (action === 'reimburse') {
      reimburseModal(async date => {
        const r = await api('/expenses/bulk', { method: 'POST', body: { ids, action: 'reimburse', date_reimbursed: date } });
        done(r.count < ids.length
          ? `${r.count} marked as withdrawn (${ids.length - r.count} skipped — only approved expenses can be)`
          : `${r.count} marked as withdrawn`);
      });
    }
    if (action === 'unreimburse') {
      await api('/expenses/bulk', { method: 'POST', body: { ids, action: 'unreimburse' } });
      done(`${ids.length} marked as not withdrawn`);
    }
    if (action === 'reject') {
      await api('/expenses/bulk', { method: 'POST', body: { ids, action: 'reject' } });
      done(`${ids.length} rejected (kept in records)`);
    }
    if (action === 'category') {
      openModal(`
        <h3>Change category for ${ids.length} item${ids.length === 1 ? '' : 's'}</h3>
        <div class="field"><label for="m-bulk-cat">Category</label>
          <select id="m-bulk-cat">${(settings.categories || []).map(c => `<option>${c}</option>`).join('')}</select></div>
        <div class="m-actions">
          <button class="btn" data-close>Cancel</button>
          <button class="btn primary" id="m-bulk-cat-ok">Change</button>
        </div>`);
      $('#m-bulk-cat-ok').addEventListener('click', async () => {
        const category = $('#m-bulk-cat').value;
        closeModal();
        await api('/expenses/bulk', { method: 'POST', body: { ids, action: 'category', category } });
        done(`${ids.length} moved to ${category}`);
      });
    }
    if (action === 'delete') {
      openModal(`
        <h3>Delete ${ids.length} expense${ids.length === 1 ? '' : 's'} forever?</h3>
        <p style="font-size:13px;color:var(--ink-2)">They disappear from your records and totals permanently. If you're declining them as not eligible, use <strong>Reject</strong> instead — that keeps them in your records.</p>
        <div class="m-actions">
          <button class="btn" data-close>Cancel</button>
          <button class="btn" id="m-bulk-del-ok" style="background:var(--critical);border-color:var(--critical);color:#fff">Delete forever</button>
        </div>`);
      $('#m-bulk-del-ok').addEventListener('click', async () => {
        closeModal();
        await api('/expenses/bulk', { method: 'POST', body: { ids, action: 'delete' } });
        closePane();
        done(`${ids.length} deleted`);
      });
    }
  }
};

// ---------------- Export menu ----------------
// Exports live with the records they export. (The full JSON is inside the backup zip.)
const exportMenu = () => `
  <div class="menu-wrap">
    <button class="btn" id="export-btn" aria-haspopup="true" aria-expanded="false">${icon('download')} Export ▾</button>
    <div class="menu down export-menu" id="export-menu" hidden>
      <a href="/api/export/pdf">${icon('file')}<span>Tax summary (PDF)<small>Itemized totals for a tax preparer</small></span></a>
      <a href="/api/export/csv">${icon('table')}<span>Spreadsheet (CSV)<small>Approved expenses</small></span></a>
      <a href="/api/export/csv?all=1">${icon('table')}<span>Spreadsheet, all records (CSV)<small>Includes items to review and rejected</small></span></a>
      <a href="/api/export/receipts?all=1">${icon('zip')}<span>All receipts (zip)<small>Every receipt file, with a spreadsheet of all records</small></span></a>
      <a href="/api/export/zip">${icon('zip')}<span>Full backup (zip)<small>Everything, including every receipt file</small></span></a>
    </div>
  </div>`;
function wireExportMenu() {
  const btn = $('#export-btn'), menu = $('#export-menu');
  if (!btn) return;
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', onDoc, true); };
  const onDoc = ev => { if (!ev.target.closest('.menu-wrap') || ev.target.closest('#export-menu a')) setTimeout(close, 0); };
  btn.addEventListener('click', () => {
    if (!menu.hidden) return close();
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', onDoc, true);
  });
}

views.discarded = async function () {
  main.innerHTML = '<div class="empty">Loading…</div>';
  const rows = await api('/discarded');
  main.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Set aside as not eligible</h1>
        <div class="sub">Lines from your receipts that were judged clearly not HSA-eligible (groceries, gifts and the like). They're kept, never deleted — send back to Review anything you disagree with.</div>
      </div>
      <div class="actions"><button class="btn" id="dc-back">${icon('arrowLeft')} Review</button></div>
    </div>
    <div class="card"><div class="table-wrap"><table class="data" id="dc-table">
      <thead><tr><th data-sort="when">When</th><th data-sort="item">Item</th><th class="num" data-sort="amount" data-type="num">Amount</th><th data-sort="why">Why</th><th>Receipt</th><th></th></tr></thead>
      <tbody>
        ${rows.map(d => `
        <tr>
          <td style="white-space:nowrap" data-v="${esc(d.created_at)}">${fmtDate(d.created_at)}</td>
          <td>${esc(d.description)}</td>
          <td class="num" data-v="${d.amount ?? ''}">${d.amount != null ? money(d.amount) : '—'}</td>
          <td class="muted">${esc(d.reason)}</td>
          <td>${d.receipt_id ? `<button class="btn small ghost" data-act="view-receipt" data-rid="${d.receipt_id}">${icon('eye')}</button>` : '—'}</td>
          <td class="actions-cell">${d.amount != null ? `<button class="btn small ghost" data-act="requeue" data-id="${d.id}">${icon('undo')} Send back to Review</button>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="6" class="empty">Nothing set aside yet</td></tr>'}
      </tbody>
    </table></div></div>`;

  sortable($('#dc-table'), 'discarded');
  $('#dc-back').addEventListener('click', () => navigate('review'));

  main.onclick = actionHandler(async e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.act === 'view-receipt') window.open(`/api/receipts/${btn.dataset.rid}/file`, '_blank');
    if (btn.dataset.act === 'requeue') {
      await api(`/discarded/${btn.dataset.id}/requeue`, { method: 'POST' });
      await refreshBadge();
      const waiting = Number($('#review-badge').textContent) || 0;
      toast(`Sent back to Review — ${waiting} item${waiting === 1 ? '' : 's'} waiting`);
      views.discarded();
    }
  });
};




// ---------------- Settings ----------------
views.settings = async function () {
  main.innerHTML = '<div class="empty">Loading…</div>';
  const s = await api('/settings');

  // Each section shows how things are; setup steps only appear when something isn't set up yet.
  main.innerHTML = `
    <div class="page-head"><div><h1>Settings</h1><div class="sub">Changes save automatically.</div></div></div>

    <div class="settings-form">
      <div class="card settings-section">
        <h3>Your HSA</h3>
        <div class="set-inline"><label for="set-hsa-established">Date your HSA was opened</label>
          <input type="date" id="set-hsa-established" value="${esc(s.hsa_established || '')}"></div>
        <div class="set-hint">Expenses before this date are kept as records, not counted.<br>Moved money from an earlier HSA? Use the date that one was opened.</div>
      </div>
      <div class="card settings-section" id="ai-section"></div>
      <div class="card settings-section" id="intake-section"></div>
      <div class="card settings-section" id="assistants-section"></div>
      <div class="card settings-section" id="backup-section"></div>
      ${navigator.userAgent.includes('Electron') ? '' : `
      <div class="card settings-section">
        <h3>App</h3>
        <div class="s-sub">HSA Tracker works like a regular app: the icon opens it, and a few minutes after you close this tab it shuts itself down. Receipt processing and email checking happen while it's open.</div>
        <button class="btn small ghost" id="app-quit">Quit now instead of waiting</button>
      </div>`}
    </div>`;

  // Changing the date changes the totals — say so right away, in one line.
  $('#set-hsa-established').addEventListener('change', async e => {
    try {
      await api('/settings', { method: 'PUT', body: { hsa_established: e.target.value } });
      const st = await api('/stats');
      const n = st.record_only_count;
      toast(!e.target.value ? 'Saved — with no date set, every approved expense counts'
        : n ? `Saved — ${n} approved expense${n === 1 ? '' : 's'} (${money(st.record_only_total)}) ${n === 1 ? 'is' : 'are'} before this date and kept as records, not counted`
          : 'Saved — no approved expenses are dated before this', 6000);
    } catch (err) { toastError(err); }
  });

  renderAiSection();
  renderIntakeSection();
  renderAssistantsSection();
  renderBackupSection();

  $('#app-quit')?.addEventListener('click', async () => {
    try { await api('/quit', { method: 'POST' }); } catch { }
    document.body.innerHTML = '<div class="empty" style="padding-top:20vh"><div class="big">👋</div><h2>HSA Tracker is closed.</h2><p class="muted">You can close this tab. Click the HSA Tracker icon whenever you want it back.</p></div>';
  });
};

// ---- Eligibility checks: one key field; the key itself says which service it's for.
async function renderAiSection(editing = false) {
  const el = $('#ai-section');
  if (!el) return;
  const st = await api('/ai/status');
  const on = st.provider !== 'keywords';
  const name = st.provider === 'anthropic-api' ? 'Claude' : 'ChatGPT';
  const failing = on && st.lastTest && !st.lastTest.ok;
  const status = !on || editing ? '' : failing
    ? `<div class="bk-status warn"><div class="dot">!</div><div><div class="t1">AI checking isn't working right now</div>
        <div class="t2">${esc(st.lastTest.error)} — receipts are checked with keyword matching until it's fixed.</div></div>
        <button class="btn small" data-ai="edit">Change key</button></div>`
    : `<div class="bk-status"><div class="dot">✓</div><div><div class="t1">AI checking is on</div>
        <div class="t2">Using your own ${name} key (…${esc(st.keyEnding)})</div></div>
        <button class="btn small" data-ai="edit">Change key</button></div>`;
  const editor = on && !editing ? '' : `
    <label for="ai-key">API key</label>
    <div class="key-row"><input type="password" id="ai-key" placeholder="Paste a Claude or ChatGPT key" autocomplete="off" spellcheck="false">
      <button class="btn primary" data-ai="save">Save</button>${editing ? '<button class="btn ghost" data-ai="cancel">Cancel</button>' : ''}</div>
    <div class="set-links"><a href="https://console.anthropic.com/settings/keys" target="_blank">Get a Claude key (recommended) ›</a><a href="https://platform.openai.com/api-keys" target="_blank">Get a ChatGPT key ›</a></div>
    <div class="ai-msg" id="ai-msg" aria-live="polite"></div>
    <div class="set-hint">AI splits each receipt into items and checks them against IRS rules. Only the receipt's text is sent, using your own key — pennies per receipt.<br>
      ${on ? '<a href="#" data-ai="off">Turn AI checking off</a> — receipts would be checked with basic keyword matching instead.' : 'No key? Receipts are checked with basic keyword matching — free, but less accurate.'}</div>`;
  el.innerHTML = `<h3>Eligibility checks</h3>${status}${editor}`;

  const msg = (text, cls = '') => { const m = $('#ai-msg'); if (m) { m.className = 'ai-msg ' + cls; m.textContent = text; } };
  let busy = false;
  const submit = async () => {
    const key = $('#ai-key')?.value.trim();
    if (!key || busy) return;
    busy = true;
    msg('Checking the key…');
    try {
      const r = await api('/ai/key', { method: 'POST', body: { key } });
      toast(`AI checking is on — using your ${r.provider === 'anthropic-api' ? 'Claude' : 'ChatGPT'} key`);
      renderAiSection();
    } catch (err) { msg(err.message, 'err'); }
    busy = false;
  };
  el.onclick = actionHandler(async ev => {
    const act = ev.target.closest('[data-ai]')?.dataset.ai;
    if (!act) return;
    if (act === 'edit') return renderAiSection(true);
    if (act === 'cancel') return renderAiSection();
    if (act === 'save') return submit();
    if (act === 'off') {
      ev.preventDefault();
      openModal(`<h3>Turn AI checking off?</h3>
        <p style="font-size:13px;color:var(--ink-2);line-height:1.5">Your key is removed from this Mac, and new receipts are checked with basic keyword matching — free, but less accurate. You can paste a key again any time.</p>
        <div class="m-actions"><button class="btn" data-close>Cancel</button><button class="btn primary" id="m-ai-off">Turn off</button></div>`);
      $('#m-ai-off').addEventListener('click', async () => {
        closeModal();
        await api('/ai/key', { method: 'POST', body: { key: '' } });
        toast('AI checking is off — receipts are checked with keyword matching');
        renderAiSection();
      });
    }
  });
  // Tested the moment it's pasted (or on Enter).
  $('#ai-key')?.addEventListener('paste', () => setTimeout(submit, 0));
  $('#ai-key')?.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  if (editing) $('#ai-key')?.focus();
}

// ---- Getting receipts in: drop or upload, the Inbox folder, the Print menu — and email, tucked away.
async function renderIntakeSection(showEmail = false) {
  const el = $('#intake-section');
  if (!el) return;
  const [st, s, em] = await Promise.all([api('/intake/status'), api('/settings'), api('/email/status')]);
  const sw = (key, on, label, disabled = false) => `<button class="switch" role="switch" aria-checked="${on}" aria-label="${label}" data-in-toggle="${key}" ${disabled ? 'disabled' : ''}></button>`;
  const last = em.lastCheck?.at ? (em.lastCheck.error ? ` · last check failed: ${esc(em.lastCheck.error)}` : ` · last checked ${ago(em.lastCheck.at)}`) : '';
  const email = showEmail ? `
    <div class="email-editor">
      <div class="bk-row">
        <div><div class="lbl">Check a dedicated email account</div>
          <div class="sub">Forward receipts to a separate account — for example a new Gmail with an <a href="https://myaccount.google.com/apppasswords" target="_blank">app password</a> — and they're picked up while the app is open.</div></div>
        <div class="ctl">${sw('email', s.email_enabled, 'Check a dedicated email account')}</div>
      </div>
      <div id="email-fields" ${s.email_enabled ? '' : 'hidden'}>
        <div class="field"><label for="set-email-user">Email address</label><input id="set-email-user" data-email="email_user" value="${esc(s.email_user)}" placeholder="my-hsa-receipts@gmail.com"></div>
        <div class="field"><label for="set-email-pass">App password</label><input id="set-email-pass" type="password" data-email="email_password" value="${esc(s.email_password)}"></div>
        <details class="pane-more"><summary>Not using Gmail?</summary>
          <div class="field"><label for="set-email-host">Mail server (IMAP)</label><input id="set-email-host" data-email="email_host" value="${esc(s.email_host)}"></div>
          <div class="field"><label for="set-email-port">Port</label><input id="set-email-port" type="number" data-email="email_port" value="${esc(s.email_port)}"></div>
          <div class="field"><label for="set-email-poll">Check every (minutes)</label><input id="set-email-poll" type="number" data-email="email_poll_minutes" value="${esc(s.email_poll_minutes)}"></div>
        </details>
        <button class="btn small" data-in="check">Check inbox now</button><span class="test-result" id="email-test-result"></span>
        ${em.recentSkipped?.length ? `
        <div class="skipped-emails">
          <div class="se-title">Couldn't be read as receipts (${em.recentSkipped.length})</div>
          <div class="se-note">These emails stayed in your inbox. Forward one again with the receipt attached, or save it to the Inbox folder.</div>
          ${em.recentSkipped.map(m => `<div class="se-row"><span class="se-subj">${esc(m.subject || '(no subject)')}</span><span class="se-reason">${esc(m.reason)}</span></div>`).join('')}
        </div>` : ''}
      </div>
      <div style="margin-top:10px"><button class="btn small ghost" data-in="email-done">Done</button></div>
    </div>`
    : s.email_enabled
      ? `<div class="bk-row">
          <div><div class="lbl">Email</div><div class="sub">Checking ${esc(s.email_user)} every ${esc(s.email_poll_minutes)} min${last}
            <span class="test-result" id="email-test-result"></span></div></div>
          <div class="ctl"><button class="btn small ghost" data-in="check">Check now</button><button class="btn small ghost" data-in="email">Change</button></div>
        </div>`
      : `<div class="set-adv"><a href="#" data-in="email">Use a dedicated email account instead (advanced) ›</a></div>`;

  el.innerHTML = `
    <h3>Getting receipts in</h3>
    <div class="bk-row">
      <div><div class="lbl">Drop files anywhere in this window</div><div class="sub">PDFs, photos, Word files, or an email dragged straight from Mail. No need to convert anything.</div></div>
      <div class="ctl"><button class="btn small" data-in="upload">${icon('upload')} Add receipts…</button></div>
    </div>
    <div class="bk-row">
      <div><div class="lbl">HSA Inbox folder</div><div class="sub">${st.inbox.folder
        ? `Anything saved to <strong>${esc(st.inbox.label)}</strong> is added automatically — from your iPhone too: Share → Save to Files.`
        : 'Needs iCloud Drive or a backup folder — see Backup below.'}</div></div>
      <div class="ctl">${st.inbox.folder && st.inbox.enabled ? '<button class="btn small ghost" data-in="reveal">Show in Finder</button>' : ''}${sw('inbox', st.inbox.enabled && !!st.inbox.folder, 'HSA Inbox folder', !st.inbox.folder)}</div>
    </div>
    ${st.print.available ? `<div class="bk-row">
      <div><div class="lbl">Print to HSA Tracker</div><div class="sub">Adds "Save PDF to HSA Tracker" to the Print menu — handy for online orders.</div></div>
      <div class="ctl">${sw('print', st.print.enabled && st.inbox.enabled, 'Print to HSA Tracker', !st.inbox.enabled || !st.inbox.folder)}</div>
    </div>` : ''}
    ${email}`;

  el.onchange = async ev => {
    const f = ev.target.dataset.email;
    if (!f) return;
    const v = ['email_port', 'email_poll_minutes'].includes(f) ? Number(ev.target.value) || undefined : ev.target.value;
    try {
      await api('/settings', { method: 'PUT', body: { [f]: v } });
      toast('Saved');
      refreshEmailHint();
    } catch (err) { toastError(err); }
  };
  el.onclick = actionHandler(async ev => {
    const t = ev.target.closest('[data-in-toggle]');
    if (t) {
      const on = t.getAttribute('aria-checked') !== 'true';
      const key = t.dataset.inToggle;
      if (key === 'email') {
        await api('/settings', { method: 'PUT', body: { email_enabled: on } });
        refreshEmailHint();
        return renderIntakeSection(true);
      }
      await api('/intake/settings', { method: 'PUT', body: { [key]: on } });
      toast(key === 'inbox' ? (on ? 'Inbox folder on' : 'Inbox folder off') : (on ? 'Added to the Print menu' : 'Removed from the Print menu'));
      return renderIntakeSection(showEmail);
    }
    const act = ev.target.closest('[data-in]')?.dataset.in;
    if (!act) return;
    ev.preventDefault();
    if (act === 'upload') $('#file-input').click();
    if (act === 'reveal') await api('/intake/reveal', { method: 'POST' });
    if (act === 'email') renderIntakeSection(true);
    if (act === 'email-done') renderIntakeSection(false);
    if (act === 'check') {
      const out = $('#email-test-result');
      out.className = 'test-result';
      out.textContent = 'Checking…';
      try {
        const r = await api('/email/check', { method: 'POST' });
        out.className = 'test-result ok';
        out.textContent = `✓ ${r.processed} new message${r.processed === 1 ? '' : 's'}${r.skipped ? ` · ${r.skipped} couldn't be read` : ''}`;
        pollJobs();
        if (r.skipped) renderIntakeSection(true);
      } catch (err) {
        out.className = 'test-result err';
        out.textContent = '✗ ' + err.message;
      }
    }
  });
}

// ---- AI assistants: connect the ones on this Mac. "Connected" only shows once one has really reached the app.
const ASSISTANT_STEPS = {
  Claude: 'Claude is asking to install HSA Tracker. Click Install there. If you’ve connected it before, just start a new chat.',
  ChatGPT: 'HSA Tracker was added to ChatGPT. Quit ChatGPT and open it again to finish.',
  'Grok Build': 'Grok Build is asking to install HSA Tracker. Click Install there. Use a chat that runs on this Mac, not in the cloud.',
};
let assistantsTimer = null;
async function renderAssistantsSection(setupOpen = false) {
  const el = $('#assistants-section');
  clearTimeout(assistantsTimer);
  if (!el) return;
  const { assistants, setup } = await api('/assistants');
  const desktop = navigator.userAgent.includes('Electron');
  const row = a => {
    const [title, sub, btn] = a.status === 'on' ? [a.name, `<span class="as-on">Connected</span> · last used ${ago(new Date(a.lastUsed).toISOString())}`, `<button class="btn small ghost" data-as="disconnect">Disconnect</button>`]
      : a.status === 'waiting' ? [`Finish in ${esc(a.name)}`, ASSISTANT_STEPS[a.name] || 'Start a new chat there.', `<button class="btn small ghost" data-as="connect">Try again</button><button class="btn small ghost" data-as="disconnect">Cancel</button>`]
        : !a.installed ? [a.name, 'Not on this Mac', '']
          : [a.name, a.other ? 'Disconnected' : a.name === 'Grok Build' ? 'The app on this Mac. Formerly Cursor' : 'The app on this Mac', `<button class="btn small" data-as="connect" ${desktop ? '' : 'disabled'}>Connect</button>`];
    return `<div class="bk-row" data-name="${esc(a.name)}"><div><div class="lbl">${title === a.name ? esc(title) : title}</div><div class="sub">${sub}</div></div><div class="ctl">${btn}</div></div>`;
  };
  el.innerHTML = `
    <h3>AI assistants</h3>
    <div class="set-hint" style="margin:0 0 6px">Let an assistant do your HSA paperwork from a chat. You approve anything that changes what counts.</div>
    ${assistants.map(row).join('')}
    <div class="bk-row">
      <div><div class="lbl">Another assistant</div><div class="sub">Any app on this Mac that supports MCP.</div></div>
      <div class="ctl"><button class="btn small ghost" data-as="setup" aria-expanded="${setupOpen}">${setupOpen ? 'Hide setup' : 'Show setup'}</button></div>
    </div>
    ${setupOpen ? `<div class="as-setup"><div class="sub">Paste this into the assistant’s MCP settings.</div><pre>${esc(setup)}</pre><button class="btn small" data-as="copy">Copy</button></div>` : ''}
    <div class="as-can">
      <div><strong>Does on its own</strong>Adds receipts, looks things up, fixes details in Review, saves copies, runs a backup</div>
      <div><strong>Asks you first</strong>Approving, marking as withdrawn, changing approved expenses, adding an expense without a receipt, clearing a duplicate warning, deleting, restoring a backup, changing your HSA date, turning backups off</div>
      <div><strong>Can’t do</strong>See or change your AI key or passwords</div>
    </div>
    <div class="set-hint">Whatever your assistant looks up is shared with the company that runs it. If the AI runs on this Mac, it stays here.<br>
      Some assistants can also control your screen. Don’t let one control HSA Tracker: it could click Approve for you.</div>`;
  el.onclick = actionHandler(async ev => {
    const btn = ev.target.closest('[data-as]'), act = btn?.dataset.as, name = btn?.closest('[data-name]')?.dataset.name;
    if (!act) return;
    if (act === 'setup') return renderAssistantsSection(!setupOpen);
    if (act === 'copy') { await navigator.clipboard.writeText(setup); return toast('Copied'); }
    btn.disabled = true;
    try {
      const r = await api(`/assistants/${act}`, { method: 'POST', body: { name } });
      if (act === 'disconnect') {
        toast(r.removed || !ASSISTANT_STEPS[name] ? `${name} is disconnected`
          : name === 'Claude' ? 'Claude is disconnected. To remove it there too: Claude’s Settings, Extensions, HSA Tracker.' : `${name} is disconnected. You can also remove HSA Tracker in its settings.`, 7000);
      }
    } finally { await renderAssistantsSection(setupOpen); }
  });
  // While one is being set up, notice when it gets through.
  if (assistants.some(a => a.status === 'waiting')) {
    const before = JSON.stringify(assistants.map(a => a.status));
    const look = async () => {
      if ($('#assistants-section') !== el) return;
      const now = await api('/assistants').catch(() => null);
      if (now && JSON.stringify(now.assistants.map(a => a.status)) !== before) return renderAssistantsSection(setupOpen);
      assistantsTimer = setTimeout(look, 2000);
    };
    assistantsTimer = setTimeout(look, 2000);
  }
}

function backupSectionHtml(st) {
  const line = backupLine(st);
  const sw = (key, on, label) => `<button class="switch" role="switch" aria-checked="${on}" aria-label="${label}" data-bk-toggle="${key}"></button>`;
  const status = !st.folder
    ? `<div class="bk-status warn"><div class="dot">!</div><div><div class="t1">${st.icloudAvailable ? 'Choose where to keep backups' : "iCloud Drive isn't turned on on this Mac"}</div>
        <div class="t2">Turn it on in System Settings → Apple Account → iCloud → iCloud Drive, or choose another folder below — Dropbox and Google Drive work too.</div></div></div>`
    : st.lastError
      ? `<div class="bk-status warn"><div class="dot">!</div><div><div class="t1">The last backup didn't work</div><div class="t2">${esc(st.lastError)}</div></div>
          <button class="btn small" data-bk-act="now">Try again</button></div>`
      : !st.lastAt
        ? `<div class="bk-status none"><div class="dot">…</div><div><div class="t1">Not backed up yet</div><div class="t2">${esc(whereName(st))} › Backups</div></div>
            <button class="btn small" data-bk-act="now">Back up now</button></div>`
        : `<div class="bk-status"><div class="dot">✓</div><div><div class="t1">${esc(line.text.replace('iCloud', 'iCloud Drive'))}</div>
            <div class="t2">${st.lastCounts ? `${st.lastCounts.expenses} approved expense${st.lastCounts.expenses === 1 ? '' : 's'} · ${st.lastCounts.receipts} receipt${st.lastCounts.receipts === 1 ? '' : 's'}` : ''}${st.changesSince && st.auto ? ' · newer changes follow in a few minutes' : ''}</div></div>
            <button class="btn small" data-bk-act="reveal">Show in Finder</button></div>`;
  return `
    <h3>Backup</h3>
    ${status}
    <div class="bk-row">
      <div><div class="lbl">Back up automatically</div><div class="sub">After every change. Keeps the last 30, plus one a day for two months and one a month after that.</div></div>
      <div class="ctl">${sw('auto', st.auto, 'Back up automatically')}</div>
    </div>
    <div class="bk-row">
      <div><div class="lbl">Where</div></div>
      <div class="ctl">${st.folder ? `<span class="where" title="${esc(st.folder)}">${st.isICloud ? '☁ iCloud Drive' : esc(whereName(st))}</span>` : ''}
        ${!st.isICloud && st.icloudAvailable ? '<button class="btn small ghost" data-bk-act="use-icloud">Use iCloud Drive</button>' : ''}
        <button class="btn small ghost" data-bk-act="folder">${st.folder ? 'Change…' : 'Choose a folder…'}</button></div>
    </div>
    <div class="bk-row">
      <div><div class="lbl">Also keep readable copies</div><div class="sub">Receipts, tax summary and a spreadsheet you can open without this app.</div></div>
      <div class="ctl">${sw('plain', st.plain, 'Also keep readable copies')}</div>
    </div>
    <div class="bk-foot">
      <button class="btn" data-bk-act="now" ${st.folder ? '' : 'disabled'}>Back up now</button>
      <button class="btn" data-bk-act="restore">Restore from a backup…</button>
      <span class="set-hint" style="margin:0 0 0 auto">Keys and passwords are never backed up.</span>
    </div>`;
}

async function renderBackupSection() {
  const el = $('#backup-section');
  if (!el) return;
  const st = await api('/backup/status');
  el.innerHTML = backupSectionHtml(st);
  el.onclick = actionHandler(async ev => {
    const t = ev.target.closest('[data-bk-toggle]');
    if (t) {
      const on = t.getAttribute('aria-checked') !== 'true';
      await api('/backup/settings', { method: 'PUT', body: { [t.dataset.bkToggle]: on } });
      toast(t.dataset.bkToggle === 'auto' ? (on ? 'Automatic backups on' : 'Automatic backups off') : (on ? 'Readable copies on' : 'Readable copies off'));
    }
    const act = ev.target.closest('[data-bk-act]')?.dataset.bkAct;
    if (act === 'now') {
      const btn = ev.target.closest('button');
      btn.textContent = 'Backing up…';
      await api('/backup/now', { method: 'POST' });
      toast('Backed up');
    }
    if (act === 'reveal') await api('/backup/reveal', { method: 'POST' });
    if (act === 'folder') await api('/backup/folder', { method: 'POST' });
    if (act === 'use-icloud') await api('/backup/folder', { method: 'POST', body: { use: 'icloud' } });
    if (act === 'restore') { openRestorePicker(); return; }
    if (t || act) { await renderBackupSection(); refreshBackupStatus(); }
  });
}

// ---------------- Modals ----------------
let onModalClose = null; // set by dialogs that await an answer, so dismissing still settles them
let modalReturnFocus = null; // where keyboard focus goes back to when the dialog closes
const modalOpen = () => $('#modal-backdrop').classList.contains('show');
function openModal(html) {
  onModalClose = null;
  const back = $('#modal-backdrop');
  const modal = $('#modal');
  if (!modalOpen()) modalReturnFocus = document.activeElement;
  modal.innerHTML = html;
  const title = modal.querySelector('h3');
  if (title) { title.id = 'modal-title'; modal.setAttribute('aria-labelledby', 'modal-title'); }
  back.classList.add('show');
  modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
  // Focus the first field so typing works right away. Dialogs without fields are
  // questions (duplicate, delete…): focus Cancel, so a stray Enter decides nothing.
  (modal.querySelector('input, select, textarea') || modal.querySelector('[data-close]') || modal.querySelector('button'))?.focus();
}
function closeModal() {
  if (!modalOpen()) return;
  $('#modal-backdrop').classList.remove('show');
  const f = onModalClose;
  onModalClose = null;
  if (modalReturnFocus?.isConnected) modalReturnFocus.focus();
  modalReturnFocus = null;
  f?.();
}
$('#modal-backdrop').addEventListener('click', e => { if (e.target.id === 'modal-backdrop') closeModal(); });

function editExpenseModal(item, settings, onSave) {
  const isNew = !item;
  openModal(`
    <h3>${isNew ? 'Add expense' : 'Edit expense'}</h3>
    <div class="row2">
      <div class="field"><label for="m-date">Date <span class="req">*</span></label><input type="date" id="m-date" value="${esc(item?.date?.slice(0, 10) || localToday())}"></div>
      <div class="field"><label for="m-amount">Amount ($) <span class="req">*</span></label><input type="number" step="0.01" min="0" id="m-amount" placeholder="0.00" value="${item?.amount ?? ''}"></div>
    </div>
    <div class="field"><label for="m-provider">Provider</label><input id="m-provider" value="${esc(item?.provider || '')}"></div>
    <div class="field"><label for="m-desc">Description <span class="req">*</span></label><input id="m-desc" value="${esc(item?.description || '')}"></div>
    <div class="row2">
      <div class="field"><label for="m-cat">Category</label>
        <select id="m-cat">${(settings.categories || ['Dental', 'Medical', 'Vision', 'Pharmacy', 'Other']).map(c => `<option ${item?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
      </div>
      <div class="field"><label for="m-pay">Payment method</label><input id="m-pay" value="${esc(item?.payment_method || '')}"></div>
    </div>
    <label class="hsa-card"><input type="checkbox" id="m-hsa-card" ${item?.hsa_card ? 'checked' : ''}> Paid with my HSA card</label>
    <div class="field"><label for="m-order">Order / receipt ref</label><input id="m-order" value="${esc(item?.order_ref || '')}"></div>
    <div class="field"><label for="m-notes">Notes</label><textarea id="m-notes" rows="2" style="width:100%">${esc(item?.notes || '')}</textarea></div>
    <div class="m-actions">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="m-save">${isNew ? 'Add expense' : 'Save'}</button>
    </div>`);

  const collect = () => ({
    date: $('#m-date').value,
    amount: Number($('#m-amount').value),
    provider: $('#m-provider').value,
    description: $('#m-desc').value,
    category: $('#m-cat').value,
    payment_method: $('#m-pay').value,
    order_ref: $('#m-order').value,
    notes: $('#m-notes').value,
    // Only when it changed, so saving another edit never touches an expense marked withdrawn.
    ...($('#m-hsa-card').checked !== !!item?.hsa_card && { hsa_card: $('#m-hsa-card').checked }),
  });
  const validate = b => {
    if (!b.date || !b.description || !Number.isFinite(b.amount) || b.amount <= 0) {
      toast('Date, description and a positive amount are required');
      return false;
    }
    return true;
  };
  $('#m-save').addEventListener('click', async () => {
    const b = collect();
    if (!validate(b)) return;
    closeModal();
    await onSave(b);
  });
}

function reimburseModal(onConfirm) {
  openModal(`
    <h3>Mark as withdrawn</h3>
    <p style="font-size:13px;color:var(--ink-2);line-height:1.5;margin:0 0 10px">Use this after you've taken the money out of your HSA, or if your HSA card paid for it. This app can't move money.</p>
    <div class="field"><label for="m-reimb-date">Date it came out of your HSA</label>
      <input type="date" id="m-reimb-date" value="${localToday()}"></div>
    <div class="m-actions">
      <button class="btn" data-close>Cancel</button>
      <button class="btn primary" id="m-reimb-ok">Mark as withdrawn</button>
    </div>`);
  $('#m-reimb-ok').addEventListener('click', async () => {
    const d = $('#m-reimb-date').value;
    closeModal();
    await onConfirm(d);
  });
}

// ---------------- Upload & jobs ----------------
async function uploadFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  toast(`Adding ${files.length} file${files.length === 1 ? '' : 's'}…`);
  try {
    // The server accepts 20 files per request — send bigger drops in batches
    for (let i = 0; i < files.length; i += 20) {
      const fd = new FormData();
      files.slice(i, i + 20).forEach(f => fd.append('files', f));
      await api('/upload', { method: 'POST', body: fd });
      pollJobs();
      // New items land in the review queue — take the user there so they can
      // watch the triage finish and act on it without hunting for the tab.
      if (currentView !== 'review') navigate('review');
    }
  } catch (err) {
    toast("Couldn't add that: " + err.message);
  }
}

$('#file-input').addEventListener('change', e => { uploadFiles(e.target.files); e.target.value = ''; });

// Global drag-and-drop
let dragDepth = 0;
window.addEventListener('dragenter', e => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  dragDepth++;
  $('#drop-overlay').classList.add('show');
});
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) { dragDepth = 0; $('#drop-overlay').classList.remove('show'); }
});
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => {
  e.preventDefault();
  dragDepth = 0;
  $('#drop-overlay').classList.remove('show');
  if (e.dataTransfer?.files?.length) uploadFiles(e.dataTransfer.files);
});

let jobsTimer = null;
async function pollJobs() {
  if (jobsTimer) return;
  const tick = async () => {
    let jobs = [];
    try { jobs = await api('/jobs'); } catch { }
    renderJobs(jobs);
    const active = jobs.some(j => ['queued', 'extracting', 'triaging'].includes(j.status));
    if (active) {
      jobsTimer = setTimeout(tick, 1800);
    } else {
      jobsTimer = null;
      refreshBadge();
      if (jobs.length && (currentView === 'review' || currentView === 'ledger' || currentView === 'dashboard')) views[currentView]();
      // Auto-dismiss successful jobs after a few seconds. Errors stay on screen
      // until the user dismisses them — a failed file must never vanish unseen.
      // "Already added" stays longer: it has a button to reach.
      setTimeout(async () => {
        try {
          await api('/jobs/clear', { method: 'POST', body: {} });
          renderJobs((await api('/jobs').catch(() => [])));
        } catch { }
      }, jobs.some(j => j.where) ? 15000 : 6000);
    }
  };
  tick();
}

/** Opens an already-added receipt wherever it is now, clearing filters that could hide it. */
function showWhere({ view, status, expenseId }) {
  if (view === 'review') {
    for (const k of Object.keys(reviewFilters)) reviewFilters[k] = '';
    reviewNext = expenseId ?? null;
    navigate('review');
    return;
  }
  for (const k of Object.keys(ledgerFilters)) ledgerFilters[k] = '';
  ledgerFilters.status = status;
  navigate('ledger', { open: expenseId });
}

function renderJobs(jobs) {
  const statusText = {
    queued: 'Queued…', extracting: 'Reading document…', triaging: 'AI eligibility triage…',
    duplicate: 'Duplicate — skipped', error: 'Failed', done: 'Done',
  };
  $('#jobs').innerHTML = jobs.map(j => {
    const active = ['queued', 'extracting', 'triaging'].includes(j.status);
    const mark = active ? '<div class="spin"></div>'
      : j.status === 'done' ? `<span class="ok">${icon('check')}</span>`
      : j.status === 'duplicate' ? `<span class="muted">${icon('copy')}</span>`
      : `<span class="err">${icon('x')}</span>`;
    const extra = j.status === 'done' && !j.queued && j.discarded ? 'Nothing eligible found — confirm it in Review'
      : j.status === 'done' ? `${j.queued} to review${j.discarded ? `, ${j.discarded} set aside as not eligible` : ''}` : (j.detail || statusText[j.status]);
    const dismiss = j.status === 'error' ? `<button class="btn small ghost job-dismiss" data-job="${j.id}" title="Dismiss">${icon('x')}</button>` : '';
    return `<div class="card job">${mark}<div class="j-body"><div class="j-name">${esc(j.name)}</div><div class="j-detail">${esc(active ? statusText[j.status] : extra)}</div></div>${j.where ? `<button class="btn small job-show" data-job="${j.id}">Show</button>` : ''}${dismiss}</div>`;
  }).join('');
  $$('.job-show').forEach(b => b.addEventListener('click', async () => {
    const id = Number(b.dataset.job);
    b.closest('.job').remove(); // it would cover what it opens
    showWhere(jobs.find(j => j.id === id).where);
    await api('/jobs/clear', { method: 'POST', body: { id } }).catch(() => { });
  }));
  $$('.job-dismiss').forEach(b => b.addEventListener('click', async () => {
    try { await api('/jobs/clear', { method: 'POST', body: { id: Number(b.dataset.job) } }); } catch { }
    renderJobs(await api('/jobs').catch(() => []));
  }));
}

// ---------------- Heartbeat (lets the server quit itself after the app is closed) ----------------
const beat = () => fetch('/api/heartbeat', { method: 'POST' }).catch(() => { });
beat();
setInterval(beat, 20000);

// ---------------- Changes approved in the assistant pop-up ----------------
new BroadcastChannel('hsa-changes').onmessage = () => {
  refreshBadge();
  // Redraw only when nothing is open that the user could be typing in.
  const busy = modalOpen() || !$('#detail-pane').hidden || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (!busy && ['review', 'ledger', 'dashboard'].includes(currentView)) views[currentView]();
};

// ---------------- Boot ----------------
api('/meta').then(m => { const v = $('#app-version'); if (v && m.version) v.textContent = `v${m.version} · `; }).catch(() => { });
api('/update-check').then(async u => {
  if (!u.updateAvailable) return;
  const el = document.createElement('div');
  el.className = 'card update-note';
  el.setAttribute('role', 'status');
  const show = (title, sub, button = '', closable = true) => {
    el.innerHTML = `<div><strong>${title}</strong><div class="muted" style="font-size:12px">${sub}</div></div>${button}
      ${closable ? `<button class="btn small ghost" id="update-dismiss" title="Dismiss" aria-label="Dismiss">${icon('x')}</button>` : ''}`;
    el.querySelector('#update-dismiss')?.addEventListener('click', () => el.remove());
  };
  // When the app can't replace itself, say the step people get stuck on.
  const byHand = (title = 'Update available') => show(title, `Version ${esc(u.latest)}. After downloading, quit HSA Tracker before dragging the new one into Applications.`,
    `<a class="btn small primary" href="${esc(u.downloadUrl)}" target="_blank">Download</a>`);
  const follow = async () => {
    const st = await api('/update').catch(() => null);
    if (!st) { setTimeout(follow, 1500); return; }
    if (st.phase === 'downloading') show('Downloading the update', `${st.percent}% — you can keep working`, '', false);
    else if (st.phase === 'checking') show('Getting the update ready', 'Almost done', '', false);
    else if (st.phase === 'error') { byHand("The update didn't work"); return; }
    else if (st.phase === 'ready') {
      show('Update ready', "HSA Tracker will close and reopen. Or it updates the next time you quit.", '<button class="btn small primary" id="update-restart">Restart now</button>');
      el.querySelector('#update-restart').onclick = actionHandler(async () => {
        await api('/update/restart', { method: 'POST' });
        show('Updating', 'HSA Tracker will reopen in a moment', '', false);
      });
      return;
    }
    setTimeout(follow, 700);
  };
  const st = await api('/update');
  if (st.phase !== 'idle') follow();
  else if (!st.canUpdate) byHand();
  else {
    show('Update available', `Version ${esc(u.latest)} — you have ${esc(u.current)}`, '<button class="btn small primary" id="update-go">Update</button>');
    el.querySelector('#update-go').onclick = actionHandler(async () => { await api('/update/start', { method: 'POST' }); follow(); });
  }
  document.body.appendChild(el);
}).catch(() => { });
const initial = location.hash.replace('#/', '') || 'dashboard';
navigate(views[initial] ? initial : 'dashboard');
pollJobs();
refreshEmailHint();
refreshBackupStatus();
