// ---- Coins: awards members give each other on posts and reports. Pro members get Coins to give each
// month; Coins received from others can be cashed out through Stripe Connect once the rules in coin_cashout_checks pass.
const COINS_URL = `${SUPABASE_URL}/functions/v1/coins`;
const COIN_COLOR = '#d97706';
// The Coin: a gold rim, a pressed-in face and Folio's three rising bars. Flat colors only, so every copy on a page draws the same.
const coinIcon = (cls = 'w-3.5 h-3.5') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="10.6" fill="#a8590a"/><circle cx="12" cy="11.3" r="10.6" fill="#ffd566"/><circle cx="12" cy="11.3" r="8.3" fill="#f7b02e"/><path d="M3.7 11.3a8.3 8.3 0 0 1 16.6 0q0 .6-.1 1.2a8.3 8.3 0 0 0-16.4 0q-.1-.6-.1-1.2z" fill="#dc9010"/><path d="M3.5 7.9a9.2 9.2 0 0 1 4.3-4.6" fill="none" stroke="#fffbe8" stroke-width="1.15" stroke-linecap="round"/><g fill="#7a3d04"><rect x="7.15" y="12" width="2.6" height="3.6" rx=".8"/><rect x="10.7" y="9.7" width="2.6" height="5.9" rx=".8"/><rect x="14.25" y="7.3" width="2.6" height="8.3" rx=".8"/></g></svg>`;
const COIN_KINDS = { stipend: 'Monthly Pro Coins', award_sent: 'You awarded', award_received: 'Award from', cashout: 'Cashed out', refund: 'Cash-out returned to you', expire: 'Unused Coins expired', adjust: 'Adjustment by Folio', item: 'Foo item' };
// Gift Coins remember where they came from: founding_2026, winter_2026, team:<id>, step_holding_trade, board_2026_12, checkin_2026_12, daily_2026_12, friend_2.
const STEP_NAMES = { step_holding: 'First holding', step_trade: 'First shared trade', step_checklist: 'Foo’s checklist' }, MONTH_COINS = { board: 'leaderboard', checkin: 'check-in', daily: 'daily Coins' };
const giftCoinsName = (ref) => /^(board|checkin|daily)_/.test(ref || '') ? `${fullMonth(ref.replace(/^[a-z]+_/, '').replace('_', '-'))} ${MONTH_COINS[ref.split('_')[0]]}` : /^step_/.test(ref || '') ? STEP_NAMES[ref] || 'First steps' : ref === 'founding_2026' ? 'Grand Opening gift' : /^friend/.test(ref || '') ? 'Bring a friend' : /^team:/.test(ref || '') ? 'Gift from the Folio team' : ref ? `${seasonName(ref.split('_')[0])} gift` : 'Gift from Folio';
const coinDollars = (cents) => `$${(Math.max(0, cents) / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
// What a cash-out of n Coins pays, after Folio's fee (same rounding as coin_cashout_begin).
function coinPayout(n, s) {
  const gross = Math.floor(n * (Number(s?.coin_cents) || 1));
  const fee = Math.round(gross * (Number(s?.fee_pct) || 0) / 100);
  return { gross, fee, net: gross - fee };
}
function coinAwardBtn(u, t) {
  if (!u || !t) return '';
  return `<button type="button" data-coin-award data-u="${escapeHtml(u)}" data-t="${escapeHtml(t)}" aria-haspopup="dialog" class="cred-vote inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors">${coinIcon()}<span data-coin-n>Award</span></button>`;
}
function paintCoinAwards(root = document) {
  root.querySelectorAll('[data-coin-award]').forEach(b => {
    const v = credVotes.get(`${b.dataset.u}|${b.dataset.t}`);
    if (v && v.coins === undefined) { b.classList.add('hidden'); return; } // Coins migration not run yet
    const own = accountPlan.username && b.dataset.u === accountPlan.username;
    const coins = Number(v?.coins) || 0;
    if (own && !coins && b.dataset.t.startsWith('c:')) { b.classList.add('hidden'); return; } // nothing to show on your own comment
    b.querySelector('[data-coin-n]').textContent = coins ? fmtCount(coins) : 'Award';
    b.classList.toggle('font-mono', coins > 0);
    b.style.color = coins ? COIN_COLOR : '';
    b.style.borderColor = coins ? 'rgba(217,119,6,.45)' : '';
    setTip(b, 'award', coins ? `${fmtCount(coins)} Coins awarded` : own ? 'Awards' : 'Award Coins', coins ? `From ${fmtCount(v.awards || 0)} award${v.awards === 1 ? '' : 's'}.${own ? ' They’re in your wallet.' : ' Press to add yours.'}` : own ? 'Coins that members award you land in your wallet.' : `Thank @${b.dataset.u} with some of your Coins.`);
    if (own) b.dataset.own = '1'; else delete b.dataset.own;
  });
}

// Your wallet (Profile page and the award popover).
const myCoins = { status: 'idle', uid: null, data: null, at: 0, missing: false, busy: '', msg: '', tone: '' };
async function refreshCoins(force = false) {
  const uid = accountPlan.user?.id;
  if (!uid || !supabaseClient || myCoins.missing) return;
  if (!force && myCoins.uid === uid && (myCoins.status === 'loading' || Date.now() - myCoins.at < 60e3)) return;
  Object.assign(myCoins, { uid, status: myCoins.uid === uid && myCoins.data ? 'ready' : 'loading', at: Date.now() });
  const { data, error } = await supabaseClient.rpc('my_coins');
  if (accountPlan.user?.id !== uid) return;
  if (error) { if (/my_coins|function|schema cache/i.test(error.message || '')) myCoins.missing = true; myCoins.status = 'error'; renderProfileCoins(); return; }
  const first = !myCoins.data; Object.assign(myCoins, { status: 'ready', data });
  renderProfileCoins(); if (first && state.activeTab === 'member' && memberView.name === accountPlan.username) renderMember();
  if (coinPop.el) paintCoinPop();
}

async function callCoins(action, extra = {}, retry = true) {
  const session = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
  if (!session) throw new Error('Sign in first.');
  let res;
  try {
    res = await fetch(COINS_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY }, body: JSON.stringify({ action, ...extra }) });
  } catch { throw new Error("Couldn't reach Folio. Check your connection and try again."); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(out.error || (res.status === 404 ? 'Payouts are not set up yet.' : 'Something went wrong. Try again.'));
    err.code = out.code || '';
    if (err.code === 'two_step' && retry && await askTwoStep({ reason: 'Cashing out sends money to your bank, so confirm it’s you first.' })) return callCoins(action, extra, false);
    throw err;
  }
  return out;
}

