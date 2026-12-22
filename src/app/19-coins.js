// ---- Coins: awards members give each other on posts and reports. Pro members get Coins to give each
// month; Coins received from others can be cashed out through Stripe Connect once the rules in coin_cashout_checks pass.
const COINS_URL = `${SUPABASE_URL}/functions/v1/coins`;
const COIN_COLOR = '#d97706';
const coinIcon = (cls = 'w-3.5 h-3.5') => `<svg class="${cls}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M10 6.2a2.5 2.5 0 1 0 0 3.6"/></svg>`;
const COIN_KINDS = { promo: 'Founding 2026 Coins', stipend: 'Monthly Pro Coins', award_sent: 'You awarded', award_received: 'Award from', cashout: 'Cashed out', refund: 'Cash-out returned to you', expire: 'Unused Coins expired', adjust: 'Adjustment by Folio', item: 'Avatar item' };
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
  Object.assign(myCoins, { status: 'ready', data });
  renderProfileCoins();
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
  else body = `<div class="grid grid-cols-3 gap-1.5">${sizes.map(n => `<button type="button" data-coin-give="${n}" ${n > give || coinPop.busy ? 'disabled' : ''} class="flex flex-col items-center gap-0.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 disabled:opacity-40 disabled:hover:border-slate-200 dark:disabled:hover:border-slate-700 transition-colors"><span style="color:${COIN_COLOR}">${coinIcon('w-4 h-4')}</span><span class="font-mono font-bold text-slate-900 dark:text-white">${fmtCount(n)}</span></button>`).join('')}</div>
      <p class="mt-2 fx-muted">${give ? `You have <span class="font-mono font-semibold text-slate-800 dark:text-slate-100">${fmtCount(give)}</span> Coins to give.` : pro ? 'You’ve given all your Coins this month. More arrive next month.' : `Pro members get ${fmtCount(s.stipend || 0)} Coins a month to award.`}</p>
      ${!give && !pro ? '<button type="button" data-coin-pro class="mt-1 font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">See Pro</button>' : ''}`;
  el.innerHTML = `<div class="flex items-center justify-between gap-2"><span class="text-[13px] font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5"><span style="color:${COIN_COLOR}">${coinIcon('w-4 h-4')}</span>Award @${escapeHtml(btn.dataset.u)}</span>
      <button type="button" data-coin-close aria-label="Close" class="p-1 rounded-lg fx-muted hover:text-slate-900 dark:hover:text-white"><svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></div>
    <div class="mt-2">${body}</div>
    ${coinPop.msg ? `<p class="mt-2 text-rose-600 dark:text-rose-400">${escapeHtml(coinPop.msg)}</p>` : ''}
    <p class="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] fx-muted">${cashoutOpen() ? '100 Coins = $1. Members can cash out Coins they receive.' : 'Members can spend Coins on their Foo.'} Awards don’t add Cred.</p>`;
  placeCoinPop();
}
function openCoinPop(b) {
  if (!accountPlan.user) return window.openAuthModal('signup');
  if (b.dataset.own) return window.showToast('Coins members award you land in your wallet on your Profile.');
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
  window.showToast(`Awarded ${fmtCount(n)} Coins to @${b.dataset.u}.`, 'success');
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
  else if (e.target.closest('[data-coin-pro]')) { closeCoinPop(); window.switchTab('membership'); }
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && coinPop.el) closeCoinPop(); });
window.addEventListener('resize', () => placeCoinPop());
window.addEventListener('scroll', () => placeCoinPop(), { passive: true, capture: true });

// Turning Coins into money is off until it's switched on in Studio. Until then the site says "Coming soon" and shows no dollar amounts.
const cashoutOpen = () => myCoins.data?.settings?.cashout_enabled === true;

