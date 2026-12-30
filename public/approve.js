// The approval pop-up: shows one request from an AI assistant at a time.
const box = document.getElementById('ask');
// Item names come from receipts and the assistant's name from the assistant: never as HTML.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const call = async (path, opts) => {
  const res = await fetch('/api' + path, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
};
const app = new BroadcastChannel('hsa-changes'); // the main window refreshes when something changed
let shown = '';

function draw(r) {
  shown = JSON.stringify(r);
  if (!r) { box.innerHTML = ''; return; }
  const files = [...new Set(r.lines.map(l => l.receipt).filter(Boolean))];
  box.innerHTML = `
    <header><span class="logo">H</span>HSA Tracker<span class="more"></span></header>
    <h1>${esc(r.assistant)} wants to ${esc(r.title)}</h1>
    <div class="lines" tabindex="-1">${r.lines.map(l => `<div class="line"><span>${esc(l.item)}<small>${esc(l.detail)}</small></span><b>${esc(l.amount)}</b></div>`).join('')}</div>
    <div class="files" hidden></div>
    <div class="after">
      ${r.notes.map(n => `<p>${esc(n)}</p>`).join('')}
      <p>${typeof r.effect === 'string' ? esc(r.effect) : `Your tax-free amount would go from ${esc(r.effect.from)} to <b>${esc(r.effect.to)}</b>.`}</p>
      <p class="error" role="alert" hidden></p>
    </div>
    <div class="acts">
      <button class="yes ${r.danger ? 'danger' : ''}" disabled>${esc(r.button)}</button>
      <button class="no">${r.danger ? 'Keep' : 'Decline'}</button>
      ${files.length ? `<button class="see">See receipt${files.length > 1 ? 's' : ''}</button>` : ''}
    </div>`;
  const yes = box.querySelector('.yes'), no = box.querySelector('.no'), see = box.querySelector('.see');
  // It appears over whatever the user is doing, so a click already on its way must not approve.
  setTimeout(() => { yes.disabled = false; }, 800);
  const answer = async ok => {
    yes.disabled = no.disabled = true;
    try {
      const out = await call(`/approvals/${r.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok }) });
      if (ok) app.postMessage('changed');
      if (out.status === 'failed') throw new Error(out.error);
      next();
    } catch (e) {
      const p = box.querySelector('.error');
      p.textContent = e.message; p.hidden = false;
      setTimeout(next, 5000);
    }
  };
  yes.onclick = () => answer(true);
  no.onclick = () => answer(false);
  if (see) see.onclick = async () => {
    const pane = box.querySelector('.files');
    if (!pane.childElementCount) {
      const all = await call('/receipts').catch(() => []);
      pane.innerHTML = files.map(id => {
        const f = all.find(x => x.id === id), src = `/api/receipts/${id}/file`, name = esc(f?.original_name || 'Receipt');
        return /^image\//.test(f?.mime || '') ? `<img src="${src}" alt="${name}">` : `<iframe src="${src}#toolbar=0" title="${name}"></iframe>`;
      }).join('');
    }
    pane.hidden = !pane.hidden;
    see.textContent = pane.hidden ? `See receipt${files.length > 1 ? 's' : ''}` : 'Hide';
  };
}

async function next() {
  const list = await call('/approvals').catch(() => []);
  if (JSON.stringify(list[0]) !== shown) draw(list[0]); // the next request, or new totals
  const more = box.querySelector('.more');
  if (more) more.textContent = list.length > 1 ? `${list.length - 1} more after this` : '';
}
// Requests can also end without an answer here (they expire), so keep looking.
setInterval(() => { if (!box.querySelector('.error:not([hidden])')) next(); }, 1500);
next();
