// ---- You: the portfolio, and every tool behind one card each. Search: what's about the whole market, and what they looked at last. ----
// Each card names the tool and says one thing about their own numbers, when there is one.
const YOU_CARDS = [['holdings', 'Holdings', 'grid'], ['performance', 'Performance', 'trend'], ['dividends', 'Income', 'coin'], ['retirement', 'Retirement', 'sun'], ['tax-estimator', 'Taxes', 'paper'], ['backtester', 'What-ifs', 'mix']];
// What matters most to them (two questions after a first stock) puts its card first.
const FOCUS_CARD = { growth: 'performance', income: 'dividends', retirement: 'retirement', taxes: 'tax-estimator' };
const YOU_SAYS = {
  // What the portfolio has made so far, the number at the top of Holdings. How many there are when amounts are hidden or a cost is missing.
  holdings(p) {
    const made = Math.round(p.investmentProfit); if (p.totalBuyCapital > 0 && !p.noCost.length && !privacyOn()) return `${made < 0 ? '−' : '+'}$${fmtCount(Math.abs(made))} in all`;
    const funds = p.selectedOpen.filter(h => h.sector === 'Funds / ETFs').length, stocks = p.selectedOpen.length - funds, n = (k, word) => k ? `${fmtCount(k)} ${word}${k === 1 ? '' : 's'}` : '';
    return [n(stocks, 'stock'), n(funds, 'fund')].filter(Boolean).join(', ') || 'Everything you own';
  },
  performance() { const y = window.folioReturn.now('1Y'); return y?.s ? `${signPct(y.s.p, 2)} in a year` : y?.wait ? 'Working it out…' : 'Against the S&P 500'; },
  dividends(p) {
    const year = TODAY_STR.slice(0, 4), got = p.dividendEvents.filter(d => state.selectedTickers.has(d.ticker) && d.payDate.slice(0, 4) === year), usd = got.reduce((s, d) => s + d.amount, 0), whole = (n) => fmtUSD(Math.round(n)).replace('.00', '');
    const next = usd >= 1 ? null : dividendsAhead(p.selectedOpen);   // early in the year, or with new holdings: the first one to come
    return usd >= 1 ? `${got.some(d => d.estimated) ? '≈ ' : ''}${whole(usd)} in dividends this year` : next ? `≈ ${whole(next.amount)} ${next.when.replace(/^\w/, c => c.toLowerCase())}` : 'What your stocks pay you';
  },
  retirement: () => 'Will your savings last?',
  'tax-estimator'() {
    const [y, m, d] = TODAY_STR.split('-').map(Number), left = 31 - d;
    return m === 12 ? left ? `${left} day${left === 1 ? '' : 's'} left for ${y}` : `Last day for ${y}` : `What you may owe for ${m < 5 ? y - 1 : y}`;
  },
  backtester: () => 'Test a different mix'
};
const putHtml = (id, html) => { const el = document.getElementById(id); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } return el; };

