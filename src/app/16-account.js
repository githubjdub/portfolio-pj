// =========================================================================
// 8. SUPABASE AUTH MODAL, ACCOUNT STATUS & CLOUD PORTFOLIO SYNC
// =========================================================================
let authModalMode = 'login';   // 'login', 'signup' or 'reset' (we email a link to choose a new password)

// step: something to press after the message, as [what it does (see authDo), its label].
window.setAuthMessage = function setAuthMessage(message, tone = 'info', step = null) {
  const box = document.getElementById('auth-modal-msg');
  if (!box) return;
  if (!message) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  const cls = tone === 'error'
    ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
    : tone === 'success'
      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
      : 'bg-slate-50 dark:bg-white/5 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100';
  box.className = `px-3.5 py-2.5 rounded-xl text-xs font-medium border ${cls}`;
  box.textContent = message;
  if (step) box.insertAdjacentHTML('beforeend', ` <button type="button" data-auth-do="${step[0]}" class="font-semibold underline underline-offset-4">${step[1]}</button>`);
};

const AUTH_STEPS = {
  login: ['Sign in to Folio', 'Your saved portfolios, on every device', 'Log in'],
  signup: ['Create your Folio account', 'Save your portfolio, see your real return on any device and hear when insiders trade your stocks. Free, no card needed.', 'Create account'],
  reset: ['Forgot your password?', 'We’ll email you a link to choose a new one', 'Email me a link']
};
function setAuthMode(mode) {
  authModalMode = AUTH_STEPS[mode] ? mode : 'login';
  const isSignup = authModalMode === 'signup', isReset = authModalMode === 'reset', $ = (id) => document.getElementById(id);
  const onCls = 'py-1.5 rounded-lg font-semibold bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm transition-all';
  const offCls = 'py-1.5 rounded-lg font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all';

  $('tab-auth-login').className = isSignup ? offCls : onCls;
  $('tab-auth-signup').className = isSignup ? onCls : offCls;
  ['auth-modal-title', 'auth-modal-subtitle', 'auth-submit-label'].forEach((id, i) => { $(id).textContent = AUTH_STEPS[authModalMode][i]; });
  $('auth-password').setAttribute('autocomplete', isSignup ? 'new-password' : 'current-password');
  $('auth-password').disabled = isReset; // or a half-typed password would hold up a form that doesn't show it
  ['auth-tabs', 'auth-password-row'].forEach(id => $(id).classList.toggle('hidden', isReset));
  $('btn-forgot-pw').textContent = isReset ? 'Back to log in' : 'Forgot password?';
  $('btn-forgot-pw').classList.toggle('invisible', isSignup || (isReset && Boolean(accountPlan.user)));
  $('auth-marketing-row').classList.toggle('hidden', !isSignup);
  $('auth-marketing-row').classList.toggle('flex', isSignup);
  $('auth-marketing').checked = false; // consent is never pre-ticked
  $('auth-username-row').classList.toggle('hidden', !isSignup);
  $('auth-username').required = isSignup;
  $('auth-form').classList.remove('hidden');
  $('auth-form').classList.toggle('!pt-2', isReset); // no tabs on top
  $('auth-sent').classList.add('hidden'); clearInterval(authSent.timer);
  window.setAuthMessage('');
  window.folioFounding.mode();
}

window.openAuthModal = function openAuthModal(mode = 'login') {
  setAuthMode(mode);
  const email = document.getElementById('auth-email');
  if (authModalMode === 'reset' && accountPlan.user?.email) email.value = accountPlan.user.email;
  document.getElementById('auth-modal').classList.remove('hidden');
  setTimeout(() => email.focus(), 40);
};

window.closeAuthModal = function closeAuthModal() {
  document.getElementById('auth-modal').classList.add('hidden');
  clearInterval(authSent.timer);
  window.setAuthMessage('');
};

