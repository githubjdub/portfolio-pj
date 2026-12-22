// ---- Studio: user accounts (all reads and changes go through the admin edge function) ----
const ADMIN_URL = `${SUPABASE_URL}/functions/v1/admin`;
let studioUsers = { q: '', page: 0, list: null, total: 0, pageSize: 25, subscribers: null, loading: false, error: '' };
let studioUser = null; // { id, data, draft, dirty, busy, msg, tone }

async function adminCall(action, payload = {}) {
  const session = (await supabaseClient.auth.getSession()).data.session;
  if (!session) throw new Error('Sign in again.');
  let res;
  try {
    res = await fetch(ADMIN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY },
      body: JSON.stringify({ action, ...payload })
    });
  } catch { throw new Error("Couldn't reach the admin tools. Is the admin function deployed?"); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || (res.status === 404 ? 'Deploy the admin function first.' : `Request failed (${res.status}).`));
  return out;
}


// New members follow the creator: an admin switch for their own account (profiles.auto_follow).
const autoFollow = { me: null, busy: false, msg: '', tone: '' };
function renderAutoFollow() {
  const el = document.getElementById('studio-autofollow'); if (!el) return;
  const me = autoFollow.me;
  if (!me) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const ready = me.username && me.is_public;
  el.innerHTML = `<label class="flex items-start gap-3 ${ready || me.auto_follow ? 'cursor-pointer' : ''}">
      <input type="checkbox" data-autofollow ${me.auto_follow ? 'checked' : ''} ${autoFollow.busy || (!ready && !me.auto_follow) ? 'disabled' : ''} class="mt-0.5 accent-slate-900 dark:accent-slate-300" />
      <span class="min-w-0"><span class="font-semibold text-slate-800 dark:text-slate-100">New members follow me</span>
        <span class="block fx-muted mt-0.5 leading-relaxed">${ready
          ? `Everyone who signs up from now on starts out following <strong class="text-slate-700 dark:text-slate-200">@${escapeHtml(me.username)}</strong>. They can unfollow anytime. Existing accounts aren't changed.${me.followers != null ? ` You have ${me.followers.toLocaleString('en-US')} follower${me.followers === 1 ? '' : 's'}.` : ''}`
          : 'Pick a username and make your profile public first, so new members have someone to follow.'}</span>
        ${autoFollow.msg ? `<span role="status" class="block mt-1 ${autoFollow.tone === 'bad' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(autoFollow.msg)}</span>` : ''}</span>
    </label>`;
}
async function loadAutoFollow() {
  const uid = accountPlan.user?.id;
  if (!supabaseClient || !uid || !accountPlan.isAdmin) { autoFollow.me = null; return renderAutoFollow(); }
  const { data, error } = await supabaseClient.from('profiles').select('username, is_public, auto_follow').eq('id', uid).maybeSingle();
  if (error || !data || typeof data.auto_follow !== 'boolean') { autoFollow.me = null; return renderAutoFollow(); } // migration not applied yet
  autoFollow.me = { ...data, followers: null };
  renderAutoFollow();
  if (data.username) {
    const r = await supabaseClient.rpc('member_follow_info', { name: data.username }).then(x => x, () => ({}));
    if (autoFollow.me && Number.isFinite(Number(r.data?.followers))) { autoFollow.me.followers = Number(r.data.followers); renderAutoFollow(); }
  }
}
document.getElementById('studio-autofollow')?.addEventListener('change', async (e) => {
  if (!e.target.matches('[data-autofollow]') || autoFollow.busy || !autoFollow.me) return;
  const on = e.target.checked;
  autoFollow.busy = true; autoFollow.msg = ''; renderAutoFollow();
  const { error } = await supabaseClient.rpc('set_auto_follow', { on_off: on });
  autoFollow.busy = false;
  if (error) { autoFollow.msg = error.hint || error.message || 'Couldn’t save. Try again.'; autoFollow.tone = 'bad'; }
  else { autoFollow.me.auto_follow = on; autoFollow.msg = on ? 'On. New members will follow you.' : 'Off. New members start with no follows.'; autoFollow.tone = 'ok'; }
  renderAutoFollow();
});
async function loadStudioUsers() {
  loadAutoFollow();
  studioUsers.loading = true; studioUsers.error = '';
  renderStudioUsers();
  try {
    if (studioUsers.flagged) {
      const out = await adminCall('flagged');
      Object.assign(studioUsers, { list: out.users.map(u => ({ ...u, flagged: true })), total: out.users.length, pageSize: Math.max(1, out.users.length), page: 0 });
    } else {
      const out = await adminCall('list', { q: studioUsers.q, page: studioUsers.page });
      Object.assign(studioUsers, { list: out.users, total: out.total, pageSize: out.pageSize, subscribers: out.subscribers });
    }
  } catch (err) { studioUsers.error = err.message; }
  studioUsers.loading = false;
  renderStudioUsers();
}

const promoRunning = (u) => Boolean(u.promo_until && new Date(u.promo_until).getTime() > Date.now() && !PAYING_STATUSES.has(u.subscription_status || ''));
const planChip = (u) => u.plan === 'pro'
  ? `<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" ${promoRunning(u) ? `title="Free until ${escapeHtml(fmtShortDate(u.promo_until))}"` : ''}>${promoRunning(u) ? 'Pro · free' : 'Pro'}</span>`
  : '<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Free</span>';