function renderYou(pData) {
  const move = dayMove(pData), some = viewTransactions().length > 0, tone = move.base > 0 ? move.pnl >= 0 ? 'fx-up' : 'fx-down' : 'fx-muted';
  putHtml('you-value', some ? `<b class="hs-num">${fmtUSD(pData.totalWithCash)}</b><span class="hs-day ${tone}">${todayText(pData, move)}</span>`
    : state.transactions.length ? `<p class="fx-muted">Nothing in ${escapeHtml(accountById(state.accountView).name)} yet.</p>`
    : '<div class="you-start"><p>Add what you own and see how you’re really doing against the S&amp;P 500.</p><button type="button" data-page="home" class="btn btn-main btn-md">Add your first stock</button></div>');
  window.folioReturn.draw(); window.folioMonth.draw(); window.folioSyndicate.drawYou();
  const first = FOCUS_CARD[state.settings.focus], cards = [...YOU_CARDS].sort((a, b) => (b[0] === first) - (a[0] === first));
  putHtml('you-cards', cards.map(([page, name, icon]) => `<button type="button" data-page="${page}">${lineIcon(icon)}<b>${name}</b><small>${escapeHtml(YOU_SAYS[page](pData))}</small></button>`).join(''));
  drawYouTop(pData); paintYouChips();
}
// On a computer there's room for the five biggest holdings under the cards.
function drawYouTop(pData) {
  const top = [...pData.selectedOpen].sort((a, b) => b.marketValue - a.marketValue), many = top.length > 1;
  const row = (h) => `<li><button type="button" data-feed-stock="${escapeHtml(h.ticker)}"><span class="fd-pic fd-tick${h.ticker.length > 4 ? ' is-long' : ''}" aria-hidden="true">${escapeHtml(h.ticker)}</span>
      <span><b>${escapeHtml(getMeta(h.ticker).name || h.ticker)}</b><small>${h.weight.toFixed(1)}% of your portfolio</small></span>
      <span><b>${fmtUSD(h.marketValue)}</b><small class="${h.noCost ? 'fx-muted' : h.unrealizedPnL >= 0 ? 'fx-up' : 'fx-down'}">${h.noCost ? 'Cost not known' : h.costBasis > 0 ? fmtPct(h.unrealizedPnL / h.costBasis, true) : ''}</small></span></button></li>`;
  putHtml('you-top', many ? `<div class="you-top-head"><h2 class="sec-title">Your biggest holdings</h2>${top.length > 5 ? `<button type="button" data-page="holdings" class="fx-link">See all ${fmtCount(top.length)}</button>` : ''}</div><ul>${top.slice(0, 5).map(row).join('')}</ul>` : '').classList.toggle('hidden', !many);
}
// Under their name: Coins and badges. In the list below: how far this month's Coins are, which leads to how they work.
function paintYouChips() {
  const me = Boolean(accountPlan.user), chip = (id, text) => { const el = document.getElementById(id); el.textContent = text; el.classList.toggle('hidden', !text); };
  if (me) refreshCoins();   // at most once a minute
  const w = me && !myCoins.missing ? myCoins.data : null, have = w ? (Number(w.gift) || 0) + (Number(w.earned) || 0) : null, badges = me ? Object.keys(myBadges.earned || {}).length : 0;
  chip('you-coins', have == null ? '' : `${fmtCount(have)} Coin${have === 1 ? '' : 's'}`); chip('you-badges', badges ? `${fmtCount(badges)} badge${badges === 1 ? '' : 's'}` : '');
  const p = me ? window.folioMonth.prize() : null, away = p?.place ? p.place - p.cut : 0;
  const line = !p?.place || !p.coins ? '' : away > 0 ? `${away === 1 ? 'One place' : `${fmtCount(away)} places`} from ${fmtCount(p.coins)} Coins` : `In line for ${fmtCount(p.coins)} Coins`;
  putHtml('you-month', line ? `${lineIcon('coin')}<span><b>${line}</b><small>${capital(boardPart(p.share))} gets them when ${fullMonth(p.month)} ends</small></span>` : '').classList.toggle('hidden', !line);
}