// Why a password was turned down.
function passwordProblem(error) {
  const why = error.reasons || [], said = String(error.message || ''), most = /longer than (\d+)/.exec(said)?.[1];
  if (most) return `Use ${most} characters or fewer.`;
  return [
    why.includes('length') && `Use at least ${/at least (\d+) characters/.exec(said)?.[1] || 6} characters.`,
    why.includes('characters') && 'Mix small and capital letters, numbers and symbols.',
    why.includes('pwned') && 'That one has turned up in a data leak, so it’s easy to guess. Pick another.'
  ].filter(Boolean).join(' ') || 'That one is too easy to guess. Pick another.';
}
// What went wrong with signing in, signing up or an email, in plain words: { text, step }, with the step as in setAuthMessage.
// Called without an error when Supabase's code didn't load.
function authProblem(error) {
  const code = error?.code || '', said = String(error?.message || ''), help = ['help', 'Message us'];
  if (!error || (error.name === 'AuthRetryableFetchError' && !error.status)) return { text: 'Couldn’t reach Folio. Check your connection and try again.' };
  if (code === 'invalid_credentials') return { text: 'That email and password don’t match.', step: ['reset', 'Forgot your password?'] };
  if (code === 'email_not_confirmed') return { text: 'Confirm your email first: open the link we sent you.', step: ['resend', 'Send it again'] };
  if (code === 'user_already_exists' || code === 'email_exists') return { text: 'There’s already an account with that email.', step: ['login', 'Log in'] };
  if (code === 'weak_password' || /longer than/.test(said)) return { text: passwordProblem(error) };
  if (code === 'email_address_invalid' || /validate email/i.test(said)) return { text: 'That email address doesn’t look right. Check it and try again.' };
  if (code === 'over_email_send_rate_limit') {
    const wait = /after (\d+) second/.exec(said)?.[1];
    return wait ? { text: `We just sent one. You can ask again in ${wait} seconds.` } : { text: 'We can’t send more emails right now. Try again in an hour.', step: help };
  }
  if (code === 'over_request_rate_limit') return { text: 'That’s a lot of tries. Wait a few minutes, then try again.' };
  if (/^email_(address_not_authorized|provider_disabled)$/.test(code) || /sending \w+ email/i.test(said)) return { text: 'Our email isn’t working right now.', step: help };
  if (code === 'user_banned') return { text: 'This account is switched off.', step: help };
  if (code === 'signup_disabled') return { text: 'New accounts are closed right now.', step: help };
  return { text: 'That didn’t go through. Try again in a few minutes.', step: help };
}
function showAuthProblem(error) {
  const { text, step } = authProblem(error);
  window.setAuthMessage(text, 'error', step);
}

// A picture and a few words, in the form's place.
function authPanel(title, subtitle, pic, html) {
  const $ = (id) => document.getElementById(id);
  $('auth-modal-title').textContent = title; $('auth-modal-subtitle').textContent = subtitle;
  $('auth-form').classList.add('hidden'); $('auth-sent').classList.remove('hidden');
  $('auth-sent').innerHTML = `<div class="blank-note !px-0 !pt-3 !pb-2">${fooPic(pic)}${html}
    <p id="auth-sent-msg" role="status" class="mt-2 text-xs text-rose-600 dark:text-rose-400 empty:hidden"></p></div>`;
}
const authWho = (email) => `<b class="text-slate-900 dark:text-white [overflow-wrap:anywhere]">${escapeHtml(email)}</b>`;

