// ---- Leaderboard (#/leaderboard): members with a public profile, ranked five ways, and members of Congress. Free, and open to visitors.
// The database ranks Folio members (leaderboard() in 20270219000000_leaderboard.sql) and only counts what a profile shows.
// The Congress board ranks estimates made each night (arena_perf), with the members on the Returns board and you among them.
const LB_YEARS = [['YTD', 'This year'], ['1Y', '1 year'], ['3Y', '3 years']];
const LB_BOARDS = {
  returns: { name: 'Returns', periods: LB_YEARS, start: '1Y', note: 'The best returns, in percent.', rule: 'Folio works out members’ returns from saved trades and real closing prices. Typed-in numbers don’t count, and neither does a history shorter than the period.' },
  congress: { name: 'Congress', periods: LB_YEARS, note: 'Where you’d land among members of Congress, by the estimated return of the stocks they traded.', rule: '≈ marks an estimate. Members of Congress report trades in dollar ranges, up to 45 days late, so Folio tries many amounts within each range and ranks the middle result. It covers the last three years, for members with enough reported trades.' },
  cred: { name: 'Cred', start: '30D', note: 'Who the community rates most.', rule: 'Cred comes from upvotes, followers, monthly reports and clean books. No one can buy it.' },
  posts: { name: 'Posts', start: '30D', note: 'Upvotes on posts.', rule: 'It counts upvotes, not how much someone posts. One member can give the same person at most 10 a month.' },
  coins: { name: 'Coins', start: '30D', note: 'Coins awarded by other members.', rule: 'Only awards from other members count. Balances stay private.' },
  followers: { name: 'Followers', start: 'ALL', note: 'The most followed members.', rule: 'The follow every new account makes automatically at sign-up isn’t counted.' }
};
const LB_TIMES = [['30D', '30 days'], ['ALL', 'All time']];
const lbView = { board: 'returns', period: Object.fromEntries(Object.entries(LB_BOARDS).map(([k, b]) => [k, b.start])), data: new Map(), status: 'idle', uid: undefined, drawn: '', picked: false, finding: null, big: new Map(), tops: new Map(), all: false, noCongress: false };
// The longest period your trades cover, so the Congress board opens on one that has your place. Without dated trades, all three years.
function lbStart(most = 3) {
  const first = window.isExamplePortfolio() ? '' : viewTransactions().map(t => t.date).filter(Boolean).sort()[0];
  return !first || (most === 3 && first <= shiftDate(TODAY_STR, { years: -3 })) ? '3Y' : most > 0 && first <= shiftDate(TODAY_STR, { years: -1 }) ? '1Y' : 'YTD';
}
const lbPeriod = (board = lbView.board) => lbView.period[board] ||= lbStart();
const lbKey = () => `${lbView.board}|${lbPeriod()}`;
const lbPlural = (n, one) => `${fmtCount(n)} ${one}${Number(n) === 1 ? '' : 's'}`;
function lbValue(board, r) {
  const v = Number(r.value);
  return LB_BOARDS[board].periods ? `${r.con ? '<i>≈</i>' : ''}${signPct(v)}${lbPeriod(board) === '3Y' ? '<i>/yr</i>' : ''}` : fmtCount(v);
}
function lbSub(board, r) {
  if (r.con) { const lo = Math.round(r.low), hi = Math.round(r.high), n = (v) => `${v < 0 ? '−' : ''}${Math.abs(v)}`; return lo === hi ? '' : `likely ${n(lo)} to ${n(hi)}%`; }
  if (r.mine) return r.late ? `since ${escapeHtml(fmtShortDate(r.since))}` : '';
  if (LB_BOARDS[board].periods) return r.as_of && Date.now() - Date.parse(`${r.as_of}T12:00:00`) > 8 * 864e5 ? `as of ${escapeHtml(fmtShortDate(`${r.as_of}T12:00:00`))}` : '';
  if (board === 'posts') return `on ${lbPlural(r.extra || 0, 'post')}`;
  if (board === 'coins') return `from ${lbPlural(r.extra || 0, 'member')}`;
  if (board === 'cred') return lbView.period.cred === '30D' ? `${fmtCount(r.extra || 0)} in total` : '';
  return '';
}
async function lbFetch(board, period) {
  const uid = accountPlan.user?.id || null;
  const { data, error } = await supabaseClient.rpc('leaderboard', { p_board: board, p_period: period }).then(r => r, (err) => ({ error: err }));
  if (lbView.uid !== uid) return null; // signed in or out meanwhile: a new request is on its way
  if (!error && data) lbView.data.set(`${board}|${period}`, { at: Date.now(), ...data });
  return { data, status: error ? (error.code === 'PGRST202' ? 'off' : 'error') : 'ready' };
}
// Members of Congress for one period, and the Folio members the Returns board lists for it.
async function lbCongress(period) {
  const uid = accountPlan.user?.id || null;
  const [est, club] = await Promise.all([
    supabaseClient.from('arena_perf').select('key,name,meta,est,low,high').eq('kind', 'congress').eq('period', period).then(r => r, (err) => ({ error: err })),
    lbFetch('returns', period)
  ]);
  if (lbView.uid !== uid) return null;
  const con = (est.data || []).map(r => ({ con: true, key: r.key, name: r.name, meta: r.meta || {}, value: Number(r.est), low: Number(r.low), high: Number(r.high) })).filter(r => Number.isFinite(r.value));
  // Not readable yet (the database is a step behind the site): no tab. Early in January "This year" can be empty by itself.
  if (est.error ? /42501|42P01|PGRST205/.test(est.error.code) : !con.length && period !== 'YTD') lbView.noCongress = true;
  if (!est.error) lbView.data.set(`congress|${period}`, { at: Date.now(), rows: con.length ? [...con, ...(club?.data?.rows || [])] : [] });
  return { status: est.error ? 'error' : 'ready' };
}
// The Returns board also asks how the top Pro players, free members and hedge funds did.
async function lbReturns(period) {
  const [got, tops] = await Promise.all([lbFetch('returns', period), groupTops(period)]);
  lbView.tops.set(period, tops);
  return got;
}
const lbLoad = (board, period) => ({ congress: () => lbCongress(period), returns: () => lbReturns(period) }[board] || (() => lbFetch(board, period)))();
async function loadLeaderboard(force = false) {
  const key = lbKey(), had = lbView.data.get(key);
  if (!supabaseClient) { lbView.status = 'error'; return; }
  const whole = lbView.board !== 'returns' || lbView.tops.has(lbPeriod());   // the Congress board loads the members on Returns, not its group averages
  if (!force && had && whole && Date.now() - had.at < 60e3 && had.at > boardPref.changed) { lbView.status = 'ready'; return; }
  if (lbView.status === `loading:${key}`) return;
  lbView.status = `loading:${key}`;
  const got = await lbLoad(lbView.board, lbPeriod());
  if (!got || key !== lbKey()) return;
  lbView.status = got.status;
  if (lbView.noCongress && lbView.board === 'congress') { Object.assign(lbView, { board: 'returns', picked: false, finding: null }); openFirstBoard().catch(() => {}); }
  if (state.activeTab === 'leaderboard') drawLeaderboard();
}
// Returns needs three members with a full year, so early on it's often empty. Until someone picks a board, open the first one with people on it.
const LB_FIRST = [[['returns', '1Y']], [['returns', 'YTD'], ['congress']], [['cred', '30D'], ['cred', 'ALL'], ['followers', 'ALL'], ['posts', 'ALL'], ['coins', 'ALL']]];
async function openFirstBoard() {
  if (lbView.finding || !supabaseClient) return;
  const mine = lbView.finding = {}; let at = null, status = '';
  for (const round of LB_FIRST) {
    const tries = round.map(([b, p]) => [b, p || lbPeriod(b)]), got = await Promise.all(tries.map(b => lbLoad(...b)));
    if (lbView.finding !== mine) return;   // a board was picked by hand, or someone signed in, meanwhile
    status ||= got[0]?.status || 'error';
    at = tries.find(b => lbView.data.get(b.join('|'))?.rows?.length);
    if (at || status !== 'ready') break;
  }
  at ||= ['returns', '1Y'];
  Object.assign(lbView, { board: at[0], picked: true, finding: null, status });
  lbView.period[at[0]] = at[1];
  if (state.activeTab === 'leaderboard') drawLeaderboard();
}
function renderLeaderboard() {
  const uid = accountPlan.user?.id || null;
  if (lbView.uid !== uid) Object.assign(lbView, { uid, data: new Map(), status: 'idle', drawn: '', finding: null, noCongress: false });
  if (boardWanted) { const { board, period } = boardWanted; Object.assign(lbView, { board, picked: true, finding: null, status: 'idle', all: false }); if (period) lbView.period[board] = period; boardWanted = null; }
  window.folioMonth.load();
  (lbView.picked || !supabaseClient ? loadLeaderboard() : openFirstBoard()).catch(() => {}); drawLeaderboard();
}
// An empty Returns board shows the big investors instead: the well-known funds everyone may see, and the typical fund and
// member of Congress. The full list of funds is part of Pro, in the Arena.
async function loadBig(period) {
  lbView.big.set(period, []);
  const ask = (name) => supabaseClient.rpc(name, { p_period: period }).then(r => r.data || [], () => []);
  const [funds, sums] = await Promise.all([ask('arena_benchmarks'), ask('arena_summary')]);
  const typical = (kind, name) => { const r = sums.find(x => x.kind === kind); return r && Number(r.n) >= 10 ? [{ name, est: Number(r.p50) }] : []; };
  lbView.big.set(period, [...funds.map(r => ({ key: r.key, name: r.name, by: r.meta?.manager, est: Number(r.est) })), ...typical('fund', 'Typical hedge fund we track'), ...typical('congress', 'Typical member of Congress')]
    .filter(r => Number.isFinite(r.est)).sort((a, b) => b.est - a.est));
  if (state.activeTab === 'leaderboard') drawLeaderboard();
}
function lbBig() {
  const period = lbView.period.returns, rows = lbView.big.get(period);
  if (!rows) { if (supabaseClient) loadBig(period); return ''; }
  if (!rows.length) return '';
  const text = (r) => `<span class="min-w-0 flex-1"><span class="block truncate ${r.key ? 'font-semibold text-slate-900 dark:text-white' : ''}">${escapeHtml(r.name)}</span>${r.by ? `<span class="block fx-muted truncate">${escapeHtml(r.by)}</span>` : ''}</span><span class="lb-num">${signPct(r.est)}${period === '3Y' ? '<i>/yr</i>' : ''}</span>`;
  return `<div class="pt-4"><h2 class="sec-title">Until then: the big investors, ${{ YTD: 'this year', '1Y': 'past year', '3Y': 'past 3 years' }[period]}</h2>
    <ul class="lb-list !mt-2">${rows.map(r => `<li>${r.key ? `<button type="button" data-lb-fund="${escapeHtml(r.key)}" class="lb-row" title="See what it owns">${text(r)}</button>` : `<div class="lb-row is-plain">${text(r)}</div>`}</li>`).join('')}</ul>
    <p class="fx-muted mt-2">Estimates from public filings, which come out up to 45 days late. <button type="button" data-lb-arena class="fx-link">See yourself next to them</button></p></div>`;
}
// ---- The monthly prize (board_prize): Coins for the top part of the one-year Returns board ----
// It shows above every board except Congress, whose reports may not be used to promote anything.
const lbPrize = () => window.folioMonth.prize(), lbPaid = () => Boolean(lbPrize()) && lbKey() === 'returns|1Y';
const lbWins = (r) => { const p = lbPaid() && lbPrize(); return Boolean(p) && p.total >= p.open_at && r.place <= p.cut; };
// The line under the last place that gets Coins, drawn before row i.
const lbCut = (rows, i) => lbWins(rows[i - 1]) && !lbWins(rows[i]) ? `<li class="lb-cut">${coinIcon('w-4 h-4')}${fmtCount(lbPrize().coins)} Coins each above this line</li>` : '';
function lbPrizeHtml() {
  const p = lbPrize(); if (!p || lbView.board === 'congress') return '';
  const n = fmtCount, gap = p.place - p.cut, here = lbView.picked && lbPaid(), l = p.last, was = l && fullMonth(l.month), won = l && `${n(l.coins)} Coins`;
  const now = p.total < p.open_at ? `It starts once ${n(p.open_at)} members are listed${p.total ? `. ${n(p.total)} so far` : ''}.`
    : p.place ? gap > 0 ? `You’re #${n(p.place)} of ${n(p.total)}. ${gap === 1 ? 'One more place' : `${n(gap)} more places`} and you’re in.` : `You’re #${n(p.place)} of ${n(p.total)}, so the Coins are yours if it stays that way.`
    : p.cut === 1 ? 'Right now that’s first place.' : p.cut >= p.total ? `Right now that’s all ${n(p.total)} members.` : `Right now that’s the first ${n(p.cut)} of ${n(p.total)} members.`;
  const then = !l?.winners ? '' : l.won ? `${was}: you finished #${n(l.place)} of ${n(l.total)} and got ${n(l.won)} Coins.` : l.place ? `${was}: you finished #${n(l.place)} of ${n(l.total)}. The first ${n(l.winners)} got ${won}.` : `${was}: ${l.winners === 1 ? `one member got ${won}` : `${n(l.winners)} members got ${won} each`}.`;
  return `<div class="lb-prize"><img src="${giftPic('board')}" alt="" width="84" height="84" /><div class="min-w-0 flex-1"><h2>${n(p.coins)} Coins for ${topPart(p.share)}, every month</h2>
    <p>Finish ${fullMonth(p.month)} ${p.share >= 100 ? 'on' : `in ${topPart(p.share)} of`} the one-year Returns board. <b>${capital(timeLeft(Date.parse(p.ends)))}.</b></p><p>${now}</p>${then ? `<small>${then}</small>` : ''}</div>${here ? '' : `<button type="button" data-lb-prize class="btn btn-main">${p.place ? 'See the board' : 'See how it works'}</button>`}</div>`;
}
const lbLine = (title, text, act = '') => `<div class="lb-me"><div class="min-w-0 flex-1"><div class="font-semibold text-slate-900 dark:text-white">${title}</div><div class="fx-muted mt-0.5">${text}</div></div>${act}</div>`;