// Award popover: pick a size; stipend Coins are spent first.
const coinPop = { el: null, btn: null, busy: false, msg: '' };
function closeCoinPop() { coinPop.el?.remove(); Object.assign(coinPop, { el: null, btn: null, busy: false, msg: '' }); }
function placeCoinPop() {
  const { el, btn } = coinPop; if (!el || !btn) return;
  const r = btn.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
  const below = r.bottom + 6 + h < window.innerHeight - 8;
  el.style.left = `${left}px`; el.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`;
}
function paintCoinPop() {
  const { el, btn } = coinPop; if (!el || !btn) return;
  const d = myCoins.data, s = d?.settings || {};
  const give = (Number(d?.gift) || 0) + (Number(d?.earned) || 0);
  const sizes = Array.isArray(s.sizes) && s.sizes.length ? s.sizes : [25, 100, 300];
  const pro = isPro();
  let body;
  if (!d) body = `<p class="fx-muted">${myCoins.status === 'error' ? 'Couldn’t load your Coins. Try again shortly.' : 'Loading your Coins…'}</p>`;
  else if (s.awards_enabled === false) body = '<p class="fx-muted">Coin awards are paused right now.</p>';
  else body = `<div class="grid grid-cols-3 gap-1.5">${sizes.map(n => `<button type="button" data-coin-give="${n}" ${n > give || coinPop.busy ? 'disabled' : ''} class="flex flex-col items-center gap-0.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 disabled:opacity-40 disabled:hover:border-slate-200 dark:disabled:hover:border-slate-700 transition-colors">${coinIcon('w-5 h-5')}<span class="font-mono font-bold text-slate-900 dark:text-white">${fmtCount(n)}</span></button>`).join('')}</div>
      <p class="mt-2 fx-muted">${give ? `You have <span class="font-mono font-semibold text-slate-800 dark:text-slate-100">${fmtCount(give)}</span> Coins to give.` : pro ? 'You’ve used all your Coins. More arrive next month.' : `Pro members get ${fmtCount(s.stipend || 0)} Coins a month to award.`}</p>
      ${!give && !pro ? '<button type="button" data-coin-pro class="mt-1 font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">See Pro</button>' : ''}`;
  el.innerHTML = `<div class="flex items-center justify-between gap-2"><span class="text-[13px] font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">${coinIcon('w-4 h-4')}Award @${escapeHtml(btn.dataset.u)}</span>
      <button type="button" data-coin-close aria-label="Close" class="p-1 rounded-lg fx-muted hover:text-slate-900 dark:hover:text-white"><svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>
    <div class="mt-2">${body}</div>
    ${coinPop.msg ? `<p class="mt-2 text-rose-600 dark:text-rose-400">${escapeHtml(coinPop.msg)}</p>` : ''}
    <p class="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] fx-muted">${cashoutOpen() ? '100 Coins = $1. Members can cash out Coins they receive.' : 'Members can spend Coins on <button type="button" data-coin-foo class="fx-link !text-[11px]">their Foo</button>.'} Awards don’t add Cred.</p>`;
  placeCoinPop();
}
function openCoinPop(b) {
  if (!accountPlan.user) return window.openAuthModal('signup');
  if (b.dataset.own) return window.showToast('Coins members award you land in your wallet on your Profile.', 'info', { label: 'See your Coins', run: () => window.openProfileCard('profile-coins-card') });
  if (coinPop.btn === b) return closeCoinPop();
  closeCoinPop();
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Award Coins');
  el.className = 'fx-card fixed z-[80] w-64 p-3 text-xs shadow-xl';
  document.body.appendChild(el);
  Object.assign(coinPop, { el, btn: b });
  paintCoinPop();
  refreshCoins(!myCoins.data);
}
async function giveCoins(n) {
  const b = coinPop.btn; if (!b || coinPop.busy) return;
  coinPop.busy = true; coinPop.msg = ''; paintCoinPop();
  const { data, error } = await supabaseClient.rpc('coin_award', { name: b.dataset.u, target: b.dataset.t, amount: n });
  coinPop.busy = false;
  if (error) { coinPop.msg = error.hint || 'Couldn’t send the award. Try again.'; paintCoinPop(); return; }
  const key = `${b.dataset.u}|${b.dataset.t}`;
  credVotes.set(key, { ...(credVotes.get(key) || { count: 0, mine: false }), coins: Number(data?.coins) || 0, awards: Number(data?.awards) || 0 });
  paintCoinAwards();
  closeCoinPop();
  window.showToast(`Awarded ${fmtCount(n)} Coins to @${b.dataset.u}.`, 'success', { label: 'See your Coins', run: () => window.openProfileCard('profile-coins-card') });
  refreshCoins(true);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-coin-award]');
  if (b) { e.preventDefault(); e.stopPropagation(); openCoinPop(b); return; }
  if (!coinPop.el) return;
  if (!coinPop.el.contains(e.target)) { closeCoinPop(); return; }
  const g = e.target.closest('[data-coin-give]');
  if (g) giveCoins(Number(g.dataset.coinGive));
  else if (e.target.closest('[data-coin-close]')) closeCoinPop();
  else if (e.target.closest('[data-coin-foo]')) { closeCoinPop(); window.switchTab('avatar'); }
  else if (e.target.closest('[data-coin-pro]')) { closeCoinPop(); window.switchTab('membership'); }
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && coinPop.el) closeCoinPop(); });
window.addEventListener('resize', () => placeCoinPop());
window.addEventListener('scroll', () => placeCoinPop(), { passive: true, capture: true });

// Turning Coins into money is off until it's switched on in Studio. Until then the site says "Coming soon" and shows no dollar amounts.
const cashoutOpen = () => myCoins.data?.settings?.cashout_enabled === true;

// First steps: 100 Coins for a first holding and for a first shared trade. Shown until both are done.
function firstStepsHtml() {
  const steps = window.folioGifts.steps(); if (!accountPlan.user || steps.every(s => s.done)) return '';
  const sharing = showcase.row?.enabled && showcase.row?.post_activity;
  const say = { holding: ['Add your first holding', 'Anything you own, even one share.', 'Add it'],
    trade: ['Share your first trade', sharing ? 'You’re all set. Your Coins come when your first trade shows on your profile.' : 'It shows on your profile as a percentage. You choose how soon.', sharing ? '' : 'Share it'] };
  return `<h3 class="sec-title">First steps</h3><p class="fx-muted mt-0.5">A few Coins for getting set up.</p><ul class="fs-list">${steps.filter(s => say[s.id]).map(s => { const [title, text, act] = say[s.id];
    return `<li class="${s.done ? 'is-done' : ''}"><i>${s.done ? '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.2 5 8.6l4.5-5"/></svg>' : ''}</i>
      <span class="min-w-0 flex-1"><b>${title}</b><span class="block fx-muted">${s.done ? 'Done' : text}</span></span><span class="cg-amt">+${fmtCount(s.coins)}</span>${!s.done && act ? `<button type="button" data-first-step="${s.id}" class="btn btn-sm">${act}</button>` : ''}</li>`; }).join('')}</ul>`;
}
document.addEventListener('click', (e) => {
  const id = e.target.closest?.('[data-first-step]')?.dataset.firstStep; if (!id) return;
  if (id === 'holding' || !state.transactions?.length) window.openHoldingModal(); else window.openShareModal();
});

function renderProfileCoins() {
  if (state.activeTab === 'coins-guide') updateAll();
  if (state.activeTab === 'you') paintYouChips();
  const el = document.getElementById('profile-coins-card'); if (!el) return;
  const signedIn = Boolean(accountPlan.user);
  el.classList.toggle('hidden', !signedIn || myCoins.missing);
  if (!signedIn || myCoins.missing) return;
  refreshCoins(); // at most once a minute
  const d = myCoins.uid === accountPlan.user.id ? myCoins.data : null;
  const title = `<h2 class="sec-title inline-flex items-center gap-1.5">${coinIcon('w-[18px] h-[18px]')}Coins</h2>`;
  if (!d) { el.innerHTML = `${title}<p class="fx-muted mt-2">${myCoins.status === 'error' ? 'Couldn’t load your Coins. It’ll try again shortly.' : 'Loading your Coins…'}</p>`; return; }
  const s = d.settings || {}, c = d.checks || {}, bar = c.bar || {};
  const give = (Number(d.gift) || 0) + (Number(d.earned) || 0);
  const earned = Number(d.earned) || 0, pending = Number(d.pending) || 0;
  const pay = coinPayout(earned, s);
  const minPay = coinPayout(Number(s.min_cashout) || 0, s);
  const conn = d.connect;
  const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  const check = (ok, text, sub = '') => `<li class="flex items-start gap-2 py-1.5"><span class="mt-px w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${ok ? 'bg-emerald-500 text-white' : 'border border-slate-300 dark:border-slate-600'}">${ok ? '<svg class="w-2.5 h-2.5" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.2 5 8.6l4.5-5"/></svg>' : ''}</span>
      <span class="min-w-0"><span class="block ${ok ? 'text-slate-800 dark:text-slate-100' : 'text-slate-600 dark:text-slate-300'}">${text}</span>${sub ? `<span class="block text-[11px] fx-muted">${sub}</span>` : ''}</span></li>`;
  const checks = [
    s.require_pro !== false ? check(c.pro, 'Pro member', c.pro ? '' : '<button type="button" onclick="window.switchTab(\'membership\')" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">See Pro</button>') : '',
    check(c.age, `Account over ${fmtCount(s.min_age_days || 7)} days old`, c.age ? '' : `From ${escapeHtml(fmtDate(c.age_ok_at))}`),
    check(c.cred, `30-day Cred of ${fmtCount(bar.min || 0)}+ and in the top ${Math.round((Number(bar.top) || 0) * 100)}%`, `You: ${fmtCount(Number(bar.month) || 0)}${bar.rank && bar.active ? ` · #${fmtCount(bar.rank)} of ${fmtCount(bar.active)}` : ''}. The bar rises as Folio grows.`),
    check(c.payouts, 'Payouts set up with Stripe', c.payouts ? '' : conn?.details_submitted ? 'Stripe is checking your details.' : 'Stripe checks your identity and bank account. Folio never sees them.'),
    check(c.amount, `At least ${fmtCount(s.min_cashout || 0)} Coins ready (${coinDollars(minPay.gross)})`, c.amount ? '' : `${fmtCount(Math.max(0, (s.min_cashout || 0) - earned))} to go`)
  ].join('');
  const busy = myCoins.busy;
  const btn = (act, label, primary = false, disabled = false) => `<button type="button" data-coins-act="${act}" ${disabled || busy ? 'disabled' : ''} class="btn ${primary ? 'btn-main' : ''}">${busy === act ? 'Working…' : label}</button>`;
  const stripeBtn = !conn ? btn('onboard', 'Set up payouts') : !conn.payouts_enabled ? btn('onboard', 'Finish Stripe setup') : btn('dashboard', 'Stripe dashboard');
  const recent = (Array.isArray(d.recent) ? d.recent : []).slice(0, 6);
  const line = (r) => {
    const who = r.who ? ` @${escapeHtml(r.who)}` : '';
    const label = r.kind === 'award_sent' ? `You awarded${who}` : r.kind === 'award_received' ? `Award from${who || ' a member'}` : r.kind === 'promo' ? giftCoinsName(r.ref) : escapeHtml(COIN_KINDS[r.kind] || r.kind);
    const held = r.kind === 'award_received' && new Date(r.available_at) > new Date();
    return `<li class="flex items-center justify-between gap-3 py-1.5"><span class="min-w-0 truncate">${label}${r.kind === 'adjust' && r.ref ? ` · ${escapeHtml(r.ref)}` : ''}${held ? ` <span class="fx-muted">· ready ${escapeHtml(fmtDate(r.available_at))}</span>` : ''}</span><span class="shrink-0 flex items-center gap-3"><span class="fx-muted">${escapeHtml(timeAgo(r.at))}</span><span class="w-14 text-right font-mono font-semibold ${r.amount < 0 ? 'text-slate-500 dark:text-slate-400' : 'text-emerald-700 dark:text-emerald-400'}">${r.amount > 0 ? '+' : '−'}${fmtCount(Math.abs(r.amount))}</span></span></li>`;
  };
  const cashouts = Array.isArray(d.cashouts) ? d.cashouts : [], open = cashoutOpen();
  const ST = { paid: ['Paid', 'text-emerald-700 dark:text-emerald-400'], pending: ['On its way', 'text-amber-700 dark:text-amber-300'], failed: ['Returned', 'text-rose-600 dark:text-rose-400'] };
  const gifts = window.folioGifts.waiting(), first = firstStepsHtml(), month = window.folioMonth.rows(), soon = d.next_release ? ` The next ones are ready ${escapeHtml(fmtDate(d.next_release))}.` : '';
  el.innerHTML = `<div class="flex items-center justify-between gap-3">${title}<button type="button" data-page="coins-guide" class="fx-link">How Coins work</button></div>
    ${gifts ? `<button type="button" data-gift-open class="gift-row"><img src="${giftPic('launch')}" alt="" width="44" height="44" /><span class="min-w-0"><b>${gifts === 1 ? 'You have a gift' : `You have ${gifts} gifts`}</b><span class="block fx-muted">Open ${gifts === 1 ? 'it' : 'them'} to see what’s inside.</span></span><span class="btn btn-main">Open</span></button>` : ''}
    <div class="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div class="flex items-center gap-3 min-w-0"><img src="${giftPic('coin')}" alt="" width="56" height="56" class="w-14 h-14 shrink-0" />
        <div class="min-w-0"><div class="text-3xl leading-none font-bold font-mono text-slate-900 dark:text-white">${fmtCount(give)}</div>
          <div class="mt-1.5 fx-muted">${give ? 'Yours to spend, or to <button type="button" data-page="feed" class="fx-link">award to members</button>. They never expire.' : `Members award Coins for posts that help them.${isPro() ? '' : ` <button type="button" data-page="membership" class="fx-link">Pro</button> comes with ${fmtCount(s.stipend || 0)} a month.`}`}</div></div></div>
      <button type="button" data-page="avatar" class="btn ${give ? 'btn-main' : ''}">${give ? 'Spend on your Foo' : 'See what they buy'}</button>
    </div>
    ${pending ? `<p class="mt-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface text-slate-600 dark:text-slate-300"><b class="font-mono text-slate-800 dark:text-slate-100">+${fmtCount(pending)}</b> on the way from members.${soon}</p>` : ''}
    ${[first, month].filter(Boolean).map(x => `<div class="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">${x}</div>`).join('')}
    ${recent.length ? `<h3 class="mt-4 text-[11px] font-semibold fx-muted">Latest</h3><ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${recent.map(line).join('')}</ul>` : ''}
    <div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
      ${open ? `<h3 class="text-[11px] font-semibold fx-muted">Cash out</h3>
        <p class="mt-1"><b class="font-mono text-slate-900 dark:text-white">${fmtCount(earned)}</b> ready${earned ? `, about ${coinDollars(pay.net)} after the fee` : ''}. <span class="fx-muted">100 Coins = $1. Folio keeps ${Number(s.fee_pct) || 0}% to cover payment costs.</span></p>
        <ul class="mt-1">${checks}</ul>
        <div class="mt-2 flex flex-wrap gap-2">${btn('cashout', earned >= (s.min_cashout || 0) ? `Cash out ${coinDollars(pay.net)}` : 'Cash out', true, !c.ok)}${stripeBtn}</div>`
      : `<p class="fx-muted"><b class="font-semibold text-slate-700 dark:text-slate-200">Cash out</b> <span class="mx-1 px-1.5 py-0.5 rounded-full bg-slate-900/[.06] dark:bg-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200">Coming soon</span> The rules for which Coins qualify will come with it.</p>${conn ? `<div class="mt-2">${stripeBtn}</div>` : ''}`}
      ${myCoins.msg ? `<p class="mt-2 ${myCoins.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(myCoins.msg)}</p>` : ''}
      ${cashouts.length ? `<ul class="mt-3 divide-y divide-slate-100 dark:divide-slate-800">${cashouts.map(x => `<li class="flex items-center justify-between gap-3 py-1.5"><span class="min-w-0 truncate">${coinDollars(x.net_cents)} <span class="fx-muted">· ${fmtCount(x.coins)} Coins · ${escapeHtml(timeAgo(x.at))}</span></span><span class="shrink-0 font-semibold ${(ST[x.status] || ['', ''])[1]}" ${x.error ? `title="${escapeHtml(x.error)}"` : ''}>${(ST[x.status] || [x.status])[0]}</span></li>`).join('')}</ul>` : ''}
    </div>`;
}
async function coinsAction(act) {
  if (myCoins.busy) return;
  const d = myCoins.data, s = d?.settings || {};
  if (act === 'cashout') {
    const n = Number(d?.earned) || 0, p = coinPayout(n, s);
    if (!window.confirm(`Cash out ${fmtCount(n)} Coins?\n\nYou get ${coinDollars(p.net)} (Folio keeps ${coinDollars(p.fee)}). Stripe sends it to your bank, usually within a few days.`)) return;
  }
  Object.assign(myCoins, { busy: act, msg: '' }); renderProfileCoins();
  try {
    const out = await callCoins(act);
    if (out.url) { location.href = out.url; return; }
    if (act === 'cashout') {
      myCoins.msg = out.status === 'paid' ? `${coinDollars(out.net_cents)} is on its way to your bank.` : 'Your cash-out is being confirmed with Stripe. It shows here once it’s done.';
      myCoins.tone = 'success';
    }
  } catch (err) { Object.assign(myCoins, { msg: err.message, tone: 'error' }); }
  myCoins.busy = '';
  await refreshCoins(true);
  renderProfileCoins();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-coins-act]'); if (b) coinsAction(b.dataset.coinsAct); });
// Back from Stripe's payout setup: ?payouts=done|retry#/profile
async function handlePayoutsReturn(result) {
  if (result === 'retry') { window.showToast('That Stripe link expired. Open it again from Coins on your Profile.'); return; }
  try {
    const st = await callCoins('status');
    window.showToast(st.payouts_enabled ? 'Payouts are set up. You can cash out Coins you receive.' : 'Thanks. Stripe is still checking your details; this can take a few minutes.', st.payouts_enabled ? 'success' : undefined);
  } catch (err) { window.showToast(err.message, 'error'); }
  refreshCoins(true);
}

// Easiest first: one sitting, then a week, then a month or longer. Progress moves a badge up to three places forward.
const BADGE_EASE = ['founding_xxvi', 'skin', 'explorer', 'full_house', 'look_back', 'whale', 'insider', 'plus_one', 'capitol', 'clean_books', 'diamond', 'diversifier', 'dividends', 'copycat', 'filing_nerd', 'bug_hunter', 'hometown', 'trendsetter', 'founding'];
// Where to go to earn one. The others come with time.
const BADGE_GO = { skin: ['Add a holding', 'home'], explorer: ['Open the checklist', 'checklist'], full_house: ['Finish your profile', 'profile-identity-card'], whale: ['Open hedge funds', 'hedge-funds'], insider: ['See insider trades', 'ci-insiders'], capitol: ['See Congress trades', 'ci-congress'], plus_one: ['Bring a friend', 'friend'], bug_hunter: ['Send feedback', 'feedback'], look_back: ['See your week', 'you'], hometown: ['Open the Local board', 'local'] };
function renderProfileBadges() {
  if (state.activeTab === 'you') paintYouChips();
  const el = document.getElementById('profile-badges-card'); if (!el) return;
  const signedIn = Boolean(accountPlan.user);
  el.classList.toggle('hidden', !signedIn || myBadges.missing);
  if (!signedIn || myBadges.missing) return;
  if (myBadges.status !== 'ready') { el.innerHTML = '<h2 class="sec-title">Badges</h2>' + skeletonHtml('lines', 3); return; }
  const earned = (id) => badgeInfo(myBadges.earned[id]);
  // A badge nobody can earn right now only shows for members who have it.
  const can = { founding_xxvi: () => window.folioFounding.open(), plus_one: () => window.folioFriends.ready(), explorer: () => window.folioFirsts.ready(), hometown: () => boardPref.home !== undefined, look_back: () => 'look_back' in myBadges.progress };
  const all = BADGES.filter(b => earned(b.id) || (can[b.id]?.() ?? true));
  const got = all.filter(b => earned(b.id));
  const place = (b) => BADGE_EASE.indexOf(b.id) - (badgeNext(b, null, myBadges.progress[b.id])?.pct || 0) / 100 * 3;
  const left = all.filter(b => !earned(b.id)).sort((x, y) => place(x) - place(y));
  const levels = BADGES.reduce((n, b) => n + (earned(b.id)?.level || 0), 0);
  const tile = (b, next) => {
    const e = earned(b.id), go = (next === true || b.id === 'plus_one' || !e && b.id === 'bug_hunter') && BADGE_GO[b.id]; const p = myBadges.progress[b.id];
    const nx = badgeNext(b, e, p);
    const top = e && p && p.next == null && b.unit;
    const prog = nx ? `<div class="mt-2"><div class="h-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${nx.pct.toFixed(0)}%"></div></div><div class="mt-1 flex justify-between gap-2 text-[11px] fx-muted"><span>${escapeHtml(nx.label)}</span>${nx.nums ? `<span class="font-mono shrink-0">${escapeHtml(nx.nums)}</span>` : ''}</div></div>` : '';
    return `<li class="bdg-tile ${e ? 'is-earned' : ''} flex gap-3 p-3 rounded-xl border ${e ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-folio-darkSurface' : 'border-dashed border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/30'}">
      <span class="shrink-0">${badgeArt(b.id, { size: 52, locked: !e, level: e?.level || 1 })}</span>
      <span class="min-w-0 flex-1"><span class="flex flex-wrap items-center gap-1.5"><span class="text-[13px] font-semibold ${e ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}">${escapeHtml(b.name)}</span>${e && b.unit ? `<span class="px-1.5 py-px rounded-md text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Level ${e.level}</span>` : ''}</span>
      <span class="block fx-muted mt-0.5 leading-snug">${escapeHtml(e ? b.earned : b.how)}</span>
      ${e ? `<span class="block mt-1 text-[11px] font-semibold text-slate-900 dark:text-white">Earned ${escapeHtml(badgeDate(e.at))}${top ? ' · Top level reached' : ''}</span>` : ''}${prog}${go ? `<button type="button" data-badge-go="${go[1]}" class="fx-link mt-1.5">${go[0]}</button>` : ''}</span></li>`;
  };
  const list = (name, items, next) => items.length ? `<h3 class="mt-5 mb-2 text-[11px] font-semibold fx-muted">${name}</h3><ul class="grid grid-cols-1 sm:grid-cols-2${next ? ' lg:grid-cols-3' : ''} gap-2">${items.map(b => tile(b, next)).join('')}</ul>` : '';
  const open = el.querySelector('details')?.open, num = (n, t) => `<div><div class="text-lg font-bold text-slate-900 dark:text-white">${n}</div><div class="text-[11px] fx-muted">${t}</div></div>`;
  el.innerHTML = `<div class="flex items-start justify-between gap-4">
      <div><h2 class="sec-title">Badges</h2><p class="fx-muted mt-0.5">They show on your ${accountPlan.isPublic ? 'public profile' : 'profile once it’s public'}, level up as you go, and are yours to keep.</p></div>
      ${got.length ? `<div class="flex gap-5 text-right shrink-0">${num(got.length, 'earned')}${levels > got.length ? num(levels, 'levels') : ''}</div>` : ''}
    </div>
    ${list('Yours', got)}${list('Next up', left.slice(0, 3), true)}
    ${left.length > 3 ? `<details class="fold mt-4"${open ? ' open' : ''}><summary class="font-semibold text-slate-900 dark:text-white">See all badges</summary>
      <p class="fx-muted mt-3 -mb-2">Holdings count once they’ve been in your portfolio for 30 days.</p>${list('Later', left.slice(3))}</details>` : ''}`;
}

document.getElementById('profile-badges-card')?.addEventListener('click', (e) => {
  const to = e.target.closest('[data-badge-go]')?.dataset.badgeGo; if (!to) return;
  if (to === 'feedback') window.openFeedback(); else if (to === 'friend') window.folioFriends.open(); else if (to === 'local') window.openBoard('local'); else if (to === 'checklist') window.folioFirsts.open(); else if (to.endsWith('-card')) window.openProfileCard(to); else window.switchTab(LINK_ONLY_TABS.has(to) && !isPro() ? 'home' : to);   // the full lists are Pro; free members look stocks up here
});

function coinsBar(members) {
  return members < 5000 ? { min: 40, top: 0.10 } : members < 50000 ? { min: 100, top: 0.05 } : { min: 250, top: 0.02 };
}
