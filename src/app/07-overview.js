// =========================================================================
// 5. TAB RENDERERS
// =========================================================================
let accountActivity = []; // admin changes to the signed-in account, from my_account_activity()
function computeNotifications(pData) {
  const alerts = [];
  // Trade alerts from the filing job. folioCI loads later in the page.
  if (window.folioCI) alerts.push(...window.folioCI.notifications());
  // Notices about the member rather than their stocks
  const you = (list) => alerts.push(...list.map(a => ({ kind: 'you', ...a })));
  // A gift waiting to be opened, and people who just started following them
  if (window.folioGifts) you(window.folioGifts.notices());
  if (window.folioFollowers) you(window.folioFollowers.notices());
  // New things for this member's Foo, waiting to be collected
  if (window.folioAvatars) you(window.folioAvatars.notices());
  // Last month against their rival, and the last days of the leaderboard's Coins
  if (window.folioMonth) you(window.folioMonth.notices());
  // Foo's weekly recap and small celebrations
  if (window.folioWeek) you(window.folioWeek.notices());
  // Insider alerts became free
  if (window.folioTell) you(window.folioTell.notices());
  // Free Pro: when it ends and how to keep it
  // promoInfo lives with the account code; the engine tests load this part on its own.
  const promo = typeof promoInfo === 'function' ? promoInfo() : {};
  if (promo.active) {
    const soon = promo.daysLeft <= 7;
    alerts.push({ kind: 'you', id: `promo-${promo.until.slice(0, 10)}${soon ? '-soon' : ''}`, tone: soon ? 'amber' : 'emerald',
      title: soon ? `Your free Pro ends ${promo.daysLeft <= 1 ? 'tomorrow' : `in ${promo.daysLeft} days`}` : `You have Pro free until ${promo.date}`,
      desc: `To keep Pro after ${promo.date}, subscribe for ${PRO_PRICE.month.price}/month or ${PRO_PRICE.year.price}/year before then. Your first payment is on ${promo.date}. Otherwise you go back to Free and nothing is charged.`,
      actionTab: 'membership' });
  } else if (promo.ended) {
    alerts.push({ kind: 'you', id: `promo-ended-${promo.until.slice(0, 10)}`, tone: 'amber', at: promo.until, title: `Your free Pro ended on ${promo.date}`,
      desc: `You're on the Free plan now. Keep Pro for ${PRO_PRICE.month.price}/month or ${PRO_PRICE.year.price}/year from Membership.`, actionTab: 'membership' });
  }
  // 0. Changes the Folio team made to this account, newest first
  accountActivity.slice(0, 10).forEach(a => {
    const d = a.detail || {};
    const when = fmtShortDate(a.created_at);
    const note = d.note ? ` Note from the team: “${d.note}”` : '';
    if (a.action === 'set_plan') {
      alerts.push({ kind: 'you', id: `team-${a.id}`, tone: 'sky', at: a.created_at, title: `The Folio team changed your plan to ${d.to === 'pro' ? 'Pro' : 'Free'}`, desc: `${when}.${note}`, actionTab: 'membership' });
    } else if (a.action === 'moderate_profile') {
      const what = (d.cleared || []).map(f => ({ bio: 'bio', links: 'social links' })[f] || 'display name');
      const title = what.length ? `The Folio team removed your ${what.join(' and ')}` : 'The Folio team made your profile private';
      alerts.push({ kind: 'you', id: `team-${a.id}`, tone: 'amber', at: a.created_at, title, desc: `${when}. It didn't meet Folio's community rules${what.length && d.made_private ? ', and your profile is now private' : ''}. You can update your profile any time.${note}`, actionTab: 'profile' });
    } else if (a.action === 'remove_comment') {
      alerts.push({ kind: 'you', id: `team-${a.id}`, tone: 'amber', at: a.created_at, title: 'The Folio team removed your comment', desc: `${when}. It didn't meet Folio's community rules${d.text ? `: “${d.text}”` : ''}.${note}`, actionTab: 'home' });
    } else if (a.action === 'stop_messages' || a.action === 'allow_messages') {
      const off = a.action === 'stop_messages';
      alerts.push({ kind: 'you', id: `team-${a.id}`, tone: off ? 'amber' : 'sky', at: a.created_at, title: `The Folio team turned your messages ${off ? 'off' : 'back on'}`, desc: `${when}.${off ? ' Someone reported a message that didn’t meet Folio’s community rules. If you think that’s a mistake, tell us.' : ' You can write to people again.'}${note}`, actionTab: 'inbox' });
    } else if (a.action === 'close_syndicate' || a.action === 'open_syndicate') {
      const shut = a.action === 'close_syndicate';
      alerts.push({ kind: 'you', id: `team-${a.id}`, tone: shut ? 'amber' : 'sky', at: a.created_at, title: `The Folio team ${shut ? 'closed' : 'reopened'} ${d.name || 'your syndicate'}`, desc: `${when}.${shut ? ' It didn’t follow the house rules. If you think that’s a mistake, tell us.' : ' Everything is still there.'}${note}`, actionTab: 'syndicate' });
    } else if (a.action === 'set_username') {
      alerts.push({ kind: 'you', id: `team-${a.id}`, tone: 'sky', at: a.created_at, title: `The Folio team changed your username to @${d.to}`, desc: `${when}.${note}`, actionTab: 'profile' });
    } else if (a.action === 'edit_portfolio') {
      const n = Number(d.trades_after);
      alerts.push({ kind: 'you', id: `team-${a.id}`, tone: 'sky', at: a.created_at, title: 'The Folio team updated your saved trades', desc: `${when}${Number.isFinite(n) ? ` · ${fmtCount(n)} trade${n === 1 ? '' : 's'} saved` : ''}. Reload your portfolio to see them.${note}`, actionTab: 'transactions' });
    }
  });
  // 1. Watchlist target hits
  state.watchlist.forEach(w => {
    const meta = getMeta(w.ticker);
    if (w.targetPrice > 0 && meta.live && meta.price <= w.targetPrice) {
      alerts.push({
        id: `wl-hit-${w.ticker}`,
        tone: 'emerald',
        title: `${w.ticker} is at your buy price (${fmtPx(w.targetPrice)})`,
        desc: `It’s ${fmtPx(meta.price)} now. The buy price on your watchlist is ${fmtPx(w.targetPrice)}.`,
        actionTab: 'watchlist',
        ticker: w.ticker
      });
    }
  });
  state.watchlist.forEach(w => {
    const meta = getMeta(w.ticker);
    if (w.alertAbove > 0 && meta.live && meta.price >= w.alertAbove) {
      alerts.push({
        id: `wl-high-${w.ticker}`,
        tone: 'amber',
        title: `${w.ticker} rose to your alert price (${fmtPx(w.alertAbove)})`,
        desc: `Current quote ${fmtPx(meta.price)} is at or above the price you set.`,
        actionTab: 'watchlist',
        ticker: w.ticker
      });
    }
  });
  // 2. Tax-loss harvest candidates
  const losing = pData.taxLots.filter(l => l.pnl < -100);
  if (losing.length) {
    const totLoss = Math.abs(losing.reduce((s, l) => s + l.pnl, 0));
    alerts.push({
      id: `tlh-${losing.length}`,
      tone: 'amber',
      title: `${losing.length} purchase${losing.length === 1 ? '' : 's'} down over $100 could lower your taxes`,
      desc: `Selling could cancel out up to ${fmtUSD(totLoss)} of gains. See how much tax that saves in Tax losses.`,
      actionTab: 'tax-harvester'
    });
  }
  // 3. Concentration alert
  const top = [...pData.selectedOpen].sort((a, b) => b.weight - a.weight)[0];
  if (top && top.weight > 28 && top.sector !== 'Funds / ETFs' && pData.selectedOpen.length > 1) {
    alerts.push({
      id: `conc-${top.ticker}`,
      ticker: top.ticker,
      tone: 'sky',
      title: `${top.ticker} is ${top.weight.toFixed(1)}% of your portfolio`,
      desc: `One holding moves the whole total when it’s this big. Diversification shows how your money is spread, with a rebalance planner.`,
      actionTab: 'structure'
    });
  }
  // 4. Dividend event alert
  if (pData.dividendEvents.length) {
    const latest = pData.dividendEvents[0];
    alerts.push({
      id: `div-${latest.ticker}-${latest.payDate}`,
      ticker: latest.ticker,
      tone: 'emerald',
      at: latest.exDate,
      title: `Recent dividend: ${latest.ticker} paid ${fmtUSD(latest.amount)}`,
      desc: `${fmtNum(latest.shares)} shares at $${latest.rate.toFixed(2)} each, ex-dividend ${fullDate(latest.exDate)}${latest.estimated ? ' (estimated)' : ''}.`,
      actionTab: 'dividends'
    });
  }
  return datedAlerts(alerts.map(a => a.kind ? a : { ...a, kind: 'stocks' }));
}

// Every alert gets a date. Events carry their own (a filing, a dividend, a team change); alerts about an
// ongoing condition (a price target hit, losses to harvest) are dated from when Folio first showed them.
function datedAlerts(alerts) {
  const now = new Date().toISOString();
  let added = false;
  alerts.forEach(a => {
    if (a.at) return;
    if (!state.alertSeen[a.id]) { state.alertSeen[a.id] = now; added = true; }
    a.at = state.alertSeen[a.id];
    a.ongoing = true;
  });
  // Alerts read before read times were kept start their 2 weeks now.
  alerts.forEach(a => { if (state.readAlerts.has(a.id) && !state.alertReadAt[a.id]) { state.alertReadAt[a.id] = now; added = true; } });
  // Forget conditions that went away more than 90 days ago, and the read and removed marks that went with them.
  const live = new Set(alerts.map(a => a.id)), cutoff = Date.now() - 90 * 86400000;
  [state.alertSeen, state.alertReadAt, state.dismissedAlerts].forEach(map => Object.keys(map).forEach(id => {
    if (!live.has(id) && new Date(map[id]) < cutoff) { delete map[id]; added = true; }
  }));
  [...state.readAlerts].forEach(id => { if (!live.has(id) && !state.alertReadAt[id]) { state.readAlerts.delete(id); added = true; } });
  if (added) setTimeout(() => StorageEngine.save(), 0);
  return alerts.filter(a => !alertExpired(a)).sort((x, y) => alertTime(y) - alertTime(x));   // newest first
}
// A date without a time is read as that local day.
const alertTime = (a) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(a.at) ? `${a.at}T12:00:00` : a.at).getTime() || 0;