function renderStudioUsers() {
  const wrap = document.getElementById('studio-users');
  wrap.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  if (studioUsers.list === null && !studioUsers.loading && !studioUsers.error) { loadStudioUsers(); return; }
  document.getElementById('studio-subscribers').textContent = studioUsers.subscribers == null ? '' : `${fmtCount(studioUsers.subscribers)} newsletter subscriber${studioUsers.subscribers === 1 ? '' : 's'}`;
  const rowsEl = document.getElementById('studio-user-rows');
  const list = studioUsers.list || [];
  rowsEl.innerHTML = studioUsers.error ? `<p class="py-6 text-center text-rose-600 dark:text-rose-400">${escapeHtml(studioUsers.error)}</p>`
    : studioUsers.loading && !list.length ? '<p class="py-6 text-center fx-muted">Loading users…</p>'
    : !list.length ? `<p class="py-6 text-center fx-muted">${studioUsers.flagged ? 'No names need review right now.' : 'No accounts match.'}</p>`
    : `<div class="overflow-x-auto"><table class="w-full min-w-[560px]"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Account</th><th scope="col" class="pb-2 font-medium">Plan</th><th scope="col" class="pb-2 font-medium">Portfolio</th><th scope="col" class="pb-2 font-medium">Updates</th><th scope="col" class="pb-2 font-medium">Joined</th><th class="pb-2"><span class="sr-only">Open</span></th></tr></thead><tbody>
      ${list.map(u => `<tr class="border-t border-slate-100 dark:border-slate-800/80">
        <td class="py-2 pr-3"><div class="font-medium text-slate-800 dark:text-slate-100 truncate max-w-[240px]">${escapeHtml(u.email || '—')}</div>${u.username || u.display_name ? `<div class="fx-muted truncate max-w-[240px]">${[u.username ? `<span class="font-mono">@${escapeHtml(u.username)}</span>` : '', escapeHtml(u.display_name || '')].filter(Boolean).join(' · ')}</div>` : ''}</td>
        <td class="py-2 pr-3 whitespace-nowrap">${u.flagged ? '<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">Review</span>' : planChip(u)}${u.is_admin ? ' <span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">Admin</span>' : ''}</td>
        <td class="py-2 pr-3 fx-muted">${u.has_portfolio ? 'Saved' : '—'}</td>
        <td class="py-2 pr-3 fx-muted">${u.marketing_opt_in ? 'Subscribed' : '—'}</td>
        <td class="py-2 pr-3 fx-muted whitespace-nowrap">${escapeHtml(fmtShortDate(u.created_at))}</td>
        <td class="py-2 text-right"><button type="button" data-open-user="${escapeHtml(u.id)}" class="fx-chip">Open</button></td></tr>`).join('')}</tbody></table></div>`;
  const pages = Math.max(1, Math.ceil(studioUsers.total / studioUsers.pageSize));
  document.getElementById('studio-user-pager').innerHTML = studioUsers.flagged
    ? `<span>${fmtCount(list.length)} account${list.length === 1 ? '' : 's'} with a username, display name or bio that fails the word checks</span><button type="button" data-user-flagged="off" class="fx-chip">Show all accounts</button>`
    : list.length ? `<span>${fmtCount(studioUsers.total)} account${studioUsers.total === 1 ? '' : 's'}${studioUsers.q ? ` matching “${escapeHtml(studioUsers.q)}”` : ''}</span>
    <span class="flex items-center gap-2"><button type="button" data-user-page="-1" class="fx-chip" ${studioUsers.page ? '' : 'disabled'}>Previous</button><span>Page ${studioUsers.page + 1} of ${pages}</span><button type="button" data-user-page="1" class="fx-chip" ${studioUsers.page + 1 < pages ? '' : 'disabled'}>Next</button></span>` : '';
  // Background refreshes must not redraw the form someone is typing in.
  const typing = document.activeElement?.matches?.('#studio-user-detail input, #studio-user-detail select');
  if (!typing) renderStudioUserDetail();
}

