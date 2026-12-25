// ---- Telling people about the free alerts: on the first page, right after a first stock, and once to members from before them ----
window.folioTell = (() => {
  // Companies most people know. Real trades by their insiders show a visitor what the alerts are like.
  const KNOWN = {
    AAPL: 'Apple', MSFT: 'Microsoft', NVDA: 'NVIDIA', AMZN: 'Amazon', GOOGL: 'Alphabet', META: 'Meta', TSLA: 'Tesla', AVGO: 'Broadcom', NFLX: 'Netflix', AMD: 'AMD',
    INTC: 'Intel', ORCL: 'Oracle', CRM: 'Salesforce', ADBE: 'Adobe', CSCO: 'Cisco', IBM: 'IBM', PLTR: 'Palantir', UBER: 'Uber', ABNB: 'Airbnb', V: 'Visa', MA: 'Mastercard',
    AXP: 'American Express', PYPL: 'PayPal', KO: 'Coca-Cola', PEP: 'PepsiCo', MCD: 'McDonald’s', SBUX: 'Starbucks', NKE: 'Nike', DIS: 'Disney', WMT: 'Walmart', TGT: 'Target',
    COST: 'Costco', HD: 'Home Depot', LOW: 'Lowe’s', PG: 'Procter & Gamble', JNJ: 'Johnson & Johnson', PFE: 'Pfizer', LLY: 'Eli Lilly', MRK: 'Merck', ABBV: 'AbbVie',
    UNH: 'UnitedHealth', CVS: 'CVS Health', XOM: 'Exxon Mobil', CVX: 'Chevron', BA: 'Boeing', CAT: 'Caterpillar', GE: 'GE Aerospace', F: 'Ford', GM: 'General Motors', T: 'AT&T', VZ: 'Verizon'
  };
  // The newest two purchases and two sales, one per company, topped up to four when there are fewer of one kind. Newest first.
  // Only insiders: reports by members of Congress may not be used to advertise.
  function pick(rows) {
    const news = (rows || []).filter(e => e.src === 'insider' && e.title && e.body && e.value >= 1e4 && KNOWN[e.ticker]).sort((a, b) => String(b.at_).localeCompare(String(a.at_))), got = [];
    const take = (upTo, fits) => news.forEach(e => { if (got.length < upTo && fits(e) && !got.some(x => x.ticker === e.ticker)) got.push(e); });
    take(2, e => e.side === 'buy'); take(got.length + 2, e => e.side === 'sell'); take(4, () => true);
    return got.sort((a, b) => String(b.trade_date).localeCompare(String(a.trade_date)));
  }
  const rowHtml = (e) => `<li><span><b>${escapeHtml(KNOWN[e.ticker])}</b><small>${escapeHtml(keepDates(e.body))}</small></span><strong class="${e.side === 'buy' ? 'fx-up' : 'fx-down'}">${e.side === 'buy' ? 'Bought' : 'Sold'} ${escapeHtml(e.title.match(/\$\S+$/)?.[0] || '')}</strong></li>`;
  const listHtml = (rows) => `<ul class="told">${rows.map(rowHtml).join('')}</ul><p>Real trades, from reports filed with the SEC. Insiders buy and sell for many reasons, so this isn’t advice.</p>`;

  // The first page. Loads when a visitor gets near it, and stays away with fewer than three to show.
  function first() {
    const box = document.getElementById('wl-tell'); if (!box || box.dataset.on || !supabaseClient) return; box.dataset.on = '1';
    whenNear(document.getElementById('wl-ahead'), async () => {
      const { data } = await supabaseClient.rpc('stock_events', { p_tickers: Object.keys(KNOWN), p_lim: 100 }), rows = pick(data);
      if (rows.length < 3) return;
      document.getElementById('wl-told').innerHTML = listHtml(rows); box.classList.remove('hidden');
    });
  }

  // The companies they own, while Folio watches those.
  const companies = () => state.settings.autoWatchHoldings === false ? [] : [...new Set(computePortfolio(null, 'all').openHoldings.map(h => h.ticker))].filter(hasInsiders);
  // The card on the Overview after a first stock (renderFit). A visitor reads it as a reason to make an account.
  const forVisitor = () => { const mine = companies(); return mine.length ? `With a free account, your portfolio saves by itself, and Folio tells you when insiders trade ${mine.length === 1 ? escapeHtml(mine[0]) : 'your stocks'}.` : 'With a free account, your portfolio saves by itself.'; };
  function forMember() {
    const mine = companies(); if (!mine.length) return '';
    const one = mine.length === 1, offer = window.folioPush.offer();
    const on = !offer ? '' : offer.on === 'install' ? '<button type="button" data-page="alert-settings" class="btn btn-main">Get it on my phone</button>'
      : `<button type="button" data-push="on" class="btn btn-main" ${offer.busy ? 'disabled' : ''}>${offer.busy ? 'Turning on…' : offer.on === 'phone' ? 'Turn on phone alerts' : 'Turn on notifications'}</button>`;
    return `<div class="fit-join"><i class="fit-bell" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.5a6 6 0 0112 0c0 5 2 6 2 7H4c0-1 2-2 2-7zM10 20a2.2 2.2 0 004 0"/></svg></i>
      <p><b>Folio now watches ${one ? escapeHtml(mine[0]) : `your ${mine.length} stocks`} for you</b><span${offer?.msg ? ' role="alert"' : ''}>${offer?.msg ? escapeHtml(offer.msg) : `When a company insider or a member of Congress trades ${one ? 'it' : 'one'}, you’ll hear about it.`}</span></p>
      <div class="fit-do">${on}<button type="button" data-page="alerts" class="btn">See recent trades</button></div></div>`;
  }

  // Free members from before insider alerts were free hear about it once, until mid-February 2027. The date they became free here is the
  // first time the database answered in the new words (20270320000000).
  const KEY = 'folio_insiders_free'; let asked = false;
  const since = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const early = () => Boolean(accountPlan.user?.created_at) && accountPlan.user.created_at < '2027-01-01' && Date.now() < Date.UTC(2027, 1, 15) && !planPending() && !isPro();
  async function ask() {
    if (asked || !supabaseClient) return; asked = true;
    const { data } = await supabaseClient.rpc('stock_events', { p_tickers: Object.keys(KNOWN).slice(0, 10), p_lim: 1 });
    if (!data?.[0]?.title) return;
    try { localStorage.setItem(KEY, new Date().toISOString()); } catch { return; }
    noticesChanged();
  }
  function notices() {
    if (!early()) return [];
    const at = since(); if (!at) { ask(); return []; }
    return [{ id: 'news-insiders', tone: 'emerald', at, title: 'New and free: insider alerts', desc: 'When a company insider buys or sells a stock you own, Folio now tells you. You can get it on your phone too.', actionTab: 'alert-settings' }];
  }
  return { first, forVisitor, forMember, notices, pick, listHtml };
})();