// Alerts clear themselves: read ones 2 weeks after they were read, unread ones 4 weeks after they arrived.
// Account notices (the Folio team, free Pro) stay until the member removes them.
const ALERT_READ_DAYS = 14, ALERT_UNREAD_DAYS = 28;
const isAccountNotice = (a) => /^(team|promo)-/.test(a.id);
// Alerts removed in the last few seconds, hidden while their Undo is on screen.
const pendingRemoval = new Set();
function alertExpired(a, now = Date.now()) {
  if (state.dismissedAlerts[a.id] || pendingRemoval.has(a.id)) return true;
  if (isAccountNotice(a)) return false;
  const day = 86400000, readAt = state.alertReadAt[a.id];
  if (readAt && state.readAlerts.has(a.id)) return now - new Date(readAt).getTime() > ALERT_READ_DAYS * day;
  const at = alertTime(a);
  return at > 0 && now - at > ALERT_UNREAD_DAYS * day;
}
function markAlertRead(id, when) {
  state.readAlerts.add(id);
  if (!state.alertReadAt[id]) state.alertReadAt[id] = when || new Date().toISOString();
}

// When an alert happened, e.g. "Today · Dec 18", "Dec 4, 2026", or "Since Dec 15" for an ongoing condition.
// Date-only values are read as that local day.
function alertWhen(iso, ongoing = false) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const d = new Date(dateOnly ? iso + 'T12:00:00' : iso);
  if (Number.isNaN(d.getTime())) return { label: '', short: '', full: '' };
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  const full = dateOnly ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (ongoing) { const label = diff === 0 ? 'Since today' : `Since ${date}`; return { label, short: label, full }; }
  const rel = diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : diff > 1 && diff < 7 ? `${diff} days ago` : diff === -1 ? 'Tomorrow' : diff < -1 && diff > -7 ? `In ${-diff} days` : '';
  return { label: rel ? `${rel} · ${date}` : date, short: diff === 0 || diff === 1 || diff === -1 ? rel : date, full };
}

// Where a notice goes. The Inbox has what's addressed to the member: replies, their own price alerts, their week, their Foo, their
// plan. Trades in their stocks and by the people they follow come from the filing job ("ci-"), and those are news: the feed on Home.
const inInbox = (a) => !a.id.startsWith('ci-') || a.source === 'comment';
// What's new: a number on Inbox, a dot on Home.
let unreadNow = { inbox: 0, home: 0 };
function renderNotifBadge(pData = computePortfolio()) {
  unreadNow = { inbox: window.folioDM.fresh() + window.folioSyndicate.fresh(), home: 0 };   // each conversation with something new counts once, and so does their syndicate
  computeNotifications(pData).forEach(a => { if (!state.readAlerts.has(a.id)) unreadNow[inInbox(a) ? 'inbox' : 'home']++; });
  document.querySelectorAll('[data-unread="inbox"]').forEach(badge => {
    badge.textContent = unreadNow.inbox > 99 ? '99+' : String(unreadNow.inbox);
    badge.classList.toggle('hidden', !unreadNow.inbox);
  });
  document.querySelectorAll('[data-home-new]').forEach(dot => dot.classList.toggle('hidden', !unreadNow.home));
}

// Today's move of what's still held, from live quotes. base stays 0 until a quote has come in.
const dayMove = (pData) => pData.selectedOpen.reduce((m, h) => {
  const q = getMeta(h.ticker); if (q.live && q.prevClose > 0) { m.pnl += h.shares * (q.price - q.prevClose); m.base += h.shares * q.prevClose; } return m;
}, { pnl: 0, base: 0 });
// "+$67.79 (+0.13%) today", or why it isn't there yet.
const todayText = (pData, { pnl, base } = dayMove(pData)) => base > 0 ? `${pnl > 0 ? '+' : ''}${fmtUSD(pnl)} (${fmtPct(pnl / base, true)}) today` : pData.selectedOpen.length ? state.pricesLate ? 'Live prices aren’t loading right now' : 'Waiting for live prices' : '';

function renderKPIs(pData) {
  const set = (id, v) => { document.getElementById(id).textContent = v; };
  const tone = (id, v, base) => { document.getElementById(id).className = `${base} ${v > 0 ? 'fx-up' : v < 0 ? 'fx-down' : 'text-slate-900 dark:text-white'}`; };
  const signed = (v) => `${v > 0 ? '+' : ''}${fmtUSD(v)}`;

  set('kpi-value-label', state.accountView === 'all' ? 'Total value' : `${accountById(state.accountView).name} value`);
  set('kpi-value', fmtUSD(pData.totalWithCash));
  const cashBtn = document.getElementById('kpi-cash'), c = pData.cash;
  const showCash = c.total > 0 || c.fromSales > 0;
  cashBtn.classList.toggle('hidden', !showCash);
  if (showCash) cashBtn.innerHTML = `<svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>${cashInTotal() ? 'Includes' : 'Plus'} ≈ ${escapeHtml(fmtUSD(c.total))} cash${cashInTotal() ? '' : ' (not counted)'}`;
  const { pnl: dayPnl, base: dayBase } = dayMove(pData);
  set('kpi-value-sub', todayText(pData));
  document.getElementById('kpi-value-sub').className = `text-[11px] ${dayBase > 0 ? 'font-mono ' : ''}mt-1 ${dayBase > 0 ? (dayPnl >= 0 ? 'fx-up' : 'fx-down') : 'fx-muted'}`;

  // The same number in the portfolio bar, for pages without the strip.
  document.getElementById('bar-value').innerHTML = `<span class="font-semibold text-slate-900 dark:text-white">${fmtUSD(pData.totalWithCash)}</span>${dayBase > 0 ? ` <span class="${dayPnl >= 0 ? 'fx-up' : 'fx-down'}">${fmtPct(dayPnl / dayBase, true)}<span class="max-[400px]:hidden"> today</span></span>` : ''}`;

  const noGain = !(pData.totalBuyCapital > 0) && pData.noCost.length > 0;   // nothing here has a cost yet
  set('kpi-gain', noGain ? '—' : signed(pData.investmentProfit));
  tone('kpi-gain', noGain ? 0 : pData.investmentProfit, 'text-lg sm:text-xl font-bold font-mono tracking-tight mt-1');
  set('kpi-gain-sub', pData.totalBuyCapital > 0 ? `${fmtPct(pData.totalReturnPct, true)} on what you paid${pData.noCost.length ? `, without ${andMore(pData.noCost, 2)}` : ''}` : noGain ? 'Add what you paid' : '');

  const income = pData.selectedOpen.reduce((s, h) => s + h.shares * h.annualDiv, 0);
  set('kpi-income', fmtUSD(income));
  set('kpi-income-sub', pData.totalSelectedMV > 0 ? `${fmtPct(income / pData.totalSelectedMV)} of value, estimated` : '');

  set('kpi-holdings-count', pData.selectedOpen.length);
  const usedAccounts = new Set(pData.openLots.map(l => l.account)).size;
  set('kpi-holdings-sub', usedAccounts > 1 ? `in ${usedAccounts} accounts` : '');
  const top = [...pData.selectedOpen].sort((a, b) => b.weight - a.weight)[0];
  const top5 = [...pData.selectedOpen].sort((a, b) => b.weight - a.weight).slice(0, 5).reduce((s, h) => s + h.weight, 0);
  document.getElementById('kpi-largest').parentElement.classList.toggle('hidden', pData.selectedOpen.length <= 5);   // five or fewer always make up 100%
  set('kpi-largest', top ? `${top5.toFixed(1)}%` : '—');
  set('kpi-largest-sub', top ? `Biggest: ${top.ticker} at ${top.weight.toFixed(1)}%` : '');

  renderNotifBadge(pData);
  document.getElementById('btn-del-portfolio').classList.toggle('hidden', Object.keys(state.portfolios).length < 2);

  set('anat-mv', fmtUSD(pData.totalKnownMV));
  const left = document.getElementById('anat-left'), most = pData.noCost[0]; left.classList.toggle('hidden', !most);
  if (most) left.innerHTML = `Without purchases that have no price: ${escapeHtml(andMore(pData.noCost, 4))}. ${addCostHtml(most)}`;
  set('anat-total-ret', fmtPct(pData.totalReturnPct, true));
  set('anat-ann-ret', pData.annualizedReturnPct == null ? 'Shown after a year of dated history' : fmtPct(pData.annualizedReturnPct, true));
  set('anat-dividends', fmtUSD(pData.totalDivEarned));
  set('anat-div-label', state.settings.includeDividends ? `Dividends received${pData.dividendEvents.some(d => d.estimated) ? ' (partly estimated)' : ''}` : 'Dividends (left out in settings)');
  set('anat-buy-cap', fmtUSD(pData.totalBuyCapital));
  set('anat-sale-proc', fmtUSD(pData.totalSaleProceeds));
  set('anat-inv-profit', signed(pData.investmentProfit));
  set('ret-sync-note', `Your portfolio is worth ${fmtUSD(pData.totalWithCash)} today.`);
  renderAccountStrip();
}

