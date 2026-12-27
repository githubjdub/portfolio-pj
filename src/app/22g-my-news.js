// ---- Home, "My news": the last 24 hours of the stocks they own and watch, stock by stock ----
// Everything Folio knows about each of them in one place: the company's own news, what insiders and members of Congress reported, and what other
// members traded (stock_posts(), 20270325000000_compare_review_talk.sql). Then related companies, the economy, and the people they follow.
window.folioMyNews = (() => {
  const DAY = 864e5, SHOWN = 3, S = { key: null, at: 0, rows: [], loading: false, missing: false };
  async function loadPosts() {
    const uid = accountPlan.user?.id, tickers = window.folioCI.newsTickers(), key = `${uid}|${tickers.join(',')}`;
    if (S.key !== null && S.key !== key) Object.assign(S, { rows: [], at: 0 });
    if (!uid || !supabaseClient || !tickers.length || S.missing || S.loading || (S.key === key && Date.now() - S.at < 300_000)) return;
    Object.assign(S, { loading: true, key, at: Date.now() });
    const { data, error } = await supabaseClient.rpc('stock_posts', { p_tickers: tickers }).then(r => r, (err) => ({ error: err }));
    S.loading = false; if (error?.code === 'PGRST202') S.missing = true;   // its database part hasn't been set up yet
    if (S.key === key && Array.isArray(data)) { S.rows = data; drawFeed(); }
  }

  // What an announcement is about, from its title, and whether that usually helps ('up') or weighs on ('down') the company.
  // Results have no direction here: whether they were good depends on what was expected, which the company doesn't say.
  const KINDS = [
    [/(?=.*\b(guidance|outlook)\b).*\b(lower|cut|reduc|trim|withdr|suspend)\w*\b(?!.*\brais)/i, 'Guidance lowered', 'down'], [/(?=.*\b(guidance|outlook)\b).*\b(rais|increas|lift|boost)\w*\b/i, 'Guidance raised', 'up'],
    [/reported its (quarter|results)/i, 'Earnings'], [/bankruptcy/i, 'Bankruptcy', 'down'], [/can’t be relied on/i, 'Results withdrawn', 'down'], [/wrote down/i, 'Write-down', 'down'],
    [/stock listing|delist/i, 'Stock listing', 'down'], [/cybersecurity incident|data breach/i, 'Security', 'down'], [/\brecall/i, 'Recall', 'down'],
    [/\b(cut|suspend|reduc|lower)\w*\b.{0,40}\bdividend/i, 'Dividend cut', 'down'], [/\b(rais|increas|hik|boost)\w*\b.{0,60}\bdividend|\bdividend (increase|hike)/i, 'Dividend raised', 'up'], [/\bdividend/i, 'Dividend'],
    [/repurchase|buyback/i, 'Buyback', 'up'], [/\bFDA\b.{0,40}\bapprov|\bapprov\w*\b.{0,40}\bFDA\b/i, 'Approval', 'up'],
    [/\b(acqui(re|si)|merg|combine|divest|spin-?off|to (buy|sell)\b|major (agreement|purchase))/i, 'Deal'], [/\b(chief|C[EF]O|president|board|directors?|leadership)\b/i, 'Leadership']
  ];
  const kindOf = (n) => { const k = KINDS.find(([re]) => re.test(n.title)); return k ? [k[1], k[2]] : ['Company news']; };
  // A rate cut makes borrowing cheaper; a year of slower price rises makes one more likely. The other way around for the opposite.
  function windOf(n, all) {
    const d = n.data || {}; if (n.kind === 'rates') return { cut: 'up', raise: 'down' }[d.move];
    const last = n.kind === 'prices' && all.filter(x => x.kind === 'prices' && x.at_ < n.at_ && Number.isFinite(x.data?.year)).sort((a, b) => b.at_.localeCompare(a.at_))[0];
    return last && Number.isFinite(d.year) && d.year !== last.data.year ? d.year < last.data.year ? 'up' : 'down' : undefined;
  }

  const line = ({ tag, wind, at, title, text = '', html = '', more = '' }) => `<li><div class="mn-meta"><b>${escapeHtml(tag)}</b>${wind ? `<span class="mn-wind is-${wind}">${wind === 'up' ? 'Tailwind' : 'Headwind'}</span>` : ''}<time datetime="${escapeHtml(at)}">${escapeHtml(timeAgo(at))}</time></div>
    <h4>${title}</h4>${text || html ? `<p class="fd-clip">${escapeHtml(text)}${html}</p>` : ''}${more}</li>`;
  const official = (n) => `<a href="${escapeHtml(n.url)}" target="_blank" rel="noopener">${escapeHtml(n.title)}${lineIcon('out')}<span class="sr-only"> (opens the official page)</span></a>`;
  const ofNews = (n) => { const [tag, wind] = kindOf(n); return { at: n.at_, first: tag === 'Earnings' || Boolean(wind), html: () => line({ tag, wind, at: n.at_, title: official(n), text: keepDates(n.body || '') }) }; };
  const ofAlert = (a) => ({ at: a.at, html: () => line({ tag: a.source === 'congress' ? 'Congress' : 'Insider', at: a.at, text: keepDates(a.desc), title: `<button type="button" data-alert-open="${escapeHtml(a.id)}" data-tab="${escapeHtml(a.actionTab || '')}">${escapeHtml(tradeSay(a))}</button>` }) });
  const ofPost = (p, i, known) => ({ at: p.created_at, html: () => line({ tag: known ? 'You follow' : 'Folio member', at: p.created_at, text: tradeText(i, p.created_at),
    title: `<button type="button" data-follow-open="${escapeHtml(p.username)}">${escapeHtml(p.display_name || `@${p.username}`)}</button> ${itemSold(i) ? i.all ? 'sold' : 'sold some' : 'bought'} ${escapeHtml(i.t)}`,
    more: `<button type="button" data-post-open="${Number(p.id)}" class="mn-more">See the post</button>` }) });

  // { stocks: [[ticker, entries]], quiet, related, economy, people, past }: what goes on the page.
  function collect() {
    const News = window.folioNews, now = Date.now(), since = now - DAY, all = feedRows(false).rows, today = all.filter(r => feedAt(r) >= since);
    const mine = window.folioCI.newsTickers().map(t => t.toUpperCase()), sym = (t) => String(t).toUpperCase().replace(/\./g, '-'), byKey = new Map(mine.map(t => [sym(t), t])), have = new Map(), people = [];
    const put = (t, x) => { const k = byKey.get(sym(t)); if (!k) return false; have.set(k, [...(have.get(k) || []), x]); return true; };
    const putPost = (p, known) => (Array.isArray(p.items) ? p.items : []).filter(i => (i.k === 'buy' || i.k === 'sell') && i.t).map(i => put(i.t, ofPost(p, i, known))).some(Boolean);
    for (const r of today) {
      if (r.news) { if (r.news.kind === 'company') { const t = r.news.tickers.find(x => byKey.has(sym(x)) && feedMoves.owned.has(byKey.get(sym(x)))) || r.news.tickers.find(x => byKey.has(sym(x))); if (t) put(t, ofNews(r.news)); } }
      else if (r.post ? r.post.username !== accountPlan.username && !putPost(r.post, true) : !(r.alert.kind !== 'people' && r.alert.ticker && ['insider', 'congress'].includes(r.alert.source) && put(r.alert.ticker, ofAlert(r.alert)))) people.push(r);
    }
    const known = new Set(all.filter(r => r.post).map(r => Number(r.post.id))); S.rows.filter(p => !known.has(Number(p.id)) && feedAt({ at: p.created_at }) >= since).forEach(p => putPost(p, false));
    const weight = (t) => feedMoves.owned.get(t) ?? -1, stocks = [...have].map(([t, list]) => [t, list.sort((a, b) => Number(Boolean(b.first)) - Number(Boolean(a.first)) || feedAt(b) - feedAt(a))]).sort((a, b) => weight(b[0]) - weight(a[0]));
    // Results, guidance and deals at large companies in the same line of business. Someone with only funds owns a bit of all of them.
    const owned = [...feedMoves.owned.keys()].filter(t => byKey.has(sym(t))), sectors = new Map(); let fund = false;
    for (const t of owned) { const s = getMeta(t).sector; if (/fund|ETF/i.test(s)) fund = true; else if (s && s !== 'Other' && s !== 'Crypto') sectors.set(s, [...(sectors.get(s) || []), t]); }
    const related = News.raw('all').filter(n => n.kind === 'company' && feedAt({ at: n.at_ }) >= since && !n.tickers.some(t => byKey.has(sym(t)))).map(n => {
      const s = n.tickers.map(t => getMeta(t.replace('-', '.')).sector).find(x => sectors.has(x)), [tag] = kindOf(n);
      return { n, why: s ? `Same sector as your ${sectors.get(s).slice(0, 2).join(' and ')}` : fund && !sectors.size ? 'One of the largest US companies' : '', big: /^(Earnings|Guidance|Deal)/.test(tag) };
    }).filter(x => x.why && x.big).slice(0, SHOWN);
    const economy = all.filter(r => r.news && r.news.kind !== 'company'), past = all.filter(r => feedAt(r) < since && feedAt(r) >= now - 7 * DAY && (r.news ? r.news.kind === 'company' : r.alert?.kind === 'stocks'));
    return { owned, stocks, quiet: owned.filter(t => !have.has(byKey.get(sym(t)) || t)), related, economy: economy.filter(r => feedAt(r) >= since), reports: economy.map(r => r.news), people, past };
  }

  function stockHtml([t, list]) {
    const m = getMeta(t), day = m.dayChangePct, own = feedMoves.owned.get(t), html = (l) => l.map(x => x.html()).join(''), rest = list.slice(SHOWN);
    return `<section class="mn-stock"><header>${pics.stock(t)}<div><h3><button type="button" data-feed-stock="${escapeHtml(t)}">${escapeHtml(m.name && m.name !== t ? m.name : t)}</button></h3><small>${own == null ? 'On your watchlist' : own >= .1 ? `${pctTxt(own)} ${ofMine()}` : 'You own it'}</small></div>
      ${m.live && Number.isFinite(day) ? `<span class="mn-day ${day >= 0 ? 'fx-up' : 'fx-down'}">${signPct(day, 2)}<small>today</small></span>` : ''}</header>
      <ul>${html(list.slice(0, SHOWN))}</ul>${rest.length ? `<details><summary>${rest.length} more</summary><ul>${html(rest)}</ul></details>` : ''}</section>`;
  }
  function render() {
    const News = window.folioNews, CI = window.folioCI; feedMine(); News.load('mine'); if (News.on()) News.load('all'); loadPosts();
    if (feedView.uid !== (accountPlan.user?.id || null) || feedView.status === 'idle') { feedView.status = 'loading'; loadFeed().catch(() => {}); }
    document.getElementById('panel-home').classList.remove('is-bare');
    if (News.first('mine') || CI.newsLoading() && !CI.newsEnd() || feedView.status === 'loading') { putFeed(skeletonHtml('feed', 6)); return drawHomeSide(false); }
    const c = collect(), n = c.owned.length, hit = n - c.quiet.length, few = c.stocks.reduce((s, [, l]) => s + l.length, 0) < SHOWN, sec = (title, html) => html ? `<section class="mn-sec"><h2 class="sec-title">${title}</h2>${html}</section>` : '';
    const stocks = (k) => `${k} stock${k === 1 ? '' : 's'}`, say = hit ? `News on ${hit} of your ${stocks(n)}` : n ? `Nothing new on your ${stocks(n)}` : c.stocks.length ? 'News on your watchlist' : 'Nothing new on your watchlist';
    putFeed(`<div class="mn-top"><h2 class="sec-title">Your last 24 hours</h2><p>${say}</p></div>
      ${News.failed('mine') ? '<div class="fd-note" role="status"><span>Company news didn’t load.</span><button type="button" data-feed-act="retry-news" class="fx-chip">Try again</button></div>' : ''}
      ${c.stocks.map(stockHtml).join('')}${hit && c.quiet.length ? `<p class="mn-quiet">Nothing new: ${c.quiet.slice(0, 12).map(escapeHtml).join(', ')}${c.quiet.length > 12 ? ` and ${c.quiet.length - 12} more` : ''}</p>` : ''}
      ${sec('In the past week', few && c.past.length ? c.past.slice(0, 5).map(r => r.html()).join('') : '')}
      ${sec('Related companies', c.related.length ? `<ul class="mn-list">${c.related.map(({ n, why }) => { const [tag, wind] = kindOf(n); return line({ tag, wind, at: n.at_, title: official(n), text: keepDates(n.body || ''), more: `<span class="fd-why">${escapeHtml(why)}</span>` }); }).join('')}</ul>` : '')}
      ${sec('The economy', `${c.economy.length ? `<ul class="mn-list">${c.economy.map(({ news }) => { const [words, own] = News.meaning(news); return line({ tag: { rates: 'Interest rates', prices: 'Inflation', jobs: 'Jobs' }[news.kind], wind: windOf(news, c.reports), at: news.at_, title: official(news), text: keepDates(news.body || ''), more: `<span class="fd-why${own ? ' is-mine' : ''}">${escapeHtml(words)}</span>` }); }).join('')}</ul>` : ''}${News.figuresHtml()}`)}
      ${sec('People and funds you follow', c.people.length ? `${c.people.slice(0, SHOWN).map(r => r.html()).join('')}${c.people.length > SHOWN ? '<div class="fd-more"><button type="button" data-home="following" class="btn btn-md">See all of them</button></div>' : ''}` : '')}
      <p class="fd-end">${NEWS_FROM} Tailwind and headwind say what usually helps or hurts, not what will happen.</p>`);
    drawHomeSide(false); hydrateCredVotes();
  }
  return { render, kindOf, collect };
})();