// "Check your email": once an email is on its way.
const authSent = { kind: '', email: '', timer: null };
function showAuthSent(kind, email) {
  const $ = (id) => document.getElementById(id), joining = kind === 'signup', mine = accountPlan.user?.email === email, who = authWho(email);
  const link = (step, label) => `<button type="button" data-auth-do="${step}" class="fx-link">${label}</button>`;
  if (joining) signupHere(String(Date.now()));
  authPanel('Check your email', joining ? 'One more step to your new account' : 'One more step to your new password', 'read', `
    <p>${joining ? `We sent a link to ${who}. Open it on any device to finish creating your account.${escapeHtml(window.folioFounding.signupNote())}`
      : mine ? `We sent a link to ${who}. Open it to choose a new password.`
      : `If ${who} has a Folio account, a link to choose a new password is on its way.`}</p>
    <p class="text-xs">Nothing after a few minutes? Look in your spam folder, ${mine ? '' : `${link(kind, 'change the address')}, `}or ${link('help', 'message us')}.</p>
    <div class="flex flex-wrap justify-center gap-2">${accountPlan.user ? '' : `<button type="button" data-auth-do="${joining ? 'done' : 'login'}" class="btn">${joining ? 'I’ve confirmed it' : 'Back to log in'}</button>`}<button type="button" data-auth-do="again" class="btn tabular-nums"></button></div>`);
  // Supabase sends one email a minute to the same address.
  const again = $('auth-sent').querySelector('[data-auth-do="again"]'), from = Date.now() + 60e3;
  const tick = () => { const left = Math.ceil((from - Date.now()) / 1000); again.disabled = left > 0; again.textContent = left > 0 ? `Send again in ${left}s` : 'Send it again'; if (left <= 0) clearInterval(authSent.timer); };
  clearInterval(authSent.timer); Object.assign(authSent, { kind, email, timer: setInterval(tick, 1000) }); tick();
  $('auth-modal-card').scrollTop = 0; $('auth-sent').focus({ preventScroll: true }); // the box that was typed in is gone
}
// The things to press inside the log-in window's messages.
async function authDo(step, btn) {
  const $ = (id) => document.getElementById(id), email = $('auth-form').classList.contains('hidden') ? authSent.email : $('auth-email').value.trim();
  if (step === 'help') { window.closeAuthModal(); return window.openFeedback(`I can’t get into my account. My email is ${email || '…'}`); }
  if (step === 'open') return confirmEmail(btn);
  if (step === 'done') { setAuthMode('login'); return $('btn-auth-submit').click(); } // what they signed up with is still in the form
  if (step !== 'again' && step !== 'resend') { setAuthMode(step); return $(step === 'login' ? 'auth-password' : 'auth-email').focus(); }
  const kind = step === 'again' ? authSent.kind : 'signup';
  btn.disabled = true;
  const bad = await sendAuthEmail(kind, email);
  if (!bad) return showAuthSent(kind, email);
  btn.disabled = false;
  if (step === 'again') $('auth-sent-msg').textContent = bad.text; else window.setAuthMessage(bad.text, 'error', bad.step);
}

// ---- Emailed links ----
const LINK_IS_OVER = 'That link has expired or was already used. We can send you a new one.';
// Choose a new password: from a link, or on the Profile page (src/member/password.js).
const passwordWindow = () => needPage('member').then(() => window.openPassword(), () => window.showToast('That didn’t load. Check your connection and try again.', 'error'));
// folioanalyzer.com/#/reset/KEY and #/confirm/KEY, the links in Folio's own emails (supabase/setup). Some mail programs open
// every link to check it, so opening one uses nothing up: a key goes when a new password is saved, or a new account is opened.
// #/reset alone goes straight to "email me a link".
function openMailedLink(kind, key) {
  const whole = key.length >= 16;
  emailLink.key = kind === 'confirm' && whole ? key : '';
  if (!whole && (key || kind === 'confirm')) emailLink.off = kind; // cut short on the way
  else if (kind === 'reset') { if (key) keepReset(key); else emailLink.ask = true; }
  try { history.replaceState(null, '', '#/home'); } catch { /* file:// previews */ }
  window.switchTab('home', { push: false });
  // This one stays in the address until it's used, for people who move from their mail program's browser to their own.
  if (emailLink.key) { try { history.replaceState(null, '', `#/confirm/${key}`); } catch { /* file:// previews */ } }
  if (emailLink.ready) openEmailLink();
}
// Finishes what an emailed link started. Called once it's known who is signed in.
function openEmailLink() {
  const { signIn, off, ask, key, joined } = emailLink, me = accountPlan.user?.id || '', signedUp = signupHere();
  Object.assign(emailLink, { signIn: '', off: '', ask: false, joined: false, ready: true });
  const refused = signIn && signIn !== me; // the sign-in that came with the link was turned down
  if (refused) { try { history.replaceState(null, '', location.pathname); } catch { /* file:// previews */ } applyRoute(); }
  if (refused || off === 'reset') { window.openAuthModal('reset'); return window.setAuthMessage(LINK_IS_OVER); }
  if (ask) return window.openAuthModal('reset');
  if (off) return confirmIsOver();
  if (key && key === signedUp) return confirmIsOver(true);
  // A mail program checking links doesn't have the note this browser made at sign-up, so here the account can open at once.
  if (key) return !me && Date.now() - signedUp < 864e5 ? confirmEmail() : askToConfirm();
  if (joined && me) welcomeMember();
  if (signIn) keepReset(`user:${me}`);
  else if (resetNote.startsWith('user:') && resetNote !== `user:${me}`) keepReset(''); // that member has logged out since
  if (resetNote) passwordWindow();
}

