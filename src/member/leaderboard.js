// ---- Leaderboard (#/leaderboard): members with a public profile, ranked five ways, by where they live, and members of Congress.
// Free, and open to visitors. The Local board is in local.js.
// The database ranks Folio members (leaderboard() in 20270303000000_fair_leaderboard.sql). Returns only lists what Folio can
// confirm: a job works everyone's out after each market close, from Folio's own record of what each portfolio held.
// The Congress board ranks estimates made each night (arena_perf), with the members on the Returns board and you among them.
// "Following" ranks only you and the members you follow, on every board except Congress.
const LB_YEARS = [['YTD', 'This year'], ['1Y', '1 year'], ['3Y', '3 years']];
// Before that database update there are no months, and returns come from saved trades. It answers with the year instead (lbFetch).
const LB_OLD = { name: 'Returns', periods: LB_YEARS, start: '1Y', note: 'The best returns, in percent.', rule: 'Folio works out members’ returns from saved trades and real closing prices. Typed-in numbers don’t count, and neither does a history shorter than the period.' };
const LB_BOARDS = {
  returns: { name: 'Returns', periods: [['M', 'This month'], ...LB_YEARS], start: 'M' },
  local: { name: 'Local', periods: LB_YEARS, rule: 'A score is the average of the three best results in a region or state. Members pick their home state themselves. ≈ marks an estimate for a member of Congress, from trades they report in dollar ranges, up to 45 days late. Congress, the S&P 500 and your own place are counted without dividends. Other Folio members’ returns include them. Past returns don’t predict future ones.' },
  congress: { name: 'Congress', periods: [['3M', '3 months'], ...LB_YEARS], note: 'Where you’d land among members of Congress, by the estimated return of the stocks they traded.', rule: '≈ marks an estimate. Members of Congress report trades in dollar ranges, up to 45 days late, so Folio tries many amounts within each range and ranks the middle result. It covers the last three years, for members with enough reported trades. Congress, the S&P 500 and your own place are counted without dividends. Other Folio members’ returns include them.' },
  cred: { name: 'Cred', start: '30D', note: 'Who the community rates most.', rule: 'Cred comes from upvotes, followers, sharing your holdings and clean books. No one can buy it.' },
  posts: { name: 'Posts', start: '30D', note: 'Upvotes on posts.', rule: 'It counts upvotes, not how much someone posts. One member can give the same person at most 10 a month.' },
  coins: { name: 'Coins', start: '30D', note: 'Coins awarded by other members.', rule: 'Only awards from other members count. Balances stay private.' },
  followers: { name: 'Followers', start: 'ALL', note: 'The most followed members.', rule: 'The follow every new account makes automatically at sign-up isn’t counted.' }
};
const LB_TIMES = [['30D', '30 days'], ['ALL', 'All time']];
const lbView = { board: 'returns', period: Object.fromEntries(Object.entries(LB_BOARDS).map(([k, b]) => [k, b.start])), data: new Map(), status: 'idle', uid: undefined, drawn: '', picked: false, finding: null, big: new Map(), tops: new Map(), index: new Map(), all: false, noCongress: false, noLocal: false, counts: null, joining: false, group: null, canGroup: false, area: null, homing: false, saving: false };
// Boards that also list members of Congress.
const lbMixed = (board) => board === 'congress' || board === 'local';
// The longest period your trades cover, so the board opens on one that has your place. Without dated trades, all three years. The Local
// board opens on this year, the first one members can have a confirmed result for, or on a year while January has just begun.
function lbStart(board) {
  if (board === 'local') return TODAY_STR.slice(5) < '01-15' ? '1Y' : 'YTD';
  const first = window.isExamplePortfolio() ? '' : viewTransactions().map(t => t.date).filter(Boolean).sort()[0];
  return first ? longestPeriod({ from: first, end: TODAY_STR }, ['3Y', '1Y', 'YTD', '3M']) || 'YTD' : '3Y';
}
const lbPeriod = (board = lbView.board) => lbView.period[board] ||= lbStart(board);
const lbGroup = (board = lbView.board) => Boolean(accountPlan.user) && !lbMixed(board) && (lbView.group ?? state.boardGroup);
const lbAt = (board, period, group = lbGroup(board)) => `${board}|${period}${group ? '|following' : ''}`;
const lbKey = () => lbAt(lbView.board, lbPeriod());
const lbConfirmed = () => LB_BOARDS.returns !== LB_OLD;
// Longer periods show up on Returns once enough records go back that far. In January this year is this month.
function lbPeriods() {
  const all = LB_BOARDS[lbView.board].periods || LB_TIMES, n = lbView.counts; if (lbView.board !== 'returns' || !lbConfirmed()) return all;
  return all.filter(([k]) => k === 'M' || k === lbPeriod() || (n?.[k] >= 3 && (k !== 'YTD' || TODAY_STR.slice(5, 7) !== '01')));
}
const lbPlural = (n, one) => `${fmtCount(n)} ${one}${Number(n) === 1 ? '' : 's'}`;
function lbValue(board, r) {
  const v = Number(r.value);
  return LB_BOARDS[board].periods ? `${r.con ? '<i>≈</i>' : ''}${signPct(v)}${lbPeriod(board) === '3Y' ? '<i>/yr</i>' : ''}` : fmtCount(v);
}
function lbSub(board, r) {
  if (r.con) { const lo = Math.round(r.low), hi = Math.round(r.high), n = (v) => `${v < 0 ? '−' : ''}${Math.abs(v)}`; return lo === hi ? '' : `likely ${n(lo)} to ${n(hi)}%`; }
  if (r.mine) return '';
  if (LB_BOARDS[board].periods) return r.as_of && Date.now() - Date.parse(`${r.as_of}T12:00:00`) > 8 * 864e5 ? `as of ${escapeHtml(fmtShortDate(`${r.as_of}T12:00:00`))}` : '';
  if (board === 'posts') return `on ${lbPlural(r.extra || 0, 'post')}`;
  if (board === 'coins') return `from ${lbPlural(r.extra || 0, 'member')}`;
  if (board === 'cred') return lbView.period.cred === '30D' ? `${fmtCount(r.extra || 0)} in total` : '';
  return '';
}
async function lbFetch(board, period, group = lbGroup(board)) {
  const uid = accountPlan.user?.id || null;
  const { data, error } = await supabaseClient.rpc(group ? 'leaderboard_following' : 'leaderboard', { p_board: board, p_period: period }).then(r => r, (err) => ({ error: err }));
  if (lbView.uid !== uid) return null; // signed in or out meanwhile: a new request is on its way
  if (group && error?.code === 'PGRST202') { lbView.group = false; const all = await lbFetch(board, period, false); return all && { ...all, moved: true }; } // the database is a step behind the site
  const moved = board === 'returns' && data && data.period !== period;   // asked for a month, got the year
  if (moved) { LB_BOARDS.returns = LB_OLD; lbView.period.returns = period = data.period; }
  if (!error && data) { lbView.data.set(lbAt(board, period, group), { at: Date.now(), ...data }); lbView.canGroup = data.follows != null; }
  if (data?.periods) lbView.counts = data.periods;
  return { data, moved, status: error ? (error.code === 'PGRST202' ? 'off' : 'error') : 'ready' };
}
// The estimates for members of Congress over one period.
async function lbEstimates(period) {
  const { data, error } = await supabaseClient.from('arena_perf').select('key,name,meta,est,low,high,as_of').eq('kind', 'congress').eq('period', period).then(r => r, (err) => ({ error: err }));
  return { error, con: (data || []).map(r => ({ con: true, key: r.key, name: r.name, meta: r.meta || {}, value: Number(r.est), low: Number(r.low), high: Number(r.high), as_of: r.as_of })).filter(r => Number.isFinite(r.value)) };
}
// Those, and the Folio members the Returns board lists for the same period.
async function lbCongress(period) {
  const uid = accountPlan.user?.id || null;
  const [est, club, both] = await Promise.all([lbEstimates(period), period === '3M' ? null : lbFetch('returns', period, false), fundVsCongress()]);   // the Returns board has no three months
  if (lbView.uid !== uid) return null;
  const con = est.con;
  // Not readable yet (the database is a step behind the site): no tab. Early in January "This year" can be empty by itself.
  if (est.error ? /42501|42P01|PGRST205/.test(est.error.code) : !con.length && /^[13]Y$/.test(period)) lbView.noCongress = true;
  if (!est.error) lbView.data.set(`congress|${period}`, { at: Date.now(), rows: con.length ? [...con, ...(club?.data?.rows || [])] : [], both: both.filter(r => r.period === period) });
  return { status: est.error ? 'error' : 'ready' };
}
// The Returns board also asks how the top Pro players, free members and hedge funds did.
async function lbReturns(period) {
  if (lbGroup('returns')) return lbFetch('returns', period);
  const [got, tops] = await Promise.all([lbFetch('returns', period), groupTops(period, lbConfirmed())]);
  if (got?.moved) lbView.tops.set(lbPeriod('returns'), await groupTops(lbPeriod('returns'))); else lbView.tops.set(period, tops);
  return got;
}
const lbLoad = (board, period) => ({ local: () => lbLocal(period), congress: () => lbCongress(period), returns: () => lbReturns(period) }[board] || (() => lbFetch(board, period)))();
async function loadLeaderboard(force = false) {
  const key = lbKey(), had = lbView.data.get(key);
  if (!supabaseClient) { lbView.status = 'error'; return; }
  const whole = lbView.board !== 'returns' || lbGroup() || lbView.tops.has(lbPeriod());   // the Congress board loads the members on Returns, not its group averages
  if (!force && had && whole && Date.now() - had.at < 60e3 && had.at > boardPref.changed) { lbView.status = 'ready'; return; }
  if (lbView.status === `loading:${key}`) return;
  lbView.status = `loading:${key}`;
  const got = await lbLoad(lbView.board, lbPeriod());
  if (!got || (key !== lbKey() && !got.moved)) return;
  lbView.status = got.status;
  if ((lbView.noCongress && lbView.board === 'congress') || (lbView.noLocal && lbView.board === 'local')) { Object.assign(lbView, { board: 'returns', picked: false, finding: null }); openFirstBoard().catch(() => {}); }
  if (state.activeTab === 'leaderboard') drawLeaderboard();
}
// Returns needs three members with a confirmed result, so early on it's often empty. Until someone picks a board, open the first one with people on it.
const LB_FIRST = [[['returns']], [['local'], ['congress']], [['cred', '30D'], ['cred', 'ALL'], ['followers', 'ALL'], ['posts', 'ALL'], ['coins', 'ALL']]];
async function openFirstBoard() {
  if (lbView.finding || !supabaseClient) return;
  const mine = lbView.finding = {}; let at = null, status = '';
  for (const round of LB_FIRST.filter(([[b]]) => !lbMixed(b) || !lbGroup('returns'))) {
    const tries = round.map(([b, p]) => [b, p || lbPeriod(b)]), got = await Promise.all(tries.map(b => lbLoad(...b)));
    if (lbView.finding !== mine) return;   // a board was picked by hand, or someone signed in, meanwhile
    status ||= got[0]?.status || 'error';
    at = tries.map(([b, p]) => [b, b === 'returns' ? lbPeriod(b) : p]).find(b => lbView.data.get(lbAt(...b))?.rows?.length);
    if (at || status !== 'ready') break;
  }
  at ||= ['returns', lbPeriod('returns')];
  Object.assign(lbView, { board: at[0], picked: true, finding: null, status });
  lbView.period[at[0]] = at[1];
  if (state.activeTab === 'leaderboard') drawLeaderboard();
}
function renderLeaderboard() {
  const uid = accountPlan.user?.id || null;
  if (lbView.uid !== uid) Object.assign(lbView, { uid, data: new Map(), status: 'idle', drawn: '', finding: null, noCongress: false, noLocal: false, area: null, homing: false });
  if (boardWanted) { const { board, period } = boardWanted; Object.assign(lbView, { board, group: false, picked: true, finding: null, status: 'idle', all: false }); if (period && LB_BOARDS[board].periods?.some(([k]) => k === period)) lbView.period[board] = period; boardWanted = null; }
  window.folioMonth.load();
  (lbView.picked || !supabaseClient ? loadLeaderboard() : openFirstBoard()).catch(() => {}); drawLeaderboard();
}
// An empty Returns board shows who else is beating the market: the well-known funds everyone may see, and the average fund and
// member of Congress. The full list of funds is part of Pro, in the Arena.
async function loadBig(period) {
  lbView.big.set(period, null);
  const [funds, both] = await Promise.all([window.folioAhead.load('known', period), fundVsCongress()]);
  const average = (kind, name) => both.filter(r => r.kind === kind && r.period === period).map(r => ({ name, est: r1(r.average) }));
  const rows = [...(funds?.rows || []), ...average('fund', 'Average hedge fund we track'), ...average('congress', 'Average member of Congress')].filter(r => Number.isFinite(r.est)).sort((a, b) => b.est - a.est);
  if (rows.length) lbView.big.set(period, { rows, index: funds?.index ?? null });
  if (state.activeTab === 'leaderboard') drawLeaderboard();
}
function lbBig() {
  const period = lbView.period.returns === 'M' ? '3M' : lbView.period.returns, got = lbView.big.get(period);
  if (!lbView.big.has(period) && supabaseClient) loadBig(period);
  if (!got) return '';
  return `<div class="pt-4"><h2 class="sec-title">Until then: ${got.index == null ? 'the best results' : 'who’s beating the market'}</h2><p class="fx-muted mt-0.5 mb-3">Well-known funds and the averages, ranked by the ${{ '3M': 'past 3 months', YTD: 'year so far', '1Y': 'past year', '3Y': 'past 3 years' }[period]}.</p>
    ${window.folioAhead.listHtml(got, period)}
    <p class="fx-muted mt-3">Estimates from public filings, which come out up to 45 days late. Everyone here is counted without dividends. <button type="button" data-lb-arena class="fx-link">See yourself next to them</button></p></div>`;
}
// ---- The monthly prize (board_prize): Coins for the top part of the Returns board, by the calendar month ----
// It shows above every board except the ones with members of Congress, whose reports may not be used to promote anything.
const lbPrize = () => window.folioMonth.prize(), lbPaid = () => Boolean(lbPrize()) && lbKey() === `returns|${LB_BOARDS.returns.start}`;
const lbWins = (r) => { const p = lbPaid() && lbPrize(); return Boolean(p) && p.total >= p.open_at && r.place <= p.cut; };
// The line under the last place that gets Coins, drawn before row i.
const lbCut = (rows, i) => lbWins(rows[i - 1]) && !lbWins(rows[i]) ? `<li class="lb-cut">${coinIcon('w-4 h-4')}${fmtCount(lbPrize().coins)} Coins each above this line</li>` : '';
function lbPrizeHtml() {
  const p = lbPrize(); if (!p || lbMixed(lbView.board)) return '';
  const n = fmtCount, gap = p.place - p.cut, here = lbView.picked && lbPaid(), l = p.last, was = l && fullMonth(l.month), won = l && `${n(l.coins)} Coins`;
  const now = p.starts ? 'Have your portfolio saved by then and you’re in from day one.' : p.total < p.open_at ? `It starts once ${n(p.open_at)} members ${lbConfirmed() ? 'have a confirmed result' : 'are listed'}${p.total ? `. ${n(p.total)} so far` : ''}.`
    : p.place ? gap > 0 ? `You’re #${n(p.place)} of ${n(p.total)}. ${gap === 1 ? 'One more place' : `${n(gap)} more places`} and you’re in.` : `You’re #${n(p.place)} of ${n(p.total)}, so the Coins are yours if it stays that way.`
    : p.cut === 1 ? 'Right now that’s first place.' : p.cut >= p.total ? `Right now that’s all ${n(p.total)} members.` : `Right now that’s the first ${n(p.cut)} of ${n(p.total)} members.`;
  const then = !l?.winners ? '' : l.won ? `${was}: you finished #${n(l.place)} of ${n(l.total)} and got ${n(l.won)} Coins.` : l.place ? `${was}: you finished #${n(l.place)} of ${n(l.total)}. The first ${n(l.winners)} got ${won}.` : `${was}: ${l.winners === 1 ? `one member got ${won}` : `${n(l.winners)} members got ${won} each`}.`;
  return `<div class="lb-prize"><img src="${giftPic('board')}" alt="" width="84" height="84" /><div class="min-w-0 flex-1"><h2>${n(p.coins)} Coins for ${topPart(p.share)}, every month</h2>
    <p>${p.starts ? `The first month starts <b>${monthDay(p.starts)}</b>. Your return over the month decides.` : `Finish ${fullMonth(p.month)} ${p.share >= 100 ? 'on' : `in ${topPart(p.share)} of`} the Returns board. <b>${capital(timeLeft(Date.parse(p.ends)))}.</b>`}</p><p>${now}</p>${then ? `<small>${then}</small>` : ''}</div>${here ? '' : `<button type="button" data-lb-prize class="btn btn-main">${p.place ? 'See the board' : 'See how it works'}</button>`}</div>`;
}
const lbLine = (title, text, act = '') => `<div class="lb-me"><div class="min-w-0 flex-1"><div class="font-semibold text-slate-900 dark:text-white">${title}</div><div class="fx-muted mt-0.5">${text}</div></div>${act}</div>`;

