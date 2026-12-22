// =========================================================================
// 8. SUPABASE AUTH MODAL, ACCOUNT STATUS & CLOUD PORTFOLIO SYNC
// =========================================================================
let authModalMode = 'login';

window.setAuthMessage = function setAuthMessage(message, tone = 'info') {
  const box = document.getElementById('auth-modal-msg');
  if (!box) return;
  if (!message) {
    box.classList.add('hidden');
    box.textContent = '';
    return;
  }
  const cls = tone === 'error'
    ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
    : tone === 'success'
      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
      : 'bg-slate-50 dark:bg-white/5 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100';
  box.className = `px-3.5 py-2.5 rounded-xl text-xs font-medium border ${cls}`;
  box.textContent = message;
};

function setAuthMode(mode) {
  authModalMode = mode === 'signup' ? 'signup' : 'login';
  const isSignup = authModalMode === 'signup';
  const onCls = 'py-1.5 rounded-lg font-semibold bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm transition-all';
  const offCls = 'py-1.5 rounded-lg font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all';

  document.getElementById('tab-auth-login').className = isSignup ? offCls : onCls;
  document.getElementById('tab-auth-signup').className = isSignup ? onCls : offCls;
  document.getElementById('auth-modal-title').textContent = isSignup ? 'Create your Folio account' : 'Sign in to Folio';
  document.getElementById('auth-modal-subtitle').textContent = isSignup
    ? 'Save your portfolio to your account and open it on any device. Free, no card needed.'
    : 'Your saved portfolios open here and stay in sync';
  document.getElementById('auth-submit-label').textContent = isSignup ? 'Create Account' : 'Log In';
  document.getElementById('auth-password').setAttribute('autocomplete', isSignup ? 'new-password' : 'current-password');
  document.getElementById('btn-forgot-pw').classList.toggle('invisible', isSignup);
  document.getElementById('auth-marketing-row').classList.toggle('hidden', !isSignup);
  document.getElementById('auth-marketing-row').classList.toggle('flex', isSignup);
  document.getElementById('auth-marketing').checked = false; // consent is never pre-ticked
  document.getElementById('auth-username-row').classList.toggle('hidden', !isSignup);
  document.getElementById('auth-username').required = isSignup;
  window.setAuthMessage('');
}