// The last step of a new account, after opening the link in Folio's own sign-up email.
function askToConfirm() {
  const other = accountPlan.user?.email;
  setAuthMode('login'); document.getElementById('auth-modal').classList.remove('hidden');
  authPanel('Welcome to Folio', 'One last step', 'hello', `<p>Press the button to confirm your email and open your account.</p>
    ${other ? `<p class="text-xs">You’re logged in as ${authWho(other)}. This opens the new account instead.</p>` : ''}
    <button type="button" data-auth-do="open" class="btn btn-main mt-3">Open my account</button>`);
  document.querySelector('[data-auth-do="open"]').focus();
}
// Confirms the email and logs them in. btn: "Open my account", when that's what was pressed.
async function confirmEmail(btn) {
  const { key } = emailLink, slow = btn ? 0 : setTimeout(() => _folioNotify('Opening your account…'), 1000);
  if (btn) { btn.disabled = true; btn.textContent = 'Opening…'; document.getElementById('auth-sent-msg').textContent = ''; }
  const { data, error } = await supabaseClient.auth.verifyOtp({ token_hash: key, type: 'email' }).catch((e) => ({ error: e }));
  clearTimeout(slow);
  if (/^(otp_expired|validation_failed)$/.test(error?.code)) return confirmIsOver();
  if (error) { // it can be tried again
    askToConfirm();
    const { text, step } = authProblem(error);
    document.getElementById('auth-sent-msg').innerHTML = `${escapeHtml(text)}${step?.[0] === 'help' ? ' <button type="button" data-auth-do="help" class="fx-link">Message us</button>' : ''}`;
    return;
  }
  signupHere(key); forgetConfirmLink();
  window.closeAuthModal();
  window.updateAuthUI(data.user);
  welcomeMember();
  await loadUserPortfolio();
}
const welcomeMember = () => _folioNotify(`Welcome to Folio, ${accountPlan.user.email}!`);
function forgetConfirmLink() {
  emailLink.key = '';
  if (location.hash.startsWith('#/confirm')) writeRoute(state.activeTab, false);
}
// A sign-up link with nothing left to do. confirmed: it was used in this browser.
function confirmIsOver(confirmed = false) {
  const me = accountPlan.user?.email, what = confirmed ? 'Your email is already confirmed.' : 'That link has expired or was already used.';
  forgetConfirmLink();
  if (me) { window.closeAuthModal(); return _folioNotify(`${what} You’re logged in as ${me}.`); }
  window.openAuthModal('login');
  window.setAuthMessage(`${what} ${confirmed ? 'Log in to open your account.' : 'Try logging in. If your email still needs confirming, we’ll send a new link.'}`);
}