// ---- The Congress board: one list, best first. Your place is worked out in this browser from your own trades, so only you see it.
// Your trades have to cover the whole period, like everyone else's.
const lbYou = (period) => !state.transactions.length || window.isExamplePortfolio() ? { v: null, why: 'none' } : myReturn(period);
function lbField(d, you) {
  const has = you.v != null, listed = d.rows.some(r => r.is_me);
  const rows = d.rows.filter(r => !(has && r.is_me)).map(r => ({ ...r }));
  if (has) rows.push({ mine: true, is_me: true, listed, value: you.v, username: accountPlan.username || '' });
  rows.sort((a, b) => b.value - a.value);
  rows.forEach((r, i) => { r.place = i && rows[i - 1].value === r.value ? rows[i - 1].place : i + 1; });
  return rows;
}
function lbAmong(rows, you) {
  const me = rows.find(r => r.is_me), con = rows.filter(r => r.con), n = fmtCount(con.length);
  if (me) {
    const beat = con.filter(r => r.value < me.value).length;
    const text = `${beat === con.length ? `Ahead of all ${n} members of Congress ranked here` : beat ? `Ahead of ${fmtCount(beat)} of ${n} members of Congress` : `All ${n} members of Congress are ahead for now`}.${me.mine && !me.listed ? ' Only you see this.' : ''}`;
    return lbLine(`You’d be #${fmtCount(me.place)} of ${fmtCount(rows.length)}`, text, `<span class="lb-num">${lbValue('congress', me)}</span>`);
  }
  return lbNoPlace(you);
}
// Why you have no place among the estimates yet, and what would give you one.
function lbNoPlace(you) {
  const b = (attr, label) => `<button type="button" ${attr} class="btn btn-main">${label}</button>`, now = lbPeriod(), late = you.why === 'late', less = late && longestPeriod(you, ['1Y', 'YTD', '3M']);
  return lbLine(...({
    loading: ['Working out your return…', 'Your place shows up here in a moment.'],
    nodates: ['Where would you land?', 'Add buy dates to your trades and Folio shows your place.', b('data-lb-go="transactions"', 'See my trades')],
    late: less ? ['Your trades don’t go back that far yet', 'A shorter period has your place.', b(`data-lb-period="${less}"`, `See ${{ '1Y': '1 year', YTD: 'this year', '3M': '3 months' }[less]}`)]
      : [`You join this list ${late ? joinWords(you, now) : ''}`, `You’re at ${signPct(you.own || 0)} since your first trade${late ? ` on ${nearDay(you.from)}` : ''}. Everyone here is measured over the whole period.`, b('data-page="arena"', 'Compare with the market')],
    new: ['Your trades are brand new', 'Your return shows up here in a few days.'],
    noprice: ['Prices aren’t available right now', 'Your place shows up here once they load. Try again in a minute.']
  }[you.why] || ['Where would you land?', 'Add what you own and when you bought it, and Folio shows your place. Only you see it.', b('data-lb-go="add"', 'Add a holding')]));
}
// Ten places, the S&P 500 where it lands, then yours with the two on either side of it.
function lbListHtml(rows, sp) {
  const at = rows.findIndex(r => r.is_me), shown = (i) => lbView.all || i < 10 || (at >= 0 && Math.abs(i - at) <= 2), gap = '<li class="lb-gap" aria-hidden="true">···</li>';
  let html = '', last = 2, line = 2;   // the last row drawn, and the last thing drawn, which the index line counts as
  rows.forEach((r, i) => {
    if (i < 3) return;
    const mark = lbIndexLine(rows, i, sp); if (mark) { html += `${i - 1 > line ? gap : ''}${mark}`; line = i - 1; }
    if (!shown(i)) return;
    if (i - 1 > line) html += gap; html += lbRow(r); last = line = i;
  });
  return `${lbPodium(rows)}<ol class="lb-list">${html}${rows.length > 3 ? lbIndexLine(rows, rows.length, sp) && `${line < rows.length - 1 ? gap : ''}${lbIndexLine(rows, rows.length, sp)}` : ''}</ol>${rows.some((r, i) => !shown(i)) ? `<div class="text-center"><button type="button" data-lb-all class="fx-chip">Show all ${fmtCount(rows.length)}</button></div>` : ''}`;
}