// ---- What the search box finds in Folio, besides stocks and people ----
// Every tool, in the words people look for it with. (Its card says something about their own numbers instead.)
const TOOL_SAYS = {
  holdings: 'What you own, what it’s worth and how it’s doing', transactions: 'Buys and sells, and files to import', structure: 'Sectors, and the rebalance planner',
  performance: 'You against the S&P 500', arena: 'Your return next to a few famous investors', retrospective: 'Which buys and sells helped',
  dividends: 'What you’ve been paid', gains: 'Short-term and long-term capital gains, from what you’ve sold', 'passive-income': 'What you could be paid next, and what reinvesting it could do (DRIP)',
  retirement: 'Will your savings last, and will you reach your goal? Includes Social Security (Monte Carlo)', 'net-worth': 'Cash, investments, property and debts over time',
  'tax-estimator': 'What you’d owe or get back, federal and state', 'tax-harvester': 'Losses that could lower your taxes, and the wash-sale check',
  backtester: 'How a different mix would have done (backtest)', 'risk-corr': 'How your stocks move together (correlation)'
};
const press = (id) => () => document.getElementById(id).click();
const THINGS_TO_DO = [
  ['Log a trade', 'Something you bought or sold', () => window.logTradeWindow()], ['Import from your broker', 'A screenshot or a CSV file', () => window.openImportModal()],
  ['Edit accounts', 'Brokerage, Roth IRA, 401(k) and more', () => openAccountsModal()], ['Update prices', 'For everything you own and watch', press('btn-refresh')],
  ['Hide or show amounts', 'Covers every dollar amount', press('btn-privacy-toggle')], ['Download your holdings', 'A CSV file to export, with what you own and what you paid', press('btn-export-holdings-csv')],
  ['Share your return', 'A card, a link or a code others can check', () => window.openShareModal()], ['Alert settings', 'What Folio tells you about, and notifications on your phone', () => window.switchTab('alert-settings')],
  ['Dress up Foo', 'Outfits, hats, pets and places for your avatar', () => window.switchTab('avatar')], ['How Cred works', 'What earns it and what it opens up', () => window.switchTab('cred-guide')],
  ['How Coins work', 'How to get them and what they’re for', () => window.switchTab('coins-guide')], ['Show me around', 'A quick tour of Folio with Foo', () => window.folioTours.again()]
];
// Before anything is typed: the rows on Search. From three letters on: those, every tool, the rows on You, and the things to do.
// sure: a whole word of its name was typed ("tax", "dividend"), so it comes before the stocks.
function findPlaces(typed) {
  const rowsOn = (page) => [...document.querySelectorAll(`#panel-${page} .rows > button`)].filter(b => !b.matches('.hidden, [class~="!hidden"]') && (accountPlan.user || !b.matches('.only-in'))).map(b => {
    const name = b.querySelector('b');
    return { icon: [...b.children].filter(x => x.matches('svg')).map(x => x.outerHTML).join(''), title: name.firstChild.textContent.trim(), name: name.innerHTML, says: b.querySelector('small')?.textContent || b.dataset.says || '', run: () => b.click() };
  });
  if (!typed) return rowsOn('search');
  // Signs don't count, in what's typed or in a name: "gains and losses" finds "Gains & losses".
  const words = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/&|\band\b/g, ' ').replace(/[^a-z0-9()-]+/g, ' ').trim();
  const q = words(typed).replace(/[()]/g, '\\$&'); if (q.length < 3) return [];
  const place = (icon, title, says, run) => ({ icon: lineIcon(icon), title, name: escapeHtml(title), says, run });
  const all = [...Object.keys(TOOL_SAYS).map(t => place(YOU_CARDS.find(c => c[1] === groupOf(t))[2], TAB_NAMES[t], TOOL_SAYS[t], () => window.switchTab(t))), ...rowsOn('search'), ...rowsOn('you'),
    ...(window.folioFirsts.ready() ? [place('star', 'Foo’s checklist', 'Four first things to try, with a headlamp for your Foo at the end', () => window.folioFirsts.open())] : []),
    ...(window.folioDM.on() ? [place('talk', 'Messages', 'Private chats with people who follow you back', () => window.switchTab('inbox', { view: 'messages' }))] : []),
    ...(window.folioSyndicate.there() ? [place('friends', window.folioSyndicate.open() ? window.folioSyndicate.get().name : 'Start a syndicate', 'Syndicate: a private chat, board and watchlist with friends', () => window.switchTab('syndicate'))] : []),
    ...(window.folioNews.on() ? [place('paper', 'My news', 'Your stocks in the last 24 hours, company announcements, the Fed, inflation and jobs', () => window.switchTab('news'))] : []), ...THINGS_TO_DO.map(x => place('go', ...x))];
  const word = new RegExp(`\\b${q}(e?s)?\\b`, 'i'), start = new RegExp(`\\b${q}`, 'i');
  const fit = (title, says) => word.test(title) ? 4 : start.test(title) ? 3 : word.test(says) ? 2 : start.test(says) ? 1 : 0;
  return all.map(x => ({ ...x, fit: fit(words(x.title), words(x.says)) })).filter(x => x.fit).sort((a, b) => b.fit - a.fit).slice(0, 5).map(x => ({ ...x, sure: x.fit === 4 }));
}

function renderSearch() {
  putHtml('find-recent', state.recents.length ? `<h2 class="sec-title find-head">You looked at</h2><div class="find-chips">${state.recents.slice(0, 8).map(t => `<button type="button" data-feed-stock="${escapeHtml(t)}" class="fx-chip font-mono">${escapeHtml(t)}</button>`).join('')}</div>` : '');
  document.querySelector('#find-insiders .pro-tag').classList.toggle('hidden', isPro() || planPending());
  renderHfMembers(); loadHfMembers(); window.folioDiscovery?.draw();
}

document.addEventListener('click', (e) => {
  const at = (sel) => e.target.closest?.(sel), stock = at('#you-top [data-feed-stock], #find-recent [data-feed-stock]')?.dataset.feedStock, you = at('[data-you]')?.dataset.you;
  if (stock) window.openStock(stock);
  else if (you === 'coins') window.openProfileCard('profile-coins-card');
  else if (you === 'mypage') { if (accountPlan.username) window.openMember(accountPlan.username); else window.openProfileCard('profile-identity-card'); }
});
