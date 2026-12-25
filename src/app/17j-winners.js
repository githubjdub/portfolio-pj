// "What the winners own that you don't": the stocks of the ten best hedge funds, set against yours (winners_own in the database). Names are
// for Pro. Everyone else sees true counts, and the names of the stocks they own themselves.
window.folioWinners = (() => {
  const asked = new Map(), view = { period: '1Y', all: false }, FEW = 8, isFund = (h) => h.sector === 'Funds / ETFs';
  const stocks = (p) => p.selectedOpen.filter(h => h.sector !== 'Cash'), keyOf = (list, period) => `${isPro()}|${period}|${list.map(h => h.ticker.toUpperCase()).sort()}`;
  // Kept for ten minutes for the same stocks. A load that failed is tried again on the next ask.
  function load(list, period = view.period) {
    const key = keyOf(list, period), had = asked.get(key); if (had && Date.now() - had.at < 6e5) return had.job;
    const run = async () => {
      const { data, error } = await supabaseClient.rpc('winners_own', { p_tickers: list.map(h => h.ticker.toUpperCase()), p_period: period }); if (error) throw error;
      return data?.most?.length ? { ...data, index: await window.folioAhead.indexTo(data.as_of, period).catch(() => null) } : null;
    };
    const job = (supabaseClient ? run() : Promise.resolve(null)).catch(() => { asked.delete(key); return null; });
    asked.set(key, { at: Date.now(), job }); return job;
  }

  const nameOf = (x) => { const known = getMeta(x.t).name; return escapeHtml(known && known.toUpperCase() !== x.t ? known : filingName(x.name)); };
  const whose = (who) => andMore(who.map(w => escapeHtml(w.name)));
  function tile(x, of) {
    const under = `<small>${x.n} of ${of}</small>`;
    return x.t ? `<li${x.mine ? ' class="is-mine"' : ''}><button type="button" data-sym="${escapeHtml(x.t)}" title="${nameOf(x)}"><b>${escapeHtml(x.t)}</b>${under}</button></li>`
      : `<li class="is-hid"><button type="button" data-page="membership" aria-label="${x.n} of the ${of} own this one, and you don’t. See which with Pro."><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>${under}</button></li>`;
  }
  const row = (x, i, of) => `<li><button type="button" class="beat-row" data-sym="${escapeHtml(x.t)}" data-win="${i}" style="--w:${(x.n / of).toFixed(2)}"><span><b>${escapeHtml(x.t)} <i>${nameOf(x)}</i></b><small>${x.fresh ? `<em>New for ${x.fresh}</em> · ` : ''}${whose(x.who)}</small></span><strong>${x.n} of ${of}</strong></button></li>`;
  const lost = (x) => `<li><button type="button" data-sym="${escapeHtml(x.t)}"><span><b>${escapeHtml(x.t)} <i>${nameOf(x)}</i></b><small>${whose(x.who)}</small></span>${x.mine ? '<span class="lb-you">You own it</span>' : ''}</button></li>`;

  const DUE = { '03': 'August', '06': 'November', '09': 'February', '12': 'May' };   // when the reports after a quarter are due

  function html(d, list) {
    const of = d.winners, top = d.most.length, own = d.most.filter(x => x.mine).length, long = d.period === '3Y', some = list.some(isFund), yr = long ? ' a year' : '', to = (v) => `≈${signPct(Number(v))}`;
    const seg = `<div class="fx-seg" role="group" aria-label="Best over" data-seg-key="win-period">${[['1Y', '1 year'], ['3Y', '3 years']].map(([k, t]) => `<button type="button" data-win-period="${k}" aria-pressed="${k === d.period}">${t}</button>`).join('')}</div>`;
    const head = `<div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3"><div class="min-w-0 flex-1 basis-72"><h3 class="sec-title">What the winners own${list.length ? ' that you don’t' : ''}</h3>
        <p class="fx-muted mt-0.5">The ${of} hedge funds with the best past ${long ? 'three years' : 'year'} made ${of > 1 ? `${to(d.low)} to ` : ''}${to(d.high)}${yr}${d.index == null ? '' : `, next to ${signPct(d.index)} for the S&amp;P&nbsp;500`}.</p></div>${seg}</div>`;
    const say = !list.length ? `Their ${top} most-held stocks. <button type="button" onclick="window.openHoldingModal()" class="fx-link">Add yours</button> to see which ones you share.`
      : own ? `<b>${own === top ? `All ${top} of their most-held stocks` : `${own} of their ${top} most-held stocks`}</b> ${own === 1 ? 'is' : 'are'} in your portfolio.`
      : `None of their ${top} most-held stocks are in your portfolio${some ? ' directly. Your funds may hold some of them' : ''}.`;
    const also = d.yours.filter(y => !d.most.some(m => m.t === y.t)).map(y => escapeHtml(y.t));
    const strip = `<p class="win-say">${say}${also.length ? ` They ${own ? 'also' : 'do'} own ${also.length === 1 ? 'your' : `${also.length} ${own ? 'more ' : ''}of yours:`} ${andMore(also, 5)}.` : ''}</p><ol class="win-most">${d.most.map(x => tile(x, of)).join('')}</ol>`;
    const note = (extra = '') => `<p class="fx-muted mt-4">What they held on ${nearDay(d.quarter)}, from reports that come out up to 45 days after a quarter ends. The next ones are due by mid-${DUE[d.quarter.slice(5, 7)]}. It counts each fund’s 60 largest positions, without options or ETFs.${extra}${some ? ' Stocks inside your own funds aren’t counted.' : ''} Past returns don’t predict future ones, and this isn’t advice.</p>`;
    if (!d.pro) return `${head}${strip}<div class="win-pro"><ul><li>${list.length ? `<b>${fmtCount(d.more)}</b> ${d.more === 1 ? 'stock' : 'stocks'} that two or more of them own ${d.more === 1 ? 'isn’t' : 'aren’t'} in your portfolio.` : `Two or more of them own the same <b>${fmtCount(d.more)}</b> stocks.`}</li>${d.lost ? `<li><b>${fmtCount(d.lost)}</b> of your stocks ${d.lost === 1 ? 'was' : 'were'} dropped by one of them last quarter.</li>` : ''}</ul>
      <button type="button" data-page="membership" class="btn btn-main">See which ones with Pro</button></div>${note()}`;
    const rows = view.all ? d.list : d.list.slice(0, FEW), all = d.funds.every(f => window.folioCI?.isFollowing?.(f.k));
    return `${head}${strip}<div class="win-two"><div><h4>${list.length ? 'Not in your portfolio' : 'Everything they own'}</h4><ol class="beat mt-2">${rows.map((x, i) => row(x, i, of)).join('')}</ol>${d.list.length > rows.length ? `<button type="button" data-win-all class="fx-chip mt-3">Show ${fmtCount(d.list.length - rows.length)} more</button>` : ''}</div>
      <div>${d.gone.length ? `<h4>Dropped last quarter</h4><p class="fx-muted mt-0.5">Sold, or no longer among a fund’s 60 largest positions.</p><ul class="win-gone">${d.gone.slice(0, FEW).map(lost).join('')}</ul>` : ''}
        ${all ? '<p class="fx-muted">You follow all of them, so you get an alert when one files a new report.</p>' : `<button type="button" data-win-follow class="fx-link">Get an alert when one of the ${of} files a new report</button>`}</div></div>${note(' “New” means it wasn’t among a fund’s 60 largest the quarter before.')}`;
  }

  // The top of Hedge funds. Leaves the page when there's nothing to show. The ranking under it follows the same period.
  let shown = null;
  async function draw(p) {
    window.folioAhead.funds(view.period); const el = document.getElementById('hf-win'); if (!el) return;
    const list = stocks(p), key = planPending() ? '' : keyOf(list, view.period); shown = key;
    if (!el.innerHTML || !key) { el.classList.remove('hidden'); el.innerHTML = `<h3 class="sec-title">What the winners own</h3><div class="mt-3">${skeletonHtml('lines', 4)}</div>`; el.dataset.html = ''; }
    if (!key) return;
    const d = await load(list); if (shown !== key || state.activeTab !== 'hedge-funds') return;
    el.classList.toggle('hidden', !d); const now = d ? html(d, list) : ''; if (el.dataset.html === now) return;
    keepFocus(() => { el.innerHTML = now; }); el.dataset.html = now; const box = el.querySelector('.win-two .beat')?.parentElement;
    if (box) rowTip(box, '[data-win]', (b) => { const x = d.list[Number(b.dataset.win)]; return `<b>${escapeHtml(x.t)}</b>, ${x.w >= .1 ? `on average ${x.w}%` : 'under 0.1%'} of ${x.n === 1 ? 'its' : 'their'} money<br>${x.who.map(w => escapeHtml(w.name)).join('<br>')}`; });
  }
  const again = () => draw(computePortfolio());

  // One line for the Overview, once it's known: "You own 3 of the 10 stocks…". Not for a portfolio of funds only, which may hold them all.
  let known = { key: '', d: null };
  const line = (list) => {
    const own = known.key === keyOf(list, '1Y') && !list.every(isFund) ? known.d?.most.filter(x => x.mine).length : null; if (own == null) return '';
    const n = known.d.most.length, go = (t) => ` <button type="button" data-page="hedge-funds" class="fx-link">${t}</button>`;
    return own === n ? `You own all <strong>${n} stocks</strong> the past year’s best hedge funds hold most.${go('See the rest of what they own')}` : own ? `You own <strong>${own} of the ${n} stocks</strong> the past year’s best hedge funds hold most.${go(own === n - 1 ? 'See the other one' : `See the other ${n - own}`)}` : `None of the ${n} stocks the past year’s best hedge funds hold most are in your portfolio.${go('See what they own')}`;
  };
  function near(el, list, then) {
    if (planPending() || !list.length || list.every(isFund)) return; const key = keyOf(list, '1Y'); if (known.key === key || el.dataset.win === key) return; el.dataset.win = key;
    whenNear(el, async () => { const d = await load(list, '1Y'); known = { key, d }; if (d) then(); });
  }

  document.getElementById('hf-win')?.addEventListener('click', async (e) => {
    const per = e.target.closest('[data-win-period]'), all = e.target.closest('[data-win-all]'), follow = e.target.closest('[data-win-follow]');
    if (per) { Object.assign(view, { period: per.dataset.winPeriod, all: false }); again(); }
    else if (all) { view.all = true; again(); }
    else if (follow) { follow.disabled = true; await window.folioCI?.followFunds((await load(stocks(computePortfolio()))).funds); again(); }
  });
  return { draw, line, near };
})();
