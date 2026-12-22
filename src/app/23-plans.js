function renderWorkspacePlan() {
  const el = document.getElementById('workspace-plan-card');
  const proLine = isPro() ? 'Everything is on: trade directions, alerts, screenshot import and more.'
    : accountPlan.user ? 'Every tool for your own portfolio is included. Pro adds what the big investors are doing.'
    : 'Every tool for your own portfolio works without an account. Sign in to sync across devices.';
  el.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-3">
    <div><div class="fx-muted">Current plan</div><div class="text-base font-semibold text-slate-900 dark:text-white mt-0.5">${escapeHtml(planLabel())}</div><div class="fx-muted mt-1">${proLine}</div></div>
    <button type="button" data-page="membership" class="fx-chip">${isPro() ? 'View membership' : 'Compare plans'}</button>
  </div>`;
}

const planMark = (v) => v === true ? '<svg class="w-4 h-4 text-slate-900 dark:text-white" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24" role="img" aria-label="Included"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>'
  : v === false ? '<span class="text-slate-300 dark:text-slate-600" aria-label="Not included">—</span>'
  : `<span class="text-xs font-medium text-slate-700 dark:text-slate-200">${escapeHtml(v)}</span>`;

// "In your portfolio now": how many big investors are in the member's own stocks. Real counts only, so it hides when there are none.
function proNowText() {
  if (isPro() || !backers.data || window.isExamplePortfolio()) return '';
  const funds = new Set(), people = new Set(); let insiders = 0;
  for (const b of Object.values(backers.data)) {   // only ever loaded for stocks the member owns
    (b.funds || []).forEach(f => funds.add(f.name)); (b.congress?.members || []).forEach(m => people.add(m.name)); insiders += (b.insiders?.buyers || 0) + (b.insiders?.sellers || 0);
  }
  const say = (n, one, many) => n ? `<strong class="text-slate-900 dark:text-white">${fmtCount(n)} ${n === 1 ? one : many}</strong>` : '';
  const parts = [say(funds.size, 'hedge fund', 'hedge funds'), say(people.size, 'member of Congress', 'members of Congress'), say(insiders, 'company insider', 'company insiders')].filter(Boolean);
  return parts.length ? `In your stocks right now: ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}. Pro shows who’s buying and who’s selling.` : '';
}

function renderMembership() {
  const points = document.getElementById('pro-points');
  if (!points.childElementCount) points.innerHTML = PRO_POINTS.map(([icon, title, text]) => `<li class="flex gap-3.5 sm:block"><svg class="w-5 h-5 mt-0.5 sm:mt-0 shrink-0 text-slate-900 dark:text-white" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><div><h2 class="sm:mt-2.5 text-sm font-semibold text-slate-900 dark:text-white">${title}</h2><p class="mt-1 text-xs fx-muted leading-relaxed">${text}</p></div></li>`).join('');
  if (state.activeTab === 'membership' && !isPro()) loadBackers(computePortfolio().selectedOpen.map(h => h.ticker));
  const now = document.getElementById('pro-now'), nowText = proNowText(); now.classList.toggle('hidden', !nowText); now.innerHTML = nowText;
  const p = PRO_PRICE[billingPeriod];
  document.querySelectorAll('[data-billing]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.billing === billingPeriod)));
  document.getElementById('pro-price').textContent = p.show || p.price;
  document.getElementById('pro-price-unit').textContent = p.showUnit || p.unit;
  document.getElementById('pro-price-sub').textContent = p.sub;
  document.getElementById('pro-price-note').textContent = p.note;
  const body = document.getElementById('plan-grid-body');
  if (!body.childElementCount) {
    body.innerHTML = PLAN_FEATURES.map(([group, rows]) => `
      <div role="row" class="plan-row border-t border-slate-100 dark:border-slate-800/80"><div role="rowheader" class="plan-cell !pt-5 !pb-2 text-[11px] font-semibold fx-muted">${escapeHtml(group)}</div><div class="plan-cell"></div><div class="plan-cell plan-pro"></div></div>
      ${rows.map(([name, free, pro]) => `<div role="row" class="plan-row border-t border-slate-100 dark:border-slate-800/60">
        <div role="rowheader" class="plan-cell text-xs font-medium text-slate-800 dark:text-slate-200">${escapeHtml(name)}</div>
        <div role="cell" class="plan-cell">${planMark(free)}</div>
        <div role="cell" class="plan-cell plan-pro">${planMark(pro)}</div>
      </div>`).join('')}`).join('');
  }
  const signedIn = Boolean(accountPlan.user), ready = accountPlan.status === 'ready';
  document.querySelector('[data-plan-current="free"]').classList.toggle('hidden', !(signedIn && ready && !isPro()));
  document.querySelector('[data-plan-current="pro"]').classList.toggle('hidden', !isPro());
  const freeBtn = document.getElementById('btn-plan-free');
  freeBtn.textContent = !signedIn ? 'Get Free' : isPro() ? 'Included' : 'Current';
  freeBtn.disabled = signedIn;
  freeBtn.classList.toggle('opacity-60', signedIn);
  const proBtn = document.getElementById('btn-plan-pro');
  if (!proBtn.dataset.busy) proBtn.textContent = !signedIn || !isPro() ? 'Get Pro' : accountPlan.hasBilling ? 'Manage billing' : 'Import screenshot';
  const promo = promoInfo();
  if (!proBtn.dataset.busy && promo.active) proBtn.textContent = 'Keep Pro';
  const end = accountPlan.periodEnd ? fmtShortDate(accountPlan.periodEnd) : '';
  document.getElementById('plan-pro-note').textContent = !signedIn ? 'Sign in required'
    : promo.active ? `Free until ${promo.date}`
    : isPro() ? (accountPlan.cancelAtPeriodEnd && end ? `Ends ${end}` : end ? `Renews ${end}` : accountPlan.proSince ? `Since ${fmtShortDate(accountPlan.proSince)}` : '')
    : accountPlan.status === 'unavailable' ? "Couldn't check your plan" : 'Cancel anytime';
  renderPromoPanel(promo);
}

// ---- Free Pro (admin grants and promo codes) ----
// Promo codes are off for now: Pro is given by hand in Studio ("Save plan", or "Give free Pro" until a date).
// Set to true to bring back the code box on Membership, #/redeem/CODE links and Studio's promo codes card.
// The server side stays in place either way.
const PROMO_CODES_ENABLED = false;
const PAYING_STATUSES = new Set(['active', 'trialing', 'past_due']);
// active: free Pro is running and they aren't paying yet. ended: it ran out in the last 30 days and they're on Free.
function promoInfo() {
  const none = { active: false, ended: false };
  const until = accountPlan.promoUntil;
  if (!accountPlan.user || accountPlan.status !== 'ready' || !until) return none;
  const t = new Date(until).getTime();
  if (!Number.isFinite(t) || PAYING_STATUSES.has(accountPlan.subStatus || '')) return none;
  const now = Date.now(), date = fmtShortDate(until);
  if (t > now && accountPlan.plan === 'pro') return { active: true, ended: false, until, date, daysLeft: Math.ceil((t - now) / 86_400_000) };
  if (t <= now && !isPro() && now - t < 30 * 86_400_000) return { active: false, ended: true, until, date };
  return none;
}

function renderPromoPanel(promo = promoInfo()) {
  const box = document.getElementById('plan-promo');
  box.classList.toggle('hidden', !promo.active && !promo.ended);
  if (promo.active || promo.ended) {
    const soon = promo.active && promo.daysLeft <= 7;
    const dot = promo.active && !soon ? 'bg-emerald-500' : 'bg-amber-500';
    box.innerHTML = `<span class="w-2 h-2 rounded-full ${dot} shrink-0" aria-hidden="true"></span>
      <div class="flex-1 min-w-[220px]">
        <div class="text-sm font-semibold text-slate-900 dark:text-white">${promo.active ? `Pro is free until ${escapeHtml(promo.date)}${soon ? ` · ${promo.daysLeft <= 1 ? 'ends tomorrow' : `${promo.daysLeft} days left`}` : ''}` : `Your free Pro ended on ${escapeHtml(promo.date)}`}</div>
        <p class="text-xs fx-muted mt-0.5">${promo.active
          ? `Subscribe now to keep Pro at ${PRO_PRICE.month.price}/month or ${PRO_PRICE.year.price}/year. You won't be charged until ${escapeHtml(promo.date)}. If you do nothing, you go back to Free and nothing is charged.`
          : `You're on Free now. Pick monthly or yearly above to get Pro back.`}</p>
      </div>
      <button type="button" data-promo-keep class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">${promo.active ? 'Keep Pro' : 'Get Pro'}</button>`;
  }
  // Paying members have nothing to redeem.
  document.getElementById('promo-form').classList.toggle('hidden', !PROMO_CODES_ENABLED || (PAYING_STATUSES.has(accountPlan.subStatus || '') && isPro()));
}