// ---- The Congress board: one list, best first. Your place is worked out in this browser from your own trades, so only you see it.
// A year has to be complete; "This year" can start with your first trade, and says so.
function lbYou(period) {
  if (!state.transactions.length || window.isExamplePortfolio()) return { v: null, why: 'none' };
  const r = myReturn(period); if (r.v == null) return r;
  const days = (Date.now() - r.since) / 864e5, late = period === 'YTD' && r.since >= new Date(`${TODAY_STR.slice(0, 4)}-01-01T00:00:00Z`);
  return period === '1Y' && days < 358 ? { v: null, why: 'short' } : late && days < 28 ? { v: null, why: 'new' } : { ...r, late };
}
function lbField(d, you) {
  const has = you.v != null, listed = d.rows.some(r => r.is_me);
  const rows = d.rows.filter(r => !(has && r.is_me)).map(r => ({ ...r }));
  if (has) rows.push({ mine: true, is_me: true, listed, value: you.v, since: you.since, late: you.late, username: accountPlan.username || '' });
  rows.sort((a, b) => b.value - a.value);
  rows.forEach((r, i) => { r.place = i && rows[i - 1].value === r.value ? rows[i - 1].place : i + 1; });
  return rows;
}
function lbAmong(rows, you) {
  const me = rows.find(r => r.is_me), con = rows.filter(r => r.con), n = fmtCount(con.length);
  if (me) {
    const beat = con.filter(r => r.value < me.value).length;
    const text = `${beat === con.length ? `Ahead of all ${n} members of Congress ranked here` : beat ? `Ahead of ${fmtCount(beat)} of ${n} members of Congress` : `All ${n} members of Congress are ahead for now`}${me.late ? `, counting from your first trade on ${escapeHtml(fmtShortDate(me.since))}` : ''}.${me.mine && !me.listed ? ' Only you see this.' : ''}`;
    return lbLine(`You’d be #${fmtCount(me.place)} of ${fmtCount(rows.length)}`, text, `<span class="lb-num">${lbValue('congress', me)}</span>`);
  }
  const b = (attr, label) => `<button type="button" ${attr} class="btn btn-main">${label}</button>`, less = lbStart(lbPeriod() === '3Y' ? 1 : 0);
  return lbLine(...({
    loading: ['Working out your return…', 'Your place shows up here in a moment.'],
    nodates: ['Where would you land?', 'Add buy dates to your trades and Folio shows your place.', b('data-lb-go="transactions"', 'See my trades')],
    short: ['Your trades don’t go back that far yet', 'A shorter period has your place.', b(`data-lb-period="${less}"`, `See ${less === '1Y' ? '1 year' : 'this year'}`)],
    new: ['Your trades are brand new', 'Your place shows up once they cover four weeks.'],
    noprice: ['Prices aren’t available right now', 'Your place shows up here once they load. Try again in a minute.']
  }[you.why] || ['Where would you land?', 'Add what you own and when you bought it, and Folio shows your place. Only you see it.', b('data-lb-go="add"', 'Add a holding')]));
}
// Ten places, then yours with the two on either side of it.
function lbCongressHtml(rows) {
  const at = rows.findIndex(r => r.is_me), shown = (i) => lbView.all || i < 10 || (at >= 0 && Math.abs(i - at) <= 2);
  let html = '', last = 2;
  rows.forEach((r, i) => { if (i < 3 || !shown(i)) return; if (i - last > 1) html += '<li class="lb-gap" aria-hidden="true">···</li>'; html += lbRow(r); last = i; });
  return `${lbPodium(rows)}<ol class="lb-list">${html}</ol>${rows.some((r, i) => !shown(i)) ? `<div class="text-center"><button type="button" data-lb-all class="fx-chip">Show all ${fmtCount(rows.length)}</button></div>` : ''}`;
}

