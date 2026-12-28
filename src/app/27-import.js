// --- Broker file reader ---
function parseDelimited(text, delim) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') { row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}
function parseTradeDate(raw) {
  const s = String(raw || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) m = [m[1], m[2], m[3]];
  else if ((m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d{2})(?!\d)/))) m = [m[3].length === 2 ? `20${m[3]}` : m[3], m[1], m[2]];
  else return '';
  const out = `${m[0]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const d = new Date(`${out}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== out ? '' : out;
}
const parseAmount = (raw) => {
  const s = String(raw ?? '').replace(/[$,\s+]/g, '').replace(/^\((.*)\)$/, '-$1');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
};

// Reads a broker's trade history or its list of current positions. Rows it can't use are
// counted in `skipped` rather than guessed at.
function parseBrokerCsvText(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '');
  const firstLines = raw.split(/\r?\n/).slice(0, 25);
  const delim = firstLines.some(l => l.split('\t').length > 3) ? '\t' : ',';
  const rows = parseDelimited(raw, delim);
  const norm = (c) => c.toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim();
  const isSym = (c) => ['ticker', 'symbol', 'instrument', 'symbol/cusip'].includes(c) || /^(ticker|symbol)\b/.test(c);
  const isQty = (c) => ['shares', 'quantity', 'qty'].includes(c) || /^(shares|quantity|qty)\b/.test(c);
  const headAt = rows.slice(0, 25).findIndex(r => r.map(norm).some(isSym) && r.map(norm).some(isQty));
  const head = headAt >= 0 ? rows[headAt].map(norm) : ['ticker', 'date', 'action', 'shares', 'price'];
  const find = (...names) => { for (const n of names) { const i = head.findIndex(c => typeof n === 'string' ? c === n : n.test(c)); if (i >= 0) return i; } return -1; };
  const col = {
    ticker: head.findIndex(isSym), shares: head.findIndex(isQty),
    date: find('trade date', 'run date', 'activity date', 'date acquired', 'acquired', 'date', /\bdate\b/),
    action: find('action', 'side', 'transaction type', 'activity type', 'trans code', 'activity', 'type', 'transaction'),
    price: find('price', 'trade price', 'share price', 'price per share', 'execution price', 'purchase price', 'unit cost'),
    avgCost: find(/^average cost( basis)?$/, /^avg cost/, /^average price/, /^cost basis( per)?\/?\s?(share)$/, 'cost/share', 'cost per share'),
    totalCost: find('cost basis total', 'cost basis', 'total cost'),
    amount: find('amount', 'net amount', 'principal amount'),
    account: find('account name', 'account')
  };
  const out = [];
  out.skipped = 0;
  const body = headAt >= 0 ? rows.slice(headAt + 1) : rows;
  const at = (r, k) => col[k] >= 0 ? r[col[k]] ?? '' : '';
  const side = (s) => /\b(sell|sold|sld|sale)\b/i.test(s) ? 'Sell' : /\b(buy|bought|bot|purchase|reinvest\w*)\b/i.test(s) ? 'Buy' : '';
  const history = col.action >= 0 && body.some(r => side(at(r, 'action')));
  body.forEach(r => {
    const sym = at(r, 'ticker').toUpperCase().replace(/^([A-Z]{1,5})[./]([A-Z])$/, '$1-$2');
    const shares = Math.abs(parseAmount(at(r, 'shares')));
    // Blank symbols are footers and cash lines; five letters ending XX is a money market fund.
    const usable = /^[A-Z][A-Z0-9]{0,6}(-[A-Z]{1,4})?$/.test(sym) && !/^[A-Z]{3}XX$/.test(sym) && shares > 0;
    const action = history ? side(at(r, 'action')) : 'Buy';
    if (!usable || !action) { if (r.filter(Boolean).length > 2) out.skipped++; return; }
    const date = parseTradeDate(at(r, 'date'));
    const total = Math.abs(parseAmount(at(r, 'totalCost')));
    const paid = Math.abs(parseAmount(at(r, 'amount')));
    const price = [Math.abs(parseAmount(at(r, 'avgCost'))), history || col.avgCost < 0 && col.totalCost < 0 ? Math.abs(parseAmount(at(r, 'price'))) : NaN, total / shares, history ? paid / shares : NaN].find(v => v > 0);
    out.push({
      ticker: sym, date: date && date <= TODAY_STR ? date : TODAY_STR, ...(date && date <= TODAY_STR ? {} : { dateUnknown: true }),
      action, shares, price: price > 0 ? price : 0, accountName: at(r, 'account')
    });
  });
  return out;
}