// ---- Cash estimate window: per-account cash from sales, what buys spent, and corrections the member records.
const cashUi = { el: null, form: null, msg: '' };
function cashModalHtml() {
  const p = computePortfolio(null, 'all'), c = p.cash;
  const rows = state.accounts.map(a => ({ a, r: c.byAccount[a.id] })).filter(x => x.r || (x.a.cash || []).length);
  const fmtD = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const field = 'fx-input w-auto';
  const acctRow = ({ a, r }) => {
    r ||= { cash: 0, fromSales: 0, reused: 0, newMoney: 0, out: 0, added: 0 };
    const parts = [r.fromSales > 0 && `${fmtUSD(r.fromSales)} from sales`, r.reused > 0 && `${fmtUSD(r.reused)} spent on buys`, r.out > 0 && `${fmtUSD(r.out)} taken out`, r.added > 0 && `${fmtUSD(r.added)} added`].filter(Boolean);
    const moves = (a.cash || []).map((m, i) => ({ ...m, i })).sort((x, y) => y.d.localeCompare(x.d));
    const open = cashUi.form?.acct === a.id;
    return `<li class="py-3">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0"><div class="font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(a.name)}</div><div class="fx-muted mt-0.5">${parts.length ? parts.join(' · ') : 'No sales yet'}</div></div>
        <div class="text-right"><div class="font-mono font-bold text-sm text-slate-900 dark:text-white">~${fmtUSD(r.cash)}</div>
          ${open ? '' : `<div class="mt-1 flex gap-1.5 justify-end">${r.cash > 0 ? `<button type="button" data-cash-form="out" data-cash-acct="${escapeHtml(a.id)}" class="fx-chip !py-1">Took cash out</button>` : ''}<button type="button" data-cash-form="in" data-cash-acct="${escapeHtml(a.id)}" class="fx-chip !py-1">Added cash</button></div>`}</div>
      </div>
      ${open ? `<form data-cash-save class="mt-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/30 flex flex-wrap items-end gap-2">
        <label class="flex-1 min-w-[120px]"><span class="block fx-muted mb-1">${cashUi.form.kind === 'out' ? 'Amount you took out' : 'Amount you added'}</span>
          <span class="relative block"><span class="absolute left-3 top-1/2 -translate-y-1/2 fx-muted">$</span><input name="amt" type="number" min="0.01" step="any" inputmode="decimal" required value="${cashUi.form.kind === 'out' ? (Math.round(r.cash * 100) / 100 || '') : ''}" class="${field} w-full pl-6 font-mono" /></span></label>
        <label><span class="block fx-muted mb-1">On</span><input name="d" type="date" max="${TODAY_STR}" value="${TODAY_STR}" required class="${field}" /></label>
        <button type="submit" class="btn btn-main">Save</button>
        <button type="button" data-cash-cancel class="fx-chip">Cancel</button>
        ${cashUi.msg ? `<p role="alert" class="w-full text-rose-600 dark:text-rose-400">${escapeHtml(cashUi.msg)}</p>` : ''}
      </form>` : ''}
      ${moves.length ? `<ul class="mt-2 space-y-1">${moves.map(m => `<li class="flex items-center justify-between gap-2 fx-muted"><span>${m.amt < 0 ? 'Took out' : 'Added'} ${fmtUSD(Math.abs(m.amt))} · ${escapeHtml(fmtD(m.d))}</span><button type="button" data-cash-del="${m.i}" data-cash-acct="${escapeHtml(a.id)}" class="hover:text-rose-600 dark:hover:text-rose-400" aria-label="Remove this entry">Remove</button></li>`).join('')}</ul>` : ''}
    </li>`;
  };
  return `<div role="dialog" aria-modal="true" aria-labelledby="cash-title" class="w-full max-w-lg rounded-2xl bg-white dark:bg-folio-darkCard border border-slate-200 dark:border-slate-700 shadow-2xl p-5 text-xs text-slate-700 dark:text-slate-200">
    <div class="flex items-start justify-between gap-3">
      <div><h2 id="cash-title" class="sec-title">Estimated cash</h2>
        <p class="fx-muted mt-1 leading-relaxed">When you sell, Folio keeps the money as cash in that account. Your next buys there spend it first, and only what's left over counts as new money you put in.</p></div>
      <button type="button" data-cash-close class="fx-muted hover:text-slate-900 dark:hover:text-white text-lg leading-none" aria-label="Close">×</button>
    </div>
    <div class="mt-4 grid grid-cols-3 gap-2 text-center">
      <div class="p-3 rounded-xl bg-slate-100 dark:bg-slate-800"><div class="font-mono font-bold text-base text-slate-900 dark:text-white">≈ ${fmtUSD(c.total)}</div><div class="fx-muted mt-0.5">Cash now</div></div>
      <div class="p-3 rounded-xl bg-slate-100 dark:bg-folio-darkSurface"><div class="font-mono font-bold text-base text-slate-900 dark:text-white">${fmtUSD(c.reused)}</div><div class="fx-muted mt-0.5">Sale cash reinvested</div></div>
      <div class="p-3 rounded-xl bg-slate-100 dark:bg-folio-darkSurface"><div class="font-mono font-bold text-base text-slate-900 dark:text-white">${fmtUSD(c.newMoney + c.added)}</div><div class="fx-muted mt-0.5">New money put in</div></div>
    </div>
    <label class="mt-4 flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer">
      <input type="checkbox" data-cash-total ${cashInTotal() ? 'checked' : ''} class="mt-0.5" />
      <span><span class="font-semibold text-slate-800 dark:text-slate-100">Count cash in Total value</span><span class="block fx-muted mt-0.5">Total value becomes holdings ${fmtUSD(p.totalSelectedMV)} + cash ≈ ${fmtUSD(c.total)} = ${fmtUSD(p.totalSelectedMV + c.total)}. Returns and weights stay on your holdings.</span></span>
    </label>
    ${rows.length ? `<ul class="mt-3 divide-y divide-slate-100 dark:divide-slate-800">${rows.map(acctRow).join('')}</ul>` : '<p class="mt-4 fx-muted">Cash shows up here after your first sale.</p>'}
    <p class="mt-3 fx-muted leading-relaxed">This is an estimate from your trades. Folio can’t see transfers, dividends paid as cash, interest or fees, so use <strong class="text-slate-700 dark:text-slate-200">Took cash out</strong> or <strong class="text-slate-700 dark:text-slate-200">Added cash</strong> to match your broker.</p>
  </div>`;
}
function drawCashModal() { if (cashUi.el) { cashUi.el.innerHTML = cashModalHtml(); cashUi.el.querySelector('[data-cash-save] input[name="amt"]')?.focus(); } }
function closeCashModal() { cashUi.el?.remove(); cashUi.el = null; cashUi.form = null; cashUi.msg = ''; document.removeEventListener('keydown', cashKey, true); }
function cashKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cashUi.form ? (cashUi.form = null, drawCashModal()) : closeCashModal(); } }
function cashChanged(msg) {
  window.markPortfolioUnsaved?.();
  StorageEngine.save();
  updateAll();
  drawCashModal();
  if (msg) window.showToast(msg, 'success');
}
window.openCashModal = function openCashModal() {
  if (cashUi.el) return;
  const wrap = document.createElement('div');
  wrap.className = 'win fixed inset-0 z-[250] flex p-4 bg-slate-950/50 backdrop-blur-sm';
  cashUi.el = wrap;
  wrap.addEventListener('click', (e) => {
    const t = (sel) => e.target.closest(sel);
    if (e.target === wrap || t('[data-cash-close]')) return closeCashModal();
    if (t('[data-cash-cancel]')) { cashUi.form = null; cashUi.msg = ''; return drawCashModal(); }
    const f = t('[data-cash-form]');
    if (f && !f.disabled) { cashUi.form = { acct: f.dataset.cashAcct, kind: f.dataset.cashForm }; cashUi.msg = ''; return drawCashModal(); }
    const del = t('[data-cash-del]');
    if (del) {
      const a = state.accounts.find(x => x.id === del.dataset.cashAcct);
      if (a?.cash) { a.cash.splice(Number(del.dataset.cashDel), 1); if (!a.cash.length) delete a.cash; cashChanged('Entry removed.'); }
    }
  });
  wrap.addEventListener('change', (e) => {
    if (e.target.matches('[data-cash-total]')) { state.settings = { ...state.settings, cashInTotal: e.target.checked }; StorageEngine.save(); updateAll(); drawCashModal(); }
  });
  wrap.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-cash-save]')) return;
    e.preventDefault();
    const fd = new FormData(e.target), amt = Number(fd.get('amt')), d = String(fd.get('d') || '');
    if (!(amt > 0)) { cashUi.msg = 'Enter an amount above $0.'; return drawCashModal(); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > TODAY_STR) { cashUi.msg = 'Pick a date that isn’t in the future.'; return drawCashModal(); }
    const a = state.accounts.find(x => x.id === cashUi.form.acct); if (!a) return;
    const kind = cashUi.form.kind;
    a.cash = [...(Array.isArray(a.cash) ? a.cash : []), { d, amt: Math.round((kind === 'out' ? -amt : amt) * 100) / 100 }];
    cashUi.form = null; cashUi.msg = '';
    cashChanged(kind === 'out' ? `Recorded ${fmtUSD(amt)} taken out of ${a.name}.` : `Recorded ${fmtUSD(amt)} added to ${a.name}.`);
  });
  document.addEventListener('keydown', cashKey, true);
  document.body.appendChild(wrap);
  drawCashModal();
  wrap.querySelector('[data-cash-close]')?.focus();
};
document.addEventListener('click', (e) => { if (e.target.closest('[data-cash-open]')) window.openCashModal(); });

const accountTotals = () => state.accounts.map(a => {
  const p = computePortfolio(null, a.id);
  return { ...a, value: p.totalWithCash, cash: p.cash.total, gain: p.investmentProfit, pct: p.totalReturnPct, count: p.selectedOpen.length, trades: viewTransactions(a.id).length };
});

function renderAccountStrip() {
  document.getElementById('example-banner').classList.toggle('hidden', !state.portfolios[state.activePortfolioId]?.example);
  const strips = document.querySelectorAll('[data-account-strip]');
  const show = state.transactions.length > 0 && state.accounts.length > 1; // one account needs no switch
  strips.forEach(el => el.classList.toggle('hidden', !show));
  if (!show) return;
  const rows = accountTotals();
  const total = rows.reduce((s, r) => s + r.value, 0);
  const chip = (id, name, value, sub) => `<button type="button" data-account="${escapeHtml(id)}" aria-pressed="${state.accountView === id}" class="acct-chip" title="${escapeHtml(`${fmtUSD(value)}${sub ? ` · ${sub}` : ''}`)}">${escapeHtml(name)}</button>`;
  const html =
    chip('all', 'All', total, `${rows.length} accounts`) +
    rows.map(r => chip(r.id, r.name, r.value, total > 0 ? `${(r.value / total * 100).toFixed(0)}% of total` : '')).join('') +
    '<button type="button" data-open-accounts class="acct-chip" aria-label="Add or edit accounts" title="Add or edit accounts"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" d="M12 5v14M5 12h14"/></svg></button>';
  strips.forEach(el => {
    const box = el.firstElementChild, at = box.contains(document.activeElement) ? document.activeElement.dataset.account : ''; box.innerHTML = html;
    if (at) box.querySelector(`[data-account="${CSS.escape(at)}"]`)?.focus();
  });
}

function setAccountView(id) {
  state.accountView = id === 'all' || state.accounts.some(a => a.id === id) ? id : 'all';
  state.harvestSelected.clear();
  state.btCustomWeights = null;
  StorageEngine.save();
  updateAll();
  if (state.activeTab === 'research') drawRsTicket();
}