// How the best of each group did: the average of its top 25%, which says more than one unusual number.
function lbTops(board, d) {
  const best = 'average of the top 25%'; let items = [], more = false;
  if (board === 'returns') {
    const tops = lbView.tops.get(lbPeriod()) || [], { pro, free } = proFree(tops), fund = tops.find(t => t.kind === 'fund');
    items = [pro && (free || pro.who !== 'one') && [GROUP_TOPS.pro[pro.who], pro], free && [GROUP_TOPS.free[free.who], free]].filter(Boolean)   // a single Pro member is only worth a line next to something
      .map(([name, t]) => [name, t.ret, { top: best, all: 'average return', one: '' }[t.who]]);
    if (fund) items.push(['Top hedge funds', fund.ret, `${best}, estimated`, true]);
    more = !isPro() && pro && free && Number(free.ret) < Number(pro.ret);
  } else {
    const v = d.rows.filter(r => r.con).map(r => r.value).sort((a, b) => b - a), top = v.slice(0, Math.ceil(v.length / 4)), mid = v.length >> 1;
    if (v.length >= 10) items = [['Top members of Congress', top.reduce((a, b) => a + b, 0) / top.length, best, true], ['The middle member', v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, 'half did better, half did worse', true]];
  }
  return !items.length ? '' : `<dl class="lb-tops">${items.map(([name, v, how, est]) => `<div><dt>${name}</dt><dd><span class="lb-num">${est ? '<i>≈</i>' : ''}${signPct(Number(v))}${lbPeriod(board) === '3Y' ? '<i>/yr</i>' : ''}</span><small>${how}</small></dd></div>`).join('')}</dl>${more ? '<p class="!mt-2"><button type="button" data-page="membership" class="fx-link">See what Pro adds</button></p>' : ''}`;
}