// The saved trades, plus the account names the user set up (accounts are referenced by id).
const userTrades = (holdings) => Array.isArray(holdings) ? holdings : Array.isArray(holdings?.transactions) ? holdings.transactions : [];
const userAccounts = (holdings) => Array.isArray(holdings?.accounts) ? holdings.accounts : [];

async function openStudioUser(id, portfolioId) {
  const note = portfolioId && studioUser?.id === id ? studioUser.note : '';
  studioUser = { id, data: null, draft: [], dirty: false, busy: true, msg: '', tone: '', note };
  renderStudioUserDetail();
  if (!portfolioId) document.getElementById('studio-user-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const data = await adminCall('get', { userId: id, ...(portfolioId ? { portfolioId } : {}) });
    studioAudit.list = null; renderStudioAudit(); // opening an account is logged
    if (studioUser?.id !== id) return;
    studioUser = { ...studioUser, data, draft: userTrades(data.holdings).map(t => ({ ...t })), busy: false };
  } catch (err) {
    if (studioUser?.id === id) studioUser = { ...studioUser, busy: false, msg: err.message, tone: 'error' };
  }
  renderStudioUserDetail();
}

function studioPositions(trades, accounts) {
  const name = (id) => accounts.find(a => a.id === id)?.name || '';
  const map = new Map();
  for (const t of trades) {
    const key = `${t.ticker}|${t.account || ''}`;
    const cur = map.get(key) || { ticker: t.ticker, account: name(t.account), shares: 0 };
    cur.shares += (t.action === 'Sell' ? -1 : 1) * (Number(t.shares) || 0);
    map.set(key, cur);
  }
  return [...map.values()].filter(p => p.shares > 1e-9).sort((a, b) => a.ticker.localeCompare(b.ticker));
}