const barRow = ({ label, sub = '', pct, value, attrs = '' }) => {
  const tag = attrs ? 'button type="button"' : 'div';
  return `<${tag} ${attrs} class="block w-full text-left ${attrs ? 'hover:opacity-80' : ''}">
    <span class="flex items-baseline justify-between gap-3 text-xs"><span class="truncate text-slate-800 dark:text-slate-100"><span class="font-semibold">${escapeHtml(label)}</span>${sub ? ` <span class="fx-muted">${escapeHtml(sub)}</span>` : ''}</span><span class="font-mono shrink-0 text-slate-900 dark:text-white">${pct.toFixed(1)}%</span></span>
    <span class="mt-1 block h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${Math.max(0.5, Math.min(100, pct))}%"></span></span>
    <span class="mt-0.5 block font-mono text-[11px] fx-muted">${value}</span>
  </${tag}>`;
};

function renderStory(p) {
  const sectors = Object.entries(getLiveSectorWeights(p)).sort((a, b) => b[1] - a[1]);
  const top = [...p.selectedOpen].sort((a, b) => b.weight - a.weight);
  const FUND = 'Funds / ETFs';
  const where = state.accountView === 'all' ? 'Your investments are' : `Your ${accountById(state.accountView).name} account is`;
  const parts = [];
  if (top.length) {
    const g = p.investmentProfit;
    parts.push(`${where} worth ${fmtUSD(p.totalSelectedMV)}. ${!(p.totalBuyCapital > 0) && p.noCost.length ? 'Add what you paid to see how much you’ve made.' : Math.abs(g) < 0.005 ? "So far you're even with what you paid." : `Overall you've ${g > 0 ? 'gained' : 'lost'} ${fmtUSD(Math.abs(g))}, or ${fmtPct(Math.abs(p.totalReturnPct))} of what you paid${p.totalDivEarned > 0 ? ', counting dividends' : ''}.`}`);
    parts.push(top.length === 1 ? `Everything here is in ${top[0].name.replace(/\.$/, '')}.` : `Your biggest holding is ${top[0].name} at ${top[0].weight.toFixed(0)}% of the total.`);
    const [most, share] = sectors[0];
    if (sectors.length > 1 && most !== 'Other') parts.push(most === FUND ? `${share.toFixed(0)}% is in funds, which each hold many companies.` : most === 'Crypto' ? `${share.toFixed(0)}% is in crypto.` : `The largest share by type of business is ${most}, at ${share.toFixed(0)}%.`);
  } else parts.push('You no longer hold any shares here. Past trades are on the Transactions page.');
  document.getElementById('ov-story').textContent = parts.join(' ');

  const notes = [];
  const single = top.find(h => h.sector !== FUND && h.weight > 25);
  if (single && top.length > 1) notes.push(`${single.ticker} is ${single.weight.toFixed(0)}% of the total. A 10% drop in it would lower the whole portfolio by about ${(single.weight / 10).toFixed(1)}%.`);
  const heavy = sectors.find(([k, w]) => !NOT_A_BUSINESS.has(k) && w > 50);
  if (heavy && sectors.length > 1) notes.push(`More than half is in one type of business: ${heavy[0]}.`);
  const blindLine = p.noCost.length ? `What you paid isn’t known for ${andMore(p.noCost, 4)}, so ${p.noCost.length === 1 ? 'it isn’t' : 'they aren’t'} counted in your gain.` : '';
  if (blindLine) notes.push(blindLine);
  const down = top.filter(h => h.priceReturn <= -0.2);
  if (down.length) notes.push(`${down.map(h => h.ticker).join(', ')} ${down.length === 1 ? 'is' : 'are'} down 20% or more from what you paid.`);
  const unpriced = top.filter(h => !getMeta(h.ticker).live);
  if (unpriced.length) notes.push(`No live price yet for ${unpriced.map(h => h.ticker).join(', ')}, so the value shown may be out of date.`);
  const undated = new Set(viewTransactions().filter(t => t.dateUnknown).map(t => t.ticker));
  if (undated.size) notes.push(`${undated.size} holding${undated.size === 1 ? ' has' : 's have'} no purchase date. Performance and dividends for ${undated.size === 1 ? 'it start' : 'them start'} from the day you added ${undated.size === 1 ? 'it' : 'them'}.`);
  document.getElementById('ov-notes').innerHTML = notes.map(n => `<li class="flex gap-2 text-slate-700 dark:text-slate-300"><span aria-hidden="true" class="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span><span>${escapeHtml(n)}${n === blindLine ? ` ${addCostHtml(p.noCost[0])}` : ''}</span></li>`).join('');

  const accts = accountTotals().filter(a => a.trades || state.accounts.length > 1);
  const all = accts.reduce((s, a) => s + a.value, 0);
  document.getElementById('ov-accounts').innerHTML = accts.map(a => `${barRow({ label: a.name, sub: ACCOUNT_TYPES[a.type]?.label === a.name ? '' : ACCOUNT_TYPES[a.type]?.label, pct: all > 0 ? a.value / all * 100 : 0, value: `${fmtUSD(a.value)}${a.trades ? ` · ${a.gain >= 0 ? '+' : ''}${fmtUSD(a.gain)}` : ''}`, attrs: `data-account="${escapeHtml(a.id)}"` })}<p class="!mt-0.5 text-[11px] fx-muted">${escapeHtml(ACCOUNT_TYPES[a.type]?.note || '')}</p>`).join('');
}

let lastPriceSyncAt = null;
// Phone lists (.pl in src/styles.css): tapping a row unfolds its other numbers, and open rows stay open when the list redraws.
const openRows = new Set();
const rowMore = (key, name) => `<button type="button" class="pl-more" data-more="${escapeHtml(key)}" aria-expanded="${openRows.has(key)}" aria-label="More about ${escapeHtml(name)}"></button>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-more]'); if (!b) return;
  const open = !openRows.has(b.dataset.more);
  openRows[open ? 'add' : 'delete'](b.dataset.more);
  b.setAttribute('aria-expanded', String(open)); b.closest('tr').classList.toggle('is-open', open);
});
// On a phone your holdings come right after Foo, ahead of the charts. The card itself moves, so reading and tabbing follow.
const onPhone = window.matchMedia('(max-width:639px)');
const placeHoldings = () => { const list = document.getElementById('ov-list'); if (onPhone.matches) document.getElementById('kpi-strip').after(list); else document.getElementById('ov-totals').before(list); };
onPhone.addEventListener?.('change', placeHoldings); placeHoldings();
const TH_SHOW = [['day', 'Today', 'day'], ['gain', 'Total gain', 'unrealizedPnL'], ['weight', '% of total', 'weight']]; // number, label, what tapping it sorts by
// The way to fill in a missing cost, or to fix a date (data-fix-date="<trade id>"): opens the trade on Transactions with that box ready to type.
const addCostHtml = (ticker, text = 'Add what you paid') => `<button type="button" data-add-cost="${escapeHtml(ticker)}" class="fx-link">${text}</button>`;
document.addEventListener('click', (e) => {
  const { addCost: t, fixDate: id } = e.target.closest?.('[data-add-cost],[data-fix-date]')?.dataset || {}; if (!t && !id) return;
  const tx = viewTransactions('all').find(x => id ? String(x.id) === id : (x.ticker || '').toUpperCase().trim() === t && costUnknown(x)); if (!tx) return;
  if (state.accountView !== 'all') setAccountView('all');
  document.getElementById('stock-modal')?.classList.add('hidden');
  tx.collapsed = false; state.searchTx = ''; state.openBuckets.add(state.txGroupMode === 'date' ? getDateBucket(tx.date) : (tx.ticker || '').toUpperCase().trim());
  window.switchTab('transactions'); updateAll();
  requestAnimationFrame(() => { const el = txInput(tx.id, id ? 'date' : 'price'); el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }); });
});
const HOLDING_COLUMNS = [['ticker', 'Holding'], ['weight', '% of total'], ['costBasis', 'Total cost'], ['unrealizedPnL', 'Gain or loss'], ['marketValue', 'Current value'], ['shares', 'Shares']];

// Change in shares between two quarter ends, as the label shown next to the later one.
const quarterMove = (prev, cur) => prev <= 1e-9 && cur > 1e-9 ? ['New', 'fx-up'] : prev > 1e-9 && cur <= 1e-9 ? ['Sold out', 'fx-down']
  : cur > prev + 1e-6 ? ['Added', 'fx-up'] : cur < prev - 1e-6 ? ['Trimmed', 'fx-down'] : null;
const qhTips = new Map();
// Small share-count history bars (last five quarters) with a hover/focus breakdown.
function shareHistoryBars(h) {
  const hist = h.qHistory;
  const maxQ = Math.max(1e-9, ...hist);
  const bars = hist.map((v, i) => v > 1e-9
    ? `<span class="w-2 rounded-[2px] ${i === hist.length - 1 ? 'bg-slate-600 dark:bg-slate-300' : 'bg-slate-300 dark:bg-slate-600'}" style="height:${Math.max(12, v / maxQ * 100)}%"></span>`
    : '<span class="w-2 h-[2px] rounded-full bg-slate-300 dark:bg-slate-700"></span>').join('');
  const rows = hist.map((v, i) => {
    const label = i === hist.length - 1 ? `${QUARTER_LABELS[4 + i]} · now` : QUARTER_LABELS[4 + i];
    const move = i > 0 ? quarterMove(hist[i - 1], v) : null;
    const cur = i === hist.length - 1;
    return `<div class="grid grid-cols-[4.5rem_4.5rem_4rem] gap-2 ${cur ? 'font-bold text-white' : 'text-slate-300'}"><span>${label}</span><span class="text-right font-mono">${v > 1e-9 ? fmtNum(v) : 'not held'}</span><span class="text-right font-semibold ${move ? (move[1] === 'fx-up' ? 'text-emerald-400' : 'text-rose-400') : ''}">${move ? move[0] : ''}</span></div>`;
  }).join('');
  qhTips.set(h.ticker, `<div class="mb-1 text-[11px] font-bold text-white">Shares owned</div>${rows}`);
  const text = hist.map((v, i) => `${QUARTER_LABELS[4 + i]}: ${v > 1e-9 ? fmtNum(v) : 'not held'}`).join(', ');
  return `<span tabindex="0" data-qh="${escapeHtml(h.ticker)}" role="img" aria-label="Shares owned by quarter. ${escapeHtml(text)}" class="h-7 px-1 flex items-end gap-1 rounded cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/60">${bars}</span>`;
}
// ---- Who backs your stocks: tracked hedge funds, Congress and insiders, per ticker (public filings) ----
const backers = { key: '', data: null, missing: false, listeners: new Set() };
function loadBackers(tickers) {
  if (!supabaseClient || backers.missing) return;
  const list = [...new Set(tickers.map(t => String(t || '').toUpperCase()).filter(Boolean))].sort();
  const key = list.join(',');
  if (!key || backers.key === key) return;
  backers.key = key;
  supabaseClient.rpc('portfolio_backers', { p_tickers: list }).then(({ data, error }) => {
    if (backers.key !== key) return;
    if (error) { if (/portfolio_backers|function|schema cache/i.test(error.message || '')) backers.missing = true; backers.data = null; return; }
    backers.data = data || {};
    backers.listeners.forEach(fn => { try { fn(); } catch (err) { console.warn(err); } });
  });
}
const backerOf = (t) => backers.data?.[String(t || '').toUpperCase()] || null;
// Small tags under a holding: funds that hold it, Congress trades, insider buying or selling.
function backerChips(t, line = false) {
  const b = backerOf(t);
  if (!b) return '';
  // The third argument is the kind of hover card (funds, congress or insiders) the tag opens. Phone lists get one plain line instead.
  const chip = (cls, text, kind) => line ? text : `<span data-hc="${kind}" data-hc-sym="${escapeHtml(t)}" class="hc-tag inline-flex items-center gap-1 px-1.5 py-px rounded-md text-[11px] font-semibold ${cls}">${text}</span>`;
  const out = [];
  const f = b.funds || [];
  // Everyone sees what insiders and members of Congress did. For hedge funds, free sees who is in the stock and Pro which way they traded.
  const pro = isPro();
  if (f.length) {
    const added = pro ? f.filter(x => x.new || x.chg > 0).length : 0, cut = pro ? f.filter(x => x.chg < 0).length : 0;
    out.push(chip('bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200', `${f.length} fund${f.length === 1 ? '' : 's'}${added ? ` · ${added} added` : ''}${cut && !added ? ` · ${cut} trimmed` : ''}`,
      'funds'));
  }
  const c = b.congress, i = b.insiders, ni = (i?.buyers || 0) + (i?.sellers || 0);
  if (c && (c.buys || c.sells)) out.push(chip('bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200', `Congress ${[c.buys ? `${c.buys} buy${c.buys === 1 ? '' : 's'}` : '', c.sells ? `${c.sells} sale${c.sells === 1 ? '' : 's'}` : ''].filter(Boolean).join(line ? ', ' : ' · ')}`,
    'congress'));
  if (ni) out.push(i.buyers >= i.sellers
    ? chip('bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', `${tri(true)}Insiders buying${i.buyers > 1 ? ` (${i.buyers})` : ''}`, 'insiders')
    : chip('bg-amber-500/10 text-amber-700 dark:text-amber-300', `${tri(false)}Insiders selling${i.sellers > 1 ? ` (${i.sellers})` : ''}`, 'insiders'));
  return out.length ? `<button type="button" data-backer-sym="${escapeHtml(t)}" class="${line ? 'py-1 -my-1 text-left text-[11px] fx-muted' : 'mt-1 flex flex-wrap gap-1 text-left'}">${out.join(line ? ' · ' : '')}</button>` : '';
}
// Hover card for the fund / Congress / insider tags: the dark trade-card look used on the charts.
// Everyone sees what insiders and members of Congress did. For hedge funds, Free sees who, with a note that Pro shows which way they traded.
const hc = { el: null, anchor: null, timer: 0 };
function backerCardHtml(kind, sym) {
  const b = backerOf(sym); if (!b) return '';
  const pro = isPro() || kind !== 'funds', up = '#34d399', down = '#fb7185';
  const arrow = (v) => v > 0 ? tri(true, up) : v < 0 ? tri(false, down) : '';
  const head = (title, sub) => `<div class="flex items-baseline justify-between gap-3 pb-1.5 mb-1 border-b border-slate-700/70"><span class="font-semibold">${title}</span><span class="text-[11px] fx-muted">${sub}</span></div>`;
  const lock = pro ? '' : '<div class="pt-1.5 mt-1 border-t border-slate-700/70 text-slate-300"><span class="px-1 py-px mr-1 rounded text-[11px] font-semibold bg-white/15 text-slate-100">Pro</span>See whether they bought or sold, and get alerts.</div>';
  const foot = `<div class="text-[11px] text-slate-500 pt-1">${pro ? 'Click to see the trades' : 'Click for details'}</div>`;
  let body = '';
  if (kind === 'funds') {
    const f = b.funds || [];
    body = head(`Hedge funds in ${escapeHtml(sym)}`, `${f.length} fund${f.length === 1 ? '' : 's'} · latest filings`) + f.slice(0, 6).map(x => {
      const move = !pro ? '' : x.new ? `<span style="color:${up}">New</span>` : x.chg ? `${arrow(x.chg)} <span style="color:${x.chg > 0 ? up : down}">${x.chg > 0 ? '+' : '−'}${Math.abs(x.chg).toFixed(1)} pts</span>` : '<span class="text-slate-500">Held</span>';
      return `<div class="hc-row"><span class="min-w-0"><span class="font-semibold text-slate-100">${escapeHtml(x.name)}</span><br><span class="text-[11px] fx-muted">${escapeHtml(x.manager || '')}${x.manager ? ' · ' : ''}${Number(x.w).toFixed(1)}% of fund</span></span><span class="font-mono text-right whitespace-nowrap">${move}</span></div>`;
    }).join('') + (f.length > 6 ? `<div class="text-slate-400 pt-1">+${f.length - 6} more</div>` : '');
  } else if (kind === 'congress') {
    const c = b.congress || {}, m = c.members || [];
    const party = (p) => p ? `<span class="px-1 rounded text-[11px] font-bold ${p === 'D' ? 'bg-sky-500/20 text-sky-300' : p === 'R' ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-500/20 text-slate-300'}">${escapeHtml(p)}</span>` : '';
    body = head('Congress', 'last 6 months') + m.slice(0, 6).map(x => `<div class="hc-row"><span class="font-semibold text-slate-100">${escapeHtml(x.name)} ${party(x.party)}</span><span class="text-[11px] fx-muted">${x.chamber === 'senate' ? 'Senate' : 'House'}</span></div>`).join('')
      + (m.length > 6 ? `<div class="text-slate-400 pt-1">+${m.length - 6} more</div>` : '')
      + (pro ? `<div class="pt-1.5 mt-1 border-t border-slate-700/70 text-slate-300 flex gap-3">${c.buys ? `<span>${tri(true, up)} <b class="font-mono" style="color:${up}">${c.buys}</b> buy${c.buys === 1 ? '' : 's'}</span>` : ''}${c.sells ? `<span>${tri(false, down)} <b class="font-mono" style="color:${down}">${c.sells}</b> sale${c.sells === 1 ? '' : 's'}</span>` : ''}</div>` : '');
  } else {
    const i = b.insiders || {}, n = (i.buyers || 0) + (i.sellers || 0);
    body = head('Company insiders', 'last 90 days')
      + `<div class="text-slate-300">${n} executive${n === 1 ? '' : 's'} or director${n === 1 ? '' : 's'} traded ${escapeHtml(sym)} on the open market.</div>`
      + (pro ? `<div class="pt-1.5 mt-1 border-t border-slate-700/70 text-slate-300 flex gap-3">${i.buyers ? `<span>${tri(true, up)} <b class="font-mono" style="color:${up}">${i.buyers}</b> buying</span>` : ''}${i.sellers ? `<span>${tri(false, down)} <b class="font-mono" style="color:${down}">${i.sellers}</b> selling</span>` : ''}</div>` : '');
  }
  return body + lock + foot;
}
function showBackerCard(tag) {
  const html = backerCardHtml(tag.dataset.hc, tag.dataset.hcSym); if (!html) return;
  if (!hc.el) { hc.el = document.createElement('div'); hc.el.className = 'tmk-card hc-card'; hc.el.setAttribute('role', 'tooltip'); document.body.appendChild(hc.el); }
  hc.anchor = tag;
  hc.el.innerHTML = html;
  const r = tag.getBoundingClientRect(), w = hc.el.offsetWidth, h = hc.el.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
  const top = r.bottom + 8 + h > window.innerHeight ? r.top - h - 8 : r.bottom + 8;
  hc.el.style.left = `${left}px`; hc.el.style.top = `${Math.max(8, top)}px`;
  hc.el.classList.add('is-on');
}
function hideBackerCard() { hc.anchor = null; hc.el?.classList.remove('is-on'); }
document.addEventListener('mouseover', (e) => {
  const tag = e.target.closest?.('[data-hc]');
  if (tag && tag !== hc.anchor) showBackerCard(tag); else if (!tag && hc.anchor) hideBackerCard();
});
document.addEventListener('focusin', (e) => { const tag = e.target.closest?.('[data-hc]'); if (tag) showBackerCard(tag); });
document.addEventListener('focusout', hideBackerCard);
window.addEventListener('scroll', hideBackerCard, { passive: true });

// The portfolio-level summary in the "In plain English" card.
function renderBackersSummary(p) {
  const el = document.getElementById('ov-backers');
  const open = p.selectedOpen.filter(h => h.sector !== 'Cash');
  if (!el) return;
  if (!backers.data || !open.length) { el.classList.add('hidden'); return; }
  const total = open.reduce((s, h) => s + h.marketValue, 0) || 1;
  const funded = open.filter(h => backerOf(h.ticker)?.funds?.length);
  const share = funded.reduce((s, h) => s + h.marketValue, 0) / total * 100;
  const fundCount = new Map();
  funded.forEach(h => backerOf(h.ticker).funds.forEach(f => fundCount.set(f.name, (fundCount.get(f.name) || 0) + 1)));
  const topFunds = [...fundCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const con = open.filter(h => backerOf(h.ticker)?.congress);
  const buys = con.reduce((s, h) => s + (backerOf(h.ticker).congress.buys || 0), 0), sells = con.reduce((s, h) => s + (backerOf(h.ticker).congress.sells || 0), 0);
  const lines = [], one = open.length === 1 ? escapeHtml(open[0].ticker) : '', names = topFunds.map(([n, c]) => `${escapeHtml(n)}${one ? '' : ` (${c})`}`).join(', ');
  if (funded.length) lines.push(one
    ? `<strong>${one}</strong> is among the largest positions of ${fundCount.size === 1 ? 'a hedge fund' : `${fundCount.size} hedge funds`} Folio tracks${names ? `${fundCount.size > topFunds.length ? ', including' : ':'} ${names}` : ''}.`
    : `<strong>${funded.length} of your ${open.length} holdings</strong> (${share.toFixed(0)}% of your money) ${funded.length === 1 ? 'is' : 'are'} among the largest positions of hedge funds Folio tracks${names ? `, most often ${names}` : ''}.`);
  else if (!fewStocks()) lines.push('None of your holdings are among the largest positions of the hedge funds Folio tracks. Funds like those usually hold individual stocks rather than ETFs.');
  const which = one || `${con.length} of your stocks`;
  if (con.length) lines.push(`Members of Congress reported <strong>${buys} buy${buys === 1 ? '' : 's'} and ${sells} sale${sells === 1 ? '' : 's'}</strong> of ${which} in the last 6 months.`);
  // "In the last 90 days, company insiders bought KO and sold NVDA, JPM and 2 more."
  const did = (word, k) => { const t = open.filter(h => backerOf(h.ticker)?.insiders?.[k]).map(h => `<strong>${escapeHtml(h.ticker)}</strong>`); return t.length ? `${word} ${andMore(t)}` : ''; };
  const insiders = [did('bought', 'buyers'), did('sold', 'sellers')].filter(Boolean).join(' and '); if (insiders) lines.push(`In the last 90 days, company insiders ${insiders}.`);
  const win = window.folioWinners?.line(open); if (win) lines.push(win);
  if (!lines.length) { el.classList.add('hidden'); return; }
  el.innerHTML = `<div class="flex items-center justify-between gap-2 mb-1.5"><h3 class="text-xs font-semibold fx-muted">Who else is in your stocks</h3>
    <button type="button" onclick="window.showStockTrades()" class="text-xs font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">See who</button></div>
    <p class="text-sm leading-relaxed text-slate-700 dark:text-slate-200">${lines.join(' ')}</p>`;
  el.classList.remove('hidden');
  window.folioWinners?.near(el, open, () => { if (state.activeTab === 'holdings') renderBackersSummary(computePortfolio()); });
}
backers.listeners.add(() => { if (state.activeTab === 'membership') renderMembership(); });
backers.listeners.add(() => { if (state.activeTab === 'holdings') renderTopHoldings(computePortfolio()); });

// One or two stocks: just the numbers and a nudge to add the next one. A map, sectors and search come with the third.
const fewStocks = () => new Set(state.transactions.map(t => (t.ticker || '').toUpperCase())).size < 3;
function renderTopHoldings(pData) {
  document.getElementById('panel-holdings').classList.toggle('is-few', fewStocks());
  loadBackers(pData.selectedOpen.map(h => h.ticker));
  renderBackersSummary(pData);
  const qi = QUARTER_LABELS.indexOf(state.thQuarter);
  const asOf = qi >= 0 && qi < 8 ? QUARTER_END_DATES[qi] : null;
  const viewData = asOf ? computePortfolio(asOf) : pData;
  loadShotReads();
  renderStory(pData);
  renderOverviewTreemap(pData);
  renderOverviewActivity(pData);
  renderOverviewSectors(pData);
  document.getElementById('th-open-count').textContent = `${viewData.selectedOpen.length} holding${viewData.selectedOpen.length === 1 ? '' : 's'}`;
  document.getElementById('th-open-value').textContent = fmtUSD(viewData.totalSelectedMV);
  document.getElementById('th-table-quarter').textContent = asOf ? `. Shares you held on ${fullDate(asOf)}, at today's prices.` : '';
  document.getElementById('th-synced').textContent = lastPriceSyncAt ? `Prices updated ${lastPriceSyncAt.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Prices update when you open Folio';
  document.getElementById('th-head').innerHTML = HOLDING_COLUMNS.map(([k, l]) => `<th scope="col" aria-sort="${state.sortKey === k ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}" class="py-2 px-4"><button type="button" data-sort="${k}" class="font-semibold whitespace-nowrap hover:text-slate-900 dark:hover:text-white">${l}${state.sortKey === k ? (state.sortDir === 'asc' ? ' ↑' : ' ↓') : ''}</button></th>`).join('') + '<th scope="col" class="py-2 px-4 font-semibold">Account</th>';

  document.getElementById('th-show').innerHTML = TH_SHOW.map(([v, l, k]) => {
    const on = state.thShow === v, down = state.sortDir === 'desc';
    return `<button type="button" data-v="${v}" aria-pressed="${on}">${l}${on && state.sortKey === k ? `<span aria-hidden="true">${down ? ' ↓' : ' ↑'}</span><span class="sr-only">, ${down ? 'highest' : 'lowest'} first</span>` : ''}</button>`;
  }).join('');

  const q = state.searchTopHoldings.toLowerCase().trim();
  let rows = state.filterStatus === 'open' ? [...viewData.selectedOpen] : [...viewData.allHoldings];
  if (q) rows = rows.filter(h => [h.ticker, h.name, h.sector].some(v => v.toLowerCase().includes(q)));
  // Sold holdings sort by what they made when sold. Without a price today, a holding goes last.
  const sortBy = (h) => state.sortKey === 'day' ? (h.shares > 1e-9 ? getMeta(h.ticker).dayChangePct ?? -1e9 : -1e9) : state.sortKey === 'unrealizedPnL' && h.shares <= 1e-9 ? h.realizedPnL : h[state.sortKey];
  rows.sort((a, b) => {
    const av = sortBy(a), bv = sortBy(b);
    const cmp = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
    return state.sortDir === 'asc' ? cmp : -cmp;
  });

  qhTips.clear();
  document.getElementById('th-table-body').innerHTML = rows.map(h => {
    const open = h.shares > 1e-9;
    const move = open ? quarterMove(h.qHistory[3] || 0, h.qHistory[4] || 0) : ['Sold', 'fx-down'];
    const day = getMeta(h.ticker).dayChangePct;
    const gain = open ? h.unrealizedPnL : h.realizedPnL;
    const perShare = open ? h.costBasis / h.knownShares : h.avgBuy;
    const accts = [...new Set((h.lots.length ? h.lots.map(l => l.account) : h.accounts))].map(id => accountById(id).name);
    const tone = (n) => n >= 0 ? 'fx-up' : 'fx-down', hasDay = Number.isFinite(day) && open, today = hasDay ? `${day >= 0 ? '+' : ''}${day.toFixed(2)}%` : '—';
    const blind = open && h.noCost, some = open && h.partCost;   // no cost, or only for some of the shares
    const made = `${gain > 0 ? '+' : ''}${fmtUSD(gain)}`, key = `th-${h.ticker}`, tags = open ? backerChips(h.ticker, true) : '';
    // On a phone the value and the number picked above the list; the other cells unfold under the row.
    const [num, look] = !open ? [made, tone(gain)] : state.thShow === 'gain' && blind ? ['Cost not known', 'fx-muted'] : state.thShow === 'gain' ? [`${made} (${fmtPct(h.priceReturn, true)})`, tone(gain)] : state.thShow === 'weight' ? [`${h.weight.toFixed(1)}%`, 'fx-muted'] : [today, hasDay ? tone(day) : 'fx-muted'];
    return `
      <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${openRows.has(key) ? 'is-open' : ''}">
        <td class="pl-a py-3 px-4 sm:min-w-[170px]">
          <button type="button" data-sym="${escapeHtml(h.ticker)}" class="max-w-full text-left hover:opacity-80"><span class="block font-bold text-sm text-slate-900 dark:text-white">${escapeHtml(h.ticker)}</span><span class="block fx-muted truncate sm:max-w-[200px]">${escapeHtml(h.name)}</span></button>${open ? `<div class="max-sm:hidden">${backerChips(h.ticker)}</div>` : ''}${rowMore(key, h.ticker)}
        </td>
        ${tags ? `<td class="pl-w sm:hidden">${tags}</td>` : ''}${h.price > 0 ? `<td class="pl-x sm:hidden font-mono" data-l="Price now"><div class="font-semibold text-slate-900 dark:text-white">${fmtPx(h.price)}</div>${hasDay ? `<div class="text-[11px] ${tone(day)}">${today} today</div>` : ''}</td>` : ''}
        <td class="pl-x py-3 px-4" data-l="Share of total"><div class="font-mono font-semibold text-slate-900 dark:text-white">${h.weight.toFixed(1)}%</div><div class="w-20 h-1 rounded-full bg-slate-100 dark:bg-slate-800 mt-1.5 overflow-hidden"><div class="h-full rounded-full bg-[#64748b]" style="width:${Math.min(100, h.weight)}%"></div></div></td>
        <td class="pl-x py-3 px-4 font-mono" data-l="Total cost">${blind ? `<div class="font-sans">${addCostHtml(h.ticker)}</div>` : `<div class="font-semibold text-slate-900 dark:text-white">${fmtUSD(open ? h.costBasis : h.boughtDollars)}</div><div class="th-one text-[11px] fx-muted">${some ? `for ${fmtNum(h.knownShares)} of ${fmtNum(h.shares)} shares` : perShare > 0 ? `${fmtPx(perShare)} / share` : ''}</div>${some ? `<div class="font-sans text-[11px]">${addCostHtml(h.ticker, 'Add the rest')}</div>` : ''}`}</td>
        <td class="pl-x py-3 px-4 font-mono ${blind ? 'fx-muted' : tone(gain)}" data-l="Gain or loss">${blind ? '<div class="font-sans">Not known</div>' : `<div class="font-semibold">${made}</div><div class="text-[11px]">${open ? fmtPct(h.priceReturn, true) : 'when sold'}</div>`}</td>
        <td class="pl-b py-3 px-4 font-mono"><div class="font-semibold text-slate-900 dark:text-white max-sm:text-sm">${open ? fmtUSD(h.marketValue) : `<span class="max-sm:hidden">${fmtUSD(h.marketValue)}</span><span class="sm:hidden font-sans">Sold</span>`}</div><div class="th-one max-sm:hidden text-[11px] fx-muted">${h.price > 0 ? `at ${fmtPx(h.price)}` : ''}${hasDay ? ` · <span class="${tone(day)}">${today} today</span>` : ''}</div><div class="sm:hidden font-semibold ${look}">${num}</div></td>
        <td class="pl-x py-3 px-4" data-l="Shares"><div class="flex items-center gap-3"><div class="sm:min-w-[4.5rem]"><div class="font-mono font-semibold text-slate-900 dark:text-white">${fmtNum(h.shares)}</div>${move ? `<div class="text-[11px] font-semibold ${move[1]}">${move[0]}</div>` : ''}</div>${shareHistoryBars(h)}</div></td>
        <td class="pl-x py-3 px-4 fx-muted sm:whitespace-nowrap" data-l="Account"><span>${escapeHtml(accts.join(', '))}</span></td>
      </tr>`;
  }).join('') || '<tr><td colspan="7" class="py-8 text-center fx-muted">Nothing matches.</td></tr>';

}

const NEEDS_HOLDINGS = new Set(['holdings', 'structure', 'performance', 'dividends', 'passive-income', 'drip-sim', 'tax-estimator', 'tax-harvester', 'retrospective', 'backtester', 'risk-corr', 'mc-lab']);
const setup = { started: false, shows: '' }, HOME_TITLE = document.title; // the title in index.html, for the first page
// Signed in, or about to be: the session is read a moment after the page opens.
const maybeSignedIn = () => { try { return Boolean(accountPlan.user) || Object.keys(localStorage).some(k => /^sb-.+-auth-token$/.test(k)); } catch { return Boolean(accountPlan.user); } };
// After the first holdings: where they're held and what matters most, two taps on one small card. Both can wait.
const FOCUS_OPTS = [['growth', 'Growing my money'], ['income', 'Income from dividends'], ['retirement', 'Retiring comfortably'], ['taxes', 'Paying less tax']];
function renderFit() {
  const el = document.getElementById('ov-fit'), on = Boolean(state.settings.askFit) && state.transactions.length > 0 && !window.isExamplePortfolio();
  el.classList.toggle('hidden', !on); if (!on) { el.innerHTML = ''; return; }
  const one = state.accounts.length === 1, coins = window.folioGifts.steps().find(s => s.id === 'holding')?.coins;
  const row = (q, k, opts, now) => `<div class="fit-row"><h3 id="fit-${k}">${q}</h3><div role="group" aria-labelledby="fit-${k}">${opts.map(([v, t]) => `<button type="button" data-fit="${k}" data-v="${v}" aria-pressed="${v === now}" class="fx-chip">${escapeHtml(t)}</button>`).join('')}</div></div>`;
  const at = document.activeElement?.dataset?.fit ? [document.activeElement.dataset.fit, document.activeElement.dataset.v] : null;
  const answered = Boolean(state.settings.focus);
  el.innerHTML = `${accountPlan.user || maybeSignedIn() ? window.folioTell.forMember() : `<div class="fit-join">${coins ? `<img src="${giftPic('coin')}" alt="" width="44" height="44" />` : ''}<p><b>${coins ? `Keep it, and get ${fmtCount(coins)} Coins` : 'Keep it on every device'}</b><span>${window.folioTell.forVisitor()}</span></p><button type="button" data-fit-join class="btn btn-main">Create a free account</button></div>`}
    <div class="fit-top"><h2 class="sec-title">${one ? 'Two quick questions' : 'One quick question'}</h2><button type="button" data-fit-done class="${answered ? 'btn btn-main' : 'btn'}">${answered ? 'Done' : 'Skip'}</button></div>
    ${one ? row(state.transactions.length > 1 ? 'Where are they held?' : 'Where is it held?', 'account', Object.entries(ACCOUNT_TYPES).filter(([k]) => k !== 'other').map(([k, t]) => [k, t.label]), state.accounts[0].type) : ''}
    ${row('What matters most to you? <span class="font-normal fx-muted">Its card comes first on You.</span>', 'focus', FOCUS_OPTS, state.settings.focus)}`;
  if (at) el.querySelector(`[data-fit="${at[0]}"][data-v="${at[1]}"]`)?.focus();
}
function pickFit(b) {
  if (b.dataset.fit === 'focus') { state.settings = { ...state.settings, focus: b.dataset.v }; }
  else {
    const a = state.accounts[0], label = ACCOUNT_TYPES[a.type]?.label;
    if (a.name === label) a.name = ACCOUNT_TYPES[b.dataset.v].label;
    a.type = b.dataset.v; window.markPortfolioUnsaved();
  }
  StorageEngine.save(); updateAll();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('#ov-fit button'); if (!b) return;
  if (b.dataset.fit) return pickFit(b);
  if ('fitJoin' in b.dataset) return window.openAuthModal('signup');
  const { askFit, ...rest } = state.settings; state.settings = rest; StorageEngine.save(); updateAll();
});
// Swaps in the setup card when the open tab has nothing to work with. You has a card of its own for that (22c-you.js).
function syncEmptyState() {
  const noTrades = !state.transactions.length, tab = state.activeTab, home = tab === 'home';
  // The mix page also works with only the stocks added to it, before anything is owned.
  const trying = tab === 'backtester' && !!state.btCustomWeights;
  const empty = home ? noTrades && homeView !== 'news' : NEEDS_HOLDINGS.has(tab) && !viewTransactions().length && !trying;
  const whole = empty && !(home && maybeSignedIn());   // a member's feed can have news before their first stock: it stays, under the setup card
  document.getElementById(`panel-${tab}`).classList.toggle('is-empty', whole);
  document.getElementById('empty-state').classList.toggle('hidden', !empty);
  const starting = empty && noTrades;
  // Someone new gets the first page instead, without the portfolio bar and tabs, until they press Start.
  const welcome = starting && !window.isExamplePortfolio() && state.settings.setupSteps !== false && !state.settings.setupDone && !setup.started && !maybeSignedIn();
  document.documentElement.classList.remove('first-visit');
  document.documentElement.classList.toggle('is-starting', starting);
  document.getElementById('welcome').classList.toggle('hidden', !welcome); if (welcome) { window.folioDiscovery?.show(); loadMembersNow(); window.folioAhead.first(); window.folioTell.first(); }
  if (welcome) ['command-header', 'workspace-nav'].forEach(id => document.getElementById(id).classList.add('hidden'));
  if (welcome) document.title = HOME_TITLE; else if (document.title === HOME_TITLE) document.title = 'Home · Folio';
  document.getElementById('setup').classList.toggle('hidden', !starting || welcome);
  placeHoldingForm(starting && !welcome); if (starting && !welcome) { paintSetupCoins(); loadShotReads(); }
  document.getElementById('empty-account').classList.toggle('hidden', noTrades);
  // Holdings has a strip of numbers of its own.
  document.getElementById('bar-value').classList.toggle('hidden', noTrades || tab === 'holdings');
  if (empty && !noTrades) document.getElementById('empty-account-title').textContent = `Nothing in ${accountById(state.accountView).name} yet`;
  // The first page, the card for a first stock, and the page itself each have a tour of their own.
  const shows = welcome ? 'welcome' : starting ? 'setup' : empty ? 'account' : 'page'; if (setup.shows !== shows) { setup.shows = shows; window.folioTours.opened(tab); }
  return whole;
}

// ---- Holdings: the map, quarter activity, sector allocation ----
const isDarkTheme = () => document.documentElement.classList.contains('dark');
const sectorColor = (k) => SECTOR_COLORS[k] || '#94a3b8';
const isNewThisQuarter = (h) => h.shares > 1e-9 && (h.qHistory[3] || 0) <= 1e-9;

// Green for gains, red for losses; deeper the further from break-even. Colors are in the stylesheet, so they follow the theme.
const returnTile = (r) => !Number.isFinite(r) ? 'tile' : `tile tile-${r >= 0 ? 'up' : 'dn'}${Math.abs(r) >= 0.25 ? 3 : Math.abs(r) >= 0.08 ? 2 : 1}`;
// A few holdings don't need a tall map.
const mapHeight = (el, n) => { el.style.minHeight = n <= 2 ? '180px' : n <= 4 ? '240px' : ''; };

// Ticker and a small line under it, centered in each tile. The small line drops its last part when it would touch the edges.
const tileText = (leaf, nameOf, partsOf) => leaf.each(function (d) {
  const w = d.x1 - d.x0, h = d.y1 - d.y0;
  if (w < 30 || h < 20) return;
  const big = Math.max(10, Math.min(24, w / 4.2, h / 3)), small = Math.max(9, Math.min(13, big * 0.58));
  const two = h >= big + small + 10 && w >= 54, cy = h / 2 - (two ? small * 0.7 : 0);
  const text = (y, size, weight) => d3.select(this).append('text').attr('x', w / 2).attr('y', y).attr('dy', '0.35em')
    .attr('text-anchor', 'middle').attr('font-size', `${size}px`).attr('font-weight', weight).attr('pointer-events', 'none');
  text(cy, big, 700).text(nameOf(d.data));
  if (!two) return;
  const line = text(cy + big * 0.62 + small * 0.9, small, 400), node = line.node();
  partsOf(d.data).filter(Boolean).forEach((p, i) => line.append('tspan').attr('font-weight', i ? 600 : 400).attr('dx', i ? '.35em' : 0).text(p));
  while (node.childNodes.length > 1 && node.getComputedTextLength() > w - 16) node.lastChild.remove();
});

function renderOverviewTreemap(pData) {
  const container = document.getElementById('ov-treemap');
  container.innerHTML = '';
  const valid = pData.selectedOpen.filter(h => h.marketValue > 0);
  if (!valid.length) {
    container.innerHTML = '<div class="absolute inset-0 flex items-center justify-center text-xs fx-muted">No open holdings to show.</div>';
    return;
  }
  mapHeight(container, valid.length);
  const width = container.clientWidth || 800;
  const height = container.clientHeight || 400;
  const root = d3.hierarchy({ children: valid }).sum(d => d.marketValue || 0).sort((a, b) => b.value - a.value);
  d3.treemap().tile(d3.treemapSquarify.ratio(1.4)).size([width, height]).paddingInner(3).round(true)(root);

  const svg = d3.select(container).append('svg')
    .attr('width', width).attr('height', height)
    .attr('class', 'absolute inset-0 block');
  const tip = chartTip(container);

  const leaf = svg.selectAll('g').data(root.leaves()).enter().append('g')
    .attr('transform', d => `translate(${d.x0},${d.y0})`)
    .attr('class', d => `${returnTile(d.data.noCost ? NaN : d.data.priceReturn)} cursor-pointer`)
    .attr('tabindex', 0)
    .attr('role', 'button')
    .attr('aria-label', d => `${d.data.ticker}, ${d.data.weight.toFixed(1)}% of portfolio, ${d.data.noCost ? 'cost not known' : fmtPct(d.data.priceReturn, true)}`)
    .on('click', (_, d) => window.openStock(d.data.ticker))
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); window.openStock(d.data.ticker); } })
    .on('mousemove', (event, d) => {
      const h = d.data;
      const [mx, my] = d3.pointer(event, container);
      tip.style('opacity', 1)
        .style('left', `${Math.min(mx + 14, width - 230)}px`)
        .style('top', `${Math.min(my + 14, height - 80)}px`)
        .html(`<div class="font-bold">${escapeHtml(h.ticker)} <span class="font-normal text-slate-300">${escapeHtml(h.name)}</span></div>` +
          `<div class="text-slate-300">${escapeHtml(h.sector)} &middot; ${fmtNum(h.shares)} shares</div>` +
          `<div class="font-mono mt-0.5">${fmtUSD(h.marketValue)} &middot; ${h.weight.toFixed(1)}% &middot; ${h.noCost ? 'cost not known' : fmtPct(h.priceReturn, true)}</div>`);
    })
    .on('mouseleave', () => tip.style('opacity', 0));

  leaf.append('rect')
    .attr('width', d => Math.max(0, d.x1 - d.x0))
    .attr('height', d => Math.max(0, d.y1 - d.y0))
    .attr('rx', 6);

  tileText(leaf, h => h.ticker, h => [`${h.weight.toFixed(1)}%`, isNewThisQuarter(h) ? 'New' : h.noCost ? '' : `${h.priceReturn >= 0 ? '+' : '−'}${Math.abs(h.priceReturn * 100).toFixed(1)}%`]);
}

// New / added / trimmed / sold since the end of last quarter.
function renderOverviewActivity(pData) {
  const prevShares = (h) => h.qHistory[3] || 0;
  const byWeight = (a, b) => b.marketValue - a.marketValue;
  const open = [...pData.selectedOpen].sort(byWeight);
  const groups = [
    { label: 'New positions', tone: 'up', items: open.filter(isNewThisQuarter) },
    { label: 'Added to', tone: 'up', items: open.filter(h => prevShares(h) > 1e-9 && h.shares > prevShares(h) + 1e-6) },
    { label: 'Trimmed', tone: 'down', items: open.filter(h => prevShares(h) > 1e-9 && h.shares < prevShares(h) - 1e-6) },
    { label: 'Sold out', tone: 'down', items: pData.allHoldings.filter(h => h.shares <= 1e-9 && prevShares(h) > 1e-9) }
  ];
  document.getElementById('ov-activity-quarter').textContent = `since ${fullDate(QUARTER_END_DATES[7])}`;
  const chipCls = {
    up: 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:border-slate-400 dark:hover:border-slate-500 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/25',
    down: 'bg-rose-50 text-rose-800 border-rose-200 hover:border-rose-500 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/25'
  };
  const MAX = 12;
  const html = groups.filter(g => g.items.length).map(g => `
    <div class="py-3.5">
      <div class="flex items-baseline justify-between">
        <h4 class="text-[13px] font-semibold text-slate-900 dark:text-white">${g.label}</h4>
        <span class="text-xs font-mono fx-muted">${g.items.length}</span>
      </div>
      <div class="mt-2 flex flex-wrap gap-1.5">
        ${g.items.slice(0, MAX).map(h => `<button type="button" data-sym="${escapeHtml(h.ticker)}" title="${escapeHtml(h.name)}" class="px-2 py-0.5 rounded border text-[11px] font-ticker font-semibold transition-colors ${chipCls[g.tone]}">${escapeHtml(h.ticker)}</button>`).join('')}
        ${g.items.length > MAX ? `<span class="px-1 text-[11px] fx-muted self-center">+${g.items.length - MAX} more</span>` : ''}
      </div>
    </div>`).join('');
  document.getElementById('ov-holdings').innerHTML = html ||
    `<p class="py-4 text-xs fx-muted">No buys or sells since ${QUARTER_LABELS[7]} ended. Trades you record this quarter will show up here.</p>`;
}

// 100% stacked bars, one per quarter. Shared by Overview and Diversification.
function drawStackedAllocation(container, { labels, snapshots, keys, colorFor, selectedIdx = null, onSelect = null }) {
  container.innerHTML = '';
  const width = container.clientWidth || 720;
  const height = container.clientHeight || 320;
  const compact = width < 480;
  const margin = { top: 10, right: 8, bottom: 26, left: compact ? 38 : 42 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const dark = isDarkTheme();
  const axisText = dark ? '#94a3b8' : '#64748b';

  const rows = labels.map((label, i) => {
    const obj = { quarter: label, idx: i };
    keys.forEach(k => { obj[k] = (snapshots[i] || {})[k] || 0; });
    return obj;
  });
  const stacked = d3.stack().keys(keys)(rows);
  const x = d3.scaleBand().domain(labels).range([0, innerW]).padding(compact ? 0.18 : 0.26);
  const y = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);

  const svg = d3.select(container).append('svg').attr('width', width).attr('height', height).attr('class', 'block');
  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

  g.append('g').call(d3.axisLeft(y).tickValues([0, 25, 50, 75, 100]).tickSize(-innerW).tickFormat(d => `${d}%`))
    .call(s => s.select('.domain').remove())
    .call(s => s.selectAll('line').attr('stroke', dark ? '#1e293b' : '#eef2f6'))
    .call(s => s.selectAll('text').attr('fill', axisText).attr('font-size', '11px').attr('dx', '-4'));

  const step = x.bandwidth() < 30 ? 2 : 1;
  g.append('g').attr('transform', `translate(0,${innerH})`)
    .call(d3.axisBottom(x).tickValues(labels.filter((_, i) => (labels.length - 1 - i) % step === 0)).tickSize(0).tickPadding(8))
    .call(s => s.select('.domain').attr('stroke', dark ? '#334155' : '#cbd5e1'))
    .call(s => s.selectAll('text').attr('fill', axisText).attr('font-size', '11px'));

  if (selectedIdx != null && labels[selectedIdx]) {
    g.append('rect')
      .attr('x', x(labels[selectedIdx]) - 3).attr('y', -3)
      .attr('width', x.bandwidth() + 6).attr('height', innerH + 6)
      .attr('rx', 4).attr('fill', 'none')
      .attr('stroke', dark ? '#34d399' : '#1e7e4f').attr('stroke-width', 1.5);
  }

  const tip = chartTip(container);
  g.selectAll('g.layer').data(stacked).enter().append('g')
    .attr('fill', d => colorFor(d.key))
    .selectAll('rect')
    .data(d => d.map(seg => ({ ...seg, key: d.key })))
    .enter().append('rect')
    .attr('class', onSelect ? 'cursor-pointer' : '')
    .attr('x', d => x(d.data.quarter))
    .attr('y', d => y(d[1]))
    .attr('height', d => Math.max(0, y(d[0]) - y(d[1])))
    .attr('width', x.bandwidth())
    .attr('stroke', dark ? '#0f1621' : '#ffffff').attr('stroke-width', 0.75)
    .on('mousemove', (event, d) => {
      const [mx, my] = d3.pointer(event, container);
      tip.style('opacity', 1).style('left', `${Math.min(mx + 12, width - 180)}px`).style('top', `${Math.max(4, my - 34)}px`)
        .html(`<div class="font-semibold">${escapeHtml(d.key)}</div><div class="font-mono text-slate-300">${d.data.quarter}: ${(d[1] - d[0]).toFixed(1)}%</div>`);
    })
    .on('mouseleave', () => tip.style('opacity', 0))
    .on('click', (_, d) => onSelect && onSelect(d.data.idx));
}

const allocationRowHtml = (label, weight, delta, color) => `
  <div class="py-3 grid grid-cols-[1fr_auto_auto] items-center gap-x-4 text-[13px]">
    <span class="flex items-center gap-2 min-w-0">
      <span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${color}"></span>
      <span class="truncate text-slate-800 dark:text-slate-100">${escapeHtml(label)}</span>
    </span>
    <span class="w-20 text-right">
      <span class="font-mono font-semibold text-slate-900 dark:text-white">${weight.toFixed(1)}%</span>
      <span class="mt-1.5 block h-[3px] rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full" style="width:${Math.min(100, weight)}%;background:${color}"></span></span>
    </span>
    <span class="w-10 text-right font-mono text-xs ${delta > 0.05 ? 'fx-up' : delta < -0.05 ? 'fx-down' : 'fx-muted'}">${Math.abs(delta) < 0.05 ? '0.0' : `${delta > 0 ? '+' : '−'}${Math.abs(delta).toFixed(1)}`}</span>
  </div>`;

function renderOverviewSectors(pData) {
  const live = getLiveSectorWeights(pData);
  const snapshots = QUARTER_LABELS.map((_, i) => i === 8 ? live : weightsOn(QUARTER_END_DATES[i], true));
  const prev = snapshots[7] || {};
  document.getElementById('ov-sectors-quarter').textContent = `${QUARTER_LABELS[8]} · today`;
  const ranked = Object.entries(live).sort((a, b) => b[1] - a[1]);
  document.getElementById('ov-sectors').innerHTML = ranked.map(([k, w]) => allocationRowHtml(k, w, w - (prev[k] || 0), sectorColor(k))).join('');
  document.getElementById('ov-sector-teaser').textContent = ranked.length ? `${ranked.slice(0, 3).map(([k, w]) => `${k} ${w.toFixed(0)}%`).join(' · ')}` : '';
  // The quarterly chart is drawn when the section is open (a closed one has no width).
  if (!document.getElementById('ov-sector-details').open) return;

  // Start the history at the first quarter that held anything.
  const first = Math.max(0, snapshots.findIndex(sn => Object.keys(sn).length));
  const keys = [...new Set(snapshots.flatMap(o => Object.keys(o)))]
    .sort((a, b) => (live[b] || 0) - (live[a] || 0));
  drawStackedAllocation(document.getElementById('ov-sector-stacked'), {
    labels: QUARTER_LABELS.slice(first),
    snapshots: snapshots.slice(first),
    keys,
    colorFor: sectorColor
  });
}