// =========================================================================
// ACCOUNT PLAN (Free / Pro) — read from public.profiles, set by the owner in Supabase
// =========================================================================
// status: 'anon' (signed out) | 'loading' | 'ready' | 'unavailable' (profiles table not set up yet)
let accountPlan = { user: null, status: 'anon', plan: 'free', interval: null, proSince: null, displayName: '' };
let billingPeriod = 'month';
// price = what is charged each period (used in messages); show/showUnit/sub = how the Membership card displays it.
const PRO_PRICE = {
  month: { price: '$20', unit: '/ month', sub: 'Billed monthly' },
  year: { price: '$200', unit: '/ year', show: '$16.67', showUnit: '/ month', sub: '$200 billed yearly · save $40' }
};
const BILLING_URL = `${SUPABASE_URL}/functions/v1/billing`;
// The Membership cards. [line, detail]: Free lists what everyone gets, Pro only what it adds.
// Free is about what happens in your own stocks, Pro about what top members and hedge funds do.
// Don't sell anything about Congress here: federal law limits commercial use of their reports (5 U.S.C. 13107(c)).
const PLAN_CARDS = {
  free: [
    ['Your return, straight', 'Next to the S&P 500, with every tool for risk, dividends, tax and planning'],
    ['Who trades your stocks', 'An alert when a company insider or a member of Congress buys or sells one, on your phone too'],
    ['Who else owns them', 'The well-known hedge funds with your stocks among their largest positions'],
    ['Everything about Congress', 'Every reported trade, as soon as it’s out'],
    ['Your own alerts', 'Price targets, dividends and tax-loss chances'],
    ['Your profile and Foo', 'Share your picks and follow up to 10 people']
  ],
  pro: [
    ['What the winners own that you don’t', 'The stocks of the 10 best hedge funds, set against yours'],
    ['Know when top investors move', 'An alert when a member you follow trades, or a hedge fund you follow reports'],
    ['See what each fund did', 'What it bought, added to, cut and sold, in your stocks and beyond'],
    ['Compare with every fund', 'Your returns next to every hedge fund Folio tracks'],
    ['Pro-only posts', 'See trades members share only with Pro, and share yours there too'],
    ['Insider trades across the market', 'Not only your stocks, with the strongest buying first'],
    ['Room for everything', '50 screenshot imports a day, 50 portfolios, 250 people to follow and Pro outfits']
  ]
};
// "See every difference": only what isn't the same on both plans. [feature, free, pro].
const PLAN_DIFFERENCES = [
  ['Alerts when people you follow post a trade', false, true],
  ['Follow hedge funds, with an alert when they report', false, true],
  ['What the 10 best funds own that you don’t', false, true],
  ['What each fund added, cut and sold', false, true],
  ['Compare with every tracked hedge fund', false, true],
  ['Insider trades across the whole market, with a score', false, true],
  ['See trades shared with Pro members only', false, true],
  ['Share your own trades with Pro members only', false, true],
  ['Screenshot import', () => shotReads.free ? `${shotReads.free} to start` : false, '50 a day'],
  ['Saved portfolios', '1', '50'],
  ['Securities in each portfolio', '20', '500'],
  ['People you can follow', '10', '250'],
  ['Saved outfits', '2', '8'],
  ['Pro clothes, companions and scenes', false, true],
  ['Coins every month', false, '300']
];
// The plan alone decides Pro (admin unlocks staff tools only). A free-Pro promo that has run out
// counts as Free at once; the server tidies the row within 15 minutes.
const isPro = () => accountPlan.status === 'ready' && accountPlan.plan === 'pro'
  && (!accountPlan.promoUntil || new Date(accountPlan.promoUntil) > new Date() || ['active', 'trialing', 'past_due'].includes(accountPlan.subStatus));
const fmtShortDate = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };

async function loadAccountPlan(user) {
  const uid = user?.id || null;
  if (!uid || !supabaseClient) {
    accountPlan = { user: null, status: 'anon', plan: 'free', interval: null, proSince: null, displayName: '' };
    accountActivity = [];
    window.folioDM.load();   // nothing of theirs stays on the screen
    return renderPlanEverywhere();
  }
  if (accountPlan.user?.id !== uid) accountPlan = { ...accountPlan, user, status: 'loading', plan: 'free', interval: null, proSince: null };
  renderPlanEverywhere();
  let data = null, error = null;
  try {
    // Free Pro that has run out goes back to Free now, even where the scheduled clean-up isn't on.
    await supabaseClient.rpc('refresh_my_plan').then(() => {}, () => {});
    // Newer columns arrive with later migrations; fall back until each one has been run.
    const base = 'plan, plan_interval, pro_since, display_name';
    const billing = `${base}, stripe_customer_id, subscription_status, current_period_end, cancel_at_period_end`;
    const profileCols = 'username, username_credits, bio, is_public, display_name_changed_at';
    for (const cols of [`${billing}, is_admin, marketing_opt_in, ${profileCols}, promo_until, promo_source, links`, `${billing}, is_admin, marketing_opt_in, ${profileCols}, promo_until, promo_source`, `${billing}, is_admin, marketing_opt_in, ${profileCols}`, `${billing}, is_admin, marketing_opt_in`, `${billing}, is_admin`, billing, base]) {
      ({ data, error } = await supabaseClient.from('profiles').select(cols).eq('id', uid).maybeSingle());
      if (!error) break;
    }
  } catch (err) { error = err; }
  if (accountPlan.user?.id !== uid) return; // signed out or switched while loading
  if (error) console.warn('Plan lookup failed:', error.message || error);
  accountPlan = {
    user, status: error ? 'unavailable' : 'ready',
    plan: data?.plan === 'pro' ? 'pro' : 'free',
    interval: data?.plan_interval || null, proSince: data?.pro_since || null,
    displayName: data?.display_name || '',
    hasBilling: Boolean(data?.stripe_customer_id), subStatus: data?.subscription_status || null,
    periodEnd: data?.current_period_end || null, cancelAtPeriodEnd: Boolean(data?.cancel_at_period_end),
    isAdmin: data?.is_admin === true,
    marketingOptIn: data?.marketing_opt_in === true, hasEmailPrefs: typeof data?.marketing_opt_in === 'boolean',
    hasProfile: typeof data?.is_public === 'boolean', username: data?.username || '', usernameCredits: Number(data?.username_credits) || 0,
    bio: data?.bio || '', links: data && 'links' in data ? data.links || {} : null, isPublic: data?.is_public !== false, nameChangedAt: data?.display_name_changed_at || null,
    promoUntil: data?.promo_until || null, promoSource: data?.promo_source || null
  };
  // The cloud profile is the source of truth for the name and @username shown around the app.
  const name = accountPlan.displayName || state.profile.displayName;
  const handle = accountPlan.username ? `@${accountPlan.username}` : state.profile.handle;
  if (name !== state.profile.displayName || handle !== state.profile.handle) { state.profile.displayName = name; state.profile.handle = handle; StorageEngine.save(); }
  renderPlanEverywhere();
  loadAccountActivity(uid);
  redeemPendingPromo();
  window.folioBadges?.refresh();
  window.folioFollowers.load();
  window.folioDM.load();
  window.folioBroker?.load({ sync: true });
  window.folioBadges?.note('deadline');
}

