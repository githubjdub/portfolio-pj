// ---- What visitors see: everything a public profile shows, item by item, with its controls ----
const visUI = { busy: false, msg: '', tone: '', loading: false };
const VIS_DELAYS = [[0, 'Live'], [1, '1 day'], [7, '1 week'], [30, '30 days'], [45, '45 days'], [90, 'Quarterly']];
const visCheck = '<svg class="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>';
const visCross = '<svg class="w-3.5 h-3.5 shrink-0 text-slate-400" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" d="M6 6l12 12M18 6L6 18"/></svg>';
function renderProfileVisibility() {
  const el = document.getElementById('profile-visibility-card'); if (!el) return;
  const a = accountPlan;
  const show = Boolean(a.user && a.hasProfile && a.username && supabaseClient);
  el.classList.toggle('hidden', !show);
  if (!show) return;
  if (showcase.uid !== a.user.id && !visUI.loading) { visUI.loading = true; loadShowcase().finally(() => { visUI.loading = false; renderProfileVisibility(); }); }
  const row = showcase.row, on = Boolean(row?.enabled), set = showcaseSettings(row);
  if (monthly.status === 'idle' && !monthly.missing) loadMonthly().then(() => renderProfileVisibility());
  const key = JSON.stringify([a.user.id, a.isPublic, a.username, showcase.uid, showcase.unavailable, on, set, row?.snapshot?.asOf, visUI.busy, visUI.msg, monthly.data, monthly.missing, Boolean(showcase.noDelay), Boolean(showcase.noActivity), window.isExamplePortfolio()]);
  if (el.dataset.key === key && el.contains(document.activeElement)) return;
  el.dataset.key = key;
  if (showcase.uid !== a.user.id) { el.innerHTML = skeletonHtml('lines', 4); return; }
  if (showcase.unavailable) { el.innerHTML = '<h2 class="text-sm font-semibold text-slate-900 dark:text-white">What visitors see</h2><p class="fx-muted mt-1">Portfolio sharing isn’t set up on the server yet.</p>'; return; }
  const dis = visUI.busy ? 'disabled' : '';
  const item = (ok, label, note = '') => `<li class="flex items-start gap-2">${ok ? visCheck : visCross}<span><span class="${ok ? 'text-slate-800 dark:text-slate-100' : 'fx-muted line-through decoration-slate-300 dark:decoration-slate-600'}">${label}</span>${note ? `<span class="block fx-muted">${note}</span>` : ''}</span></li>`;
  const switchRow = (id, label, note, checked, extra = '') => `<label class="flex items-start justify-between gap-4 py-3 cursor-pointer ${extra}"><span><span class="block font-medium text-slate-800 dark:text-slate-100">${label}</span><span class="block fx-muted mt-0.5">${note}</span></span><input type="checkbox" class="fx-switch mt-0.5" data-vis="${id}" ${checked ? 'checked' : ''} ${dis} /></label>`;
  const seg = (id, label, opts, val) => `<div class="fx-seg" role="group" aria-label="${escapeHtml(label)}" data-seg-key="vis-${id}">${opts.map(([v, t]) => `<button type="button" data-vis-seg="${id}" data-v="${v}" aria-pressed="${String(v) === String(val)}" ${dis}>${t}</button>`).join('')}</div>`;
  const pid = row?.snapshot?.portfolio || state.portfolios[state.activePortfolioId]?.name || DEFAULT_NAME;
  const asOf = row?.snapshot?.asOf;
  const quarterly = set.delay === 90;
  const timing = !on ? '' : quarterly ? `as of ${fmtShortDate(`${showcaseReportDate()}T12:00:00`)} (${quarterLabel(showcaseReportDate())})` : set.delay ? `${DELAY_WORDS[set.delay]} behind` : 'live';
  const portfolioRows = on ? `
      ${switchRow('perf', 'Performance chart and returns', 'Your return over time next to the S&P 500. Also how you’re ranked in the Arena.', set.perf)}
      <div class="flex flex-wrap items-center justify-between gap-3 py-3"><span><span class="block font-medium text-slate-800 dark:text-slate-100">Holdings</span><span class="block fx-muted mt-0.5">Tickers with their weight and return.</span></span>${seg('holdings', 'Holdings shown', [['none', 'Hidden'], ['top', 'Top 5'], ['all', 'All']], set.holdings)}</div>
      ${switchRow('values', 'Exact dollar amounts', set.values ? 'Your balance, gain and each position’s value are shown.' : 'Off: only percentages. Your balance stays private.', set.values)}
      ${showcase.noSize || set.values ? '' : switchRow('size', 'Portfolio size as a range', set.size ? `Visitors see a range like ${escapeHtml(sizeRange(computePortfolio(null, 'all').totalSelectedMV) || '$100K–$250K')}, never the exact amount.` : 'A middle ground: show roughly how big your portfolio is, like “$100K–$250K”.', set.size)}
      ${showcase.noDelay ? '' : `<div class="py-3 space-y-2"><div class="flex flex-wrap items-center justify-between gap-3"><span><span class="block font-medium text-slate-800 dark:text-slate-100">When it updates</span><span class="block fx-muted mt-0.5">Quarterly works like a hedge fund’s 13F.</span></span>${seg('delay', 'When your profile updates', VIS_DELAYS, set.delay)}</div><p class="fx-muted leading-relaxed">${delayNoteHtml(set.delay, row, showcase.delayInfo).replace(/ The image you download is always current\.$/, '')}</p></div>`}
      ${monthly.missing || set.holdings === 'none' ? '' : switchRow('monthly', 'Monthly reports <span class="ml-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold align-middle">+10 Cred a month</span>', monthly.data?.enabled ? `Each month your holdings at month end are filed for you when you open Folio, and made public three weeks later. Switch it off any time: past reports are hidden again.${monthly.data.filed?.[0] ? ` Last: ${escapeHtml(reportMonth(monthly.data.filed[0].period))}.` : ''}` : 'Also publish your holdings at each month end, three weeks later. Works with any setting above and earns +10 Cred a month.', Boolean(monthly.data?.enabled))}
      ${showcase.noActivity ? '' : switchRow('activity', 'Share my trades', set.activity ? (quarterly ? 'Your buys and sells show in your profile’s trade history and followers’ feeds, up to the quarter end.' : 'Your buys and sells show in your profile’s trade history and followers’ feeds, after your delay.') : 'Off: your trades stay private. Turning this off later only hides them; nothing is deleted.', set.activity)}
      ${showcase.noActivity || showcase.noWindow || !set.activity ? '' : `<div class="py-3 space-y-2"><div class="flex flex-wrap items-center justify-between gap-3"><span><span class="block font-medium text-slate-800 dark:text-slate-100">How far back</span><span class="block fx-muted mt-0.5">${set.window === 'start' ? `Trades from ${escapeHtml(fmtShortDate(`${activitySince('start')}T12:00:00`))}, when you started sharing.` : set.window === 'all' ? 'Your whole trade history.' : `Trades from the last ${set.window === '365' ? 'year' : `${set.window} days`}.`} Only new trades are posted to followers.</span></span>${seg('window', 'Trades shown from', [['start', 'Since I started'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['all', 'All']], set.window)}</div></div>`}` : '';
  el.innerHTML = `<div class="space-y-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="text-sm font-semibold text-slate-900 dark:text-white">What visitors see</h2>
        <p class="fx-muted mt-0.5 max-w-xl">${a.isPublic ? 'Exactly what anyone opening your profile sees. Changes apply right away.' : 'Your profile is private, so nobody sees any of this yet. Set it up now; it shows once you switch to Public.'}</p></div>
      <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${a.isPublic ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">${a.isPublic ? 'Public' : 'Private'}</span>
    </div>
    <div class="grid sm:grid-cols-2 gap-4">
      <div class="p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800">
        <div class="text-[11px] font-semibold fx-muted mb-2">Always shown</div>
        <ul class="space-y-1.5">${item(true, 'Display name and @username')}${item(true, 'Bio and join date')}${item(true, 'Follower and following counts')}${item(true, 'Badges you’ve earned')}${item(true, 'Verified mark', 'Only if a linked brokerage matches your holdings')}</ul>
      </div>
      <div class="p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800">
        <div class="text-[11px] font-semibold fx-muted mb-2">Your portfolio${on ? `: ${escapeHtml(pid)}, ${escapeHtml(timing)}` : ''}</div>
        <ul class="space-y-1.5">${item(on && set.perf, 'Performance and Arena rank')}${item(on && set.holdings !== 'none', set.holdings === 'all' ? 'All holdings' : 'Top 5 holdings', on && set.holdings !== 'none' ? 'Weights and returns' : '')}${item(on && (set.values || set.size), set.values ? 'Exact dollar amounts' : set.size ? 'Portfolio size as a range' : 'Dollar amounts')}${item(on && set.activity && !showcase.noActivity, 'Trades posted to followers')}</ul>
        <p class="fx-muted mt-2">Never shown: share counts, cost basis, account names, cash, notes, other portfolios, and holdings you hide.</p>
      </div>
    </div>
    <div class="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
      ${switchRow('on', 'Show my portfolio on my profile', on ? `Showing ${escapeHtml(pid)}${asOf && quarterly ? ` as of ${escapeHtml(fmtShortDate(`${asOf}T12:00:00`))}` : ''}.` : window.isExamplePortfolio() ? 'Open one of your own portfolios to share it. Example portfolios can’t be shown.' : `Off: visitors see only your name, bio and badges. Turning it on shares ${escapeHtml(pid)}.`, on, window.isExamplePortfolio() && !on ? 'opacity-60 pointer-events-none' : '')}
      ${portfolioRows}
    </div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <span role="status" class="${visUI.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(visUI.msg)}</span>
      <button type="button" data-prof-act="preview" class="fx-chip">Preview as a visitor</button>
    </div>
  </div>`;
}
async function changeVisibility(patch) {
  if (visUI.busy) return;
  const cur = { enabled: Boolean(showcase.row?.enabled), ...showcaseSettings(showcase.row) };
  const next = { ...cur, ...patch };
  if (next.enabled && window.isExamplePortfolio()) { visUI.msg = 'Open one of your own portfolios to share it.'; visUI.tone = 'error'; return renderProfileVisibility(); }
  visUI.busy = true; visUI.msg = ''; renderProfileVisibility();
  try {
    await saveShowcase(next);
    visUI.msg = !next.enabled ? 'Your portfolio is no longer on your profile.' : accountPlan.isPublic ? 'Saved. Visitors see this now.' : 'Saved. It shows once your profile is public.';
    visUI.tone = 'ok';
    if (memberView.name === accountPlan.username) memberView.status = 'stale';
  } catch (err) { visUI.msg = `Couldn't save: ${err.message || err}`; visUI.tone = 'error'; }
  visUI.busy = false; renderProfileVisibility();
}
document.getElementById('profile-visibility-card')?.addEventListener('change', (e) => {
  const k = e.target.dataset?.vis; if (!k) return;
  const v = e.target.checked;
  if (k === 'monthly') {
    visUI.busy = true; visUI.msg = ''; renderProfileVisibility();
    setMonthly(v).then(() => { visUI.msg = v ? 'Monthly reports are on. This month’s report files itself once prices load.' : 'Monthly reports are off. Past reports are hidden from visitors.'; visUI.tone = 'ok'; },
      (err) => { visUI.msg = `Couldn't save: ${err.message || err}`; visUI.tone = 'error'; })
      .finally(() => { visUI.busy = false; renderProfileVisibility(); if (state.activeTab === 'cred-guide') updateAll(); });
    return;
  }
  changeVisibility(k === 'on' ? { enabled: v } : k === 'perf' ? { perf: v } : k === 'values' ? { values: v } : k === 'size' ? { size: v } : k === 'activity' ? { activity: v } : {});
});
document.getElementById('profile-visibility-card')?.addEventListener('click', (e) => {
  if (e.target.closest('[data-prof-act="preview"]')) return profileAction('preview');
  const b = e.target.closest('[data-vis-seg]'); if (!b || b.disabled || b.getAttribute('aria-pressed') === 'true') return;
  // Slide the thumb now; the save follows.
  b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  const k = b.dataset.visSeg, v = b.dataset.v;
  setTimeout(() => changeVisibility(k === 'holdings' ? { holdings: v } : k === 'window' ? { window: v } : { delay: Number(v) }), 220);
});

function renderProfileIdentity() {
  renderProfileCred();
  renderProfileCoins();
  renderProfileBadges();
  renderProfileVisibility();
  renderProfileBroker();
  const el = document.getElementById('profile-identity-card');
  const a = accountPlan;
  document.getElementById('prof-local-name-row').classList.toggle('hidden', Boolean(a.user));
  // Redraw only when something it shows changes, so typing is never interrupted by background updates.
  const key = JSON.stringify([a.user?.id, a.status, a.hasProfile, a.username, a.usernameCredits, a.displayName, a.bio, a.isPublic, a.nameChangedAt, profEdit.usernameOpen, profEdit.busy, profEdit.msg, profEdit.pendingPublic]);
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  // Keep what the person typed across redraws (say, a save error), unless the saved value itself changed.
  const drafts = ['prof-display-name', 'prof-bio'].map(id => [id, document.getElementById(id)?.value, document.getElementById(id)?.dataset.base]);
  if (!a.user) {
    el.innerHTML = `<h2 class="text-sm font-semibold text-slate-900 dark:text-white">Your profile</h2>
      <p class="fx-muted mt-1">Create a free account to pick a username and get a profile page you can share.</p>
      <button type="button" data-acct-action="signup" class="mt-3 px-3 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">Create free account</button>`;
    return;
  }
  if (a.status === 'loading') { el.innerHTML = skeletonHtml('people', 2); return; }
  if (!a.hasProfile) { el.innerHTML = '<h2 class="text-sm font-semibold text-slate-900 dark:text-white">Your profile</h2><p class="fx-muted mt-1">Profiles are being set up. Check back soon.</p>'; return; }

  const locked = nameLocked();
  const shownPublic = profEdit.pendingPublic ?? a.isPublic; // while saving, show where the switch is going
  const needsName = !a.username;
  const editing = needsName || profEdit.usernameOpen;
  const saveLabel = needsName ? 'Save username' : a.usernameCredits > 0 ? 'Use paid change' : 'Pay $10 and change';
  const msg = profEdit.msg ? `<p role="status" class="${profEdit.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(profEdit.msg)}</p>` : '';
  el.innerHTML = `<div class="space-y-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex items-center gap-3 min-w-0">
        <button type="button" data-page="avatar" title="Customize your avatar" aria-label="Customize your avatar" class="relative shrink-0 group">${avatarImg('@me', 'w-16 h-16')}<span class="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-200 group-hover:text-slate-900 dark:hover:text-white" aria-hidden="true"><svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg></span></button>
        <div class="min-w-0">
          <div class="text-base font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(a.displayName || (a.username ? `@${a.username}` : 'Your profile'))}</div>
          <div class="${a.displayName ? 'font-mono ' : ''}fx-muted truncate">${!a.username ? 'No username yet' : a.displayName ? `@${escapeHtml(a.username)}` : 'No display name yet'}</div>
          ${a.username ? `<div class="mt-1.5">${trustTag(a.username, 'full')}</div>` : ''}
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Who can see your profile" data-seg-key="profile-visibility" class="fx-seg fx-seg-lg">
          <button type="button" data-prof-act="vis-public" data-tone="public" aria-pressed="${shownPublic}" ${profEdit.busy ? 'disabled' : ''}><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path stroke-linecap="round" d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></svg>Public</button>
          <button type="button" data-prof-act="vis-private" aria-pressed="${!shownPublic}" ${profEdit.busy ? 'disabled' : ''}><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path stroke-linecap="round" d="M8 11V8a4 4 0 018 0v3"/></svg>Private</button>
        </div>
        ${a.username ? `<button type="button" data-prof-act="view" class="fx-chip">View profile</button><button type="button" data-prof-act="copy" class="fx-chip inline-flex items-center gap-1.5 !border-slate-400 dark:!border-slate-500 !text-slate-900 dark:!text-white" title="Send your profile link to friends"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8.7 10.7l6.6-3.4M8.7 13.3l6.6 3.4M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zm12 7a3 3 0 100-6 3 3 0 000 6z"/></svg>Share profile</button>` : ''}
      </div>
    </div>

    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2"><span class="font-medium text-slate-700 dark:text-slate-200">Username</span>${!editing ? '<button type="button" data-prof-act="username-open" class="text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current font-semibold hover:underline">Change</button>' : ''}</div>
      ${editing ? `<div class="p-3 rounded-xl border ${needsName ? 'border-amber-500/40 bg-amber-500/5' : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-folio-darkSurface/60'} space-y-2">
        ${needsName ? '<p class="font-medium text-slate-800 dark:text-slate-100">Choose your username. Your first one is free.</p>' : ''}
        <div class="flex flex-wrap gap-2">
          <div class="relative flex-1 min-w-[180px]"><span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-mono" aria-hidden="true">@</span>
            <input id="prof-username" type="text" maxlength="20" autocapitalize="none" spellcheck="false" value="${escapeHtml(profEdit.draft)}" placeholder="${escapeHtml(a.username || 'yourname')}" aria-label="New username" aria-describedby="prof-username-status" class="${fieldCls} pl-7 font-mono" /></div>
          <button type="button" data-prof-act="username-save" class="px-3 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-50" ${profEdit.busy ? 'disabled' : ''}>${saveLabel}</button>
          ${!needsName ? '<button type="button" data-prof-act="username-cancel" class="fx-chip">Cancel</button>' : ''}
        </div>
        <p id="prof-username-status" data-base="text-[11px]" class="text-[11px] text-slate-500 dark:text-slate-400">${USERNAME_HINT}</p>
        ${!needsName && a.usernameCredits < 1 ? '<p class="fx-muted">Username changes cost $10, paid securely through Stripe. The new name is applied as soon as payment goes through. If someone takes it first, your paid change is kept so you can pick another.</p>' : ''}
        ${!needsName && a.usernameCredits > 0 ? '<p class="text-emerald-700 dark:text-emerald-400">You have a paid username change ready to use.</p>' : ''}
      </div>` : `<p class="fx-muted">Unique to you, and how the Folio team finds your account. Changing it costs $10.</p>`}
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
      <div>
        <label for="prof-display-name" class="block font-medium text-slate-700 dark:text-slate-200 mb-1">Display name</label>
        <input id="prof-display-name" type="text" maxlength="50" value="${escapeHtml(a.displayName)}" placeholder="How your name appears" class="${fieldCls}" ${locked ? 'disabled' : ''} />
        <p class="mt-1 text-[11px] fx-muted">${locked ? `You can change it again on ${escapeHtml(fmtShortDate(nameUnlocksAt()))}.` : `Doesn't have to be unique. You can change it once every ${NAME_LOCK_DAYS} days.`}</p>
      </div>
      <div class="p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200/80 dark:border-slate-800 self-start">
        <span class="block font-semibold text-slate-900 dark:text-white">${a.isPublic ? 'Your profile is public' : 'Your profile is private'}</span>
        <span class="block fx-muted mt-0.5">${a.isPublic
          ? 'Anyone with the link can see it, and people can find and follow you. What they see is listed under What visitors see, below.'
          : 'Only you can see it. People can\'t open your link, find you in search or the Arena, or start following you. Switch to Public above any time.'}</span>
      </div>
      <div class="sm:col-span-2">
        <div class="flex items-center justify-between mb-1"><label for="prof-bio" class="font-medium text-slate-700 dark:text-slate-200">Bio</label><span id="prof-bio-count" class="text-[11px] fx-muted font-mono">${a.bio.length}/280</span></div>
        <textarea id="prof-bio" rows="3" maxlength="280" placeholder="A line or two about you and how you invest" aria-describedby="prof-bio-help" class="${fieldCls} resize-y">${escapeHtml(a.bio)}</textarea>
        <p id="prof-bio-help" class="mt-1 text-[11px] ${bioLinkProblem(a.bio) ? 'text-rose-600 dark:text-rose-400' : 'fx-muted'}">${escapeHtml(bioLinkProblem(a.bio) || BIO_HELP)}</p>
      </div>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-3">${msg}<button type="button" data-prof-act="save" class="px-4 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-50" ${profEdit.busy ? 'disabled' : ''}>Save profile</button></div>
  </div>`;
  drafts.forEach(([id, val, base]) => {
    const f = document.getElementById(id); if (!f) return;
    f.dataset.base = id === 'prof-bio' ? a.bio || '' : a.displayName || '';
    if (val != null && base === f.dataset.base && val !== f.value && !f.disabled) { f.value = val; f.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  const uIn = document.getElementById('prof-username');
  if (uIn) {
    watchUsernameInput(uIn, document.getElementById('prof-username-status'), v => v === a.username);
    uIn.addEventListener('input', () => { profEdit.draft = uIn.value; });
    if (profEdit.draft) uIn.dispatchEvent(new Event('input'));
  }
}

async function profileAction(act) {
  const a = accountPlan;
  const done = (msg, tone = 'ok') => { profEdit = { ...profEdit, busy: false, msg, tone }; renderProfileIdentity(); };
  if (act === 'view') return window.openMember(a.username);
  if (act === 'preview') return window.openMember(a.username, { asVisitor: true });
  if (act === 'copy') {
    const link = profileLink(a.username);
    // Phones open the share sheet; elsewhere the link is copied, ready to paste.
    if (typeof navigator.share === 'function') {
      try { await navigator.share({ title: `${a.displayName || a.username} on Folio`, url: link }); return; }
      catch (err) { if (err?.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(link); window.showToast('Link to your profile copied. Paste it in a message or post to share it.'); }
    catch { window.prompt('Copy your profile link:', link); }
    return;
  }
  if (act === 'username-open') { profEdit = { ...profEdit, usernameOpen: true, draft: '', msg: '' }; renderProfileIdentity(); document.getElementById('prof-username')?.focus(); return; }
  if (act === 'username-cancel') { profEdit = { ...profEdit, usernameOpen: false, draft: '', msg: '' }; renderProfileIdentity(); return; }
  if (profEdit.busy) return;

  if (act === 'username-save') {
    const name = (document.getElementById('prof-username')?.value || '').trim().toLowerCase();
    if (name === a.username) return done("That's already your username.", 'error');
    profEdit = { ...profEdit, busy: true, msg: '' }; renderProfileIdentity();
    const check = await checkUsername(name);
    if (check.status !== 'ok' && check.status !== 'error') return done(check.message, 'error');
    if (!a.username || a.usernameCredits > 0) {
      const { error } = await supabaseClient.rpc('set_username', { name });
      if (error) return done(error.message || "Couldn't save that username.", 'error');
      profEdit = { usernameOpen: false, draft: '', busy: false, msg: '', tone: '' };
      await loadAccountPlan(a.user);
      window.showToast(`Your username is now @${name}.`);
      return;
    }
    // Paid change: Stripe Checkout, then the webhook applies it.
    try {
      const session = (await supabaseClient.auth.getSession()).data.session;
      const res = await fetch(BILLING_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}`, apikey: SUPABASE_KEY }, body: JSON.stringify({ action: 'username', username: name }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.url) throw new Error(out.error || (res.status === 404 ? 'Username changes are not available yet.' : 'Could not open checkout.'));
      try { sessionStorage.setItem('folio_pending_username', name); } catch { /* private mode */ }
      location.assign(out.url);
    } catch (err) { done(err instanceof TypeError ? "Couldn't reach checkout. Check your connection and try again." : err.message, 'error'); }
    return;
  }

  if (act === 'vis-public' || act === 'vis-private') {
    const isPublic = act === 'vis-public';
    if (isPublic === a.isPublic) return;
    profEdit = { ...profEdit, busy: true, msg: '', pendingPublic: isPublic }; renderProfileIdentity();
    const { error } = await supabaseClient.from('profiles').update({ is_public: isPublic }).eq('id', a.user.id);
    if (error) { profEdit.pendingPublic = undefined; return done(error.message || "Couldn't change who can see your profile.", 'error'); }
    await loadAccountPlan(a.user);
    profEdit = { ...profEdit, busy: false, msg: '', pendingPublic: undefined };
    renderProfileIdentity();
    if (memberView.name && memberView.name === a.username) memberView.status = 'stale';
    window.showToast?.(isPublic ? 'Your profile is public. Anyone with the link can see it.' : 'Your profile is private. Only you can see it now.');
    return;
  }
  if (act === 'save') {
    const name = (document.getElementById('prof-display-name')?.value || '').replace(/\s+/g, ' ').trim();
    const bio = (document.getElementById('prof-bio')?.value || '').trim();
    const patch = {};
    if (!nameLocked() && name !== (a.displayName || '')) patch.display_name = name || null;
    if (bio !== (a.bio || '')) patch.bio = bio || null;
    if (!Object.keys(patch).length) return done('Nothing to save.', 'ok');
    if (patch.bio && bioLinkProblem(patch.bio)) return done('Your bio needs a change first. See the note under it.', 'error');
    if ('display_name' in patch && !window.confirm(`Save "${name || 'no display name'}"? You won't be able to change your display name again for ${NAME_LOCK_DAYS} days.`)) return;
    profEdit = { ...profEdit, busy: true, msg: '' }; renderProfileIdentity();
    const { error } = await supabaseClient.from('profiles').update(patch).eq('id', a.user.id);
    if (error) return done(error.message || "Couldn't save your profile.", 'error');
    profEdit = { ...profEdit, busy: false, msg: 'Profile saved.', tone: 'ok' };
    await loadAccountPlan(a.user);
    if (memberView.name && memberView.name === a.username) memberView.status = 'stale';
  }
}

