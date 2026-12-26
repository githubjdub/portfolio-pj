// ---- You: the portfolio, and every tool behind one card each. Search: what's about the whole market, and what they looked at last. ----
// Each card names the tool and says one thing about their own numbers, when there is one.
const YOU_CARDS = [['holdings', 'Holdings', 'grid'], ['performance', 'Performance', 'trend'], ['dividends', 'Income', 'coin'], ['retirement', 'Retirement', 'sun'], ['tax-estimator', 'Taxes', 'paper'], ['backtester', 'What-ifs', 'mix']];
// What matters most to them (two questions after a first stock) puts its card first.
const FOCUS_CARD = { growth: 'performance', income: 'dividends', retirement: 'retirement', taxes: 'tax-estimator' };
const YOU_SAYS = {
  holdings(p) {
    const funds = p.selectedOpen.filter(h => h.sector === 'Funds / ETFs').length, stocks = p.selectedOpen.length - funds, n = (k, word) => k ? `${fmtCount(k)} ${word}${k === 1 ? '' : 's'}` : '';
    return [n(stocks, 'stock'), n(funds, 'fund')].filter(Boolean).join(', ') || 'Everything you own';
  },
  performance() { const y = window.folioReturn.now('1Y')?.s; return y ? `${signPct(y.p, 2)} in a year` : 'You against the S&P 500'; },
  dividends(p) {
    const year = TODAY_STR.slice(0, 4), got = p.dividendEvents.filter(d => state.selectedTickers.has(d.ticker) && d.payDate.slice(0, 4) === year && d.payDate <= TODAY_STR), usd = got.reduce((s, d) => s + d.amount, 0);
    return usd >= 1 ? `${got.some(d => d.estimated) ? '≈' : ''}$${fmtCount(Math.round(usd))} so far this year` : 'What your stocks pay you';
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
  window.folioReturn.draw(); window.folioMonth.draw();
  const first = FOCUS_CARD[state.settings.focus], cards = [...YOU_CARDS].sort((a, b) => (b[0] === first) - (a[0] === first));
  putHtml('you-cards', cards.map(([page, name, icon]) => `<button type="button" data-page="${page}">${lineIcon(icon)}<b>${name}</b><small>${escapeHtml(YOU_SAYS[page](pData))}</small></button>`).join(''));
  drawYouTop(pData); paintYouChips();
}
// On a computer there's room for the five biggest holdings under the cards.
function drawYouTop(pData) {
  const top = [...pData.selectedOpen].sort((a, b) => b.marketValue - a.marketValue), many = top.length > 1;
  const row = (h) => `<li><button type="button" data-feed-stock="${escapeHtml(h.ticker)}"><span class="fd-pic fd-tick${h.ticker.length > 4 ? ' is-long' : ''}" aria-hidden="true">${escapeHtml(h.ticker)}</span>
      <span><b>${escapeHtml(getMeta(h.ticker).name || h.ticker)}</b><small>${h.weight.toFixed(1)}% of your portfolio</small></span>
      <span><b>${fmtUSD(h.marketValue)}</b><small class="${h.unrealizedPnL >= 0 ? 'fx-up' : 'fx-down'}">${h.costBasis > 0 ? fmtPct(h.unrealizedPnL / h.costBasis, true) : ''}</small></span></button></li>`;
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

function renderSearch() {
  putHtml('find-recent', state.recents.length ? `<h2 class="sec-title find-head">You looked at</h2><div class="find-chips">${state.recents.slice(0, 8).map(t => `<button type="button" data-feed-stock="${escapeHtml(t)}" class="fx-chip font-mono">${escapeHtml(t)}</button>`).join('')}</div>` : '');
  document.querySelector('#find-insiders .pro-tag').classList.toggle('hidden', isPro() || planPending());
  renderHfMembers(); loadHfMembers();
}

document.addEventListener('click', (e) => {
  const at = (sel) => e.target.closest?.(sel), stock = at('#you-top [data-feed-stock], #find-recent [data-feed-stock]')?.dataset.feedStock, you = at('[data-you]')?.dataset.you;
  if (stock) window.openStock(stock);
  else if (you === 'coins') window.openProfileCard('profile-coins-card');
  else if (you === 'mypage') { if (accountPlan.username) window.openMember(accountPlan.username); else window.openProfileCard('profile-identity-card'); }
});
