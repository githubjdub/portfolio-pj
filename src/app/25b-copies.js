// =========================================================================
// EARLIER VERSIONS: dated copies the account keeps by itself (public.safe_copies), and a way to bring one back
// =========================================================================
(() => {
  const when = (iso) => keepDates(new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
  const many = (n, one) => `${fmtCount(n)} ${one}${n === 1 ? '' : 's'}`;
  const about = (c) => c.kind === 'settings' ? 'Watchlist, notes and planning numbers' : `${many(c.trades, 'trade')} · ${many(c.stocks, 'stock')}`;
  const KEYS = ['ticker', 'action', 'shares', 'price', 'date', 'account', 'dateUnknown', 'priceUnknown'];
  const same = (t) => JSON.stringify(KEYS.map(k => t[k] ?? null));

  // The trades in one list and not in the other. The same trade twice counts twice.
  function onlyIn(a, b) {
    const left = new Map();
    b.forEach(t => left.set(same(t), (left.get(same(t)) || 0) + 1));
    return a.filter(t => { const n = left.get(same(t)) || 0; if (n) left.set(same(t), n - 1); return !n; });
  }
  const tradeList = (title, list) => !list.length ? '' : `<p class="mt-3 font-semibold text-slate-900 dark:text-white">${title}</p><ul class="mt-1 space-y-0.5 fx-muted">${list.slice(0, 6).map(t =>
    `<li>${escapeHtml(t.ticker)} · ${t.action === 'Sell' ? 'Sell' : 'Buy'} ${fmtNum(Number(t.shares) || 0)}${t.priceUnknown ? '' : ` at ${fmtUSD(Number(t.price) || 0)}`} · ${t.dateUnknown || !t.date ? 'no date' : keepDates(fullDate(t.date))}</li>`).join('')}${list.length > 6 ? `<li>and ${fmtCount(list.length - 6)} more</li>` : ''}</ul>`;

  function draw(box, rows) {
    // One heading per portfolio, the settings last.
    const groups = new Map();
    rows.forEach(c => { const k = c.kind === 'settings' ? '~' : `${c.local_id}${c.deleted ? '-' : ''}`; groups.set(k, [...(groups.get(k) || []), c]); });
    box.innerHTML = !rows.length ? '<p class="mo-p">None yet. The first one is kept the next time you change something.</p>'
      : [...groups].sort(([a], [b]) => (a === '~') - (b === '~')).map(([k, list]) => `<section class="cv"><h3>${k === '~' ? 'Settings' : escapeHtml(state.portfolios[list[0].local_id]?.name || list[0].name || DEFAULT_NAME)}${list[0].deleted ? ' <span>Deleted</span>' : ''}</h3><ul>${list.map((c, i) =>
        `<li${i > 4 ? ' hidden' : ''}><span><b>${when(c.saved_at)}</b><small>${about(c)}</small></span><button type="button" data-copy="${c.id}" class="btn btn-sm" aria-label="See the version from ${when(c.saved_at)}">See</button></li>`).join('')}</ul>${list.length > 5 ? '<button type="button" data-copy-more class="fx-link">Show older ones</button>' : ''}</section>`).join('');
  }

  async function open() {
    const d = folioDialog('Earlier versions', '<h2 class="mo-h">Earlier versions</h2><p class="mo-p">Folio keeps a copy before your trades change, so you can go back.</p><div data-copies-list role="status"><p class="mo-p">Loading…</p></div>');
    const box = d.querySelector('[data-copies-list]'), say = (text) => { box.innerHTML = `<p class="mo-p">${text}</p>`; };
    if (!accountPlan.user) return say('Log in to use this. Earlier versions are kept in your account, not in this browser.');
    const { data: rows, error } = await supabaseClient.rpc('my_copies').then(r => r, (e) => ({ error: e }));
    if (error) return say(error.code === 'PGRST202' ? 'Earlier versions aren’t available yet.' : 'Couldn’t load your earlier versions. Check your connection and try again.');
    draw(box, rows || []);
    box.addEventListener('click', async (e) => {
      if (e.target.closest('[data-copy-more]')) { const s = e.target.closest('section'); s.querySelectorAll('li').forEach(li => { li.hidden = false; }); e.target.remove(); return; }
      const btn = e.target.closest('[data-copy]'); if (!btn) return;
      btn.disabled = true;
      const { data, error: bad } = await supabaseClient.rpc('my_copy', { p_id: Number(btn.dataset.copy) }).then(r => r, (err) => ({ error: err }));
      btn.disabled = false;
      if (bad || !data) return window.showToast('Couldn’t open that version. Try again.', 'error');
      d.close();
      look(rows.find(c => String(c.id) === btn.dataset.copy), data);
    });
  }

  // What going back would change, then the choice.
  async function look(c, data) {
    const at = when(c.saved_at);
    if (c.kind === 'settings') {
      if (!await window.folioAsk({ title: `Go back to ${at}?`, body: '<p>Your watchlist, stock notes, net worth, tax return and planning numbers go back to how they were. Your trades don’t change.</p>', confirm: 'Bring it back' })) return;
      const before = JSON.parse(JSON.stringify(accountPrefs())), put = (p) => { applyAccountPrefs(p); restorePrefsOnPage(); StorageEngine.save(); updateAll(); };
      put(data);
      return window.showToast(`Back to ${at}.`, 'info', { label: 'Undo', run: () => put(before) });
    }
    StorageEngine.save();
    const now = c.deleted ? null : state.portfolios[c.local_id], old = Array.isArray(data.transactions) ? data.transactions : [], cur = now?.transactions || [];
    const back = onlyIn(old, cur), gone = onlyIn(cur, old);
    const body = !now ? `<p>It comes back as its own portfolio, with ${many(old.length, 'trade')}.</p>`
      : !back.length && !gone.length ? '<p>The trades are the same as now. Accounts, sectors and targets go back to how they were.</p>'
        : `<p>“${escapeHtml(now.name)}” goes back to how it was then.</p>${tradeList('Comes back', back)}${tradeList('Goes away', gone)}`;
    if (!await window.folioAsk({ title: `Go back to ${at}?`, body, confirm: 'Bring it back' })) return;
    const was = now && JSON.parse(JSON.stringify({ ...now.more, accounts: now.accounts, transactions: now.transactions, selectedTickers: now.selectedTickers, customSectors: now.customSectors, targetWeights: now.targetWeights }));
    const id = window.cloudSync.bringBack(c.deleted ? '' : c.local_id, c.name, data);
    window.showToast(`Back to ${at}.`, 'info', was ? { label: 'Undo', run: () => window.cloudSync.bringBack(id, c.name, was) } : null);
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-copies]'); if (!btn) return;
    btn.closest('[role="dialog"]')?.classList.add('hidden');
    open();
  });
})();
