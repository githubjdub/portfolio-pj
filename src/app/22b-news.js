// ---- Market news: companies' own announcements to the SEC, the Fed's rate decisions, and the inflation and jobs reports ----
// A scheduled job reads the official sources (scripts/ci-ingest/lib/news.mjs) and market_feed() hands them out. Home sorts it by
// stock under "My news" (22g-my-news.js). "For you" gets what's about the member's own stocks, and the few reports that matter to everyone.
window.folioNews = (() => {
  const SEEN = 'folio_market_news', sizeOf = (view) => view === 'all' ? 50 : 20, ICONS = { rates: 'percent', prices: 'tag', jobs: 'case' };
  const blank = () => ({ key: null, rows: [], more: false, loading: false, failed: false, at: 0 });
  // on: true once there's news, false when there's none yet, null until the answer is in. Remembered, so the button doesn't pop in later.
  const N = { mine: blank(), all: blank(), now: {}, next: {}, on: null, missing: false };
  try { if (localStorage.getItem(SEEN)) N.on = true; } catch { /* storage is off */ }
  function setOn(on) {
    N.on = on; try { if (on) localStorage.setItem(SEEN, '1'); else localStorage.removeItem(SEEN); } catch { /* storage is off */ }
    if (on || homeView !== 'news') return;
    homeView = 'you'; if (state.activeTab === 'home') { writeRoute('home', false); updateAll(); }
  }

  // view: 'mine' for the member's stocks, 'all' with the largest companies too. Asked again after five minutes, or when their stocks change.
  async function load(view, more = false) {
    const L = N[view], CI = window.folioCI, tickers = CI.newsTickers(), key = tickers.join(','), next = more && L.key === key && L.rows.at(-1);
    if (!supabaseClient || N.missing || L.loading || CI.newsWaits() || (!next && L.key === key && Date.now() - L.at < 300_000)) return;
    L.loading = true;
    if (L.key === null) setTimeout(() => { if (L.key !== null) return; L.late = true; drawFeed(); }, 4000);
    const { data, error } = await supabaseClient.rpc('market_feed', { p_tickers: tickers, p_view: view, p_lim: sizeOf(view), ...(next ? { p_before: next.at_, p_before_id: next.id } : {}) }).then(r => r, (err) => ({ error: err }));
    Object.assign(L, { loading: false, at: Date.now(), failed: !data });
    if (error?.code === 'PGRST202') { N.missing = true; setOn(false); }   // its database part hasn't been set up yet
    else if (!data) { L.key = key; console.warn('Market news:', error?.message || 'no answer'); }
    else {
      Object.assign(L, { key, rows: next ? [...L.rows, ...data.rows] : data.rows, more: data.rows.length === sizeOf(view) });
      N.now = data.now || {}; N.next = data.next || {}; setOn(Boolean(data.open));
    }
    if (CI.newsTickers().join(',') !== key) return load(view);   // a stock was added, sold or muted meanwhile
    drawFeed();
  }

  // Their past year with a year of inflation taken off, in percent. null without a year to look back on.
  const realYear = (inflation) => { const s = window.folioReturn.now('1Y')?.s; return s && Number.isFinite(inflation) ? ((1 + s.p / 100) / (1 + inflation / 100) - 1) * 100 : null; };
  // What a rate decision or a report means for them. Only the latest one gets their own numbers.
  function meaning(n) {
    const d = n.data || {}, latest = !(N.now[n.kind]?.at_ > n.at_);
    if (n.kind === 'jobs') return ['The Fed watches jobs when it sets interest rates', false];
    if (n.kind === 'prices') {
      const real = latest ? realYear(d.year) : null;
      return real === null ? ['What your money has to beat', false] : [`Your past year after inflation: ${signPct(real)}`, true];
    }
    const cash = latest ? computePortfolio(null, 'all').cash.total : 0, now = { raise: 'more', cut: 'less' }[d.move];   // cash is worked out from their sales
    if (now && cash >= 100) return [privacyOn() ? `The cash you hold may now earn ${now}` : `You hold ≈ $${fmtCount(Math.round(cash))} in cash, which may now earn ${now}`, true];
    return [now ? `Savings may earn ${now}, loans may cost ${now}` : 'Savings and loan rates may stay about the same', false];
  }
  // Companies have several symbols (GOOGL and GOOG), and some are written two ways (BRK-B and BRK.B): the picture has the one they own.
  function rowOfNews(n, view) {
    const all = (n.tickers || []).flatMap(t => [t, t.replace('-', '.')]), mine = all.find(t => feedMoves.owned.has(t)) || all.find(t => feedMoves.watched.has(t)), t = mine || all[0];
    return rowHtml({ pic: n.kind === 'company' ? pics.stock(t) : pics.icon(ICONS[n.kind]), at: n.at_, text: keepDates(n.body || ''), clip: true,
      title: `<a href="${escapeHtml(n.url)}" target="_blank" rel="noopener">${escapeHtml(n.title)}${lineIcon('out')}<span class="sr-only"> (opens the official page)</span></a>`,
      why: n.kind !== 'company' ? meaning(n) : mine || view === 'mine' ? whyHtml(t) : null });
  }
  // general: not about anything of theirs in particular.
  const rows = (view) => N[view].rows.map(n => ({ key: n.id, at: n.at_, news: n, general: n.kind !== 'company', html: () => rowOfNews(n, view) }));

  // The next dividends to expect: those still to come this month, or in the next month that brings any. The stocks that paid in that month a year
  // ago, or pay every month, times today's shares. From what really was paid, so only once those histories have loaded.
  function dividendsAhead(pData) {
    const at = (add) => { const d = new Date(`${TODAY_STR.slice(0, 7)}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + add); return d.toISOString().slice(0, 7); };
    const since = shiftDate(TODAY_STR, { years: -1, days: -31 }), sum = (month) => pData.selectedOpen.reduce((s, h) => {
      const paid = (cachedDaily(h.ticker)?.dividends || []).filter(d => d.date > since && d.date <= TODAY_STR), last = paid.at(-1), monthly = paid.length > 10; if (!last) return s;
      const usual = paid.map(d => d.amount).sort((a, b) => a - b)[Math.floor(paid.length / 2)], due = last.date < shiftDate(`${month}-28`, { days: monthly ? -26 : -50 }) && (monthly || paid.some(d => d.date.slice(0, 7) === `${month.slice(0, 4) - 1}${month.slice(4)}`));
      return s + (due ? h.shares * (last.amount > usual * 2.5 ? usual : last.amount) : 0);
    }, 0);
    for (let i = 0; i < 4; i++) { const amount = sum(at(i)); if (amount >= 1) return { amount, day: i ? `${at(i)}-01` : TODAY_STR, when: i ? `In ${fullMonth(at(i))}` : 'This month' }; }
    return null;
  }
  const dayWord = (day) => day === TODAY_STR ? 'Today' : day === shiftDate(TODAY_STR, { days: 1 }) ? 'Tomorrow' : nearDay(day).replace(/, \d+$/, '');
  // The next dates that matter, beside the feed.
  function comingHtml() {
    const line = (icon, words, when, attrs = '') => `<li><${attrs ? `button type="button" ${attrs}` : 'div'}>${lineIcon(icon)}<span>${words}</span><b>${when}</b></${attrs ? 'button' : 'div'}></li>`;
    const paid = state.transactions.length ? dividendsAhead(computePortfolio()) : null;
    const list = [paid && [paid.day, line('coin', `Dividends ≈ ${privacyOn() ? fmtUSD(0) : `$${fmtCount(Math.round(paid.amount))}`}`, paid.when, 'data-page="passive-income"')],
      ...[['jobs', 'Next jobs report'], ['prices', 'Next inflation report'], ['rates', 'Next Fed decision']].map(([k, words]) => N.on && N.next[k] >= TODAY_STR && [N.next[k], line(ICONS[k], words, dayWord(N.next[k]))])].filter(Boolean);
    return list.length ? `<h2 class="sec-title">Coming up</h2><ul class="hs-dates">${list.sort((a, b) => a[0].localeCompare(b[0])).map(x => x[1]).join('')}</ul>` : '';
  }

  // Interest rates, inflation and unemployment at a glance. Companies announce so much that the reports themselves are soon far down the list.
  function figuresHtml() {
    const day = (d) => dayWord(d).replace(/^To/, 'to'), num = (x, digits) => Number.isFinite(x) ? x.toFixed(digits) : null, box = (kind, name, value, when) => {
      const next = N.next[kind]; return `<li><a href="${escapeHtml(N.now[kind].url)}" target="_blank" rel="noopener"><small>${name}</small><b>${value}%</b><span>${when}</span>${next >= TODAY_STR ? `<span>Next: ${day(next)}</span>` : ''}<span class="sr-only"> (opens the official page)</span></a></li>`; };
    const { rates, prices, jobs } = N.now, r = rates?.data || {}, year = num(prices?.data?.year, 1), work = num(jobs?.data?.rate, 1), real = year && realYear(prices.data.year);
    const list = [num(r.low, 2) && num(r.high, 2) && box('rates', 'Interest rates', `${num(r.low, 2)}–${num(r.high, 2)}`, `${{ raise: 'Raised', cut: 'Cut' }[r.move] || 'Unchanged'} ${day(rates.at_.slice(0, 10))}`),
      year && box('prices', 'Inflation', year, fullMonth(prices.data.month)), work && box('jobs', 'Unemployment', work, fullMonth(jobs.data.month))].filter(Boolean);
    return list.length ? `<section class="nw-now" aria-label="Interest rates, inflation and unemployment"><ul>${list.join('')}</ul>${typeof real === 'number' ? `<p>Your past year after inflation <b class="${real >= 0 ? 'fx-up' : 'fx-down'}">${signPct(real)}</b></p>` : ''}</section>` : '';
  }

  return { load, rows, raw: (view) => N[view].rows, meaning, comingHtml, figuresHtml, on: () => N.on, failed: (view) => N[view].failed && !N[view].rows.length, more: (view) => N[view].more, busy: (view) => N[view].loading && N[view].rows.length > 0,
    end: (view) => N[view].more ? feedAt({ at: N[view].rows.at(-1).at_ }) : 0,
    first: (view) => N[view].key === null && !N.missing && Boolean(supabaseClient) && !(view === 'mine' && N.mine.late),   // no answer yet. "For you" only waits a moment for it
    retry: (view) => { N[view].at = 0; load(view); drawFeed(); } };
})();
const NEWS_FROM = 'Company news is in the companies’ own words, from their filings with the SEC. Rates come from the Federal Reserve, inflation and jobs from the Bureau of Labor Statistics.';
const moreButton = (of, busy) => `<div class="fd-more"><button type="button" data-feed-act="more" data-of="${of}" class="btn btn-md" ${busy ? 'disabled' : ''}>${busy ? 'Loading…' : 'Show more'}</button></div>`;

// Home, "Market news", for someone who hasn't added a stock yet: the largest companies, newest first. With stocks of their own it's "My news".
function renderMarketNews() {
  const News = window.folioNews; if (window.folioCI.newsTickers().length) return window.folioMyNews.render(); feedMine(); News.load('all');
  document.getElementById('panel-home').classList.remove('is-bare');
  const list = News.rows('all'), shown = list.slice(0, feedView.limit), more = list.length > shown.length ? 'rows' : News.more('all') ? 'all' : '';
  putFeed(News.failed('all') ? '<div class="fd-note" role="status"><span>Market news didn’t load.</span><button type="button" data-feed-act="retry-news" class="fx-chip">Try again</button></div>'
    : News.first('all') ? News.figuresHtml() + skeletonHtml('feed', 6)
    : !shown.length ? `<div class="blank-note">${blankHtml({ pic: 'quiet', title: 'No news right now', text: 'Announcements from companies and the Fed show up here.' })}</div>`
    : `${News.figuresHtml()}${shown.map(r => r.html()).join('')}${more ? moreButton(more, News.busy('all')) : ''}<p class="fd-end">From the 500 largest companies. Add a stock you own to see only what’s about yours. ${NEWS_FROM}</p>`);
  drawHomeSide(false);
}
// Home before someone has added or followed anything: a few headlines under the card that asks what they own.
function renderHeadlines() {
  const News = window.folioNews; if (News.on()) News.load('all');
  const list = News.rows('all').slice(0, 5);
  putFeed(list.length ? `<h2 class="sec-title fd-head">Market news</h2>${News.figuresHtml()}${list.map(r => r.html()).join('')}<div class="fd-more"><button type="button" data-home="news" class="btn btn-md">More market news</button></div>` : '');
  drawHomeSide(false);
}