// Changes the Folio team made to this account (plan, saved trades). Shown in Activity; which admin did it stays private.
async function loadAccountActivity(uid) {
  try {
    const { data, error } = await supabaseClient.rpc('my_account_activity');
    if (error) throw error;
    if (accountPlan.user?.id !== uid) return;
    accountActivity = Array.isArray(data) ? data : [];
  } catch (err) {
    accountActivity = [];
    if (err?.code !== 'PGRST202') console.warn('Account activity not loaded:', err?.message || err); // PGRST202: migration not run yet
  }
  updateAll();
}

async function saveCloudDisplayName(name) {
  if (!accountPlan.user || accountPlan.status !== 'ready' || name === accountPlan.displayName) return;
  try {
    const { error } = await supabaseClient.from('profiles').update({ display_name: name.slice(0, 80) || null }).eq('id', accountPlan.user.id);
    if (error) throw error;
    accountPlan.displayName = name;
  } catch (err) { console.warn('Display name not synced:', err.message || err); }
}

function renderPlanEverywhere() {
  const badge = document.getElementById('auth-plan-badge');
  badge.className = `you-chip${accountPlan.user && accountPlan.status === 'ready' ? '' : ' hidden'}`;
  badge.textContent = isPro() ? 'Pro' : 'Free';
  badge.dataset.pill = isPro() ? 'pro' : 'free';
  document.getElementById('auth-studio-link').classList.toggle('hidden', !accountPlan.isAdmin);
  loadFeedback();
  const { displayName, username, status } = accountPlan, wait = status === 'loading' && !username;
  document.getElementById('user-menu-name').innerHTML = wait ? grayBar(8, 1.3) : escapeHtml(displayName || (username ? `@${username}` : 'Your account'));
  document.getElementById('user-menu-handle').innerHTML = wait ? grayBar(5) : username ? (displayName ? `@${escapeHtml(username)}` : '') : status === 'ready' ? 'No username yet' : '';
  window.folioAvatars?.userChanged();
  if (document.querySelector('.tab-panel:not(.hidden) [data-shot-tag], #setup:not(.hidden) [data-shot-tag]')) loadShotReads();
  if (isAccountPage(state.activeTab)) updateAll();
  window.cloudSync?.planChanged();
  window.folioArena?.planChanged();
  window.folioShowcase?.userChanged();
  window.folioCI?.userChanged();
  flushPageViews();
  syncNavigation(state.activeTab);   // Pro has one more page about the market, and a member's own page is part of You
  settleProPage();
}
// A Pro-only page opened from a link waits for the plan. Then Pro sees it, and everyone else goes to their own holdings.
function settleProPage() {
  if (state.activeTab === 'search') renderSearch();   // the Pro tag on Insider trades
  if (!LINK_ONLY_TABS.has(state.activeTab) || planPending()) return;
  if (isPro()) updateAll(); else window.switchTab(state.activeTab, { push: false });
}

