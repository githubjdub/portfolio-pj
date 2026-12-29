// ---- Foo's weekly recap and small celebrations, both on Foo's card on the Overview (17e-month.js draws the card) ----
// A recap looks back on one finished week, Monday to Friday. It's up from Saturday until Wednesday ends, or until it's closed.
// Celebrations reward patience, never a trade: a first dividend, a year with a stock, and a new high after a wait.
// Everything comes from this member's dated trades and real closing prices, worked out once a week in this browser and kept on
// this device.
window.folioWeek = (() => {
  const KEEP = 'folio_week', DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], SHOWN = 14; // days a celebration stays up
  const W = { facts: null, job: '', at: 0, party: '', up: false, go: false, review: null, asked: '' };   // up: asked for by the weekly email or notification. go: scroll to it once
  const $ = (id) => document.getElementById(id), M = () => window.folioMonth, plus = (d, days) => shiftDate(d, { days });
  const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay(), apart = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  const closedFor = (d) => getUSMarketHolidays(Number(d.slice(0, 4))).get(d) || '';

  // The Monday of the last finished week, and of the one to look back on: none on Thursdays and Fridays, unless they came for it.
  const last = (today = TODAY_STR) => plus(today, -5 - (weekday(today) + 1) % 7), due = (today = TODAY_STR) => !W.up && [4, 5].includes(weekday(today)) ? '' : last(today);
  const covered = (monday) => viewTransactions('all').some(t => t.date && t.date < plus(monday, 4));
  // The week whose recap is up: not closed, with a dated trade to go by.
  function open() { const monday = due(); return monday && (W.up || !M().seen().includes(`week-${monday}`)) && covered(monday) ? monday : ''; }
  // They came from the weekly email or notification: the recap is up again, closed before or not, and the page goes to it when that's where the link went.
  function show(go) { W.up = true; W.go = go; setTimeout(() => M().draw()); }
  function goTo(el) { if (!W.go) return; W.go = false; requestAnimationFrame(() => el.scrollIntoView({ block: 'center' })); }
  function close() { M().see(`week-${due()}`); W.up = false; }

  // Dated trades by ticker, oldest first, and buys before sells on the same day.
  function byTicker(tx) {
    const by = new Map();
    tx.filter(t => t.date && t.ticker).sort((a, b) => a.date.localeCompare(b.date) || (a.action === 'Sell') - (b.action === 'Sell'))
      .forEach(t => { const k = t.ticker.toUpperCase().trim(); by.has(k) ? by.get(k).push(t) : by.set(k, [t]); });
    return by;
  }
  // The week against the S&P 500, day by day, and the best holding among those owned all week. A first week counts from its
  // first trade (whole: false). Null when the trades don't cover any of it.
  function weekOf({ pts, prices, missing = [] }, by, monday) {
    const friday = plus(monday, 4), base = Math.max(0, pts.findLastIndex(x => x[0] < monday)), end = pts.findLastIndex(x => x[0] <= friday);
    if (end <= base || pts[end][0] < monday) return null;
    const rate = (a, b, k) => r2((pts[b][k] / pts[a][k] - 1) * 100), whole = pts[base][0] < monday;
    const days = DAYS.map((_, n) => { const d = plus(monday, n), i = pts.findIndex(x => x[0] === d); return i > base ? { d, p: rate(i - 1, i, 1), b: rate(i - 1, i, 2) } : { d }; });
    const moves = [...by].filter(([t, list]) => prices[t]?.bars && heldBefore(list, pts[base][0], true) > 1e-9 && heldBefore(list, friday, true) > 1e-9)
      .map(([t]) => ({ t, p: r2((closeOnOrBefore(prices[t].bars, pts[end][0]) / closeOnOrBefore(prices[t].bars, pts[base][0]) - 1) * 100) })).filter(x => Number.isFinite(x.p)).sort((a, b) => b.p - a.p);
    const without = missing.filter(t => heldBefore(by.get(t) || [], friday, true) > 1e-9);   // owned, but nobody has prices for it
    return { whole, from: whole ? monday : pts[base][0], p: rate(base, end, 1), b: rate(base, end, 2), days, best: moves.length > 1 ? moves[0] : null, worst: moves.length > 1 ? moves.at(-1) : null, without };
  }
  // The day this week that passed the last high, when that one was a month old or more. The first three months don't count.
  function highOf(pts, monday) {
    let top = pts[0]; for (const x of pts) { if (x[0] >= monday) break; if (x[1] >= top[1]) top = x; }
    const hit = pts.find(x => x[0] >= monday && x[0] <= plus(monday, 4) && x[1] > top[1] * 1.0001);
    return hit && apart(top[0], hit[0]) >= 30 && apart(pts[0][0], hit[0]) >= 90 ? { at: hit[0], last: top[0] } : null;
  }
  // The very first dividend these trades have earned, when it came this week or the week before. Only when every holding's
  // prices go back to its first trade, or an older one could be missing.
  function dividendOf({ pts, prices, missing }, by, monday) {
    if (missing.length || !by.size || apart([...by.values()].map(l => l[0].date).sort()[0], pts[0][0]) > 7) return null;
    let first = null;
    by.forEach((list, t) => (prices[t]?.dividends || []).forEach(x => { const n = heldBefore(list, x.date); if (n > 1e-9 && (!first || x.date < first.at)) first = { at: x.date, t, usd: r2(n * x.amount) }; }));
    return first && first.at >= plus(monday, -7) && first.at <= plus(monday, 6) ? first : null;
  }
  // Holdings owned without a break for 1, 5 or 10 years, reached in the last two weeks. Those reached together share one.
  function yearsOf(tx, today = TODAY_STR) {
    const undated = new Set(tx.filter(t => t.ticker && !t.date).map(t => t.ticker.toUpperCase().trim())), got = [];
    byTicker(tx).forEach((list, t) => {
      let held = 0, since = '';
      list.forEach(x => { const was = held; held = Math.max(0, held + (x.action === 'Sell' ? -1 : 1) * (Number(x.shares) || 0)); if (was < 1e-9 && held > 1e-9) since = x.date; });
      if (held > 1e-9 && !undated.has(t)) [10, 5, 1].forEach(n => { const at = shiftDate(since, { years: n }); if (at <= today && apart(at, today) < SHOWN) got.push({ n, t, at, since }); });
    });
    return [10, 5, 1].map(n => got.filter(x => x.n === n).sort((a, b) => b.at.localeCompare(a.at))).filter(l => l.length)
      .map(l => ({ n: l[0].n, at: l[0].at, since: l.every(x => x.since === l[0].since) ? l[0].since : '', names: l.map(x => x.t) }));
  }

  // ---- working it out, once per week and again when the trades change ----
  const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h, 31) + s.charCodeAt(i) | 0; return h.toString(36); };
  const mine = () => `${accountPlan.user?.id || ''}|${hash(M().tradesKey())}`;
  const kept = (who) => { try { const k = JSON.parse(localStorage.getItem(KEEP)); return k?.who === who && !(k.until < Date.now()) ? k : null; } catch { return null; } };
  function facts() {
    const who = mine(), monday = last();
    if (W.who !== who) Object.assign(W, { who, facts: kept(who), job: '', at: 0 });
    if (W.facts?.monday !== monday && !W.job && Date.now() - W.at > 60e3 && covered(monday)) work(who, monday);
    return W.facts;
  }
  async function work(who, monday) {
    const job = W.job = `${who}|${monday}`;
    await new Promise(ok => window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 2000 }) : setTimeout(ok, 300));
    const line = await M().ownLine(); if (W.job !== job) return;
    Object.assign(W, { job: '', at: Date.now() });
    if (line) {
      const by = byTicker(line.tx), friday = plus(monday, 4), all = !line.missing.length && (line.pts.at(-1)[0] >= friday || closedFor(friday));
      W.facts = { who, monday, week: weekOf(line, by, monday), high: highOf(line.pts, monday), div: dividendOf(line, by, monday), until: all ? null : Date.now() + 3 * 36e5 };   // a missing price is asked for again later
      try { localStorage.setItem(KEEP, JSON.stringify(W.facts)); } catch { /* storage is off */ }
    }
    M().refresh();
  }
  // ---- looking back: { week, done, n, need } from week_review(), or null before it has answered ----
  const review = (done) => supabaseClient.rpc('week_review', { p_done: done }).then(r => r, (error) => ({ error }));
  async function askReview() {
    const uid = accountPlan.user?.id || ''; if (!uid || W.asked === uid) return; Object.assign(W, { asked: uid, review: null });
    const { data } = await review(false); if (W.asked === uid && data) { W.review = data; M().draw(); }
  }
  async function reviewed() { const x = await review(true); if (x.data) { W.review = x.data; M().draw(); queueBadgeRefresh(); } return x; }
  // The recap to show now: the week, 'wait' while it's being worked out the first time, or null.
  function now() {
    const monday = open(), f = monday && facts(); if (!monday) return null;
    return f?.monday === monday ? f.week && { monday, ...f.week } : W.job ? 'wait' : null;
  }

  // ---- the recap ----
  // How the week reads, and what Foo holds up for it. A week behind is told kindly, with the number as it was.
  function says({ p, b }) {
    const gap = p - b;
    if (Math.abs(p) < .25 && Math.abs(gap) < .25) return { pic: 'cocoa', title: 'A quiet week' };
    if (gap >= .05) return { pic: 'trophy_gold', ahead: true, title: `${fmtPoints(gap)} ahead` };
    return p >= .05 ? { pic: 'desk_plant', title: `Up ${p.toFixed(1)}%` } : { pic: 'teddy', down: true, title: `Down ${Math.abs(p).toFixed(1)}%` };
  }
  const itemPic = (id) => `<img src="avatar/items/one/hand-${id}.webp?v=18" alt="" width="40" height="40" decoding="async" />`;
  const both = (x) => `<span class="whitespace-nowrap">You ${signPct(x.p, 2)},</span> <span class="whitespace-nowrap">S&amp;P 500 ${signPct(x.b, 2)}</span>`;
  const names = (l) => l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more` : l.length === 3 ? `${l[0]}, ${l[1]} and ${l[2]}` : l.join(' and ');
  function days(w) {
    const top = Math.max(.75, ...w.days.map(x => Math.abs(x.p || 0)));   // small days keep their size, so a quiet week looks quiet
    return `<div class="wk-bars" role="img" aria-label="${w.days.map((x, i) => `${DAYS[i]} ${x.p == null ? 'no return' : signPct(x.p, 2)}`).join(', ')}">${w.days.map((x, i) => `<div class="wk-day" data-i="${i}"><span>${x.p == null ? `<em>${closedFor(x.d) ? 'Closed' : '–'}</em>` : `<i class="${x.p >= 0 ? 'is-up' : 'is-down'}" style="--h:${Math.max(4, Math.abs(x.p) / top * 44).toFixed(1)}%"></i>`}</span>${DAYS[i].slice(0, 3)}</div>`).join('')}</div>`;
  }
  // rows: [label, value, attributes, link] from the month: what to do next, their place, the next item, the next gift.
  function card(w, rows, foo) {
    askReview(); const r = W.review, s = says(w), list = [...(w.best ? [[w.best.p >= 0 ? 'Best holding' : 'Held up best', `${escapeHtml(w.best.t)} <span class="${w.best.p >= 0 ? 'fx-up' : ''}">${signPct(w.best.p)}</span>`, `data-month="stock" data-ticker="${escapeHtml(w.best.t)}"`]] : []), ...(w.without.length ? [['Left out, no prices', escapeHtml(names(w.without)), 'data-page="transactions"']] : []), ...rows];
    const done = r?.done && r.week === w.monday, back = r ? `<button type="button" data-month="review" class="btn${done ? '' : ' btn-main'}">${done ? 'Week reviewed ✓' : 'Review my week'}</button>` : '', lead = back && !done ? '' : ' btn-main';
    const acts = back + (w.whole ? `${s.down ? `<button type="button" data-month="longer" class="btn${lead}">See the longer view</button>` : ''}${s.down && back ? '' : `<button type="button" data-month="week-share" class="btn${s.down ? '' : lead}">Share my week</button>`}` : '');   // a first week has neither yet
    return `<div class="wk-top"><span class="wk-foo${s.ahead ? ' is-ahead' : ''}">${foo}${itemPic(s.pic)}</span><div class="wk-say"><small>${w.whole ? 'Your week' : 'Your first week'}, ${weekSpan(w.from, w.days[4].d)}</small><b>${s.title}</b><span>${both(w)}</span></div></div>
      ${days(w)}<div class="wk-rows">${list.map(([label, value, attrs, link]) => `<${link ? 'a' : 'button type="button"'} ${attrs}><span>${label}</span><b>${value}</b></${link ? 'a' : 'button'}>`).join('')}</div>
      <div class="wk-acts">${acts}</div>${window.folioRecap.strip()}
      <button type="button" data-month="week-done" class="wk-x" aria-label="Close this recap" title="Close this recap">×</button>`;
  }
  // After the card is on the page: a small card with each day's numbers under the pointer or a tap.
  function wire(el, w) {
    const box = el.querySelector('.wk-bars'); if (!box) return;
    rowTip(box, '.wk-day', (d) => { const i = Number(d.dataset.i), x = w.days[i], off = closedFor(x.d); return `<div class="font-semibold text-white">${DAYS[i]}, ${nearDay(x.d)}</div><div class="text-slate-300 mt-0.5">${x.p != null ? both(x) : off ? `Closed for ${off}` : x.d < w.from ? 'Before your first trade' : 'No return'}</div>`; }, { tap: true });
  }

  // ---- small celebrations, newest first ----
  function moments() {
    const { high, div } = facts() || {}, list = [];
    if (div) list.push({ id: 'dividend', at: div.at, pic: 'sapling', title: 'Your first dividend on Folio', text: `${escapeHtml(div.t)} is paying you ${fmtUSD(div.usd)}. It usually arrives within a few weeks.`, go: 'data-page="dividends"' });
    if (high) list.push({ id: `high-${high.at}`, at: high.at, pic: 'party_popper', title: 'A new high', text: `On ${nearDay(high.at)} your return passed its last high, from ${nearDay(high.last)}.`, go: 'data-page="performance"' });
    yearsOf(viewTransactions('all')).forEach(y => {
      const who = escapeHtml(names(y.names)), one = y.names.length === 1;
      list.push({ id: `held-${y.n}-${y.at}`, at: y.at, pic: 'candle_cake', title: `${y.n === 1 ? 'One year' : `${y.n} years`} with ${who}`, text: y.since ? `Held since ${nearDay(y.since)}.` : 'Held the whole time.', go: one ? `data-month="stock" data-ticker="${who}"` : 'data-page="transactions"' });
    });
    const gone = M().seen(); return list.filter(x => apart(x.at, TODAY_STR) < SHOWN && !gone.includes(x.id)).sort((a, b) => b.at.localeCompare(a.at));
  }
  const strip = (m) => `<div class="wk-moment">${itemPic(m.pic)}<button type="button" ${m.go}><b>${m.title}</b><span>${m.text}</span></button><button type="button" data-month="moment-done" data-id="${m.id}" class="wk-x" aria-label="Close" title="Close">×</button></div>`;
  // A little confetti over the card, once for each celebration, when it's on screen. Not where less motion is wanted.
  function party(el, { id }) {
    const key = `party-${id}`; if (W.party === key || M().seen().includes(key) || !window.folioAvatars.canMove()) return;
    W.party = key; const colors = ['#34d399', '#fbbf24', '#7dd3fc', '#f9a8d4', '#a78bfa'], any = (a, b) => (a + Math.random() * (b - a)).toFixed(0);
    new IntersectionObserver((seen, watch) => {
      if (!seen.some(x => x.isIntersecting)) return; watch.disconnect(); M().see(key);
      const r = el.getBoundingClientRect(), box = document.createElement('div'); box.className = 'wk-party'; box.setAttribute('aria-hidden', 'true');
      box.style.cssText = `left:${r.left + scrollX}px;top:${r.top + scrollY}px;width:${r.width}px;height:${r.height}px`;
      box.innerHTML = Array.from({ length: 30 }, (_, i) => `<i style="left:${any(2, 97)}%;background:${colors[i % 5]};--drift:${any(-40, 40)}px;--turn:${any(180, 700)}deg;--drop:${r.height.toFixed(0)}px;animation-delay:${any(0, 700)}ms;animation-duration:${any(1500, 2600)}ms"></i>`).join('');
      document.body.append(box); setTimeout(() => box.remove(), 3600);
    }, { threshold: .5 }).observe(el);
  }

  // ---- the same news in Alerts ----
  function notices() {
    if (!M().known() || !accountPlan.user || window.isExamplePortfolio()) return [];
    const w = now(), list = moments().map(m => ({ id: m.id, tone: 'emerald', at: m.at, title: m.title, desc: m.text, actionTab: 'you' }));
    if (w && w !== 'wait') { const s = says(w); list.push({ id: `week-${w.monday}`, tone: s.ahead ? 'emerald' : 'sky', at: w.days[4].d, title: s.ahead ? `Your week: ${s.title} of the S&P 500` : `Your week: ${s.title[0].toLowerCase()}${s.title.slice(1)}`, desc: `You ${signPct(w.p, 2)}, S&P 500 ${signPct(w.b, 2)}, ${weekSpan(w.from, w.days[4].d)}.`, actionTab: 'you' }); }
    return list;
  }
  return { reviewed, last, due, open, show, wanted: () => W.up, goTo, close, now, card, wire, moments, strip, party, notices, byTicker, weekOf, highOf, dividendOf, yearsOf };
})();