let pendingImportTrades = [];

window.openImportModal = function openImportModal({ screenshot = false } = {}) {
  pendingImportTrades = [];
  document.getElementById('import-paste-area').value = '';
  const gate = shotGate();
  setShotStatus(...(gate || ['']));
  if (shotsLeft() === null) loadShotReads(true).then(() => { const now = shotGate(); if (now && !document.querySelector('#shot-status [data-busy]')) setShotStatus(...now); });
  document.getElementById('import-account').innerHTML = accountOptions(defaultAccountId());
  renderImportPreview();
  document.getElementById('import-modal').classList.remove('hidden');
  if (screenshot && !gate) document.getElementById('shot-file-input').click();
};

function updateImportPreview(rawText) {
  pendingImportTrades = parseBrokerCsvText(rawText);
  renderImportPreview();
}

// Shows the rows waiting to be imported as small editable fields.
function renderImportPreview() {
  const box = document.getElementById('import-preview-box');
  const btn = document.getElementById('btn-confirm-import');
  const found = pendingImportTrades;
  box.classList.toggle('hidden', !found.length);
  btn.disabled = !found.length;
  if (!found.length) return;
  const names = new Set(found.map(t => t.accountName).filter(Boolean));
  const net = {};
  found.forEach(t => { net[t.ticker] = (net[t.ticker] || 0) + (t.action === 'Sell' ? -t.shares : t.shares); });
  const short = Object.keys(net).filter(k => k && net[k] < -1e-6);
  document.getElementById('import-preview-count').textContent = `${found.length} ready to import${found.skipped ? `, ${found.skipped} other rows skipped` : ''}`;
  document.getElementById('import-by-name-row').classList.toggle('hidden', !names.size);
  document.getElementById('import-by-name').checked = names.size > 0;
  document.getElementById('import-account').disabled = names.size > 0;
  document.getElementById('import-warn').textContent = [
    short.length ? `${short.join(', ')}: more shares sold than bought. The file may not go back far enough, which would overstate your gains.` : '',
    found.some(t => t.dateUnknown) ? 'Rows without a date start their history today.' : '',
    found.some(t => !(t.price > 0)) ? 'Enter a price for every sale. Buys without a cost track from today’s price. Add your cost to see gains and tax estimates.' : ''
  ].filter(Boolean).join(' ');
  const cell = 'w-full min-w-0 px-1.5 py-1 rounded-md bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-slate-400 focus:outline-none';
  document.getElementById('import-preview-body').innerHTML = found.map((t, i) => `
    <tr data-row="${i}">
      <td class="py-1 px-2 w-24"><input data-f="ticker" value="${escapeHtml(t.ticker)}" aria-label="Ticker, row ${i + 1}" class="${cell} font-bold uppercase" /></td>
      <td class="py-1 px-2 w-36"><input data-f="date" type="date" max="${TODAY_STR}" value="${t.dateUnknown ? '' : escapeHtml(t.date)}" aria-label="Date, row ${i + 1}" class="${cell}" /></td>
      <td class="py-1 px-2 w-20"><select data-f="action" aria-label="Action, row ${i + 1}" class="${cell} ${t.action === 'Buy' ? 'fx-up' : 'fx-down'}"><option${t.action === 'Buy' ? ' selected' : ''}>Buy</option><option${t.action === 'Sell' ? ' selected' : ''}>Sell</option></select></td>
      <td class="py-1 px-2 w-24"><input data-f="shares" type="number" min="0" step="any" value="${t.shares}" aria-label="Shares, row ${i + 1}" class="${cell}" /></td>
      <td class="py-1 px-2 w-24"><input data-f="price" type="number" min="0" step="any" value="${t.price > 0 ? t.price : ''}" placeholder="${t.action === 'Sell' ? 'required' : 'unknown'}" aria-label="Price paid, row ${i + 1}" class="${cell}" /></td>
      <td class="py-1 px-2 text-right"><button type="button" data-remove="${i}" aria-label="Remove row ${i + 1}" class="px-1.5 py-0.5 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-500/10">&times;</button></td>
    </tr>`).join('');
}