const planLabel = () => accountPlan.status === 'loading' ? 'Checking…'
  : !accountPlan.user ? 'Not signed in'
  : isPro() ? `Pro${accountPlan.interval ? ` · ${accountPlan.interval === 'year' ? 'yearly' : 'monthly'}` : ''}` : 'Free';

function renderProfileAccount() {
  renderProfileIdentity();
  loadFollowing().catch(() => {});
  const el = document.getElementById('profile-account-card');
  const u = accountPlan.user;
  el.innerHTML = u ? `
    <div class="text-sm font-semibold text-slate-900 dark:text-white">Account</div>
    <div class="flex items-center gap-3">
      ${avatarImg('@me', 'w-9 h-9')}
      <div class="min-w-0"><div class="font-semibold text-slate-800 dark:text-slate-100 truncate">${escapeHtml(u.email || '')}</div><div class="fx-muted">Member since ${escapeHtml(fmtShortDate(u.created_at))}</div></div>
    </div>
    <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800">
      <div><div class="fx-muted">Plan</div><div class="font-semibold text-slate-900 dark:text-white mt-0.5">${escapeHtml(planLabel())}</div></div>
      <button type="button" data-page="membership" class="fx-chip">${isPro() ? 'Manage' : 'See Pro'}</button>
    </div>
    ${accountPlan.hasEmailPrefs ? `<label class="flex items-start justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800 cursor-pointer">
      <span><span class="block font-semibold text-slate-900 dark:text-white">Email updates</span><span class="block fx-muted mt-0.5">New features, investing tools and member offers.</span></span>
      <input id="prof-marketing" type="checkbox" ${accountPlan.marketingOptIn ? 'checked' : ''} class="mt-1" />
    </label>` : ''}
    <div id="prof-recap" class="hidden p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800"></div>
    <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800">
      <div><div class="fx-muted">Password</div><div class="font-semibold text-slate-900 dark:text-white mt-0.5 tracking-widest" aria-hidden="true">••••••••</div></div>
      <button type="button" data-acct-action="password" aria-label="Change your password" class="fx-chip">Change</button>
    </div>
    <div class="flex items-center justify-between gap-3">
      <button type="button" data-acct-action="logout" class="fx-chip">Log out</button>
      <button type="button" data-acct-action="delete" class="px-3 py-2 -mr-3 rounded-xl font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors">Delete my account</button>
    </div>`
    : `
    <div class="text-sm font-semibold text-slate-900 dark:text-white">Account</div>
    <p class="fx-muted">You're using Folio without an account. Everything is saved in this browser only. A free account syncs your portfolio across devices.</p>
    <div class="flex gap-2"><button type="button" data-acct-action="signup" class="btn btn-main">Create free account</button><button type="button" data-acct-action="login" class="fx-chip">Log in</button></div>`;
  window.folioRecap.row();
}

// ---- Usernames, display names, bios and public profiles ----
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const USERNAME_HINT = '3–20 lowercase letters, numbers or underscores.';
const USERNAME_MESSAGES = { ok: 'Available', invalid: USERNAME_HINT, reserved: 'That username is reserved.', inappropriate: "That username isn't allowed. Pick another.", taken: 'That username is taken.', error: "Couldn't check right now. You can still try." };
const NAME_LOCK_DAYS = 30;

// { status: 'ok' | 'invalid' | 'reserved' | 'taken' | 'error', message }
async function checkUsername(raw) {
  const name = String(raw || '').trim().toLowerCase();
  let status = USERNAME_RE.test(name) ? null : 'invalid';
  if (!status) {
    try {
      const { data, error } = await supabaseClient.rpc('username_status', { name });
      if (error) throw error;
      status = USERNAME_MESSAGES[data] ? data : 'error';
    } catch { status = 'error'; }
  }
  return { status, message: USERNAME_MESSAGES[status] };
}

