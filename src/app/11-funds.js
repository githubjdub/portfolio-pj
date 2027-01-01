// --- TAB 9B (ANVIL PORT): HEDGE FUND 13F COMPARISON & INSIDER WATCH ---
// Markets > Hedge funds: real 13F holdings for the funds the Arena job tracks.
// Their styles are set in scripts/ci-ingest/lib/funds.mjs. "cub" is on top of a fund's style, so it's asked on its own.
const FUND_STYLES = { value: 'Value', activist: 'Activist', growth: 'Growth & tech', picker: 'Stock pickers', multi: 'Multi-strategy', quant: 'Quant', macro: 'Macro', event: 'Event-driven & credit', cub: 'Tiger cubs' };
const isStyle = (f, k) => k === 'cub' ? Boolean(f.meta?.cub) : f.meta?.style === k;
const hf = { list: null, books: new Map(), loadingList: false };
function hfLoadList() {
  if (hf.list || hf.loadingList || !supabaseClient) return;
  hf.loadingList = true;
  supabaseClient.rpc('arena_fund_list').then(({ data }) => {
    hf.list = (data || []).sort((a, b) => a.name.localeCompare(b.name));
    hf.loadingList = false;
    if (state.activeTab === 'hedge-funds') renderHedgeFunds(computePortfolio());
  }, () => { hf.list = []; hf.loadingList = false; });
}
function hfLoadBook(key) {
  if (!key || hf.books.has(key) || !supabaseClient) return;
  hf.books.set(key, null);
  window.folioBadges?.note('fund', key);
  supabaseClient.rpc('fund_book', { p_key: key, p_lim: 40 }).then(({ data, error }) => {
    hf.books.set(key, error ? { error: true, missing: /fund_book|function|schema cache/i.test(error.message || '') } : (data || { empty: true }));
    if (state.activeTab === 'hedge-funds') renderHedgeFunds(computePortfolio());
  });
}
backers.listeners.add(() => { if (state.activeTab === 'hedge-funds') renderHedgeFunds(computePortfolio()); });
function renderHedgeFunds(pData) {
  hfLoadList(); window.folioWinners.draw(pData);
  const mine = pData.selectedOpen.map(h => h.ticker.toUpperCase());
  loadBackers(mine);
  // Funds ranked by how many of your stocks are among their largest positions.
  const overlap = new Map();
  mine.forEach(t => (backerOf(t)?.funds || []).forEach(f => {
    const x = overlap.get(f.key) || { key: f.key, name: f.name, manager: f.manager, style: f.style, stocks: [] };
    x.stocks.push({ t, w: f.w, new: f.new, chg: f.chg });
    overlap.set(f.key, x);
  }));
  const ranked = [...overlap.values()].sort((a, b) => b.stocks.length - a.stocks.length || b.stocks.reduce((s, x) => s + x.w, 0) - a.stocks.reduce((s, x) => s + x.w, 0));
  const list = hf.list || [];
  // A fund picked on another page stays picked while the list is still loading.
  if (!(state.selectedHfId && !hf.list) && !list.some(f => f.key === state.selectedHfId)) state.selectedHfId = ranked[0]?.key || list.find(f => /berkshire/i.test(f.name))?.key || list[0]?.key || '';
  const sel = document.getElementById('hf-select');
  const opts = list.map(f => `<option value="${escapeHtml(f.key)}">${escapeHtml(f.name)}${f.manager ? ` (${escapeHtml(f.manager.split(' (')[0])})` : ''}</option>`).join('');
  if (sel.dataset.opts !== String(list.length)) { sel.innerHTML = opts || '<option value="">Loading funds…</option>'; sel.dataset.opts = String(list.length); }
  sel.value = state.selectedHfId;

  const ov = document.getElementById('hf-overlap');
  const head = '<h3 class="sec-title">Funds that own your stocks</h3>';
  if (backers.missing) ov.innerHTML = `${head}<p class="fx-muted mt-1">This isn’t available yet. Check back soon.</p>`;
  else if (!mine.length) ov.innerHTML = `${head}<p class="fx-muted mt-1">Add holdings in Portfolio to see which funds own the same stocks.</p>`;
  else if (!backers.data) ov.innerHTML = `${head}<p class="fx-muted mt-1">Checking ${mine.length} stocks…</p>`;
  else if (!ranked.length) ov.innerHTML = `${head}<p class="fx-muted mt-1">None of your stocks are among the largest positions of the funds Folio tracks. These funds mostly hold individual companies, not index funds.</p>`;
  else ov.innerHTML = `${head}<p class="fx-muted mt-0.5 mb-3">Ranked by how many of your stocks each fund holds among its largest positions. Choose one to see everything it owns.</p>
    <div class="grid sm:grid-cols-2 gap-2">${ranked.slice(0, 8).map(f => `<button type="button" data-hf-pick="${escapeHtml(f.key)}" class="text-left p-3 rounded-xl border transition-colors ${f.key === state.selectedHfId ? 'border-slate-900 dark:border-white bg-slate-50 dark:bg-white/5' : 'border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'}">
      <div class="flex items-baseline justify-between gap-2"><span class="font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(f.name)}</span><span class="fx-muted shrink-0">${f.stocks.length} of yours</span></div>
      <div class="fx-muted truncate">${escapeHtml(f.manager || '')}</div>
      <div class="mt-1.5 flex flex-wrap gap-1">${f.stocks.slice(0, 6).map(x => `<span class="px-1.5 py-px rounded-md font-mono text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200" title="${x.w}% of the fund${!isPro() ? '' : x.new ? ', new this quarter' : x.chg ? `, ${x.chg > 0 ? '+' : ''}${x.chg} points since last quarter` : ''}">${escapeHtml(x.t)}${!isPro() ? '' : x.new ? ' <span class="fx-up font-sans font-semibold">New</span>' : x.chg ? ` ${tri(x.chg > 0)}` : ''}</span>`).join('')}</div>
    </button>`).join('')}</div>`;

  const bookEl = document.getElementById('hf-book');
  const key = state.selectedHfId;
  hfLoadBook(key);
  const book = hf.books.get(key);
  const fund = list.find(f => f.key === key);
  if (!key) { bookEl.innerHTML = '<p class="fx-muted">No funds to show yet. Check back tomorrow.</p>'; return; }
  if (!book) { bookEl.innerHTML = `<p class="fx-muted">Loading ${escapeHtml(fund?.name || 'fund')}…</p>`; return; }
  if (book.error || book.empty) { bookEl.innerHTML = `<p class="fx-muted">${book.missing ? 'This isn’t available yet. Check back soon.' : book.empty ? 'No holdings for this fund yet. New ones are added overnight.' : 'Couldn’t load this fund. Try again.'}</p>`; return; }
  const mineSet = new Set(mine);
  const q = (d) => d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
  const watching = window.folioCI?.isFollowing?.(key);
  bookEl.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-3 mb-3">
      <div><h3 class="sec-title">${escapeHtml(book.name || fund?.name || '')}</h3>
        <p class="fx-muted mt-0.5">${escapeHtml(book.manager || '')}${book.manager ? ' · ' : ''}Quarter ended ${q(book.quarter)}, filed ${q(book.filed)}${book.positions ? ` · ${fmtCount(book.positions)} positions in all` : ''}</p></div>
      <div class="flex flex-wrap items-center gap-2">${mine.length && book.holdings.some(h => h.ticker) ? '<button type="button" data-compare-fund class="btn">Compare with mine</button>' : ''}
      <button type="button" data-hf-follow="${escapeHtml(key)}" data-hf-name="${escapeHtml(book.name || '')}" class="fx-chip">${watching ? 'Following' : isPro() ? 'Follow for alerts' : 'Follow for alerts · Pro'}</button></div>
    </div>
    <div class="overflow-x-auto pl-box"><table class="pl w-full text-left"><thead class="text-[11px] fx-muted"><tr><th class="py-2 pr-3">Stock</th><th class="py-2 px-3 text-right">Share of fund</th><th class="py-2 pl-3">Since last quarter</th></tr></thead>
    <tbody class="divide-y divide-slate-100 dark:divide-slate-800">${book.holdings.map(h => {
      const chg = !isPro() ? '<span class="fx-muted">Pro</span>' : h.chg == null ? (book.has_prev ? '<span class="font-semibold text-emerald-700 dark:text-emerald-400">New</span>' : '<span class="fx-muted">—</span>')
        : Math.abs(h.chg) < 0.05 ? '<span class="fx-muted">About the same</span>' : `<span class="font-mono ${h.chg > 0 ? 'fx-up' : 'fx-down'}">${h.chg > 0 ? '+' : '−'}${Math.abs(h.chg).toFixed(1)} pts</span>`;
      const own = h.ticker && mineSet.has(h.ticker) ? ' <span class="ml-1 px-1.5 py-px rounded-md text-[11px] font-semibold bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200">You own</span>' : '';
      return `<tr><td class="pl-a py-2 pr-3">${h.ticker ? `<button type="button" data-sym="${escapeHtml(h.ticker)}" class="font-ticker font-bold text-slate-900 dark:text-white hover:opacity-80">${escapeHtml(h.ticker)}</button>` : ''}${own}<div class="fx-muted truncate max-w-[18rem]">${escapeHtml(filingName(h.name))}</div></td>
        <td class="pl-b py-2 px-3 text-right"><div class="font-mono font-semibold text-slate-900 dark:text-white">${Number(h.w).toFixed(1)}%</div><div class="max-sm:hidden ml-auto w-20 h-1 rounded-full bg-slate-100 dark:bg-slate-800 mt-1 overflow-hidden"><div class="h-full bg-slate-700 dark:bg-slate-300" style="width:${Math.min(100, h.w * 3)}%"></div></div>${isPro() && (h.chg != null || book.has_prev) ? `<div class="sm:hidden text-[11px]">${chg}</div>` : ''}</td>
        <td class="pl-gone py-2 pl-3">${chg}</td></tr>`;
    }).join('')}</tbody></table></div>
    ${book.sold?.length && isPro() ? `<p class="fx-muted mt-3"><span class="font-semibold text-slate-700 dark:text-slate-200">Sold or no longer among its largest:</span> ${book.sold.slice(0, 12).map(x => escapeHtml(x.ticker)).join(', ')}${book.sold.length > 12 ? '…' : ''}</p>` : ''}
    <p class="fx-muted mt-3">"Share of fund" is each stock's value as a share of everything in the filing. Changes compare with the fund's previous filing, so a price move alone can shift them.</p>`;
}

document.addEventListener('click', e => {
  if (!e.target.closest?.('[data-compare-fund]')) return;
  const book = hf.books.get(state.selectedHfId);
  if (!book?.holdings) return;
  const rows = book.holdings.map(h => ({ t: h.ticker, w: h.w }));
  window.folioCompare.snapshot(null, book.name || 'Fund', rows, {
    top: true, fund: true, asOf: book.quarter, filed: book.filed
  });
});