// ---- Following people: 200 on the free plan, 250 on Pro (checked by the database) ----
const FOLLOW_LIMIT = { free: 10, pro: 250 };
const following = { uid: null, list: null, count: 0, limit: FOLLOW_LIMIT.free, status: 'idle', unavailable: false };
async function loadFollowing(force = false) {
  const uid = accountPlan.user?.id || null;
  if (!force && uid === following.uid && following.status !== 'idle') return;
  Object.assign(following, { uid, status: uid ? 'loading' : 'idle', list: null });
  renderFollowing();
  if (!uid || !supabaseClient) return;
  const [l, c] = await Promise.all([supabaseClient.rpc('my_following'), supabaseClient.rpc('my_follow_limit')]);
  if (following.uid !== uid) return;
  if (l.error) { following.unavailable = l.error.code === 'PGRST202'; following.status = 'error'; return renderFollowing(); }
  Object.assign(following, { list: l.data || [], count: c.data?.count ?? (l.data || []).length, limit: c.data?.limit ?? (isPro() ? FOLLOW_LIMIT.pro : FOLLOW_LIMIT.free), status: 'ready' });
  renderFollowing();
}
function limitReached(limit) {
  if (isPro()) return window.showToast(`You're following ${limit} people, the most Pro allows. Unfollow someone to add another.`, 'error');
  window.showToast(`You're following ${Math.max(limit, following.count || 0)} people; the free plan allows ${limit}. Pro lets you follow up to ${FOLLOW_LIMIT.pro}.`, 'error', { label: 'See Pro', run: () => window.switchTab('membership') });
}
async function followMember(name, on) {
  if (!accountPlan.user) return window.openAuthModal('signup');
  if (memberView.asVisitor && state.activeTab === 'member') return window.showToast('That button is for visitors. You can\'t follow yourself.');
  if (following.busy) return;
  following.busy = true;
  try {
    const { data, error } = await supabaseClient.rpc(on ? 'follow_member' : 'unfollow_member', { name });
    if (error) {
      if (error.message === 'follow_limit') return limitReached(Number(error.details) || following.limit);
      throw new Error(error.hint || error.message);
    }
    Object.assign(following, { count: data.count, limit: data.limit });
    const row = memberView.list?.people?.find(p => p.username === name);
    if (row && row.i_follow !== on) {
      row.i_follow = on;
      if (memberView.follow && memberView.name === accountPlan.username) memberView.follow = { ...memberView.follow, following: Math.max(0, memberView.follow.following + (on ? 1 : -1)) };
      renderMember();
    }
    if (memberView.name === name && memberView.follow) {
      const f = memberView.follow;
      if (f.i_follow !== on) memberView.follow = { ...f, i_follow: on, followers: Math.max(0, f.followers + (on ? 1 : -1)) };
      renderMember();
    }
    window.showToast(on ? `Following @${name}. ${data.count} of ${data.limit} used.` : `Unfollowed @${name}.`);
    loadFollowing(true).catch(() => {});
  } catch (err) {
    window.showToast(`Couldn't update that: ${err.message || err}`, 'error');
  } finally { following.busy = false; }
}
function renderFollowing() {
  const el = document.getElementById('profile-following-card');
  if (!el) return;
  const show = Boolean(accountPlan.user) && !following.unavailable;
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const pct = Math.min(100, Math.round(following.count / Math.max(1, following.limit) * 100));
  const head = `<div class="flex flex-wrap items-start justify-between gap-3"><div><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Following</h2>
      <p class="fx-muted mt-0.5">People whose public profiles you follow. Their delays apply to you too.</p></div>
      <div class="text-right"><div class="font-mono font-semibold text-slate-900 dark:text-white">${following.count} / ${following.limit}</div>
      <div class="mt-1 w-28 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full ${pct >= 100 ? 'bg-amber-500' : 'bg-emerald-600 dark:bg-emerald-400'}" style="width:${pct}%"></span></div></div></div>`;
  if (following.status === 'loading') { el.innerHTML = `${head}<div class="mt-3">${skeletonHtml('people', 3)}</div>`; return; }
  if (following.status === 'error') { el.innerHTML = `${head}<p class="mt-4 fx-muted">Couldn't load who you follow.</p>`; return; }
  const list = following.list || [];
  const row = (f) => `<li class="flex items-center gap-3 py-2.5">
      ${avatarImg(f.username, 'w-8 h-8')}
      <button type="button" data-follow-open="${escapeHtml(f.username)}" class="min-w-0 flex-1 text-left">
        <span class="block font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(f.display_name || `@${f.username}`)}</span>
        <span class="block fx-muted truncate">${f.is_public ? `@${escapeHtml(f.username)}${f.delay_days ? ` · delayed ${DELAY_WORDS[f.delay_days] || `${f.delay_days} days`}` : ''}` : 'Profile is private now'}</span></button>
      ${trustTag(f.username, 'icon')}
      ${f.ret != null ? `<span class="text-right"><span class="block font-mono font-semibold ${f.ret >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${signPct(Number(f.ret))}</span><span class="block text-[10px] fx-muted">${f.period === '1Y' ? 'past year' : 'this year'}</span></span>` : ''}
      <button type="button" data-follow-remove="${escapeHtml(f.username)}" class="fx-chip">Unfollow</button></li>`;
  const upsell = !isPro() && following.count >= following.limit
    ? `<div class="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2"><span class="text-amber-800 dark:text-amber-200">${following.count > following.limit ? `You're following ${following.count} people. The free plan now allows ${following.limit}, so you can keep these but can't add more.` : `You've reached the free limit of ${following.limit}.`} Pro lets you follow up to ${FOLLOW_LIMIT.pro} people.</span><button type="button" data-page="membership" class="px-3 py-1.5 rounded-lg font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">See Pro</button></div>` : '';
  el.innerHTML = `${head}${upsell}${list.length ? `<ul class="mt-3 divide-y divide-slate-100 dark:divide-slate-800">${list.map(row).join('')}</ul>` : '<p class="mt-4 fx-muted">You aren\'t following anyone yet. Search for people at the top, then press Follow on their profile.</p>'}`;
}

// Followers / following lists on a profile (public profiles only; private ones are counted, not named).
async function loadMemberList(which, more = false) {
  const name = memberView.name;
  const prev = memberView.list?.which === which ? memberView.list : null;
  const people = more && prev ? prev.people : [];
  memberView.list = { which, status: more ? 'more' : 'loading', people, total: prev?.total ?? 0, hidden: prev?.hidden ?? 0 };
  renderMember();
  const { data, error } = await supabaseClient.rpc('member_follow_list', { name, which, lim: 50, skip: people.length });
  if (memberView.name !== name || memberView.list?.which !== which) return;
  if (error || !data) { memberView.list = { ...memberView.list, status: 'error' }; return renderMember(); }
  memberView.list = { which, status: 'ready', people: [...people, ...(data.people || [])], total: data.total, hidden: data.hidden };
  renderMember();
}
function memberListHtml(owner) {
  const L = memberView.list;
  if (!L) return '';
  const who = escapeHtml(owner.display_name || `@${owner.username}`);
  const tab = (w, label) => `<button type="button" data-member-list="${w}" aria-pressed="${L.which === w}">${label}</button>`;
  const row = (f) => {
    const btn = f.is_me ? '<span class="text-[11px] fx-muted">You</span>'
      : f.i_follow ? `<button type="button" data-list-follow="off" data-name="${escapeHtml(f.username)}" class="fx-chip">Following</button>`
      : `<button type="button" data-list-follow="on" data-name="${escapeHtml(f.username)}" class="px-3 py-1 rounded-lg font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">Follow</button>`;
    return `<li class="flex items-center gap-3 py-2.5">
      ${avatarImg(f.username, 'w-9 h-9')}
      <button type="button" data-follow-open="${escapeHtml(f.username)}" class="min-w-0 flex-1 text-left">
        <span class="flex items-center gap-1.5"><span class="font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(f.display_name || `@${f.username}`)}</span>${f.is_pro ? '<span class="px-1.5 py-px rounded-full text-[11px] font-semibold bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200">Pro</span>' : ''}</span>
        <span class="block fx-muted font-mono truncate">@${escapeHtml(f.username)}</span></button>${btn}</li>`;
  };
  const empty = L.which === 'followers' ? `No one with a public profile follows ${who} yet.` : `${who} isn't following anyone with a public profile yet.`;
  const body = L.status === 'loading' ? skeletonHtml('people', 4)
    : L.status === 'error' ? '<p class="py-6 text-center fx-muted">Couldn\'t load this list. Try again.</p>'
    : `${L.people.length ? `<ul class="divide-y divide-slate-100 dark:divide-slate-800">${L.people.map(row).join('')}</ul>` : `<p class="py-6 text-center fx-muted">${empty}</p>`}
       ${L.people.length < L.total ? `<div class="pt-2 text-center"><button type="button" data-member-list-more class="fx-chip" ${L.status === 'more' ? 'disabled' : ''}>${L.status === 'more' ? 'Loading…' : `Show more (${fmtCount(L.total - L.people.length)})`}</button></div>` : ''}
       ${L.hidden > 0 ? `<p class="pt-2 text-[11px] fx-muted">${L.which === 'followers' ? 'Also' : 'Plus'} ${fmtCount(L.hidden)} ${L.hidden === 1 ? 'person' : 'people'} with a private profile, not shown.</p>` : ''}`;
  return `<div class="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
    <div class="flex items-center justify-between gap-3 mb-2"><div class="fx-seg" role="group" aria-label="Followers or following">${tab('followers', 'Followers')}${tab('following', 'Following')}</div>
      <button type="button" data-member-list-close class="fx-muted hover:text-slate-900 dark:hover:text-white" aria-label="Close list">Close</button></div>
    ${body}</div>`;
}