// Writes an edited preview field back to its pending row.
function editImportRow(input) {
  const t = pendingImportTrades[Number(input.closest('[data-row]')?.dataset.row)];
  if (!t) return;
  const v = input.value.trim();
  if (input.dataset.f === 'ticker') t.ticker = v.toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  if (input.dataset.f === 'action') { t.action = v === 'Sell' ? 'Sell' : 'Buy'; input.className = input.className.replace(/text-(emerald|rose)-500/, t.action === 'Buy' ? 'fx-up' : 'fx-down'); }
  if (input.dataset.f === 'shares') t.shares = Math.abs(Number(v)) || 0;
  if (input.dataset.f === 'price') t.price = Math.abs(Number(v)) || 0;
  if (input.dataset.f === 'date') {
    const d = parseTradeDate(v);
    if (d && d <= TODAY_STR) { t.date = d; delete t.dateUnknown; } else { t.date = TODAY_STR; t.dateUnknown = true; }
  }
}

// ---- Screenshot import (read by the parse-holdings Supabase function) ----
const PARSE_HOLDINGS_URL = `${SUPABASE_URL}/functions/v1/parse-holdings`;

// How many screenshots this person can still have read: Pro has a daily number, everyone else a few free ones.
// The reader itself says. An older copy of it, for Pro only, turns the question down, and the label stays "Pro".
let shotReads = { who: '', left: null, free: 0 };   // left: null until the answer is in
const shotWho = () => accountPlan.user?.id || 'visitor';
const shotsLeft = () => isPro() ? Infinity : shotReads.who === shotWho() ? shotReads.left : null;
async function loadShotReads(again = false) {
  const who = shotWho();
  paintShotTags();
  if (accountPlan.user ? accountPlan.status !== 'ready' : maybeSignedIn()) return;   // the plan comes first
  if (shotReads.who === who && !again) return;
  shotReads = { ...shotReads, who, left: null };
  try {
    const session = accountPlan.user ? (await supabaseClient.auth.getSession()).data.session : null;
    const res = await fetch(PARSE_HOLDINGS_URL, { headers: { apikey: SUPABASE_KEY, ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) } });
    const out = res.ok ? await res.json() : {};
    if (shotReads.who === who) shotReads = { who, left: Number(out.left) || 0, free: Number(out.free) || 0 };
  } catch { return; }   // couldn't reach it: no label, and the import window asks again
  paintShotTags();
  if (state.activeTab === 'membership') renderMembership();
}
function paintShotTags() {
  const left = shotsLeft(), text = left === null || left === Infinity ? '' : left > 0 ? `${left} free` : 'Pro';
  document.querySelectorAll('[data-shot-tag]').forEach(el => { if (el.textContent !== text) el.textContent = text; });
}
// Why a screenshot can't be read right now, said before a picture is picked. Null when it can.
function shotGate() {
  const { free } = shotReads, left = shotsLeft();
  if (!accountPlan.user) return [left === null ? 'You need an account to use a screenshot.' : free ? `Create a free account and Folio reads your first ${free} screenshots free.` : 'Screenshot import is part of Folio Pro and needs an account.', { signIn: true }];
  if (left === 0) return [`${free ? `You've used your ${free} free screenshots. Pro reads up to 50 a day.` : 'Screenshot import is part of Folio Pro.'} You can still import a file below or add stocks by hand.`, { plans: true }];
  return null;
}

function setShotStatus(text, { busy = false, tone = 'info', signIn = false, plans = false } = {}) {
  const el = document.getElementById('shot-status');
  el.classList.toggle('hidden', !text);
  if (!text) { el.innerHTML = ''; return; }
  const color = tone === 'error' ? 'text-rose-600 dark:text-rose-400' : tone === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : '';
  el.innerHTML = `${busy ? '<span data-busy class="w-3.5 h-3.5 rounded-full border-2 border-slate-500 border-t-transparent animate-spin shrink-0" aria-hidden="true"></span>' : ''}<span class="${color}">${escapeHtml(text)}</span>${signIn ? ' <button type="button" data-shot-signin class="shrink-0 font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Sign in or create a free account</button>' : ''}${plans ? ' <button type="button" data-shot-plans class="shrink-0 whitespace-nowrap font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">See Pro</button>' : ''}`;
}

// Shrinks a screenshot so the upload stays small, keeping text readable.
async function imageToBase64(file, maxSide = 2000) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('unreadable')); i.src = url; });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/jpeg', 0.9).split(',')[1], mediaType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function importScreenshot(file) {
  if (!file) return;
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) return setShotStatus('Use a PNG, JPEG or WebP screenshot. iPhone HEIC photos can be shared as JPEG from the Photos app.', { tone: 'error' });
  const session = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
  if (!session) return setShotStatus(accountPlan.user ? 'Sign in again to use a screenshot.' : shotGate()[0], { tone: 'error', signIn: true });
  const gate = shotGate();
  if (gate) return setShotStatus(gate[0], { tone: 'error', ...gate[1] });
  setShotStatus('Reading your screenshot. This usually takes 10 to 30 seconds.', { busy: true });
  try {
    const { data, mediaType } = await imageToBase64(file);
    const res = await fetch(PARSE_HOLDINGS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY },
      body: JSON.stringify({ image: data, mediaType })
    });
    const out = await res.json().catch(() => ({}));
    if (out.code === 'pro_required' || out.code === 'free_used') {
      shotReads = { ...shotReads, who: shotWho(), left: 0 }; loadAccountPlan(session.user);
      return setShotStatus(out.error, { tone: 'error', plans: true });
    }
    if (out.code === 'sign_in') return setShotStatus(out.error, { tone: 'error', signIn: true });
    if (!res.ok) throw new Error(out.error || (res.status === 404 ? 'Screenshot reading is not available yet.' : 'The screenshot could not be read.'));
    const freeLeft = !isPro() && Number.isFinite(out.left) ? out.left : null;
    if (freeLeft !== null) { shotReads = { ...shotReads, who: shotWho(), left: freeLeft }; paintShotTags(); }
    const rows = (out.rows || []).map(r => {
      const date = parseTradeDate(r.date);
      const known = date && date <= TODAY_STR;
      return {
        ticker: String(r.ticker || '').toUpperCase().trim().replace(/^([A-Z]{1,5})[./]([A-Z])$/, '$1-$2'),
        date: known ? date : TODAY_STR, ...(known ? {} : { dateUnknown: true }),
        action: r.action === 'Sell' ? 'Sell' : 'Buy',
        shares: Math.abs(Number(r.shares)) || 0,
        price: Math.abs(Number(r.price)) || 0,
        accountName: String(r.account || '').trim()
      };
    }).filter(r => r.shares > 0);
    if (!rows.length) throw new Error(`${out.notes || 'No holdings were found in that image.'}${freeLeft ? ` You still have ${freeLeft} free.` : ''}`);
    pendingImportTrades = [...pendingImportTrades, ...rows];
    renderImportPreview();
    setShotStatus(`Found ${rows.length} row${rows.length === 1 ? '' : 's'}. Check them below before importing.${out.notes ? ` ${out.notes}` : ''}${freeLeft === null ? '' : freeLeft ? ` You have ${freeLeft} free left.` : ' That was your last free one.'}`, { tone: 'ok' });
  } catch (err) {
    const msg = err.message === 'unreadable' ? 'That file could not be opened as an image.'
      : err instanceof TypeError ? "Couldn't reach the screenshot reader. Check your connection and try again." : err.message;
    setShotStatus(msg, { tone: 'error' });
  }
}