// Live availability under a username box. Ignores answers that arrive after the user typed more.
function watchUsernameInput(input, statusEl, isCurrent = () => false) {
  let timer = 0, seq = 0;
  const show = (text, tone) => {
    statusEl.textContent = text;
    statusEl.className = `${statusEl.dataset.base || 'mt-1 text-[11px]'} ${tone === 'ok' ? 'fx-up' : tone === 'bad' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`;
  };
  input.addEventListener('input', () => {
    const v = input.value.toLowerCase().replace(/\s+/g, '');
    if (v !== input.value) input.value = v;
    clearTimeout(timer);
    const mine = ++seq;
    if (!v) return show(USERNAME_HINT);
    if (!USERNAME_RE.test(v)) return show(USERNAME_HINT, v.length >= 3 || /[^a-z0-9_]/.test(v) ? 'bad' : '');
    if (isCurrent(v)) return show("That's your username now.");
    show('Checking…');
    timer = setTimeout(async () => {
      const r = await checkUsername(v);
      if (mine === seq) show(r.message, r.status === 'ok' ? 'ok' : r.status === 'error' ? '' : 'bad');
    }, 350);
  });
}

let profEdit = { usernameOpen: false, draft: '', busy: false, msg: '', tone: '' };
const nameUnlocksAt = () => accountPlan.nameChangedAt ? new Date(new Date(accountPlan.nameChangedAt).getTime() + NAME_LOCK_DAYS * 864e5) : null;
const nameLocked = () => { const t = nameUnlocksAt(); return Boolean(t && t > new Date()); };
// On the live site a profile has its own address, which shows a picture when pasted in a chat (scripts/link-previews).
// New names work at once too: 404.html sends them to the same page.
const profileLink = (u) => location.hostname === 'folioanalyzer.com' ? `${location.origin}/u/${encodeURIComponent(u)}` : `${location.origin}${location.pathname}#/u/${encodeURIComponent(u)}`;
// This member's own profile, with their invite code on it (17g-friends.js).
const ownLink = () => window.folioFriends.on(profileLink(accountPlan.username));
// What you send a friend: your public profile when there is one, else Folio's front page.
const inviteLink = () => accountPlan.username && accountPlan.isPublic && showcase.row?.enabled ? ownLink() : window.folioFriends.on(`https://${SHARE_SITE}`);
// One gray bar in a line of text, w by h rem, where a name or a number is on its way.
const grayBar = (w, h = .8) => `<i class="fx-skel fx-skel-in" style="width:${w}rem;height:${h}rem"></i>`;
// Grey shapes in the size of what's coming, read out as "Loading" to screen readers.
function skeletonHtml(kind = 'lines', n = 3) {
  const bar = (w, h = 'h-3') => `<div class="fx-skel ${h}" style="width:${w}"></div>`, row = `<div class="flex items-center gap-3 py-2.5"><div class="fx-skel w-9 h-9 !rounded-full shrink-0"></div><div class="flex-1 space-y-2">${bar('38%')}${bar('62%', 'h-2.5')}</div></div>`;
  const body = kind === 'people' ? row.repeat(n)
    : kind === 'feed' ? `<div class="flex gap-3 py-4 border-b border-slate-100 dark:border-slate-800/80"><div class="fx-skel w-11 h-11 !rounded-[.9rem] shrink-0"></div><div class="flex-1 space-y-2.5 pt-1">${bar('58%')}${bar('88%', 'h-2.5')}${bar('44%', 'h-6 !rounded-full')}</div></div>`.repeat(n)
    : kind === 'page' ? `<div class="grid lg:grid-cols-2 gap-4"><div class="fx-skel h-80 !rounded-2xl"></div><div class="space-y-3">${bar('45%', 'h-5')}${bar('90%')}${bar('75%')}${bar('100%', 'h-40')}</div></div>`
    : kind === 'cards' ? `<div class="grid sm:grid-cols-2 gap-3">${`<div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800">${row}${bar('80%')}</div>`.repeat(n)}</div>`
    : `<div class="space-y-3 py-2">${[92, 74, 84, 60, 78].slice(0, n).map(w => bar(`${w}%`)).join('')}</div>`;
  return `<div role="status"><span class="sr-only">Loading</span><div aria-hidden="true">${body}</div></div>`;
}