// The S&P 500 over the same days as a board's results: with dividends for members, whose returns count them, and without for the
// estimates of Congress, which don't. Loads once for each period and day, then the board draws again with it.
function lbIndex(board, d) {
  const day = d?.rows?.length && LB_BOARDS[board].periods && (lbMixed(board) ? d.rows.reduce((m, r) => r.con && r.as_of > m ? r.as_of : m, '') : d.as_of); if (!day) return null;
  const period = lbPeriod(board), key = `${board}|${period}|${day}`;
  if (!lbView.index.has(key)) {
    lbView.index.set(key, null);
    window.folioAhead.indexTo(day, period, !lbMixed(board)).catch(() => null).then(v => { if (v == null) return lbView.index.delete(key); lbView.index.set(key, v); if (state.activeTab === 'leaderboard') drawLeaderboard(); });
  }
  return lbView.index.get(key);
}
const lbAhead = (r, sp) => r1(Number(r.value)) > sp;
// Its line goes under the last result that's ahead of it: before row i, or after the last one. With fewer than three ahead that would be
// inside the podium, so then only the sentence above the list says it.
const lbIndexLine = (rows, i, sp) => sp != null && i > 2 && lbAhead(rows[i - 1], sp) && !(rows[i] && lbAhead(rows[i], sp)) ? window.folioAhead.lineHtml(sp, lbPeriod()) : '';
// "5 of 9 are ahead of the S&P 500 (+2.1%)." The Returns board names gains only, so when everyone named is ahead there may be more.
function lbVersus(board, d, sp) {
  if (sp == null) return '';
  const con = board === 'congress', rows = con ? d.rows.filter(r => r.con) : d.rows, all = con ? rows.length : Number(d.total), n = rows.filter(r => lbAhead(r, sp)).length, who = con ? ' members of Congress' : '', sp500 = `the S&amp;P&nbsp;500 (${signPct(sp)}${lbPeriod(board) === '3Y' ? ' a year' : ''})`;
  return ` ${!n ? `${capital(sp500)} is ahead of everyone.` : n === all && n > 1 ? `All ${fmtCount(n)}${who} are ahead of ${sp500}.` : n === rows.length ? `Everyone listed is ahead of ${sp500}.` : `<b>${fmtCount(n)}&nbsp;of&nbsp;${fmtCount(all)}</b>${who} ${n === 1 ? 'is' : 'are'} ahead of ${sp500}.`}`;
}

