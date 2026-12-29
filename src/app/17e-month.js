// ---- This month: Coins for the top of the leaderboard, the check-in, your rival, the next gift, and Foo's card on You ----
// my_month() answers for a member in one request; a visitor only gets the prize (board_prize). Until the database has them,
// nothing here shows. A member's own returns are worked out in this browser and never leave it.
window.folioMonth = (() => {
  const S = { uid: null }, NOW = TODAY_STR.slice(0, 7), SEEN = 'folio_month_seen';
  const $ = (id) => document.getElementById(id), me = () => accountPlan.user?.id || null;
  const rpc = (name, args) => supabaseClient.rpc(name, args).then(r => r, (error) => ({ error }));

  // ok: the database has answered. duel: your months against your rival. next: what Foo is closest to unlocking.
  const reset = (uid) => Object.assign(S, { uid, at: 0, ok: false, data: {}, ask: null, duel: null, measured: '', next: null, asked: '' });
  reset(null);

  // ---- the database's side: { prize, check, rival, gift } ----
  function load(force = false) {
    const id = me(); if (!supabaseClient || !trackAuthKnown) return Promise.resolve();
    if (S.uid !== id) reset(id);
    if (S.ask || (!force && Date.now() - S.at < 60e3)) return S.ask || Promise.resolve();
    const ask = S.ask = (async () => {
      const { data, error } = await rpc(id ? 'my_month' : 'board_prize');
      if (S.ask !== ask) return;
      Object.assign(S, { ask: null, at: Date.now() });
      if (error) return draw();   // an older database, or offline: what was there stays
      S.ok = true; S.data = id ? data || {} : { prize: data }; paint();
      if (S.data.rival) measure(); else S.duel = null;
    })();
    return ask;
  }
  // Foo's card and the alerts, wherever they're on screen.
  function refresh() { draw(); noticesChanged(); }
  // Everything on screen that shows the month.
  function paint() {
    const tab = state.activeTab;
    refresh(); renderProfileCoins();   // and the Coins line on You
    if (tab === 'leaderboard' && pagesLoaded.has('member')) drawLeaderboard();
    if (tab === 'arena' && pagesLoaded.has('arena')) drawRival();
  }

  // ---- your own returns ----
  // The whole portfolio day by day against the S&P 500, dividends included: { pts: [[date, you, S&P 500], …], prices }. Always
  // every account and every holding, whatever the Performance page is set to. Null when there's nothing to work out.
  let own = {};
  const tradesKey = () => JSON.stringify(viewTransactions('all').map(t => [t.ticker, t.date, t.action, t.shares]));
  function ownLine() {
    const tx = [...viewTransactions('all')], key = tradesKey();
    if (own.key === key && (own.good !== false || Date.now() - own.at < 60e3)) return own.job;
    const mine = own = { key, at: Date.now() };
    mine.job = (async () => {
      const tickers = [...new Set(tx.map(t => (t.ticker || '').toUpperCase().trim()).filter(Boolean))]; if (!tickers.length) return null;
      const first = tx.reduce((m, t) => t.date && t.date < m ? t.date : m, TODAY_STR), range = first >= shiftDate(TODAY_STR, { years: -2, days: 3 }) ? '2y' : '5y';
      const prices = await MarketClient.fetchHistory([...tickers, 'SPY'], range, '1d'), made = buildRealPerformance(tx, new Set(tickers), prices, BENCH_MIX.SPY);
      return made && { pts: made.pts.map(d => [d.date.toISOString().slice(0, 10), d.portIdx, d.spIdx]), missing: made.missing, prices, tx };
    })().catch(() => null).then(x => { mine.good = Boolean(x); return x; });
    return mine.job;
  }
  // From the last close on or before one day to the last one on or before another, in percent. Null unless the history covers both.
  function over(pts, from, to) {
    let a = null, b = null; for (const x of pts) { if (x[0] <= from) a = x; if (x[0] <= to) b = x; }
    return a && b && b[0] > a[0] ? { p: (b[1] / a[1] - 1) * 100, b: (b[2] / a[2] - 1) * 100, from: a[0], to: b[0] } : null;
  }
  const dayBefore = (d) => shiftDate(d, { days: -1 }), addMonths = (ym, months) => shiftDate(`${ym}-01`, { months }).slice(0, 7);
  const lastDay = (ym) => dayBefore(`${addMonths(ym, 1)}-01`), monthOf = (pts, ym) => over(pts, dayBefore(`${ym}-01`), lastDay(ym));

  // ---- your rival ----
  // One line per month, newest first. Both sides are measured over the same days. Funds and members of Congress are estimates
  // with a likely range: landing inside it is too close to call. Only finished months count for the score, the last three of them.
  function duelOf(rival, pts) {
    let list = (rival.months || []).map(m => ({ m: m.m, from: dayBefore(`${m.m}-01`), to: m.to, until: m.to, them: Number(m.est), low: Number(m.low), high: Number(m.high) }));
    if (rival.series?.length) {
      const until = rival.series.at(-1)[0];   // older weeks have one point each, so a month is over once their line goes past its end
      list = [-3, -2, -1, 0].map(k => addMonths(until.slice(0, 7), k)).map(m => ({ m, x: monthOf(rival.series, m) })).filter(e => e.x).map(({ m, x }) => ({ m, from: x.from, to: x.to, until, them: x.p }));
    }
    const months = list.map(e => {
      const you = over(pts, e.from, e.to); if (!you) return null;
      const est = Number.isFinite(e.low), gap = r1(you.p) - r1(e.them);
      return { ...e, est, you: you.p, done: e.m < NOW && e.until >= monthOf(pts, e.m)?.to, result: est ? (you.p > e.high ? 'win' : you.p < e.low ? 'loss' : 'even') : gap > 0 ? 'win' : gap < 0 ? 'loss' : 'even' };
    }).filter(Boolean).sort((a, b) => b.m.localeCompare(a.m));
    const done = months.filter(e => e.done).slice(0, 3), n = (r) => done.filter(e => e.result === r).length;
    return { months: [...months.filter(e => !e.done).slice(0, 1), ...done], last: done[0] || null, won: n('win'), lost: n('loss'), even: n('even') };
  }
  async function measure() {
    const rival = S.data.rival, id = S.uid, key = tradesKey(); Object.assign(S, { duel: null, measured: key });
    if (!rival || rival.why || window.isExamplePortfolio()) return paint();
    const line = await ownLine(); if (S.uid !== id || S.data.rival !== rival || S.measured !== key) return;
    S.duel = line ? duelOf(rival, line.pts) : { months: [], last: null, why: state.transactions.length ? 'noprice' : 'none' }; paint();
  }
  // The trades changed since the months were worked out.
  const recheck = () => { if (S.data.rival && S.measured !== tradesKey()) measure(); };
  // kind: member (key: a username), fund or congress (key: as in the Arena), or null for no rival.
  async function setRival(kind, key = null) {
    const { data, error } = await rpc('set_rival', { p_kind: kind, p_key: key });
    if (error) throw new Error(error.code === 'P0001' && error.hint ? error.hint : 'That didn’t save. Check your connection and try again.');
    S.data = { ...S.data, rival: data || null }; measure();
  }
  // The newest finished month, while it's news: it ended after this rival was picked.
  const news = () => { const d = S.duel?.last, r = S.data.rival; return d && lastDay(d.m) >= (r.since || '') ? d : null; };
  const RESULT = { win: (who, m) => `You beat ${who} in ${m}`, loss: (who, m) => `${who} won ${m}`, even: (who, m) => `${m} was too close to call` };

  // ---- the year card: from mid-December ("so far") to the end of January ----
  // It needs at least one trade with a date.
  function yearNow() { const [y, m, d] = TODAY_STR.split('-').map(Number); return m === 12 && d >= 10 ? { year: y, done: false } : m === 1 ? { year: y - 1, done: true } : null; }
  const yearOn = () => viewTransactions('all').some(t => t.date) ? yearNow() : null;

  // ---- the next celebration's gift: its name and box, when it opens, and its Coins. Lunar New Year stays a surprise until its first day. ----
  function ahead() {
    const n = S.data.gift; if (!n) return null; const id = n.id === 'lunar' ? '' : n.id;
    return { name: `${id ? seasonName(id) : 'Surprise'} gift`, box: `${giftBox(id)}-s`, day: monthDay(n.from), until: monthDay(n.to), when: n.days === 1 ? 'tomorrow' : `in ${fmtCount(n.days)} days`, coins: n.coins };
  }

  // ---- Foo's card on You: the one thing worth doing now, the next gift, and what you're closest to unlocking ----
  const seen = () => { try { return JSON.parse(localStorage.getItem(SEEN)) || []; } catch { return []; } };
  const see = (key) => { if (!seen().includes(key)) try { localStorage.setItem(SEEN, JSON.stringify([...seen(), key].slice(-24))); } catch { /* storage is off */ } };
  const standing = (p) => p.place > p.cut ? `${p.place - p.cut === 1 ? 'One more place' : `${fmtCount(p.place - p.cut)} more places`} to go` : `You’re in ${p.share >= 100 ? 'the Coins' : topPart(p.share)}`;
  function headline() {
    const { prize, check: c } = S.data, p = SHOW_RANKS && prize, year = yearOn(), key = year && `year-${year.year}-${year.done}`, d = news();
    const card = year && ['year', year.done ? `Your ${year.year} in Folio is ready` : `Your ${year.year} in Folio, so far`, 'The best of your year and your Foo on one card.', 'See it'];
    if (card && !seen().includes(key)) return card;
    if (c && !c.done) return ['check', `Your ${fullMonth(c.month)} check-in`, `Confirm what you own and see your month.${c.coins ? ` +${fmtCount(c.coins)} Coins.` : ''}`, 'Check in'];
    if (d && Number(TODAY_STR.slice(8)) <= 14 && d.m === addMonths(NOW, -1) && !seen().includes(`rival-${d.m}`)) return ['rival', escapeHtml(RESULT[d.result](S.data.rival.name, fullMonth(d.m))), `${signPct(d.you)} for you, ${d.est ? '≈' : ''}${signPct(d.them)} for them. A new month is on.`, 'See it'];
    if (card) return [...card, true];   // opened before
    if (p?.place) return ['board', standing(p), p.place <= p.cut ? `Finish ${fullMonth(p.month)} there for ${fmtCount(p.coins)} Coins. ${capital(timeLeft(Date.parse(p.ends)))}.` : `${capital(boardPart(p.share))} gets ${fmtCount(p.coins)} Coins. ${timeLeft(Date.parse(p.ends))}.`, 'Leaderboard'];
    if (p) return ['board', `Win ${fmtCount(p.coins)} Coins a month`, `They go to ${boardPart(p.share)}${p.starts ? `, starting ${monthDay(p.starts)}` : ''}.`, 'See how'];
    return null;
  }
  function draw() {
    const el = $('ov-foo'), on = (trackAuthKnown ? me() : maybeSignedIn()) && state.transactions.length > 0 && !window.isExamplePortfolio();
    el.classList.toggle('hidden', !on); if (!on || state.activeTab !== 'you') return;
    if (S.uid === me() && !S.asked) findNext();
    recheck();
    const R = window.folioWeek, wait = '<span class="ovf-wait fx-skel" aria-hidden="true"></span>';
    if (!S.at) { el.classList.toggle('is-week', Boolean(R.open())); if (!el.childElementCount) el.innerHTML = wait; return; }
    const w = R.now(), moment = R.moments()[0], foo = `<button type="button" data-page="avatar" class="ovf-foo" title="Dress up your Foo" aria-label="Dress up your Foo">${avatarImg('@me', 'w-full h-full')}</button>`;
    const html = (moment ? R.strip(moment) : '') + (w === 'wait' ? wait + window.folioRecap.strip() : w ? R.card(w, weekRows(), foo) : foo + monthCard());
    el.classList.toggle('is-week', Boolean(w)); el.setAttribute('aria-label', w ? 'Your week' : 'Your month and your Foo');
    if (el.dataset.now !== html) { el.innerHTML = html; el.dataset.now = html; if (w && w !== 'wait') R.wire(el, w); }
    if (w && w !== 'wait') R.goTo(el);
    if (moment) R.party(el, moment);
  }
  function monthCard() {
    const h = headline(), p = SHOW_RANKS && S.data.prize, l = SHOW_RANKS && S.data.local, g = ahead(), x = S.next, facts = [
      p?.place && h?.[0] !== 'board' ? `<button type="button" data-month="board" class="ovf-fact"><img src="${giftPic('board-s')}" alt="" width="40" height="40" /><span><b><span class="hidden sm:inline">Leaderboard: </span>#${fmtCount(p.place)}<span class="sm:hidden"> this month</span></b><small>${p.place > p.cut ? `${p.place - p.cut === 1 ? 'One place' : `${fmtCount(p.place - p.cut)} places`} from` : 'In line for'} ${fmtCount(p.coins)} Coins</small></span></button>` : '',
      l?.place ? `<button type="button" data-month="local" class="ovf-fact"><img src="${giftPic('item-neck-blue_ribbon')}" alt="" width="40" height="40" /><span><b>#${fmtCount(l.place)} ${homeIn(l.area)}</b><small>${l.place === 1 ? 'In line for the ribbon' : 'Blue ribbon race'}</small></span></button>` : '',
      x ? `<a href="#/item/${escapeHtml(x.slot)}/${escapeHtml(x.id)}" class="ovf-fact"><span class="av-pic" style="${x.style}"></span><span><b>${escapeHtml(x.name)}</b><span class="av-bar" role="progressbar" aria-valuenow="${Math.round(x.pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="${escapeHtml(x.name)}"><i style="width:${Math.max(4, Math.min(100, x.pct))}%"></i></span><small>${escapeHtml(x.left)}</small></span></a>` : '',
      g ? `<button type="button" data-page="coins-guide" class="ovf-fact ovf-gift"><img src="${giftPic(g.box)}" alt="" width="40" height="40" /><span><b>${g.name}</b><small>${capital(g.when)} · ${g.day}</small></span></button>` : ''].join('');
    return `${h ? `<div class="ovf-say"><b>${h[1]}</b><span>${h[2]}</span></div><button type="button" data-month="${h[0]}" class="btn btn-main ovf-go">${h[3]}</button>` : '<div class="ovf-say"><b>Next for your Foo</b><span>Badges and Cred unlock more.</span></div>'}${facts ? `<div class="ovf-facts">${facts}</div>` : ''}`;
  }
  // The rows under the weekly recap: what's waiting to be done, their place, the next item and the next gift.
  function weekRows() {
    const h = headline(), p = SHOW_RANKS && S.data.prize, l = SHOW_RANKS && S.data.local, g = ahead(), x = S.next, todo = h && h[0] !== 'board' ? [h[1], `<span class="fx-link">${h[3]}</span>`, `data-month="${h[0]}"`] : null;
    return [h?.[4] ? null : todo, p ? ['Leaderboard', p.place ? `#${fmtCount(p.place)}` : `Win ${fmtCount(p.coins)} Coins`, 'data-month="board"'] : null, l?.place ? ['Blue ribbon race', `#${fmtCount(l.place)} ${homeIn(l.area)}`, 'data-month="local"'] : null,
      x ? ['Next for your Foo', escapeHtml(`${x.name}, ${x.left[0].toLowerCase()}${x.left.slice(1)}`), `href="#/item/${escapeHtml(x.slot)}/${escapeHtml(x.id)}"`, true] : null,
      g ? [g.name, capital(g.when), 'data-page="coins-guide"'] : null, h?.[4] ? todo : null].filter(Boolean);
  }
  // What they're closest to unlocking. Only looked up for that card, and again when their items or badges change.
  async function findNext() {
    const turn = S.asked = `${me()}|${Math.random()}`, x = me() && await window.folioAvatars.nearest().catch(() => null);
    if (turn === S.asked && x) { S.next = x; draw(); } else if (turn === S.asked && !x) S.asked = '';
  }
  const changed = () => { S.asked = ''; if (state.activeTab === 'you') draw(); };

  // ---- the same things as a short list, for the Coins pages ----
  function rows() {
    const { prize: p, check: c } = S.data, g = ahead(), day = me() && window.folioFirsts.daily(), f = window.folioFriends.coins(), li = (pic, title, text, coins, act, label) => `<li><img src="${giftPic(pic)}" alt="" width="36" height="36" /><span class="min-w-0 flex-1"><b>${title}</b><span class="block fx-muted">${text}</span></span>${coins ? `<span class="cg-amt">+${fmtCount(coins)}</span>` : ''}${label ? `<button type="button" data-month="${act}" class="btn btn-sm">${label}</button>` : ''}</li>`;
    const list = [day?.coins ? li('coin-s', 'Daily Coins', day.done ? 'You have today’s. There’s more tomorrow.' : 'Free, once a day. Also on Home.', day.coins, 'daily', day.done ? '' : 'Collect') : '', p && me() ? li('board-s', 'Leaderboard', p.place ? `${SHOW_RANKS ? `You’re #${fmtCount(p.place)} of ${fmtCount(p.total)}. ` : ''}${p.place <= p.cut ? `${SHOW_RANKS ? 'Stay' : 'You’re'} ${p.share >= 100 ? 'on the board' : `in ${topPart(p.share)}`}${SHOW_RANKS ? '' : '. Stay there'} until ${fullMonth(p.month)} ends.` : `${standing(p)}.`}` : `${p.starts ? 'The first month is' : 'Finish'} ${fullMonth(p.month)}${p.starts ? '' : p.share >= 100 ? ' on the board' : ` in ${topPart(p.share)}`}.`, p.coins, 'board', 'See it') : '',
      c?.coins ? li('coin-s', 'Check-in', c.done ? `Done for ${fullMonth(c.month)}.${c.run > 1 ? ` ${fmtCount(c.run)} months in a row.` : ''}` : 'Confirm what you own and see your month.', c.coins, 'check', c.done ? '' : 'Check in') : '',
      f && me() ? li('friend-s', 'Bring a friend', 'For each friend who joins with your link and adds a first stock. They get the same.', f, 'friend', 'Get my link') : '',
      g ? li(g.box, g.name, `Opens ${g.when}. Log in at least once from ${g.day} to ${g.until} to get ${g.coins ? 'Coins and ' : ''}things for your Foo.`, g.coins) : ''].join('');
    return list ? `<h3 class="sec-title">More Coins</h3><ul class="fs-list">${list}</ul>` : '';
  }

  // ---- alerts: how last month went against your rival, and the last days of the prize ----
  function notices() {
    const d = news(), p = S.data.prize, list = [], who = S.data.rival?.name;
    if (d) list.push({ id: `rival-${d.m}-${S.data.rival.key || S.data.rival.username}`, tone: d.result === 'win' ? 'emerald' : 'sky', at: `${addMonths(d.m, 1)}-01`, title: RESULT[d.result](who, fullMonth(d.m)), desc: `${signPct(d.you)} for you, ${d.est ? 'about ' : ''}${signPct(d.them)} for them.`, actionTab: 'arena' });
    if (p && me() && p.total >= p.open_at && Date.parse(p.ends) - Date.now() < 3 * 864e5 && Date.parse(p.ends) > Date.now()) list.push({ id: `prize-${p.month}`, tone: 'amber', title: `${timeLeft(Date.parse(p.ends))} for ${fullMonth(p.month)}’s ${fmtCount(p.coins)} Coins`, desc: p.place ? `${SHOW_RANKS ? `You’re #${fmtCount(p.place)} of ${fmtCount(p.total)} on the leaderboard. ` : ''}${standing(p)}.` : `They go to ${boardPart(p.share)}.`, actionTab: SHOW_RANKS ? 'leaderboard' : 'coins-guide' });
    return list;
  }

  async function open(what, from) {
    if (what === 'board') return window.openBoard('returns', 'M');
    if (what === 'local') return window.openBoard('local');
    if (what === 'stock') return window.openStockModal(from.dataset.ticker);
    if (what === 'friend') return window.folioFriends.open();
    if (what === 'daily') return window.folioFirsts.collect();
    if (what === 'longer') return window.switchTab('performance');
    if (what === 'week-share') return window.openShareModal({ week: window.folioWeek.due() });
    if (what === 'week-done' || what === 'moment-done') { if (what === 'week-done') window.folioWeek.close(); else see(from.dataset.id); refresh(); return $('ov-foo').querySelector('button, a')?.focus({ preventScroll: true }); }
    if (what === 'rival') { const m = S.duel?.last?.m; if (m) see(`rival-${m}`); window.switchTab('arena'); return $('ar-rival')?.scrollIntoView({ block: 'center' }); }
    try { await needPage('month'); } catch { return window.showToast('That couldn’t load. Check your connection and try again.', 'error'); }
    if (what === 'check') return openCheckIn();
    if (what === 'review') return openWeekReview();
    const y = yearOn(); if (y) { see(`year-${y.year}-${y.done}`); openYearCard(y); draw(); }
  }
  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-month]'); if (b) open(b.dataset.month, b); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && me() && Date.now() - S.at > 10 * 60e3) load(); });
  return {
    auth(user) { if (user || state.activeTab === 'leaderboard') load(); else if (S.uid) reset(null); draw(); },
    load, draw, refresh, changed, open, rows, notices, setRival, recheck, seen, see, tradesKey, ownLine, over, monthOf, addMonths, dayBefore, yearNow, yearOn, standing,
    known: () => S.ok, ahead, prize: () => S.data.prize || null, check: () => S.data.check || null, rival: () => S.data.rival || null, duel: () => S.duel,
    checked(data) { S.data = { ...S.data, check: data }; paint(); }
  };
})();