const PROMO_ERRORS = {
  sign_in: 'Sign in to redeem a code.',
  invalid_code: "That code isn't valid. Check the spelling, or it may have expired.",
  used_up: 'That code has been used as many times as it allows.',
  already_redeemed: "You've already used this code.",
  already_paying: 'You already pay for Pro, so a free-time code has nothing to add.',
  already_pro: 'You already have Pro with no end date.'
};
const PENDING_PROMO_KEY = 'folio_pending_promo';
let promoBusy = false;

async function redeemPromo(raw) {
  const code = String(raw || '').trim().toUpperCase();
  const msg = document.getElementById('promo-msg');
  const say = (text, tone = 'muted') => { msg.textContent = text; msg.className = `text-xs basis-full sm:basis-auto ${tone === 'error' ? 'text-rose-600 dark:text-rose-400' : tone === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'fx-muted'}`; };
  if (!/^[A-Z0-9-]{4,32}$/.test(code)) return say('Codes are 4-32 letters, numbers or dashes.', 'error');
  if (!accountPlan.user) {
    try { sessionStorage.setItem(PENDING_PROMO_KEY, code); } catch { /* private mode */ }
    say('Sign in or create a free account, and the code is applied right after.');
    return window.openAuthModal('signup');
  }
  if (promoBusy) return;
  promoBusy = true;
  const btn = document.getElementById('btn-promo-redeem');
  btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const { data, error } = await supabaseClient.rpc('redeem_promo', { p_code: code });
    if (error) {
      const key = Object.keys(PROMO_ERRORS).find(k => (error.message || '').includes(k));
      if (!key && error.code === 'PGRST202') throw new Error('Promo codes are not set up on the server yet.');
      throw new Error(PROMO_ERRORS[key] || error.message || "Couldn't redeem that code.");
    }
    document.getElementById('promo-code').value = '';
    const date = fmtShortDate(data?.promo_until);
    say(`Done. You have Pro free until ${date}.`, 'ok');
    window.showToast(`Pro is yours, free until ${date}.`);
    await loadAccountPlan(accountPlan.user);
  } catch (err) {
    say(err instanceof TypeError ? "Couldn't reach Folio. Check your connection and try again." : err.message, 'error');
  } finally {
    promoBusy = false; btn.disabled = false; btn.textContent = 'Redeem';
  }
}