// How the best of each group did: the average of its top 25%, which says more than one unusual number.
function lbTops(board, d) {
  if (lbGroup()) return '';
  const best = 'average of the top 25%'; let items = [], more = false;
  if (board === 'returns') {
    const tops = lbView.tops.get(lbPeriod()) || [], { pro, free } = proFree(tops), fund = tops.find(t => t.kind === 'fund');
    items = [pro && (free || pro.who !== 'one') && [GROUP_TOPS.pro[pro.who], pro], free && [GROUP_TOPS.free[free.who], free]].filter(Boolean)   // a single Pro member is only worth a line next to something
      .map(([name, t]) => [name, t.ret, { top: best, all: 'average return', one: '' }[t.who]]);
    if (fund) items.push(['Top hedge funds', fund.ret, `${best}, estimated`, true]);
    more = !isPro() && pro && free && Number(free.ret) < Number(pro.ret);
  } else {
    const v = d.rows.filter(r => r.con).map(r => r.value).sort((a, b) => b - a), top = v.slice(0, Math.ceil(v.length / 4)), mid = v.length >> 1;
    if (v.length >= 10) items = [['Top members of Congress', top.reduce((a, b) => a + b, 0) / top.length, best, true]];
    // Next to the average hedge fund, once the database has both averages.
    const all = ['congress', 'fund'].map(k => d.both?.find(r => r.kind === k)).filter(Boolean);
    if (items.length) items.push(...(all.length === 2 ? all.map((r, i) => [i ? 'Average hedge fund' : 'Average member', r.average, `the middle one made ${signPct(r.middle)}`, true]) : [['The middle member', v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, 'half did better, half did worse', true]]));
  }
  return !items.length ? '' : `<dl class="lb-tops">${items.map(([name, v, how, est]) => `<div><dt>${name}</dt><dd><span class="lb-num">${est ? '<i>≈</i>' : ''}${signPct(Number(v))}${lbPeriod(board) === '3Y' ? '<i>/yr</i>' : ''}</span><small>${how}</small></dd></div>`).join('')}</dl>${more ? '<p class="!mt-2"><button type="button" data-page="membership" class="fx-link">See what Pro adds</button></p>' : ''}`;
}