window.openAuthModal = function openAuthModal(mode = 'login') {
  setAuthMode(mode);
  document.getElementById('auth-modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('auth-email').focus(), 40);
};

window.closeAuthModal = function closeAuthModal() {
  document.getElementById('auth-modal').classList.add('hidden');
  window.setAuthMessage('');
};

// =========================================================================
// ACCOUNT PLAN (Free / Pro) — read from public.profiles, set by the owner in Supabase
// =========================================================================
// status: 'anon' (signed out) | 'loading' | 'ready' | 'unavailable' (profiles table not set up yet)
let accountPlan = { user: null, status: 'anon', plan: 'free', interval: null, proSince: null, displayName: '' };
let billingPeriod = 'month';
// price = what is charged each period (used in messages); show/showUnit/sub = how the Membership card displays it.
const PRO_PRICE = {
  month: { price: '$20', unit: '/ month', sub: 'Billed monthly', note: 'Pro is $20 a month, or $200 a year (17% off). Cancel anytime.' },
  year: { price: '$200', unit: '/ year', show: '$16.67', showUnit: '/ month', sub: '$200 billed yearly · save $40', note: 'Yearly is $200, 17% less than paying monthly. Cancel anytime.' }
};
const BILLING_URL = `${SUPABASE_URL}/functions/v1/billing`;
// Membership comparison grid: [feature, free, pro]. true = included, false = not included, text = shown as is.
const PLAN_FEATURES = [
  ['The big investors in your stocks', [
    ['See which funds, members of Congress and insiders are in them', true, true],
    ['See who bought and who sold', false, true],
    ['Full insider and Congress trade history', false, true],
    ['What each hedge fund holds', true, true],
    ['What each fund added, cut and sold since last quarter', false, true]
  ]],
  ['Alerts', [
    ['Your own price targets, dividends and tax-loss chances', true, true],
    ['Trades in your stocks and watch list', false, true],
    ['Follow hedge funds and members of Congress', false, true],
    ['Phone notifications', false, true]
  ]],
  ['How you compare', [
    ['Your traits, the S&P 500, the Nasdaq-100 and five famous funds', true, true],
    ['Members of Congress and every tracked hedge fund', false, true]
  ]],
  ['Your portfolios', [
    ['Performance, risk, dividends, tax and planning tools', true, true],
    ['CSV and spreadsheet import', true, true],
    ['Screenshot import', false, '50 a day'],
    ['Portfolios saved to your account', '1', '50'],
    ['Securities in each saved portfolio', 'Up to 20', 'Up to 500']
  ]],
  ['Community and your Foo', [
    ['People you can follow', '10', '250'],
    ['Alerts when people you follow post', false, true],
    ['Coins to give or spend', false, '300 a month'],
    ['Saved outfits', '2', '8'],
    ['Pro clothes, companions and scenes', false, true]
  ]]
];
// The short pitch above the grid: [icon, title, text].
const PRO_POINTS = [
  ['<path d="M4 17l5-6 4 4 7-9"/><path d="M15 6h5v5"/>', 'See which way they traded', 'Free shows which funds, members of Congress, insiders and Folio members are in your stocks. Pro shows who bought and who sold.'],
  ['<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5h4"/>', 'Get told when it’s filed', 'An alert in Folio, and on your phone if you like, when one of them trades a stock you own or watch.'],
  ['<path d="M5 20V11M12 20V4M19 20v-6"/>', 'Measure up', 'Rank your returns against members of Congress and every hedge fund Folio tracks.'],
  ['<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4 15l4.5-4 4 3.5L15 12l5 4"/>', 'Skip the typing', 'Upload a screenshot of your positions and check the rows. Save up to 50 portfolios.'],
  ['<circle cx="9" cy="9" r="3.5"/><path d="M3 19c.6-3.2 2.9-5 6-5s5.4 1.8 6 5"/><path d="M16 6.2a3 3 0 0 1 0 5.6M18 14.6c1.7.7 2.7 2.2 3 4.4"/>', 'Follow more people', 'Keep up with 250 investors instead of 10, with an alert when they post.'],
  ['<path d="M8.5 4L4 7l2 4 2-1v10h8V10l2 1 2-4-4.5-3a3.5 3.5 0 0 1-7 0z"/>', 'Dress your Foo', 'Every Pro item, 8 saved outfits and 300 Coins a month to give or spend.']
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
    for (const cols of [`${billing}, is_admin, marketing_opt_in, ${profileCols}, promo_until, promo_source`, `${billing}, is_admin, marketing_opt_in, ${profileCols}`, `${billing}, is_admin, marketing_opt_in`, `${billing}, is_admin`, billing, base]) {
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
    bio: data?.bio || '', isPublic: data?.is_public !== false, nameChangedAt: data?.display_name_changed_at || null,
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
  window.folioBroker?.load({ sync: true });
  window.folioBadges?.note('deadline');
}

// Changes the Folio team made to this account (plan, saved trades). Shown in Alerts; which admin did it stays private.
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
  const showBadge = accountPlan.user && accountPlan.status === 'ready';
  badge.classList.toggle('hidden', !showBadge);
  badge.textContent = isPro() ? 'Pro' : 'Free';
  badge.title = isPro() ? 'Folio Pro' : 'Free plan · see Pro';
  document.getElementById('auth-studio-link').classList.toggle('hidden', !accountPlan.isAdmin);
  document.getElementById('menu-studio').classList.toggle('!hidden', !accountPlan.isAdmin);
  badge.className = `${showBadge ? '' : 'hidden '}px-2 py-0.5 rounded-full text-[11px] font-semibold ${isPro() ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`;
  document.getElementById('user-menu-name').textContent = accountPlan.displayName || (accountPlan.username ? `@${accountPlan.username}` : 'Your account');
  document.getElementById('user-menu-handle').textContent = accountPlan.username ? (accountPlan.displayName ? `@${accountPlan.username}` : '') : 'No username yet';
  window.folioAvatars?.userChanged();
  if (isAccountPage(state.activeTab)) updateAll();
  window.cloudSync?.planChanged();
  window.folioArena?.planChanged();
  window.folioShowcase?.userChanged();
  window.folioCI?.userChanged();
  flushPageViews();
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
      <input id="prof-marketing" type="checkbox" ${accountPlan.marketingOptIn ? 'checked' : ''} class="mt-1 w-4 h-4 rounded accent-slate-900 dark:accent-slate-300 shrink-0" />
    </label>` : ''}
    <button type="button" data-acct-action="logout" class="fx-chip">Log out</button>`
    : `
    <div class="text-sm font-semibold text-slate-900 dark:text-white">Account</div>
    <p class="fx-muted">You're using Folio without an account. Everything is saved in this browser only. A free account syncs your portfolio across devices.</p>
    <div class="flex gap-2"><button type="button" data-acct-action="signup" class="px-3 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">Create free account</button><button type="button" data-acct-action="login" class="fx-chip">Log in</button></div>`;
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
    statusEl.className = `${statusEl.dataset.base || 'mt-1 text-[11px]'} ${tone === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : tone === 'bad' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`;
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
// Grey shapes in the size of what's coming, read out as "Loading" to screen readers.
function skeletonHtml(kind = 'lines', n = 3) {
  const bar = (w, h = 'h-3') => `<div class="fx-skel ${h}" style="width:${w}"></div>`, row = `<div class="flex items-center gap-3 py-2.5"><div class="fx-skel w-9 h-9 !rounded-full shrink-0"></div><div class="flex-1 space-y-2">${bar('38%')}${bar('62%', 'h-2.5')}</div></div>`;
  const body = kind === 'people' ? row.repeat(n)
    : kind === 'page' ? `<div class="grid lg:grid-cols-2 gap-4"><div class="fx-skel h-80 !rounded-2xl"></div><div class="space-y-3">${bar('45%', 'h-5')}${bar('90%')}${bar('75%')}${bar('100%', 'h-40')}</div></div>`
    : kind === 'cards' ? `<div class="grid sm:grid-cols-2 gap-3">${`<div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800">${row}${bar('80%')}</div>`.repeat(n)}</div>`
    : `<div class="space-y-3 py-2">${[92, 74, 84, 60, 78].slice(0, n).map(w => bar(`${w}%`)).join('')}</div>`;
  return `<div role="status"><span class="sr-only">Loading</span><div aria-hidden="true">${body}</div></div>`;
}