// A code from a #/redeem/<CODE> link, or typed before signing in, is applied once the account loads.
function redeemPendingPromo() {
  if (!PROMO_CODES_ENABLED || !accountPlan.user || accountPlan.status !== 'ready') return;
  let code = '';
  try { code = sessionStorage.getItem(PENDING_PROMO_KEY) || ''; sessionStorage.removeItem(PENDING_PROMO_KEY); } catch { /* private mode */ }
  if (!code) return;
  document.getElementById('promo-code').value = code;
  if (state.activeTab !== 'membership') window.switchTab('membership');
  redeemPromo(code);
}

function openRedeemLink(code) {
  const clean = String(code || '').trim().toUpperCase().slice(0, 32);
  try { history.replaceState(null, '', '#/membership'); } catch { /* file:// */ }
  window.switchTab('membership', { push: false });
  if (!PROMO_CODES_ENABLED) return; // an old link just opens Membership
  document.getElementById('promo-code').value = clean;
  if (!clean) return;
  if (accountPlan.user && accountPlan.status === 'ready') return redeemPromo(clean);
  try { sessionStorage.setItem(PENDING_PROMO_KEY, clean); } catch { /* private mode */ }
  if (!accountPlan.user) {
    document.getElementById('promo-msg').textContent = 'Sign in or create a free account, and this code is applied right after.';
    window.openAuthModal('signup');
  } // still loading: redeemPendingPromo picks it up
}