// Your own place, or the one thing that would put you on the board.
function lbMine(d) {
  const b = lbView.board, me = d.me, dark = 'class="btn btn-main"', line = lbLine;
  const sharing = (label) => `<button type="button" data-page="profile" data-ptab="sharing" ${dark}>${label}</button>`;
  if (!accountPlan.user) return line('Want to be up here?', 'Create a free account and make your profile public. You can also rank just you and your friends.', `<button type="button" data-acct-action="signup" ${dark}>Create a free account</button>`);
  if (!me) return '';
  if (me.place) return d.rows.some(r => r.is_me) && (me.place <= 3 || lbPaid() || lbGroup()) ? '' : line(`You’re #${fmtCount(me.place)} of ${fmtCount(d.total)}`, { returns: me.value > 0 ? 'By return' : 'Only gains are listed by name, so only you see this.', cred: 'By Cred', posts: 'By upvotes on your posts', coins: 'By Coins awarded to you', followers: 'By followers' }[b], `<span class="lb-num">${lbValue(b, me)}</span>`);
  const start = lbPrize()?.starts, first = start && fullMonth(start.slice(0, 7)), span = d.period === 'M' ? 'this month' : 'over this time', limit = `The limit is ${Number(d.max_one)}%, so no single bet decides the board.`;
  const early = ['You’re in', first ? `${first} is the first month that counts. Your result shows up after its first market day.` : 'Your result shows up after the next market close.', ''];
  const why = {
    empty: ['Want to be up here?', 'Add what you own. Folio puts it on record at the next market close.', `<button type="button" data-lb-go="add" ${dark}>Add a holding</button>`],
    join: ['Join the Returns board', 'Only your percentage shows, updated after each market day. Your holdings and trades keep the schedule you chose.', `<button type="button" data-lb-join ${dark}${lbView.joining ? ' disabled' : ''}>Join</button>`],
    soon: early,
    new: first || !me.since ? early : d.period === 'M' ? me.since < `${d.month || TODAY_STR.slice(0, 7)}-01` ? ['Your portfolio was empty for part of this month', 'A month counts when there are holdings on record for almost all of it.', ''] : [`Your first full month is ${fullMonth(window.folioMonth.addMonths(me.since.slice(0, 7), 1))}`, `A month counts when your portfolio is on record from its first week. Yours has been since ${monthDay(me.since)}.`, '']
      : ['Your record doesn’t go back that far yet', `Folio has recorded your portfolio since ${monthDay(me.since)}.`, '<button type="button" data-lb-period="M" class="btn">See this month</button>'],
    broker: ['Only linked brokerages are ranked', 'Your portfolio doesn’t match one yet.', sharing('Open Sharing')],
    big: ['One stock is over the limit', `${escapeHtml(me.big_in || 'It')} was ${Number(me.big)}% of your portfolio ${span}, on average. ${limit}`, ''],
    risky: ['High-risk positions are over the limit', `Stocks under $5 and leveraged funds were ${Number(me.risky)}% of your portfolio ${span}, on average. ${limit}`, ''],
    private: ['You’re not listed yet', 'Only public profiles can be on the leaderboard.', `<button type="button" data-page="profile" data-ptab="profile" ${dark}>Make my profile public</button>`],
    off: ['You left the leaderboard', 'Turn it back on in Sharing any time.', sharing('Open Sharing')],
    returns_off: ['Your returns aren’t shared', 'Share them as percentages to get a place. Dollar amounts stay hidden.', sharing('Share my returns')],
    unchecked: ['Folio hasn’t checked your returns yet', 'Save your portfolio to your account and Folio works them out, usually within a day.', ''],
    history: ['Your history is too short for this one', 'Try a shorter period, or check back later.', ''],
    zero: b === 'returns' ? ['Not on the board this time', 'Only gains are listed. Everyone has down periods.', ''] : [{ cred: 'No Cred here yet', posts: 'No upvotes here yet', coins: 'No awards here yet', followers: 'No followers here yet' }[b], { cred: 'Upvotes, followers and sharing your holdings all earn it.', posts: 'Share your trades so people can upvote them.', coins: 'Other members can award Coins to your posts.', followers: 'Posting your trades is the quickest way to get noticed.' }[b], b === 'cred' ? `<button type="button" data-page="cred-guide" class="fx-chip">How Cred works</button>` : sharing('Open Sharing')]
  }[me.why];
  return why ? line(...why) : '';
}
// Every return on the board is confirmed by Folio. This check is for the ones that also match a linked brokerage.
const LB_LINKED = '<span class="lb-check" title="Matches a linked brokerage"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.2 8.4 2.6 2.6 5-5.6"/></svg><span class="sr-only">Matches a linked brokerage</span></span>';
// Where a tap goes, the picture, the name and the lines under it: for a Folio member, a member of Congress, or you.
function lbWho(r) {
  if (r.con) {
    const m = r.meta, party = m.party ? `<span class="fx-muted">(${escapeHtml(m.party[0])})</span>` : '', from = escapeHtml(US_STATES[m.state] || m.state || ''), where = from && `<span class="sm:hidden">${escapeHtml(m.state)}</span><span class="hidden sm:inline">${from}</span>`;
    return { go: `data-lb-con="${escapeHtml(r.key)}" data-lb-name="${escapeHtml(r.name)}" title="See their trades"`, face: () => `<span class="lb-init" aria-hidden="true">${escapeHtml(initials(r.name))}</span>`,
      name: escapeHtml(r.name), tags: party, short: `${party}<span class="fx-muted">${from}</span>`, under: [m.chamber === 'senate' ? 'Senate' : 'House', where, m.trades ? lbPlural(m.trades, 'trade') : ''].filter(Boolean).join(' · ') };
  }
  const face = (size) => avatarImg(r.username, size), you = r.is_me ? '<span class="lb-you">You</span>' : '', from = r.state ? homeName(r.state) : '';   // a home state only comes with the local boards
  if (r.mine) return { go: 'data-lb-go="performance" title="See your performance"', face, name: 'Your portfolio', tags: you, short: you, under: from };
  const trust = r.src === 'broker' ? LB_LINKED : r.src ? '' : LB_BOARDS[lbView.board].periods ? trustTag(r.username, 'icon') : '', tier = r.tier ? credTierChip(r.tier) : '';
  return { go: `data-lb-open="${escapeHtml(r.username)}"`, face, name: escapeHtml(r.display_name || `@${r.username}`), tags: `${trust}${you}${tier}`, short: from ? `<span class="fx-muted">${from}</span>${trust}` : `${tier}${trust}`, under: [r.display_name ? `@${escapeHtml(r.username)}` : '', from].filter(Boolean).join(' · ') };
}
function lbPodium(rows) {
  const spot = (r, i) => { const w = lbWho(r); return `<button type="button" ${w.go} class="lb-spot is-${i + 1}${r.is_me ? ' is-me' : ''}">
      <span class="lb-face">${w.face('w-full h-full')}${lbWins(r) ? `<span class="lb-coin" title="In the Coins this month">${coinIcon('w-full h-full')}</span>` : ''}<span class="lb-medal">${Number(r.place)}</span></span>
      <span class="lb-name">${w.name}</span>
      <span class="lb-tags">${w.short}</span>
      <span class="lb-step"><b>${lbValue(lbView.board, r)}</b><span>${lbSub(lbView.board, r) || '&nbsp;'}</span></span></button>`; };
  return `<div class="lb-podium">${rows.slice(0, 3).map(spot).join('')}</div>`;
}
function lbRow(r) {
  const w = lbWho(r);
  return `<li><button type="button" ${w.go} class="lb-row${r.is_me ? ' is-me' : ''}"><span class="lb-place">${Number(r.place)}</span>${w.face('w-9 h-9')}
      <span class="min-w-0 flex-1"><span class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><span class="font-semibold text-slate-900 dark:text-white truncate">${w.name}</span>${w.tags}</span>${w.under ? `<span class="block fx-muted truncate">${w.under}</span>` : ''}</span>
      <span class="text-right shrink-0"><span class="lb-num">${lbValue(lbView.board, r)}</span><span class="block fx-muted">${lbSub(lbView.board, r)}</span></span></button></li>`;
}
// Says why Returns isn't first yet.
const lbLater = (board) => { const r = lbView.data.get(`returns|${LB_BOARDS.returns.start}`); return !LB_BOARDS[board].periods && r && !r.rows?.length ? ` Returns opens once ${fmtCount(r.open_at)} members have ${lbConfirmed() ? 'a confirmed result' : 'a full year of history'}.` : ''; };
// Which days the results on the Returns board are for.
function lbDays(d) {
  if (!d.as_of) return LB_BOARDS.returns.note || '';
  const now = TODAY_STR.slice(0, 7), close = `up to the close on ${monthDay(d.as_of)}`;
  return d.period !== 'M' ? `The best returns, in percent, ${close}.` : d.month < now ? `How ${fullMonth(d.month)} ended. ${fullMonth(now)} is up after its first market close.` : `The best returns in ${fullMonth(d.month)}, ${close}.`;
}
// Nobody to list on the Returns board: not started, not enough members, or nobody is up.
function lbEmpty(d) {
  const start = lbConfirmed() && lbView.board === 'returns' && lbPrize()?.starts;
  if (start) return { title: `The first month starts ${monthDay(start)}`, text: 'Folio confirms every return itself, from what each portfolio held at every market close.' };
  if (lbGroup()) return d.follows
    ? { pic: 'friends', title: 'No one from your group yet', text: `${lbGroupOf(d.follows)} show up here once you’re on this board.` }
    : { pic: 'friends', title: 'A board for you and your friends', text: 'Follow your friends and this ranks just you and them.', label: 'Find your friends', act: 'data-lb-find' };
  if (d.total >= d.open_at) return { title: `No one is up ${d.period === 'M' ? 'this month' : 'over this time'} so far`, text: `${lbPlural(d.total, 'member')} are in. Gains are listed here as soon as there are some.` };
  return { title: `This board opens at ${fmtCount(d.open_at)} members`, text: `${d.total ? `${lbPlural(d.total, 'member')} so far. ` : ''}Be one of the first.` };
}
// What makes the Returns board fair, in plain words, under the list.
function lbFair(d) {
  const max = Number(d.max_one), rules = [
    d.broker_only ? ['Matched with a brokerage', 'Holdings and buy dates match a linked brokerage. Returns come from what each portfolio held at every market close, which Folio records itself.']
      : ['Confirmed by Folio', 'Returns come from what each portfolio held at every market close. Folio records that itself, so a trade added later with an old date changes nothing.'],
    ['The same days for everyone', 'All results cover the same market days, at the same closing prices.'],
    max < 100 && ['No single big bet', `On average, at most ${max}% can be in one stock, or in stocks under $5 and leveraged funds together. Regular funds have no limit.`],
    ['One portfolio each', 'It’s the one on your profile when the month starts. A change to it counts from the next market close.']
  ].filter(Boolean);
  return `<section class="pt-3"><h2 class="sec-title">How it stays fair</h2><dl class="lb-fair">${rules.map(([t, x]) => `<div><dt>${t}</dt><dd>${x}</dd></div>`).join('')}</dl></section>`;
}
// "Following": who is in it, and how to get more friends on it.
const lbGroupOf = (n) => `You and the ${n === 1 ? 'one member' : `${fmtCount(n)} members`} you follow`;
const lbInvite = (d) => d.rows.length < 3 ? lbLine('Bring your friends in', `Send them your link. Once you follow each other, you’re on each other’s board.${window.folioFriends.coins() ? ` If they’re new to Folio, you both get ${fmtCount(window.folioFriends.coins())} Coins when they add a first stock.` : ''}`, '<button type="button" data-lb-invite class="btn btn-main">Copy my link</button>') : '';
function drawLeaderboard() {
  const el = document.getElementById('leaderboard-body'); if (!el) return;
  const board = lbView.board, B = LB_BOARDS[board], d = lbView.picked ? lbView.data.get(lbKey()) : null, group = lbGroup(), big = d && !d.rows?.length && board === 'returns' && !group ? lbBig() : '';
  const among = d && board === 'congress', near = d && board === 'local', tops = d?.rows?.length && B.periods && !near ? lbTops(board, d) : '', you = among && d.rows.length ? lbYou(lbPeriod()) : null, field = you ? lbField(d, you) : [];
  const prize = lbPrizeHtml(), paid = lbView.picked && lbPaid(), sp = lbIndex(board, d), local = near ? localHtml(d, sp) : '';
  const key = JSON.stringify([lbKey(), lbView.picked, lbView.status, d, big, tops, accountPlan.user?.id, you, lbView.all, lbView.noCongress, lbView.canGroup, prize, sp, local, lbView.noLocal]);
  if (lbView.drawn === key && el.childElementCount) return;
  lbView.drawn = key;
  const seg = (attr, items, cur, label) => `<div class="fx-seg" role="group" aria-label="${label}" data-seg-key="lb-${attr}">${items.map(([k, t]) => `<button type="button" data-lb-${attr}="${k}" aria-pressed="${k === cur}">${t}</button>`).join('')}</div>`;
  const main = local || (among ? (field.length ? lbListHtml(field, sp) : '<p class="fx-muted py-12 text-center">There aren’t enough reported trades for this period yet. Try a longer one.</p>') : d ? (!d.rows?.length
      ? `<div class="blank-note">${blankHtml({ pic: 'trophy', ...lbEmpty(d) })}</div>`
      : `${lbPodium(d.rows)}${d.rows.length > 3 ? `<ol class="lb-list">${d.rows.slice(3).map((r, i) => lbCut(d.rows, i + 3) + lbIndexLine(d.rows, i + 3, sp) + lbRow(r)).join('')}${lbIndexLine(d.rows, d.rows.length, sp)}</ol>` : ''}${d.total > d.rows.length ? `<p class="fx-muted text-center">Top ${fmtCount(d.rows.length)} of ${fmtCount(d.total)}</p>` : ''}`)
    : lbView.status === 'off' ? '<p class="fx-muted py-12 text-center">The leaderboard isn’t open yet. Check back soon.</p>'
    : lbView.status === 'error' ? '<p class="fx-muted py-12 text-center">The leaderboard couldn’t load. <button type="button" data-lb-retry class="underline font-semibold">Try again</button></p>'
    : skeletonHtml('people', 6));
  el.innerHTML = `${prize}<div class="flex flex-wrap items-center gap-2"><div class="overflow-x-auto no-scrollbar max-w-full">${seg('board', Object.entries(LB_BOARDS).filter(([k]) => !(k === 'congress' && lbView.noCongress) && !(k === 'local' && lbView.noLocal)).map(([k, b]) => [k, b.name]), lbView.picked ? board : '', 'Rank by')}</div>${lbView.picked && lbPeriods().length > 1 ? seg('period', lbPeriods(), lbPeriod(), 'Period') : ''}${lbView.picked && !lbMixed(board) && accountPlan.user && (lbView.canGroup || group) ? seg('who', [['all', 'Everyone'], ['following', 'Following']], group ? 'following' : 'all', 'Who is listed') : ''}</div>
    ${d?.rows?.length && !near ? `<p class="fx-muted">${group ? `${d.follows ? lbGroupOf(d.follows) : 'Just you so far'}. ` : ''}${board === 'returns' ? lbDays(d) : B.note}${lbVersus(board, d, sp)}${group ? '' : lbLater(board)}</p>` : ''}
    ${tops}${you ? lbAmong(field, you) : d?.me?.place || (d && paid) ? lbMine(d) : ''}${main}${d && !among && !near && !paid && !d.me?.place ? lbMine(d) : ''}${group && d?.rows?.length ? lbInvite(d) : ''}${big}${d && board === 'returns' && lbConfirmed() && !group ? lbFair(d) : ''}
    <p class="fx-muted lb-rule">${group ? 'Only you see this list. Friends who all follow each other see the same names. ' : ''}${B.rule ? `${B.rule} ` : ''}${paid ? `The Coins go by the order at ${lbConfirmed() ? 'the last market close of the month' : 'midnight New York time when the month ends'}, and a tie counts for everyone in it. They’re waiting as a gift ${lbConfirmed() ? 'soon after' : 'the next time you open Folio'}, once your email is confirmed. ` : ''}${board === 'congress' ? `Folio members are in the list ${lbConfirmed() ? 'once Folio can confirm their return for all of that time' : 'when their returns are public'}. <button type="button" data-lb-arena class="fx-link">Go one-on-one in the Arena</button>` : 'Only public profiles are listed, and you can leave any time in Profile, under Sharing.'}</p>`;
  if (near) localTips(el, d);
  // The row of boards is wider than a small phone, so the one you're on is kept in view.
  const on = el.querySelector('[data-seg-key="lb-board"] > [aria-pressed="true"]'), row = on?.closest('.overflow-x-auto');
  if (row) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
}
async function lbJoin() {
  if (lbView.joining) return; lbView.joining = true; lbView.drawn = ''; drawLeaderboard();
  await setBoardReturns(true).then(() => window.showToast('You’re on the Returns board.', 'success'), (e) => window.showToast(e.message, 'error'));
  lbView.joining = false; lbView.drawn = ''; await loadLeaderboard(true); drawLeaderboard();
}
document.getElementById('leaderboard-body')?.addEventListener('click', (e) => {
  const at = (k) => e.target.closest(`[data-lb-${k}]`);
  const open = at('open'); if (open) return window.openMember(open.dataset.lbOpen);
  const con = at('con'); if (con) { const k = con.dataset.lbCon; window.folioCI.openMember(k.startsWith('name:') ? null : k, con.dataset.lbName); return window.scrollTo(0, 0); }
  if (at('prize')) return window.openBoard('returns', LB_BOARDS.returns.start);
  if (at('join')) return lbJoin();
  if (at('find')) return document.getElementById('global-stock-search').focus();
  if (at('invite')) return copyText(inviteLink()).then(ok => window.showToast(ok ? 'Link copied. Send it to your friends.' : 'Couldn’t copy in this browser.', ok ? 'success' : 'error'));
  const go = at('go')?.dataset.lbGo; if (go === 'add') return window.openHoldingModal(); if (go) { window.switchTab(go); return window.scrollTo(0, 0); }
  if (at('all')) { lbView.all = true; return drawLeaderboard(); }
  if (at('retry')) { lbView.status = 'idle'; loadLeaderboard(true); return drawLeaderboard(); }
  if (at('arena')) return window.switchTab('arena');
  const b = at('board'), p = at('period'), who = at('who');
  if (b || p || who) Object.assign(lbView, { picked: true, finding: null, all: false });
  if (b) lbView.board = b.dataset.lbBoard; else if (p) lbView.period[lbView.board] = p.dataset.lbPeriod; else if (who) { lbView.group = state.boardGroup = who.dataset.lbWho === 'following'; StorageEngine.save(); } else return;
  lbView.status = 'idle'; loadLeaderboard().catch(() => {}); drawLeaderboard();
});