function renderProfileCoins() {
  const el = document.getElementById('profile-coins-card'); if (!el) return;
  const signedIn = Boolean(accountPlan.user);
  el.classList.toggle('hidden', !signedIn || myCoins.missing);
  if (!signedIn || myCoins.missing) return;
  refreshCoins(); // at most once a minute
  const d = myCoins.uid === accountPlan.user.id ? myCoins.data : null;
  const title = `<h2 class="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5"><span style="color:${COIN_COLOR}">${coinIcon('w-4 h-4')}</span>Coins</h2>`;
  if (!d) { el.innerHTML = `${title}<p class="fx-muted mt-2">${myCoins.status === 'error' ? 'Couldn’t load your Coins. It’ll try again shortly.' : 'Loading your Coins…'}</p>`; return; }
  const s = d.settings || {}, c = d.checks || {}, bar = c.bar || {};
  const give = (Number(d.gift) || 0) + (Number(d.earned) || 0);
  const earned = Number(d.earned) || 0, pending = Number(d.pending) || 0, promo = Math.max(0, Number(d.promo) || 0), fromPro = Math.max(0, (Number(d.gift) || 0) - promo);
  const pay = coinPayout(earned, s);
  const minPay = coinPayout(Number(s.min_cashout) || 0, s);
  const conn = d.connect;
  const stat = (v, label, sub = '') => `<div class="p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface min-w-0"><div class="text-lg font-bold font-mono text-slate-900 dark:text-white">${v}</div><div class="text-[11px] fx-muted">${label}</div>${sub ? `<div class="text-[11px] fx-muted mt-0.5">${sub}</div>` : ''}</div>`;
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
  const btn = (act, label, primary = false, disabled = false) => `<button type="button" data-coins-act="${act}" ${disabled || busy ? 'disabled' : ''} class="px-3 py-2 rounded-xl font-semibold disabled:opacity-50 ${primary ? 'bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900' : 'border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'}">${busy === act ? 'Working…' : label}</button>`;
  const stripeBtn = !conn ? btn('onboard', 'Set up payouts') : !conn.payouts_enabled ? btn('onboard', 'Finish Stripe setup') : btn('dashboard', 'Stripe dashboard');
  const recent = (Array.isArray(d.recent) ? d.recent : []).slice(0, 10);
  const line = (r) => {
    const who = r.who ? ` @${escapeHtml(r.who)}` : '';
    const label = r.kind === 'award_sent' ? `You awarded${who}` : r.kind === 'award_received' ? `Award from${who || ' a member'}` : escapeHtml(COIN_KINDS[r.kind] || r.kind);
    const held = r.kind === 'award_received' && new Date(r.available_at) > new Date();
    return `<li class="flex items-center justify-between gap-3 py-1.5"><span class="min-w-0 truncate">${label}${r.kind === 'adjust' && r.ref ? ` · ${escapeHtml(r.ref)}` : ''}${held ? ` <span class="fx-muted">· ready ${escapeHtml(fmtDate(r.available_at))}</span>` : ''}</span><span class="shrink-0 flex items-center gap-3"><span class="fx-muted">${escapeHtml(timeAgo(r.at))}</span><span class="w-14 text-right font-mono font-semibold ${r.amount < 0 ? 'text-slate-500 dark:text-slate-400' : 'text-emerald-700 dark:text-emerald-400'}">${r.amount > 0 ? '+' : '−'}${fmtCount(Math.abs(r.amount))}</span></span></li>`;
  };
  const cashouts = Array.isArray(d.cashouts) ? d.cashouts : [], open = cashoutOpen();
  const ST = { paid: ['Paid', 'text-emerald-700 dark:text-emerald-400'], pending: ['On its way', 'text-amber-700 dark:text-amber-300'], failed: ['Returned', 'text-rose-600 dark:text-rose-400'] };
  el.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-3">
      <div class="max-w-xl">${title}
        <p class="fx-muted mt-0.5">Members award Coins on posts and reports they find useful. Pro members get ${fmtCount(s.stipend || 0)} Coins a month. Give Coins to others, or spend them on your Foo.${open ? ' Coins you receive can also be cashed out.' : ''}</p></div>
      <button type="button" data-page="avatar" class="fx-chip">Spend on your Foo</button>
    </div>
    <div class="mt-3 grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
      ${stat(fmtCount(give), 'To give or spend', [fromPro ? `${fmtCount(fromPro)} from Pro` : '', promo ? `${fmtCount(promo)} never expire` : ''].filter(Boolean).join(' · '))}
      ${open ? stat(fmtCount(earned), 'Ready to cash out', earned ? `About ${coinDollars(pay.net)} after the fee` : '') : ''}
      ${stat(fmtCount(pending), 'On hold', pending && d.next_release ? `Next ready ${escapeHtml(fmtDate(d.next_release))}` : `Held ${fmtCount(s.hold_days || 0)} days`)}
      ${stat(fmtCount(Number(d.received) || 0), 'Received, all time', `${fmtCount(Number(d.given) || 0)} given`)}
    </div>
    <div class="mt-4 grid gap-x-6 gap-y-4" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))">
      <div class="min-w-0">
        <h3 class="text-[11px] font-semibold fx-muted">Cash out${open ? '' : ' <span class="ml-1 px-1.5 py-0.5 rounded-full bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200">Coming soon</span>'}</h3>
        ${open ? `<ul class="mt-1">${checks}</ul>
        <div class="mt-2 flex flex-wrap gap-2">${btn('cashout', earned >= (s.min_cashout || 0) ? `Cash out ${coinDollars(pay.net)}` : 'Cash out', true, !c.ok)}${stripeBtn}</div>`
        : `<p class="mt-2 text-slate-700 dark:text-slate-200 leading-relaxed">We’re still working on cash-out. There’s no date yet, and the rules for which Coins qualify will come with it. Until then, you can award your Coins or spend them on your Foo.</p>${conn ? `<div class="mt-2">${stripeBtn}</div>` : ''}`}
        ${myCoins.msg ? `<p class="mt-2 ${myCoins.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(myCoins.msg)}</p>` : ''}
        ${cashouts.length ? `<ul class="mt-3 divide-y divide-slate-100 dark:divide-slate-800">${cashouts.map(x => `<li class="flex items-center justify-between gap-3 py-1.5"><span class="min-w-0 truncate">${coinDollars(x.net_cents)} <span class="fx-muted">· ${fmtCount(x.coins)} Coins · ${escapeHtml(timeAgo(x.at))}</span></span><span class="shrink-0 font-semibold ${(ST[x.status] || ['', ''])[1]}" ${x.error ? `title="${escapeHtml(x.error)}"` : ''}>${(ST[x.status] || [x.status])[0]}</span></li>`).join('')}</ul>` : ''}
      </div>
      <div class="min-w-0">
        <h3 class="text-[11px] font-semibold fx-muted">Latest</h3>
        ${recent.length ? `<ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${recent.map(line).join('')}</ul>` : '<p class="mt-2 fx-muted">No Coins yet. Awards show up here.</p>'}
      </div>
    </div>
    <p class="mt-4 text-[11px] fx-muted">${open ? `100 Coins = $1. Folio keeps ${Number(s.fee_pct) || 0}% of each cash-out to cover payment costs. ` : ''}Coins you receive are held ${fmtCount(s.hold_days || 0)} days first. Monthly Pro Coins can be given or spent${open ? ', not cashed out' : ''}; unused ones roll over ${s.rollover_months === 1 ? 'one month' : `${s.rollover_months || 0} months`}, then expire. You can give one member up to ${fmtCount(s.pair_cap || 0)} Coins a month. Coins don’t add Cred.</p>`;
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

function renderProfileBadges() {
  const el = document.getElementById('profile-badges-card'); if (!el) return;
  const signedIn = Boolean(accountPlan.user);
  el.classList.toggle('hidden', !signedIn || myBadges.missing);
  if (!signedIn || myBadges.missing) return;
  if (myBadges.status !== 'ready') { el.innerHTML = '<h2 class="text-sm font-semibold text-slate-900 dark:text-white">Badges</h2>' + skeletonHtml('lines', 3); return; }
  const earned = (id) => badgeInfo(myBadges.earned[id]);
  // A badge nobody can earn anymore only shows for members who have it.
  const all = BADGES.filter(b => !b.limited || earned(b.id) || window.folioFounding.open());
  const got = all.filter(b => earned(b.id)).length;
  const levels = BADGES.reduce((n, b) => n + (earned(b.id)?.level || 0), 0);
  const tile = (b) => {
    const e = earned(b.id); const p = myBadges.progress[b.id];
    const nx = badgeNext(b, e, p);
    const top = e && p && p.next == null && b.unit;
    const prog = nx ? `<div class="mt-2"><div class="h-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${nx.pct.toFixed(0)}%"></div></div><div class="mt-1 flex justify-between gap-2 text-[11px] fx-muted"><span>${escapeHtml(nx.label)}</span>${nx.nums ? `<span class="font-mono shrink-0">${escapeHtml(nx.nums)}</span>` : ''}</div></div>` : '';
    return `<li class="bdg-tile ${e ? 'is-earned' : ''} flex gap-3 p-3 rounded-xl border ${e ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-folio-darkSurface' : 'border-dashed border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/30'}">
      <span class="shrink-0">${badgeArt(b.id, { size: 52, locked: !e, level: e?.level || 1 })}</span>
      <span class="min-w-0 flex-1"><span class="flex flex-wrap items-center gap-1.5"><span class="text-[13px] font-semibold ${e ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}">${escapeHtml(b.name)}</span>${e && !b.limited ? `<span class="px-1.5 py-px rounded-md text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Level ${e.level}</span>` : ''}</span>
      <span class="block fx-muted mt-0.5 leading-snug">${escapeHtml(e ? b.earned : b.how)}</span>
      ${e ? `<span class="block mt-1 text-[11px] font-semibold text-slate-900 dark:text-white">Earned ${escapeHtml(badgeDate(e.at))}${top ? ' · Top level reached' : ''}</span>` : ''}${prog}</span></li>`;
  };
  el.innerHTML = `<div class="flex flex-wrap items-end justify-between gap-3">
      <div><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Badges</h2><p class="fx-muted mt-0.5">${accountPlan.isPublic ? 'Badges you earn show on your public profile.' : 'Badges show on your profile when it’s public.'} Each one levels up as you go, and what you earn is yours to keep. Holdings count once they’ve been in your portfolio for 30 days.</p></div>
      <div class="flex gap-5 text-right"><div><div class="text-lg font-bold text-slate-900 dark:text-white">${got}<span class="text-sm fx-muted font-semibold"> / ${all.length}</span></div><div class="text-[11px] fx-muted">badges</div></div><div><div class="text-lg font-bold text-slate-900 dark:text-white">${levels}</div><div class="text-[11px] fx-muted">levels</div></div></div>
    </div>
    <div class="mt-2 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div class="h-full rounded-full bg-slate-700 dark:bg-slate-300" style="width:${(got / all.length * 100).toFixed(0)}%"></div></div>
    ${BADGE_GROUPS.map(g => `<h3 class="mt-5 mb-2 text-[11px] font-semibold fx-muted">${escapeHtml(g.name)}</h3>
      <ul class="grid grid-cols-1 sm:grid-cols-2 gap-2">${all.filter(b => b.group === g.id).sort((x, y) => Boolean(earned(y.id)) - Boolean(earned(x.id))).map(tile).join('')}</ul>`).join('')}`;
}

function coinsBar(members) {
  return members < 5000 ? { min: 40, top: 0.10 } : members < 50000 ? { min: 100, top: 0.05 } : { min: 250, top: 0.02 };
}