// Sends the browser to Stripe Checkout (action 'checkout') or the billing portal (action 'portal').
async function openBilling(action) {
  const btn = document.getElementById('btn-plan-pro');
  const session = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
  if (!session) return window.openAuthModal('signup');
  btn.dataset.busy = '1'; btn.disabled = true; btn.textContent = 'Opening secure checkout…';
  try {
    const res = await fetch(BILLING_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY },
      body: JSON.stringify({ action, interval: billingPeriod })
    });
    const out = await res.json().catch(() => ({}));
    if (out.code === 'already_pro') loadAccountPlan(session.user);
    if (!res.ok || !out.url) throw new Error(out.error || (res.status === 404 ? 'Checkout is not available yet.' : 'Could not open checkout.'));
    location.assign(out.url);
    return; // keep the button busy while the page changes
  } catch (err) {
    window.showToast(err instanceof TypeError ? "Couldn't reach checkout. Check your connection and try again." : err.message, 'error');
  }
  delete btn.dataset.busy; btn.disabled = false; renderMembership();
}

// Back from Stripe: ?checkout=success|cancelled#/membership. The webhook may take a few seconds to mark Pro.
function handleCheckoutReturn() {
  const params = new URLSearchParams(location.search);
  // Back from Stripe's payout setup for Coins: ?payouts=done|retry#/profile
  const payouts = params.get('payouts');
  if (payouts) {
    params.delete('payouts');
    const qs = params.toString();
    try { history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`); } catch { /* file:// */ }
    handlePayoutsReturn(payouts);
  }
  // Back from a $10 username change: ?username=paid|cancelled#/profile
  const nameResult = params.get('username');
  if (nameResult) {
    params.delete('username');
    const qs = params.toString();
    try { history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`); } catch { /* file:// */ }
    let pending = '';
    try { pending = sessionStorage.getItem('folio_pending_username') || ''; sessionStorage.removeItem('folio_pending_username'); } catch { /* private mode */ }
    if (nameResult !== 'paid') { window.showToast('Username change cancelled. You have not been charged.'); }
    else {
      window.showToast('Payment received. Updating your username…');
      let tries = 0;
      const poll = async () => {
        if (accountPlan.user) {
          await loadAccountPlan(accountPlan.user);
          if (pending && accountPlan.username === pending) return window.showToast(`Your username is now @${pending}.`);
          if (accountPlan.usernameCredits > 0) return window.showToast(`@${pending || 'That name'} was taken before payment finished. Your paid change is saved: pick another name on your Profile.`, 'error');
        }
        if (++tries < 15) setTimeout(poll, 2000);
        else window.showToast('Your username is taking longer than usual to update. Reload in a minute.', 'error');
      };
      poll();
    }
  }
  const result = params.get('checkout');
  // Back from an email preference link: ?email=subscribed|unsubscribed|invalid|error#/profile
  const emailResult = params.get('email');
  if (emailResult) {
    params.delete('email');
    const msg = { subscribed: "You're subscribed to Folio updates. Thanks!", unsubscribed: "You've been unsubscribed. You won't get Folio updates anymore." }[emailResult];
    window.showToast(msg || 'That email link did not work. You can change email updates on your Profile.', msg ? 'info' : 'error');
    if (accountPlan.user) loadAccountPlan(accountPlan.user);
    if (!result) { const qs = params.toString(); try { history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`); } catch { /* file:// */ } return; }
  }
  if (!result) return;
  params.delete('checkout');
  const qs = params.toString();
  try { history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`); } catch { /* file:// previews */ }
  if (result !== 'success') return window.showToast('Checkout cancelled. You have not been charged.');
  window.showToast('Payment received. Turning on Pro…');
  let tries = 0;
  const poll = async () => {
    if (!accountPlan.user) { if (++tries < 15) setTimeout(poll, 2000); return; }
    await loadAccountPlan(accountPlan.user);
    if (isPro()) return window.showToast('Welcome to Folio Pro. Everything is on.');
    if (++tries < 15) setTimeout(poll, 2000);
    else window.showToast('Pro is taking longer than usual to turn on. Reload in a minute.', 'error');
  };
  poll();
}