function memberActivityHtml(prof, ownerView) {
  const a = memberView.activity;
  if (!a) return '';
  if (!a.posting) return ownerView && !showcase.noActivity ? `<div class="fx-card p-5 text-xs flex flex-wrap items-center justify-between gap-3"><div><div class="text-sm font-semibold text-slate-900 dark:text-white">Activity</div><p class="fx-muted mt-0.5">Your changes aren't posted. Turn on "Post changes to followers" to show them here and in your followers' feeds.</p></div><button type="button" data-member-share class="fx-chip">Turn on posting</button></div>` : '';
  const isStart = (p) => Array.isArray(p.items) && p.items.length && p.items.every(i => i.k === 'started');
  const all = a.posts || [];
  const starts = all.filter(isStart);
  const posts = all.filter(p => !isStart(p)).map(p => postHtml(p, null)).join('');
  const first = starts[starts.length - 1]; // oldest: when they first started sharing
  const marker = first ? `<div class="flex items-center gap-2 pt-3 fx-muted"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Started sharing trades ${escapeHtml(new Date(first.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}</div>` : '';
  if (!posts && (memberView.trades?.trades || []).length) return marker ? `<div class="px-1 text-xs">${marker}</div>` : '';
  return `<div class="fx-card p-5 sm:p-6 text-xs"><h2 class="text-base font-semibold text-slate-900 dark:text-white">Posts</h2>
    <p class="fx-muted mt-0.5">What ${escapeHtml(prof.display_name || `@${prof.username}`)}'s followers were sent, in percentages${Number(memberView.showcase?.delay_days) ? `, delayed ${DELAY_WORDS[memberView.showcase.delay_days] || ''}` : ''}.</p>
    ${posts ? `<div class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${posts}</div>` : '<p class="mt-3 fx-muted">Nothing posted yet. Posts appear when they buy or sell.</p>'}${marker}</div>`;
}
async function setNotify(name, on) {
  if (!isPro()) return window.showToast('Alerts for people you follow are part of Pro.', 'error', { label: 'See Pro', run: () => window.switchTab('membership') });
  const { error } = await supabaseClient.rpc('set_follow_notify', { name, on_off: on });
  if (error) return window.showToast(`Couldn't change alerts: ${error.hint || error.message}`, 'error');
  if (memberView.name === name && memberView.follow) { memberView.follow = { ...memberView.follow, notify: on }; renderMember(); }
  window.showToast(on ? `You'll get an alert when @${name} posts.` : `Alerts for @${name} are off.`);
}