// Your own place, or the one thing that would put you on the board.
function lbMine(d) {
  const b = lbView.board, me = d.me, dark = 'class="btn btn-main"', line = lbLine;
  const sharing = (label) => `<button type="button" data-page="profile" data-ptab="sharing" ${dark}>${label}</button>`;
  if (!accountPlan.user) return line('Want to be up here?', 'Create a free account, save your portfolio and make your profile public.', `<button type="button" data-acct-action="signup" ${dark}>Create a free account</button>`);
  if (!me) return '';
  if (me.place) return d.rows.some(r => r.is_me) && (me.place <= 3 || lbPaid()) ? '' : line(`You’re #${fmtCount(me.place)} of ${fmtCount(d.total)}`, { returns: 'By return', cred: 'By Cred', posts: 'By upvotes on your posts', coins: 'By Coins awarded to you', followers: 'By followers' }[b], `<span class="lb-num">${lbValue(b, me)}</span>`);
  const why = {
    private: ['You’re not listed yet', 'Only public profiles can be on the leaderboard.', `<button type="button" data-page="profile" data-ptab="profile" ${dark}>Make my profile public</button>`],
    off: ['You left the leaderboard', 'Turn it back on in Sharing any time.', sharing('Open Sharing')],
    returns_off: ['Your returns aren’t shared', 'Share them as percentages to get a place. Dollar amounts stay hidden.', sharing('Share my returns')],
    unchecked: ['Folio hasn’t checked your returns yet', 'Save your portfolio to your account and Folio works them out, usually within a day.', ''],
    history: ['Your history is too short for this one', 'Try a shorter period, or check back later.', ''],
    zero: b === 'returns' ? ['Not on the board this time', 'Only gains are listed. Everyone has down periods.', ''] : [{ cred: 'No Cred here yet', posts: 'No upvotes here yet', coins: 'No awards here yet', followers: 'No followers here yet' }[b], { cred: 'Upvotes, followers and monthly reports all earn it.', posts: 'Share your trades so people can upvote them.', coins: 'Other members can award Coins to your posts.', followers: 'Posting your trades is the quickest way to get noticed.' }[b], b === 'cred' ? `<button type="button" data-page="cred-guide" class="fx-chip">How Cred works</button>` : sharing('Open Sharing')]
  }[me.why];
  return why ? line(...why) : '';
}
// Where a tap goes, the picture, the name and the lines under it: for a Folio member, a member of Congress, or you.
function lbWho(r) {
  if (r.con) {
    const m = r.meta, party = m.party ? `<span class="fx-muted">(${escapeHtml(m.party[0])})</span>` : '', from = escapeHtml(US_STATES[m.state] || m.state || ''), where = from && `<span class="sm:hidden">${escapeHtml(m.state)}</span><span class="hidden sm:inline">${from}</span>`;
    return { go: `data-lb-con="${escapeHtml(r.key)}" data-lb-name="${escapeHtml(r.name)}" title="See their trades"`, face: () => `<span class="lb-init" aria-hidden="true">${escapeHtml(initials(r.name))}</span>`,
      name: escapeHtml(r.name), tags: party, short: `${party}<span class="fx-muted">${from}</span>`, under: [m.chamber === 'senate' ? 'Senate' : 'House', where, m.trades ? lbPlural(m.trades, 'trade') : ''].filter(Boolean).join(' · ') };
  }
  const face = (size) => avatarImg(r.username, size), you = r.is_me ? '<span class="lb-you">You</span>' : '';
  if (r.mine) return { go: 'data-lb-go="performance" title="See your performance"', face, name: 'Your portfolio', tags: you, short: you, under: '' };
  const trust = LB_BOARDS[lbView.board].periods ? trustTag(r.username, 'icon') : '', tier = r.tier ? credTierChip(r.tier) : '';
  return { go: `data-lb-open="${escapeHtml(r.username)}"`, face, name: escapeHtml(r.display_name || `@${r.username}`), tags: `${trust}${you}${tier}`, short: `${tier}${trust}`, under: r.display_name ? `@${escapeHtml(r.username)}` : '' };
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
const lbLater = (board) => { const r = lbView.data.get('returns|1Y'); return !LB_BOARDS[board].periods && r && !r.rows?.length ? ` Returns opens once ${fmtCount(r.open_at)} members have a full year of history.` : ''; };
function drawLeaderboard() {
  const el = document.getElementById('leaderboard-body'); if (!el) return;
  const board = lbView.board, B = LB_BOARDS[board], d = lbView.picked ? lbView.data.get(lbKey()) : null, big = d && !d.rows?.length && board === 'returns' ? lbBig() : '';
  const among = d && board === 'congress', tops = d?.rows?.length && B.periods ? lbTops(board, d) : '', you = among && d.rows.length ? lbYou(lbPeriod()) : null, field = you ? lbField(d, you) : [];
  const prize = lbPrizeHtml(), paid = lbView.picked && lbPaid();
  const key = JSON.stringify([lbKey(), lbView.picked, lbView.status, d, big, tops, accountPlan.user?.id, you, lbView.all, lbView.noCongress, prize]);
  if (lbView.drawn === key && el.childElementCount) return;
  lbView.drawn = key;
  const seg = (attr, items, cur, label) => `<div class="fx-seg" role="group" aria-label="${label}" data-seg-key="lb-${attr}">${items.map(([k, t]) => `<button type="button" data-lb-${attr}="${k}" aria-pressed="${k === cur}">${t}</button>`).join('')}</div>`;
  const main = among ? (field.length ? lbCongressHtml(field) : '<p class="fx-muted py-12 text-center">There aren’t enough reported trades for this period yet. Try a longer one.</p>') : d ? (!d.rows?.length
      ? `<div class="blank-note">${blankHtml({ pic: 'trophy', title: `This board opens at ${fmtCount(d.open_at)} members`, text: `${d.total ? `${lbPlural(d.total, 'member')} so far. ` : ''}Be one of the first.` })}</div>`
      : `${lbPodium(d.rows)}${d.rows.length > 3 ? `<ol class="lb-list">${d.rows.slice(3).map((r, i) => lbCut(d.rows, i + 3) + lbRow(r)).join('')}</ol>` : ''}${d.total > d.rows.length ? `<p class="fx-muted text-center">Top ${fmtCount(d.rows.length)} of ${fmtCount(d.total)}</p>` : ''}`)
    : lbView.status === 'off' ? '<p class="fx-muted py-12 text-center">The leaderboard isn’t switched on in the database yet.</p>'
    : lbView.status === 'error' ? '<p class="fx-muted py-12 text-center">The leaderboard couldn’t load. <button type="button" data-lb-retry class="underline font-semibold">Try again</button></p>'
    : skeletonHtml('people', 6);
  el.innerHTML = `${prize}<div class="flex flex-wrap items-center gap-2"><div class="overflow-x-auto no-scrollbar max-w-full">${seg('board', Object.entries(LB_BOARDS).filter(([k]) => k !== 'congress' || !lbView.noCongress).map(([k, b]) => [k, b.name]), lbView.picked ? board : '', 'Rank by')}</div>${lbView.picked ? seg('period', B.periods || LB_TIMES, lbPeriod(), 'Period') : ''}</div>
    ${d?.rows?.length ? `<p class="fx-muted">${B.note}${lbLater(board)}</p>` : ''}
    ${tops}${you ? lbAmong(field, you) : d?.me?.place || (d && paid) ? lbMine(d) : ''}${main}${d && !among && !paid && !d.me?.place ? lbMine(d) : ''}${big}
    <p class="fx-muted lb-rule">${B.rule} ${paid ? 'The Coins go by the order at midnight New York time when the month ends, and a tie counts for everyone in it. They’re waiting as a gift the next time you open Folio, once your email is confirmed. ' : ''}${board === 'congress' ? 'Folio members are in the list when their returns are public. <button type="button" data-lb-arena class="fx-link">Go one-on-one in the Arena</button>' : 'Only public profiles are listed, and you can leave any time in Profile, under Sharing.'}</p>`;
}
document.getElementById('leaderboard-body')?.addEventListener('click', (e) => {
  const at = (k) => e.target.closest(`[data-lb-${k}]`);
  const open = at('open'); if (open) return window.openMember(open.dataset.lbOpen);
  const con = at('con'); if (con) { const k = con.dataset.lbCon; window.folioCI.openMember(k.startsWith('name:') ? null : k, con.dataset.lbName); return window.scrollTo(0, 0); }
  if (at('prize')) return window.openBoard('returns', '1Y');
  const go = at('go')?.dataset.lbGo; if (go === 'add') return window.openHoldingModal(); if (go) { window.switchTab(go); return window.scrollTo(0, 0); }
  if (at('all')) { lbView.all = true; return drawLeaderboard(); }
  if (at('retry')) { lbView.status = 'idle'; loadLeaderboard(true); return drawLeaderboard(); }
  if (at('arena')) return window.switchTab('arena');
  const fund = at('fund'); if (fund) { state.selectedHfId = fund.dataset.lbFund; window.switchTab('hedge-funds'); return document.getElementById('hf-book')?.scrollIntoView({ block: 'center' }); }
  const b = at('board'), p = at('period');
  if (b || p) Object.assign(lbView, { picked: true, finding: null, all: false });
  if (b) lbView.board = b.dataset.lbBoard; else if (p) lbView.period[lbView.board] = p.dataset.lbPeriod; else return;
  lbView.status = 'idle'; loadLeaderboard().catch(() => {}); drawLeaderboard();
});
