// ---- The discussion on a stock's page (src/member/thread.js draws it) ----
// Server: 20270325000000_compare_review_talk.sql. stock_talk() says it's closed until enough members share their holdings, and
// then nothing shows here, except a line for admins. It opens by itself.
window.folioStockTalk = (() => {
  const T = { key: '', at: 0, open: false, missing: false, want: '' }, box = () => document.getElementById('rs-talk-card');
  async function show(ticker) {
    const key = `${ticker}|${accountPlan.user?.id || ''}`, same = T.key === key && (!T.open || threadView.ticker === ticker);   // a post opened since then took its place
    if (T.missing || !supabaseClient || !trackAuthKnown || (same && Date.now() - T.at < 60e3)) return same ? go() : undefined;
    if (!same) box().classList.add('hidden');
    Object.assign(T, { key, at: Date.now(), open: same && T.open });
    const { data, error } = await supabaseClient.rpc('stock_talk', { p_ticker: ticker }).then(r => r, (err) => ({ error: err }));
    if (error?.code === 'PGRST202') T.missing = true;   // before its database part is there
    if (T.key !== key || RS.sym !== ticker) return;
    if (error) { T.key = ''; return; }
    if (!data?.open) {
      box().classList.toggle('hidden', !data?.need);
      document.getElementById('rs-talk').innerHTML = data?.need ? `<h2 class="sec-title">Discussion</h2><p class="mt-1 fx-muted">Only admins see this. A discussion opens on every stock page once ${fmtCount(data.need)} members share their holdings. ${fmtCount(data.sharing)} ${Number(data.sharing) === 1 ? 'does' : 'do'} now.</p>` : '';
      return;
    }
    try { await needPage('member'); } catch { T.key = ''; return; }
    if (T.key !== key || RS.sym !== ticker || state.activeTab !== 'research') return;
    T.open = true; if (threadView.ticker !== ticker) threadView = newThread({ ticker });
    box().classList.remove('hidden'); threadReady(data); go();
  }
  // From an alert: the stock's page, down at its discussion.
  function open(ticker) { T.want = ticker; window.openStock(ticker); }
  function go() { if (T.want !== RS.sym) return; T.want = ''; requestAnimationFrame(() => box().scrollIntoView({ block: 'start' })); }
  return { show, open };
})();