function renderStudioUserDetail() {
  const el = document.getElementById('studio-user-detail');
  document.getElementById('studio-user-list').classList.toggle('hidden', Boolean(studioUser));
  el.classList.toggle('hidden', !studioUser);
  if (!studioUser) { el.innerHTML = ''; return; }
  const back = '<button type="button" data-user-back class="fx-chip">← All users</button>';
  const note = studioUser.msg ? `<p class="text-xs ${studioUser.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(studioUser.msg)}</p>` : '';
  if (!studioUser.data) { el.innerHTML = `<div class="fx-card p-5 space-y-3 text-xs">${back}${note || '<p class="fx-muted py-6 text-center">Loading account…</p>'}</div>`; return; }
  const { profile: pr, auth, history, holdings } = studioUser.data;
  if (studioUser.badges === undefined && supabaseClient) {
    const id = studioUser.id; studioUser.badges = null;
    supabaseClient.rpc('admin_user_badges', { p_user: id }).then(({ data, error }) => {
      if (studioUser?.id !== id) return;
      studioUser.badges = error ? false : (data || {}); renderStudioUserDetail();
    }, () => {});
  }
  const saved = Array.isArray(studioUser.data.portfolios) ? studioUser.data.portfolios : [];
  const current = saved.find(p => p.id === studioUser.data.portfolioId);
  const pfLabel = (p) => `${p.name} · ${fmtCount(p.securities)} securit${p.securities === 1 ? 'y' : 'ies'} · ${fmtCount(p.trades)} trade${p.trades === 1 ? '' : 's'}`;
  const pfPicker = saved.length > 1 ? `<label class="flex items-center gap-2 mt-2"><span class="fx-muted">Portfolio</span><select id="studio-user-pf" class="px-2 py-1 rounded-lg bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white" ${studioUser.busy ? 'disabled' : ''}>${saved.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === studioUser.data.portfolioId ? 'selected' : ''}>${escapeHtml(pfLabel(p))}</option>`).join('')}</select></label>` : '';
  const accounts = userAccounts(holdings);
  const positions = studioPositions(studioUser.draft.filter(t => t.ticker), accounts);
  const planValue = pr.plan === 'pro' ? (pr.plan_interval === 'year' ? 'pro-year' : 'pro-month') : 'free';
  const fact = (k, v) => `<div><dt class="fx-muted">${escapeHtml(k)}</dt><dd class="font-medium text-slate-800 dark:text-slate-100 mt-0.5">${escapeHtml(v)}</dd></div>`;
  const acctOptions = (sel) => `<option value="">—</option>${accounts.map(a => `<option value="${escapeHtml(a.id)}" ${a.id === sel ? 'selected' : ''}>${escapeHtml(a.name || a.id)}</option>`).join('')}`;
  const cell = 'w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white';
  el.innerHTML = `<div class="space-y-4 text-xs">
    <div class="flex flex-wrap items-center justify-between gap-2">${back}${note}</div>
    <div class="fx-card p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div><div class="text-base font-semibold text-slate-900 dark:text-white">${escapeHtml(pr.email || '—')}</div><div class="fx-muted mt-0.5">${pr.username ? `<span class="font-mono">@${escapeHtml(pr.username)}</span> · ` : ''}${escapeHtml(pr.display_name || 'No display name')}</div></div>
        <div class="flex gap-1.5">${planChip(pr)}${pr.is_admin ? '<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">Admin</span>' : ''}</div>
      </div>
      <dl class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        ${fact('Joined', fmtShortDate(pr.created_at))}
        ${fact('Last sign-in', auth?.last_sign_in_at ? fmtShortDate(auth.last_sign_in_at) : '—')}
        ${fact('Email confirmed', auth?.email_confirmed_at || pr.email_confirmed_at ? 'Yes' : 'Not yet')}
        ${fact('Email updates', pr.marketing_opt_in ? 'Subscribed' : 'Not subscribed')}
        ${fact('Billing', pr.subscription_status ? `Stripe · ${pr.subscription_status}${pr.cancel_at_period_end ? ' (canceling)' : ''}` : pr.plan === 'pro' ? 'Set by hand' : '—')}
        ${fact(pr.cancel_at_period_end ? 'Ends' : 'Renews', pr.current_period_end ? fmtShortDate(pr.current_period_end) : '—')}
        ${'is_public' in pr ? fact('Profile', pr.is_public ? 'Public' : 'Private') : ''}
        ${'username_credits' in pr ? fact('Paid username changes', pr.username_credits ? `${pr.username_credits} unused` : 'None unused') : ''}
      </dl>
      ${pr.bio ? `<div><div class="fx-muted">Bio</div><p class="mt-0.5 text-slate-800 dark:text-slate-100 whitespace-pre-line">${escapeHtml(pr.bio)}</p></div>` : ''}
      ${'is_public' in pr && (pr.display_name || pr.bio || pr.is_public) ? `<div class="flex flex-wrap items-center gap-2"><span class="fx-muted mr-1">Moderate:</span>
        ${pr.display_name ? `<button type="button" data-user-act="mod-name" class="fx-chip" ${studioUser.busy ? 'disabled' : ''}>Remove display name</button>` : ''}
        ${pr.bio ? `<button type="button" data-user-act="mod-bio" class="fx-chip" ${studioUser.busy ? 'disabled' : ''}>Remove bio</button>` : ''}
        ${pr.is_public ? `<button type="button" data-user-act="mod-private" class="fx-chip" ${studioUser.busy ? 'disabled' : ''}>Make profile private</button>` : ''}
        <span class="fx-muted">They're told in their Alerts, with your message if you write one.</span></div>` : ''}
      ${studioUser.badges ? `<div class="flex flex-wrap items-center gap-2"><span class="fx-muted mr-1">Badges:</span>
        ${Object.keys(studioUser.badges).length ? Object.keys(studioUser.badges).map(id => { const e = badgeInfo(studioUser.badges[id]); return `<span title="${escapeHtml(BADGE_BY_ID[id] ? badgeTitle(BADGE_BY_ID[id], e.level) : id)}">${badgeArt(id, { size: 28, level: e.level })}</span>`; }).join('') : '<span class="fx-muted">None yet</span>'}
        ${(() => { const lv = badgeInfo(studioUser.badges.bug_hunter)?.level || 0; return `<button type="button" data-user-act="badge-bug" data-lv="${lv + 1}" class="fx-chip ml-1" ${studioUser.busy ? 'disabled' : ''}>${lv ? `Bug Hunter level ${lv + 1}` : 'Give Bug Hunter badge'}</button>${lv ? `<button type="button" data-user-act="badge-bug" data-lv="${lv - 1}" class="fx-chip" ${studioUser.busy ? 'disabled' : ''}>${lv === 1 ? 'Remove Bug Hunter' : `Back to level ${lv - 1}`}</button>` : ''}`; })()}
        <span class="fx-muted">One level per bug they reported that we fixed.</span></div>` : ''}
      <div class="flex flex-wrap items-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
        <label class="space-y-1"><span class="block fx-muted">Plan</span>
          <select id="studio-user-plan" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white">
            <option value="free" ${planValue === 'free' ? 'selected' : ''}>Free</option>
            <option value="pro-month" ${planValue !== 'free' ? 'selected' : ''}>Pro</option>
          </select></label>
        <button type="button" data-user-act="plan" class="fx-chip !py-2" ${studioUser.busy ? 'disabled' : ''}>Save plan</button>
        ${'username' in pr ? `<label class="space-y-1 ml-auto"><span class="block fx-muted">Username (free for admins)</span>
          <input id="studio-user-username" type="text" maxlength="20" autocapitalize="none" spellcheck="false" placeholder="${escapeHtml(pr.username || 'not set')}" class="px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white" /></label>
        <button type="button" data-user-act="username" class="fx-chip !py-2" ${studioUser.busy ? 'disabled' : ''}>Set username</button>` : ''}
        <span class="fx-muted max-w-sm">Choosing Pro and pressing Save plan gives them Pro at no cost, with no end date, until an admin changes it. It never charges them${pr.subscription_status ? ' and does not change their Stripe billing' : ''}; only checkout on the Membership page bills a card.</span>
      </div>
      ${'promo_until' in pr ? (PAYING_STATUSES.has(pr.subscription_status || '') ? '' : `<div class="flex flex-wrap items-end gap-2">
        <label class="space-y-1"><span class="block fx-muted">Free Pro for</span>
          <select id="studio-promo-len" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white">
            <option value="30">1 month</option><option value="91">3 months</option><option value="182">6 months</option><option value="365">12 months</option><option value="date">Until a date…</option>
          </select></label>
        <label id="studio-promo-date-wrap" class="space-y-1 hidden"><span class="block fx-muted">Ends on</span>
          <input id="studio-promo-date" type="date" min="${escapeHtml(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10))}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white" /></label>
        <button type="button" data-user-act="promo" class="fx-chip !py-2" ${studioUser.busy ? 'disabled' : ''}>Give free Pro</button>
        <span class="fx-muted max-w-sm">${promoRunning(pr) ? `Free until <strong class="text-slate-800 dark:text-slate-100">${escapeHtml(fmtShortDate(pr.promo_until))}</strong>. Giving more replaces that date. ` : ''}They get an email saying when it ends and that they can keep Pro for ${PRO_PRICE.month.price}/month from that day. It goes back to Free by itself. “Save plan” above gives Pro at no cost with no end date.</span>
      </div>`) : ''}
      <label class="block space-y-1"><span class="block fx-muted">Message to ${escapeHtml(pr.display_name || 'them')} (optional). Sent with your next change to their account and shown in their Alerts.</span>
        <input id="studio-user-note" type="text" maxlength="200" value="${escapeHtml(studioUser.note || '')}" placeholder="e.g. Fixed BRK.B as you asked. It shows as BRK-B now." class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white" /></label>
    </div>

    <div class="fx-card p-5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div><h3 class="text-sm font-semibold text-slate-900 dark:text-white">${saved.length > 1 ? `Saved portfolios (${fmtCount(saved.length)})` : current ? `Saved portfolio: ${escapeHtml(current.name)}` : 'Saved portfolio'}</h3>${pfPicker}<p class="fx-muted mt-0.5">${holdings ? `${fmtCount(positions.length)} open position${positions.length === 1 ? '' : 's'} from ${fmtCount(studioUser.draft.length)} trade${studioUser.draft.length === 1 ? '' : 's'}${holdings.savedAt ? ` · last saved ${escapeHtml(fmtShortDate(holdings.savedAt))}` : ''}` : 'Nothing saved to their account yet. Trades you add here become their saved portfolio.'}</p></div>
        <div class="flex gap-2"><button type="button" data-user-act="add" class="fx-chip">Add trade</button><button type="button" data-user-act="save" class="px-3 py-1.5 rounded-lg font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-50" ${studioUser.dirty && !studioUser.busy ? '' : 'disabled'}>Save changes</button></div>
      </div>
      ${positions.length ? `<div class="flex flex-wrap gap-1.5">${positions.map(p => `<span class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 font-mono"><span class="font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(p.ticker)}</span> ${escapeHtml(fmtNum(p.shares))}${p.account ? ` <span class="fx-muted font-sans">· ${escapeHtml(p.account)}</span>` : ''}</span>`).join('')}</div>` : ''}
      ${studioUser.draft.length ? `<div class="overflow-x-auto"><table class="w-full min-w-[640px]"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Symbol</th><th scope="col" class="pb-2 font-medium">Date</th><th scope="col" class="pb-2 font-medium">Action</th><th scope="col" class="pb-2 font-medium">Shares</th><th scope="col" class="pb-2 font-medium">Price</th>${accounts.length ? '<th scope="col" class="pb-2 font-medium">Account</th>' : ''}<th><span class="sr-only">Remove</span></th></tr></thead><tbody>
        ${studioUser.draft.map((t, i) => `<tr class="border-t border-slate-100 dark:border-slate-800/80">
          <td class="py-1.5 pr-2 w-28"><input data-tx="${i}" data-f="ticker" value="${escapeHtml(t.ticker || '')}" aria-label="Symbol" class="${cell} font-ticker uppercase" /></td>
          <td class="py-1.5 pr-2 w-36"><input data-tx="${i}" data-f="date" type="date" value="${escapeHtml(t.date || '')}" aria-label="Date" class="${cell}" /></td>
          <td class="py-1.5 pr-2 w-24"><select data-tx="${i}" data-f="action" aria-label="Action" class="${cell}"><option ${t.action === 'Sell' ? '' : 'selected'}>Buy</option><option ${t.action === 'Sell' ? 'selected' : ''}>Sell</option></select></td>
          <td class="py-1.5 pr-2 w-28"><input data-tx="${i}" data-f="shares" type="number" step="any" min="0" value="${escapeHtml(String(t.shares ?? ''))}" aria-label="Shares" class="${cell} font-mono" /></td>
          <td class="py-1.5 pr-2 w-28"><input data-tx="${i}" data-f="price" type="number" step="any" min="0" value="${escapeHtml(String(t.price ?? ''))}" aria-label="Price" class="${cell} font-mono" /></td>
          ${accounts.length ? `<td class="py-1.5 pr-2 w-48"><select data-tx="${i}" data-f="account" aria-label="Account" class="${cell}">${acctOptions(t.account)}</select></td>` : ''}
          <td class="py-1.5 text-right"><button type="button" data-tx-remove="${i}" aria-label="Remove trade" class="px-2 py-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10">×</button></td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="fx-muted">Saving replaces the trades in this portfolio and keeps its accounts and settings. Their open Folio picks up the change the next time they come back to the tab or reload; an edit they make before then would put the old trades back.</p>
    </div>

    ${history?.length ? `<div class="fx-card p-5"><h3 class="text-sm font-semibold text-slate-900 dark:text-white mb-2">Admin activity on this account</h3><ul class="space-y-1.5">${history.map(h => `<li class="flex justify-between gap-3"><span class="text-slate-700 dark:text-slate-300">${escapeHtml(AUDIT_LABELS[h.action] || h.action)}${auditDetail(h) ? ` · ${escapeHtml(auditDetail(h))}` : ''}${h.admin_email ? ` <span class="fx-muted">by ${escapeHtml(h.admin_email)}</span>` : ''}</span><span class="fx-muted whitespace-nowrap">${escapeHtml(fmtShortDate(h.created_at))}</span></li>`).join('')}</ul></div>` : ''}

    <div class="fx-card p-5 space-y-3 !border-rose-500/40">
      <div><h3 class="text-sm font-semibold text-rose-700 dark:text-rose-400">Delete account</h3><p class="fx-muted mt-0.5">Permanently removes their login, profile and saved portfolios.${pr.subscription_status && !['canceled', 'incomplete_expired'].includes(pr.subscription_status) ? ' Their Stripe subscription is canceled first, so they are not charged again.' : ''} This can't be undone.</p></div>
      ${pr.is_admin ? '<p class="fx-muted">Admin accounts can’t be deleted here. Remove admin access in Supabase first.</p>' : `<div class="flex flex-wrap gap-2"><input id="studio-delete-confirm" type="text" autocomplete="off" placeholder="Type ${escapeHtml(pr.email || '')} to confirm" aria-label="Type the email to confirm" class="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white" />
      <button type="button" data-user-act="delete" class="px-3 py-2 rounded-xl font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50" ${studioUser.busy ? 'disabled' : ''}>Delete account</button></div>`}
    </div>
  </div>`;
}

async function studioUserAction(act, actEl = null) {
  const u = studioUser;
  if (!u?.data || u.busy) return;
  const done = (msg, tone = 'ok') => { if (studioUser === u) { u.busy = false; u.msg = msg; u.tone = tone; renderStudioUserDetail(); } };
  if (act === 'add') {
    u.draft.push({ id: Date.now(), ticker: '', date: TODAY_STR, action: 'Buy', shares: '', price: '', account: userAccounts(u.data.holdings)[0]?.id || undefined });
    u.dirty = true; renderStudioUserDetail(); return;
  }
  if (act === 'save') {
    if (!window.confirm(`Replace ${u.data.profile.email}'s saved trades with these ${u.draft.length}?`)) return;
    u.busy = true; renderStudioUserDetail();
    try {
      const out = await adminCall('save_portfolio', { userId: u.id, ...(u.data.portfolioId ? { portfolioId: u.data.portfolioId } : {}), note: u.note || '', transactions: u.draft.map(t => ({ ...t, ticker: String(t.ticker || '').toUpperCase().trim() })) });
      u.note = ''; loadStudioAudit();
      u.data.holdings = out.holdings; u.data.portfolioId = out.portfolioId || u.data.portfolioId; u.draft = userTrades(out.holdings).map(t => ({ ...t })); u.dirty = false;
      const fresh = await adminCall('get', { userId: u.id, ...(u.data.portfolioId ? { portfolioId: u.data.portfolioId } : {}) }).catch(() => null);
      if (fresh) { u.data.history = fresh.history; u.data.portfolios = fresh.portfolios; }
      done('Portfolio saved.');
    } catch (err) { done(err.message, 'error'); }
    return;
  }
  if (act === 'plan') {
    const [plan, interval] = document.getElementById('studio-user-plan').value.split('-');
    u.busy = true; renderStudioUserDetail();
    try {
      const out = await adminCall('set_plan', { userId: u.id, plan, interval, note: u.note || '' });
      u.note = ''; loadStudioAudit();
      const fresh = await adminCall('get', { userId: u.id, ...(u.data.portfolioId ? { portfolioId: u.data.portfolioId } : {}) });
      u.data = fresh; u.draft = u.dirty ? u.draft : userTrades(fresh.holdings).map(t => ({ ...t }));
      studioUsers.list = null; // refresh the list's plan chips next time
      if (u.id === accountPlan.user?.id) loadAccountPlan(accountPlan.user); // your own plan: update the badge and limits now
      done(out.warning || (plan === 'pro' ? 'Plan set to Pro with no end date. Nothing is charged.' : 'Plan set to Free.'), out.warning ? 'error' : 'ok');
    } catch (err) { done(err.message, 'error'); }
    return;
  }
  if (act === 'promo') {
    const len = document.getElementById('studio-promo-len').value;
    const until = len === 'date' ? document.getElementById('studio-promo-date').value : '';
    if (len === 'date' && !until) return done('Pick the date free Pro ends.', 'error');
    u.busy = true; renderStudioUserDetail();
    try {
      const out = await adminCall('grant_promo', { userId: u.id, ...(until ? { until } : { days: Number(len) }), note: u.note || '' });
      u.note = ''; loadStudioAudit();
      u.data = await adminCall('get', { userId: u.id, ...(u.data.portfolioId ? { portfolioId: u.data.portfolioId } : {}) });
      studioUsers.list = null;
      if (u.id === accountPlan.user?.id) loadAccountPlan(accountPlan.user);
      done(`Pro is free for them until ${fmtShortDate(out.promo_until)}. ${out.emailed ? 'They were emailed.' : "The email didn't send (check RESEND_API_KEY); they'll still see it in Alerts."}`, out.emailed ? 'ok' : 'error');
    } catch (err) { done(err.message, 'error'); }
    return;
  }
  if (act === 'mod-name' || act === 'mod-bio' || act === 'mod-private') {
    const what = { 'mod-name': 'their display name', 'mod-bio': 'their bio', 'mod-private': 'their profile private' }[act];
    if (!window.confirm(act === 'mod-private' ? `Make ${u.data.profile.email}'s profile private?` : `Remove ${what} from ${u.data.profile.email}?`)) return;
    u.busy = true; renderStudioUserDetail();
    try {
      await adminCall('moderate', { userId: u.id, clear: act === 'mod-name' ? ['display_name'] : act === 'mod-bio' ? ['bio'] : [], makePrivate: act === 'mod-private', note: u.note || '' });
      u.note = ''; loadStudioAudit();
      u.data = await adminCall('get', { userId: u.id });
      if (studioUsers.flagged) loadStudioUsers();
      done('Done. They have been told in their Alerts.');
    } catch (err) { done(err.message, 'error'); }
    return;
  }
  if (act === 'badge-bug') {
    const lv = Math.max(0, Number(actEl?.dataset.lv) || 0);
    if (!window.confirm(lv ? `Set ${u.data.profile.email}'s Bug Hunter badge to level ${lv}?` : `Remove the Bug Hunter badge from ${u.data.profile.email}?`)) return;
    u.busy = true; renderStudioUserDetail();
    const { data, error } = await supabaseClient.rpc('admin_set_badge', { p_user: u.id, p_badge: 'bug_hunter', p_level: lv });
    if (error) return done(error.message || "Couldn't change the badge.", 'error');
    u.badges = data || {}; loadStudioAudit();
    done(lv ? `Bug Hunter is now level ${lv}. It shows on their profile.` : 'Bug Hunter badge removed.');
    return;
  }
  if (act === 'username') {
    const username = (document.getElementById('studio-user-username')?.value || '').trim().toLowerCase().replace(/^@/, '');
    if (!USERNAME_RE.test(username)) return done(USERNAME_HINT, 'error');
    u.busy = true; renderStudioUserDetail();
    try {
      await adminCall('set_username', { userId: u.id, username, note: u.note || '' });
      u.note = ''; loadStudioAudit();
      u.data = await adminCall('get', { userId: u.id });
      studioUsers.list = null;
      done(`Username set to @${username}.`);
    } catch (err) { done(err.message, 'error'); }
    return;
  }
  if (act === 'delete') {
    const confirmEmail = document.getElementById('studio-delete-confirm').value.trim();
    if (confirmEmail.toLowerCase() !== String(u.data.profile.email || '').toLowerCase()) return done('Type their email exactly to confirm.', 'error');
    if (!window.confirm(`Delete ${u.data.profile.email} for good?`)) return;
    u.busy = true; renderStudioUserDetail();
    try {
      const out = await adminCall('delete_user', { userId: u.id, confirmEmail });
      studioUser = null; studioUsers.list = null; studioData = null; studioAudit.list = null;
      window.showToast(`Account deleted${out.subscriptionCanceled ? ' and their subscription canceled' : ''}.`);
      renderStudio();
    } catch (err) { done(err.message, 'error'); }
  }
}

async function exportSubscribers() {
  try {
    const { subscribers } = await adminCall('subscribers');
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['email,name,subscribed_at', ...subscribers.map(r => [r.email, r.display_name, r.marketing_opt_in_at].map(cell).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `folio-subscribers-${TODAY_STR}.csv` });
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    window.showToast(`Downloaded ${subscribers.length} subscriber${subscribers.length === 1 ? '' : 's'}.`);
  } catch (err) { window.showToast(err.message, 'error'); }
}
