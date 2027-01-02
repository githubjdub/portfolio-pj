// ---- The Share window ----
// range: one of SHOW_RANGES, BEST for their best month or week, or '' for no return on the card. picked: they chose it themselves.
// week: the Monday of a finished week, which then takes BEST's place.
const shareUI = { range: '1Y', picked: false, best: null, week: '', perf: true, holdings: 'top', values: false, delay: 7, activity: false, detail: 'percent', busy: false, snap: null, checked: null, checkKey: '', checking: false, checkError: '' };
const canCheck = () => Boolean(accountPlan.user && supabaseClient && !proof.off);
const checkChoices = () => ({ pid: state.activePortfolioId, bench: shareUI.snap?.bench || '', perf: shareUI.perf, holdings: shareUI.holdings, values: shareUI.values, ...(shareUI.best ? { range: shareUI.best.key } : {}) });
const shareRange = () => shareUI.range === 'BEST' ? shareUI.best?.key || '' : shareUI.range;

// Folio's own figures for the card, asked for when the window opens and when a choice needs new ones.
async function loadChecked() {
  if (!canCheck()) return;
  const ask = checkChoices(), key = JSON.stringify([ask, ledgerKey()]);
  if (shareUI.checkKey === key && (shareUI.checked || shareUI.checking || shareUI.checkError)) return;
  Object.assign(shareUI, { checkKey: key, checked: null, checking: true, checkError: '' });
  try {
    const { snap } = await callProof('preview', ask);
    if (shareUI.checkKey === key) shareUI.checked = snap;
  } catch (err) { if (shareUI.checkKey === key) shareUI.checkError = err.message; }
  if (shareUI.checkKey !== key) return;
  shareUI.checking = false;
  if (!document.getElementById('share-modal').classList.contains('hidden')) renderShareModal();
}
// Folio's figures when it has them for this period, otherwise the ones worked out here.
const shareChecked = () => shareUI.checked && (shareUI.range !== 'BEST' || shareUI.checked.returns?.[shareUI.best?.key]) ? shareUI.checked : null;
function shareOwn() {
  const { snap, best } = shareUI; if (shareUI.range !== 'BEST' || !best) return snap;
  return { ...snap, returns: { [best.key]: { p: best.p, b: best.b } }, series: best.pts };
}
const shareModel = () => cardModel(shareChecked() || shareOwn(), shareRange());

function renderShareProof() {
  const el = document.getElementById('share-proof'), c = shareChecked()?.checked;
  const line = (title, text) => `<div class="flex gap-2.5"><svg class="w-4 h-4 shrink-0 mt-0.5 ${c ? 'text-slate-900 dark:text-white' : 'text-slate-400'}" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6z"/>${c ? '<path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4"/>' : ''}</svg><div class="min-w-0 leading-relaxed"><div class="font-semibold text-slate-900 dark:text-white">${title}</div><p class="fx-muted">${text}</p></div></div>`;
  if (!accountPlan.user) { el.innerHTML = line('Typed in', 'The card says so. Sign in and Folio works out the numbers itself and prints a code people can check.'); return; }
  if (proof.off) { el.innerHTML = line('Typed in', 'Card checking isn’t turned on yet, so the card says these are your own numbers.'); return; }
  if (shareUI.checking || realPerformancePending(true)) { el.innerHTML = line('Checking the numbers', 'Working out your return from your saved trades and real closing prices.'); return; }
  if (!c) { el.innerHTML = line('Typed in', `${escapeHtml(shareUI.checkError || 'Couldn’t check these figures.')} The card will say these are your own numbers. <button type="button" data-share-act="recheck" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Try again</button>`); return; }
  const key = shareRange(), page = (getRealPerformance()?.pts || []).map(d => [ptDay(d), d.portIdx, d.spIdx]), mine = key ? showcaseRange(page, key).at(-1)?.p : undefined, theirs = shareUI.checked.returns?.[key]?.p;
  const notes = [
    Number.isFinite(mine) && Number.isFinite(theirs) && Math.abs(mine - theirs) > 0.5 ? `Your Performance page shows ${signPct(mine)}. The card uses ${signPct(theirs)}: every holding, weighted by value, with dividends.` : '',
    c.miss ? `${fmtCount(c.miss)} holding${c.miss === 1 ? ' has' : 's have'} no price history and ${c.miss === 1 ? 'is' : 'are'} left out.` : '',
    c.odd ? `${fmtCount(c.odd)} trade${c.odd === 1 ? ' has a price' : 's have prices'} the stock never traded at that day. People who check the card see this.` : ''
  ].filter(Boolean).join(' ');
  el.innerHTML = line(c.src === 'broker' ? 'Matches your brokerage' : 'Calculated by Folio',
    `${c.src === 'broker' ? 'Shares and buy dates match your linked brokerage.' : 'Worked out from your saved trades and real closing prices. The card says those trades are typed in.' + (broker.access?.open ? ' <button type="button" data-share-act="broker" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Link a brokerage</button> to show they match.' : '')} Each image carries a code that opens the original.${notes ? ` ${escapeHtml(notes)}` : ''}`);
}

// The periods this portfolio has: { '1Y': { p, b }, … }. Folio's own figures step in when prices didn't load here.
const shareRanges = () => { const { snap, checked } = shareUI, s = checked && !Object.keys(snap.returns || {}).length ? checked : snap; return Object.fromEntries(showcaseRanges(s).map(([k]) => [k, s.returns[k]])); };
// Until someone picks a period, a card doesn't open on a loss: it takes the first period that's up, then their best month, then
// no return at all. Returns the line that says so, with a button that shows the loss after all.
function shareOpening() {
  const returns = shareRanges(), { best, snap } = shareUI, main = returns['1Y'] ? '1Y' : returns.ALL ? 'ALL' : '', total = main ? returns[main].p : snap.total;
  if (shareUI.picked) return '';
  shareUI.range = main ? upRange(returns, best) : r1(total ?? 0) < 0 ? '' : '1Y';
  if (!shareUI.perf || total == null || r1(total) >= 0 || (!main && realPerformancePending(true))) return '';
  const now = { ALL: 'your return since the start', YTD: 'this year', '3M': 'your past 3 months', '1M': 'your past month', BEST: best && (best.key.length > 7 ? 'your best week' : `your best month, ${fullMonth(best.key)}`) }[shareUI.range];
  return `${main === '1Y' ? 'Your past year is' : 'You’re'} at ${signPct(total)}${main === '1Y' ? '' : ' overall'}, so the card starts ${now ? `with ${now}` : 'without a return'}. <button type="button" data-share-act="loss" class="fx-link">${main === '1Y' ? 'Show the year' : 'Show it'}</button>`;
}

function renderShareModal() {
  document.getElementById('share-opt-perf').checked = shareUI.perf;
  document.getElementById('share-opt-holdings').value = shareUI.holdings;
  document.getElementById('share-opt-values').checked = shareUI.values;
  shareUI.snap = buildShowcase({ ...shareUI, delay: 0 }); // the card and image are always current
  const line = shareUI.perf && getRealPerformance(true)?.pts, ranges = shareRanges();
  const daily = line && line.map(d => [d.date.toISOString().slice(0, 10), d.portIdx, d.spIdx]);
  shareUI.best = !line ? null : shareUI.week ? stretchOf(daily, shareUI.week) : bestStretch(daily, shiftDate(TODAY_STR, { years: -1 }), TODAY_STR);
  document.getElementById('share-range-note').innerHTML = shareOpening();
  const has = (k) => k === 'BEST' ? Boolean(shareUI.best) : Boolean(ranges[k]);
  if (shareUI.range && !has(shareUI.range) && has('ALL')) shareUI.range = 'ALL';
  if (!realPerformancePending(true)) loadChecked();
  drawCard(document.getElementById('share-card'), shareModel());
  renderShareProof();
  document.querySelectorAll('[data-share-range]').forEach(b => {
    const k = b.dataset.shareRange;
    if (k === 'BEST') b.textContent = shareUI.week ? 'Last week' : shareUI.best?.key.length > 7 ? 'Best week' : 'Best month';
    b.setAttribute('aria-pressed', String(k === shareUI.range));
    b.disabled = !shareUI.perf || !has(k);
    b.classList.toggle('opacity-40', b.disabled);
  });
  document.getElementById('share-privacy-note').textContent = shareUI.values
    ? 'Dollar amounts are visible on the card and your profile.'
    : 'Only percentages are shared. Your balance and how many shares you own stay private.';
  document.getElementById('share-opt-delay').value = String(shareUI.delay);
  document.getElementById('share-opt-activity').checked = shareUI.activity;
  document.getElementById('share-activity-row').classList.toggle('hidden', Boolean(showcase.noActivity));
  document.getElementById('share-opt-detail').value = shareUI.detail;
  document.getElementById('share-detail-row').classList.toggle('hidden', Boolean(showcase.noActivity || showcase.noDetail || !shareUI.activity));
  document.getElementById('share-opt-delay').closest('label').classList.toggle('hidden', Boolean(showcase.noDelay));
  document.getElementById('share-delay-note').innerHTML = showcase.noDelay ? '' : delayNoteHtml(shareUI.delay, showcase.row) + (shareUI.activity && tradeWait(shareUI.delay, showcase.row?.trade_delay_days) > shareUI.delay ? ` Your trades wait ${DELAY_WORDS[showcase.row.trade_delay_days]}, set in your profile.` : '');
  renderShareLink();
}

const whenText = (iso) => { const d = new Date(iso); return Number.isFinite(+d) ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
// What a delay means for the owner, and when their next update goes public.
function delayNoteHtml(days, row) {
  if (!days) return 'Your profile, Arena rank and badge update as your portfolio changes. Turning details off always applies right away.';
  if (days === 90) { const n = showcaseNextReport(); return `Like a hedge fund's 13F: visitors see your portfolio as of the end of the last quarter, 45 days after it ends. Right now that's ${escapeHtml(fmtShortDate(`${showcaseReportDate()}T12:00:00`))} (${quarterLabel(showcaseReportDate())}); ${quarterLabel(n.end)} goes public on ${escapeHtml(fmtShortDate(`${n.at}T12:00:00`))}. Turning details off always applies right away. The image you download is always current.`; }
  const saved = row?.enabled && (row.delay_days ?? 0) === days;
  const next = saved && nextUpdateText(row), first = saved && !row.released_at && !next ? ' Your profile shows your portfolio once the first update has waited this long.' : '';
  return `Visitors see your portfolio as it was ${DELAY_WORDS[days]} ago, on your profile, in the Arena and on your badge.${next ? ` ${escapeHtml(next)}` : ''}${first} Turning details off always applies right away. The image you download is always current.`;
}

function renderShareLink() {
  const box = document.getElementById('share-link-box');
  const btn = (attr, text, primary) => `<button type="button" ${attr} class="w-full py-2 rounded-xl font-semibold ${primary ? 'bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100'} disabled:opacity-60" ${shareUI.busy ? 'disabled' : ''}>${text}</button>`;
  if (!accountPlan.user) { box.innerHTML = `<p class="fx-muted leading-relaxed">Get a link that opens your public profile, where friends can follow your returns and join Folio.</p>${btn('data-share-act="signup"', 'Create a free account', true)}`; return; }
  if (showcase.unavailable) { box.innerHTML = '<p class="fx-muted leading-relaxed">Profile sharing isn’t available yet. You can still download the image.</p>'; return; }
  if (!accountPlan.username) { box.innerHTML = `<p class="fx-muted leading-relaxed">Pick a username to get a link to your profile.</p>${btn('data-share-act="profile"', 'Choose a username', false)}`; return; }
  const link = ownLink(), reports = 'pace' in (monthly.data || {}) ? reportPace(shareUI) : '';
  const on = showcase.row?.enabled;
  box.innerHTML = `<div class="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-folio-darkSurface border border-slate-200 dark:border-slate-700"><span class="truncate font-mono text-[11px] text-slate-700 dark:text-slate-200 flex-1" title="${escapeHtml(link)}">${escapeHtml(link.replace(/^https?:\/\//, ''))}</span></div>
    ${btn('data-share-act="link"', accountPlan.isPublic ? 'Copy invite link' : 'Make profile public and copy link', true)}
    <p class="fx-muted leading-relaxed">${accountPlan.isPublic ? '' : 'Your profile is private right now. '}Copying the link puts these choices on your profile${on ? ', replacing what it shows now' : ''}.${[shareUI.perf && shareUI.perfFor, shareUI.holdings !== 'none' && shareUI.holdingsFor].includes('followers') ? ' What you keep for followers stays that way there.' : ''}${reports ? ` Your holdings are also kept as a dated report every ${reports}, and each one earns you 10 Cred.` : ''}${window.folioFriends.coins() ? ` When someone new joins with it and adds a first stock, you both get ${fmtCount(window.folioFriends.coins())} Coins.` : ''}${on ? ' <button type="button" data-share-act="hide" class="underline underline-offset-2 hover:text-rose-600">Remove from my profile</button>' : ''}</p>`;
}

const shareFileName = () => `folio-${(shareUI.snap?.portfolio || 'portfolio').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'portfolio'}-${(shareRange() || 'holdings').toLowerCase()}.png`;
// The card to send. Signed in, Folio keeps a copy under a code and prints the code on it; if that fails, the card
// goes out marked as typed in rather than not at all.
async function finalCard() {
  const key = shareRange();
  if (canCheck()) {
    try {
      const { code, card } = await callProof('card', { ...checkChoices(), perf: shareUI.perf && Boolean(key), range: key || '1Y' });
      if (shareUI.perf && key && card.range !== key) throw new Error('Folio can’t check this period yet.');
      return cardModel({ ...card.snap, code }, card.range);
    } catch (err) { if (!proof.off) window.showToast(`${err.message} This card is marked “Typed in”.`, 'error'); }
  }
  return cardModel(shareOwn(), key);
}
async function shareImageBlob(m) {
  const canvas = await shareCardCanvas(m);
  return new Promise(res => canvas.toBlob(res, 'image/png'));
}
// Holds the send buttons while a card is being made.
async function withShareBusy(run) {
  const btns = ['btn-share-download', 'btn-share-native', 'btn-share-text'].map(id => document.getElementById(id));
  if (btns.some(b => b.disabled)) return;
  btns.forEach(b => { b.disabled = true; });
  try { if (await run()) noteAction('share'); } finally { btns.forEach(b => { b.disabled = false; }); }
}
function shareText(m) {
  const parts = [`${m.title} on Folio`], c = cardWords(m);
  if (m.ret != null || m.total != null) parts.push(`${c.head} ${c.words}${c.vs ? ` (${c.vs})` : ''}`);
  if (m.value != null) parts.push(`value ${fmtUSD(m.value)}`);
  if (m.holdings.length) parts.push(`top holdings ${m.holdings.slice(0, 5).map(h => `${h.t} ${h.w}%`).join(', ')}`);
  if (m.code) parts.push(`check it: https://${SHARE_SITE}/v/${cardCodeText(m.code)}`);
  return parts.join(' · ');
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* blocked */ } t.remove(); return ok;
  }
}

async function shareAction(act) {
  if (act === 'signup') { document.getElementById('share-modal').classList.add('hidden'); return window.openAuthModal('signup'); }
  if (act === 'recheck') { shareUI.checkKey = ''; return renderShareModal(); }
  if (act === 'loss') { Object.assign(shareUI, { picked: true, range: '1Y' }); return renderShareModal(); }
  if (act === 'broker') { document.getElementById('share-modal').classList.add('hidden'); return window.openProfileCard('profile-broker-card'); }
  if (act === 'profile') { document.getElementById('share-modal').classList.add('hidden'); return window.openProfileCard('profile-visibility-card'); }
  if (shareUI.busy) return;
  shareUI.busy = true; renderShareLink();
  try {
    if (act === 'link') {
      if (!accountPlan.isPublic) {
        const { error } = await supabaseClient.from('profiles').update({ is_public: true }).eq('id', accountPlan.user.id);
        if (error) throw error;
        accountPlan.isPublic = true;
      }
      await saveShowcase({ enabled: true, ...shareUI });
      const ok = await copyText(ownLink()); if (ok) noteAction('share');
      window.showToast(ok ? 'Invite link copied. Your profile shows what you picked here.' : 'Your profile is updated. Copy the link above to share it.');
      if (memberView.name === accountPlan.username) memberView.status = 'stale';
    } else if (act === 'hide') {
      await saveShowcase({ enabled: false, ...showcaseSettings(showcase.row) });
      window.showToast('Your portfolio is no longer shown on your profile.');
      if (memberView.name === accountPlan.username) memberView.status = 'stale';
    }
  } catch (err) {
    window.showToast(`Couldn't update your profile: ${err.message || err}`, 'error');
  } finally { shareUI.busy = false; renderShareLink(); }
}

// First share: a few questions in order (username, what to show, delay, posting), then the full window.
function shareSteps(show) {
  const host = document.getElementById('share-steps'), main = document.getElementById('share-main');
  host.classList.toggle('hidden', !show); main.classList.toggle('hidden', show);
  if (!show) { host.innerHTML = ''; return; }
  const signedIn = Boolean(accountPlan.user) && !showcase.unavailable, nameless = signedIn && !accountPlan.username;   // asked for all the way, so the question after it isn't skipped once there is one
  const finish = (a, skipped) => {
    if (!skipped) {
      Object.assign(shareUI, { perf: true, holdings: a.show === 'returns' ? 'none' : a.show, values: a.values === 'yes' });
      if (signedIn) Object.assign(shareUI, { delay: Number(a.delay) || 0, activity: a.post !== 'no', detail: a.post === 'range' ? 'range' : 'percent' });
    }
    state.settings = { ...state.settings, shareIntroDone: true };
    StorageEngine.save();
    shareSteps(false);
    renderShareModal();
    if (!skipped && a.go === 'link') shareAction('link');
  };
  window.stepFlow(host, {
    foo: 'friends', intro: 'You decide what people see.', skipLabel: 'Show every option', doneLabel: 'Show my card', focus: true,
    onSkip: (a) => finish(a, true), onDone: (a) => finish(a, false),
    steps: [
      { id: 'username', type: 'custom', when: () => nameless, q: 'What should people call you?',
        hint: `${USERNAME_HINT} People will find you at ${SHARE_SITE}/u/yourname.`,
        html: () => '<div class="ask-num"><i aria-hidden="true">@</i><input data-sf-username maxlength="20" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="yourname" aria-label="Username" value="' + escapeHtml(accountPlan.username || '') + '" /></div>',
        read: async (box) => {
          const name = (box.querySelector('[data-sf-username]').value || '').trim().toLowerCase().replace(/^@/, '');
          if (name && name === accountPlan.username) return '';
          const check = await checkUsername(name);
          if (check.status !== 'ok' && check.status !== 'error') return check.message;
          const { error } = await supabaseClient.rpc('set_username', { name });
          if (error) return error.message || 'Couldn’t save that username.';
          await loadAccountPlan(accountPlan.user);
          return '';
        } },
      { id: 'show', type: 'choice', q: 'What should people see?', hint: 'Your returns are always shown as percentages.',
        opts: [['returns', 'Just my returns', 'No holdings at all'], ['top', 'Returns and my top 5 holdings', 'As a share of the portfolio'], ['all', 'Returns and every holding', 'As a share of the portfolio']] },
      { id: 'values', type: 'choice', q: 'Show dollar amounts?', hint: 'Most people keep these private.',
        opts: [['no', 'No, percentages only', 'Your balance and share counts stay private'], ['yes', 'Yes, show dollar amounts', 'Visible on the card and your profile']] },
      { id: 'delay', type: 'choice', when: () => signedIn && !showcase.noDelay, q: 'Wait before your profile updates?', hint: 'Like members of Congress, who report trades weeks later. The image you download is always current.',
        opts: [['0', 'No delay', 'Updates as your portfolio changes'], ['7', 'One week', 'A good middle ground'], ['30', '30 days', 'Others see last month'], ['45', '45 days', 'The same wait Congress gets']] },
      { id: 'post', type: 'choice', when: () => signedIn && !showcase.noActivity, q: 'Post your trades to people who follow you?', hint: 'They see a short note in their feed when you buy or sell, after the delay you picked.',
        opts: [['percent', 'Yes, as a percent change', 'Like “added 25% to AAPL”'], ['range', 'Yes, as a dollar range', 'Like Congress: “$1K–$15K”'], ['no', 'No, keep trades private', 'Only your profile updates']] },
      { id: 'go', type: 'choice', when: () => signedIn, q: 'Ready to share?',
        opts: [['link', 'Turn on my profile and copy the link', 'Makes your profile public with these choices'], ['image', 'Just make the image for now', 'Nothing changes on your profile']] }
    ]
  });
}
window.openShareModal = async function openShareModal({ week = '' } = {}) {
  if (window.isExamplePortfolio()) { window.showToast('This is an example portfolio. Open your own to share it.', 'error'); return; }
  // Start from what the profile shows now, if anything.
  const set = showcaseSettings(showcase.row); Object.assign(shareUI, showcase.row?.enabled ? set : { perfFor: set.perfFor, holdingsFor: set.holdingsFor });
  document.getElementById('btn-share-native').classList.toggle('hidden', typeof navigator.share !== 'function');
  document.getElementById('btn-share-native').classList.toggle('inline-flex', typeof navigator.share === 'function');
  const modal = document.getElementById('share-modal'), again = () => { if (!modal.classList.contains('hidden')) renderShareModal(); };
  modal.classList.remove('hidden'); Object.assign(shareUI, { week, picked: Boolean(week), ...(week ? { range: 'BEST', perf: true } : {}) });
  renderShareModal();
  needPage('arena').then(again, () => {}); if (monthly.status === 'idle') loadMonthly().then(renderShareLink, () => {});
  shareSteps(!state.settings.shareIntroDone && !showcase.row?.enabled);
  const wait = (left) => setTimeout(() => { if (left && !getRealPerformance(true) && realPerformancePending(true) && !modal.classList.contains('hidden')) wait(left - 1); else again(); }, 500);   // prices still on their way
  if (!getRealPerformance(true)) wait(60);
};

function bindShare() {
  const modal = document.getElementById('share-modal');
  const close = () => modal.classList.add('hidden');
  document.getElementById('btn-close-share').addEventListener('click', close);
  document.getElementById('btn-share-steps').addEventListener('click', () => shareSteps(true));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) return close();
    const r = e.target.closest('[data-share-range]');
    if (r && !r.disabled) { Object.assign(shareUI, { picked: true, range: r.dataset.shareRange }); return renderShareModal(); }
    const act = e.target.closest('[data-share-act]')?.dataset.shareAct;
    if (act) shareAction(act);
  });
  document.getElementById('member-body').addEventListener('click', (e) => {
    const r = e.target.closest('[data-member-range]')?.dataset.memberRange;
    if (r) { memberView.range = r; return renderMember(); }
    if (e.target.closest('[data-member-risk]')) { memberView.riskAll = !memberView.riskAll; return keepFocus(renderMember); }
    const tf = e.target.closest('[data-member-tfilter]')?.dataset.memberTfilter;
    if (tf) { memberView.tradeFilter = tf; memberView.tradeAll = false; return renderMember(); }
    if (e.target.closest('[data-member-tmore]')) { memberView.tradeAll = true; return renderMember(); }
    if (e.target.closest('[data-member-share-trades]')) return shareMemberTrades();
    const jump = e.target.closest('[data-member-jump]')?.dataset.memberJump;
    if (jump) return document.getElementById(jump)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const hf = e.target.closest('[data-member-hfilter]')?.dataset.memberHfilter;
    if (hf) { memberView.holdFilter = hf; return renderMember(); }
    const tv = e.target.closest('[data-member-traits-vs]')?.dataset.memberTraitsVs;
    if (tv) { if (tv !== (memberView.traitsVs || 'spy')) { memberView.traitsVs = tv; renderMember(); } return; }
    const tb = e.target.closest('[data-member-tab]')?.dataset.memberTab;
    if (tb) { if (tb !== memberView.tab) { memberView.tab = tb; renderMember(); } return; }
    const mp = e.target.closest('[data-my-page]')?.dataset.myPage;
    if (mp != null) return openMyPage(mp);
    if (e.target.closest('[data-my-more]')) return myPageLoad(true);
    const on = e.target.closest('[data-my-post]')?.dataset.myPost;
    if (on) return window.openPost(on);
    const fp = e.target.closest('[data-member-filing]')?.dataset.memberFiling;
    if (fp) { memberView.filing = fp; return renderMember(); }
    if (e.target.closest('[data-member-share]')) return window.openProfileCard('profile-visibility-card');
    const nt = e.target.closest('[data-member-notify]')?.dataset.memberNotify;
    if (nt) return setNotify(memberView.name, nt === 'on');
    const fs = e.target.closest('[data-feed-stock]')?.dataset.feedStock;
    if (fs) return window.openStock(fs);
    const fo = e.target.closest('[data-follow-open]')?.dataset.followOpen;
    if (fo) return window.openMember(fo);
    const fb = e.target.closest('[data-member-follow]');
    if (fb) return followMember(memberView.name, fb.dataset.memberFollow === 'on');
    if (e.target.closest('[data-member-join]')) return memberView.asVisitor ? window.showToast('That button is for visitors. You already have an account.') : window.openAuthModal('signup');
    const as = e.target.closest('[data-member-as]')?.dataset.memberAs;
    if (as) { memberView.asVisitor = as === 'visitor'; return renderMember(); }
    if (e.target.closest('[data-member-copy]')) {
      const link = profileLink(memberView.name); noteAction('share');
      return navigator.clipboard?.writeText(link).then(() => window.showToast('Profile link copied.'), () => window.prompt('Copy this link:', link));
    }
    const sym = e.target.closest('[data-member-sym]')?.dataset.memberSym;
    if (sym) window.openStock(sym);
  });
  document.getElementById('share-opt-perf').addEventListener('change', (e) => { shareUI.perf = e.target.checked; renderShareModal(); });
  document.getElementById('share-opt-holdings').addEventListener('change', (e) => { shareUI.holdings = e.target.value; renderShareModal(); });
  document.getElementById('share-opt-values').addEventListener('change', (e) => { shareUI.values = e.target.checked; renderShareModal(); });
  document.getElementById('share-opt-delay').addEventListener('change', (e) => { shareUI.delay = Number(e.target.value) || 0; renderShareModal(); });
  document.getElementById('share-opt-activity').addEventListener('change', (e) => { shareUI.activity = e.target.checked; renderShareModal(); });
  document.getElementById('share-opt-detail').addEventListener('change', (e) => { shareUI.detail = e.target.value === 'range' ? 'range' : 'percent'; renderShareModal(); });
  document.getElementById('btn-share-download').addEventListener('click', () => withShareBusy(async () => {
    const blob = await shareImageBlob(await finalCard());
    if (!blob) return window.showToast('Couldn’t make the image in this browser.', 'error');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = shareFileName(); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  }));
  document.getElementById('btn-share-native').addEventListener('click', () => withShareBusy(async () => {
    const m = await finalCard(), blob = await shareImageBlob(m);
    const file = blob ? new File([blob], shareFileName(), { type: 'image/png' }) : null;
    const data = { title: 'My portfolio on Folio', text: shareText(m), url: inviteLink() };
    try { await navigator.share(file && navigator.canShare?.({ files: [file] }) ? { ...data, files: [file] } : data); return true; }
    catch (err) { if (err?.name !== 'AbortError') window.showToast('Sharing was blocked. Try Download image instead.', 'error'); }
  }));
  document.getElementById('btn-share-text').addEventListener('click', () => withShareBusy(async () => {
    const m = await finalCard();
    const ok = await copyText(`${shareText(m)}${m.code ? '' : ` ${inviteLink()}`}`); window.showToast(ok ? 'Copied.' : 'Couldn’t copy in this browser.');
    return ok;
  }));
  document.getElementById('verify-form').addEventListener('submit', (e) => { e.preventDefault(); const v = document.getElementById('verify-code').value.trim(); if (v) window.openCard(v.split('/').pop()); });
  document.getElementById('verify-body').addEventListener('click', async (e) => {
    const who = e.target.closest('[data-card-member]')?.dataset.cardMember;
    if (who) return window.openMember(who);
    if (!e.target.closest('[data-card-delete]')) return;
    if (!await window.folioAsk({ title: 'Delete this card?', body: 'Its code stops working. Copies of the image people already have stay as they are.', confirm: 'Delete card', tone: 'danger' })) return;
    const { data, error } = await supabaseClient.rpc('delete_share_card', { p_code: cardCheck.code });
    if (error || !data) return window.showToast('Couldn’t delete that card. Try again.', 'error');
    window.showToast('Card deleted.');
    window.openCard(cardCheck.code, { push: false });
  });
}

// ---- Checking a card: #/v/<code> shows the copy Folio kept when it was shared ----
window.openCard = async function openCard(raw, { push = true } = {}) {
  const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  Object.assign(cardCheck, { code, status: 'loading', card: null });
  window.switchTab('verify', { push });
  renderCardCheck();
  let data = null, error = supabaseClient ? null : new Error('offline');
  if (supabaseClient) ({ data, error } = await supabaseClient.rpc('share_card', { p_code: code }).then(r => r, (err) => ({ error: err })));
  if (cardCheck.code !== code) return;
  Object.assign(cardCheck, { status: error ? 'error' : data?.snap ? 'ready' : 'missing', card: data });
  renderCardCheck();
};
function renderCardCheck() {
  const { code, status, card } = cardCheck, el = document.getElementById('verify-body');
  document.getElementById('verify-code').value = code ? cardCodeText(code) : '';
  if (status === 'idle') { el.innerHTML = ''; return; }
  if (status === 'loading') { el.innerHTML = '<div class="fx-skel aspect-[1200/630] w-full !rounded-2xl"></div>'; return; }
  if (status !== 'ready') {
    el.innerHTML = `<div class="fx-card p-6"><div class="font-semibold text-slate-900 dark:text-white">${status === 'error' ? 'Couldn’t check that code' : 'No card has this code'}</div><p class="fx-muted mt-1 leading-relaxed">${status === 'error' ? 'Check your connection and try again.' : 'Check the code for typos. If it’s right, the member deleted the card, nobody opened it for a year, or the image didn’t come from Folio.'}</p></div>`;
    return;
  }
  const c = card.snap.checked || {}, when = new Date(card.created_at), year = card.snap.year || /^\d{4}$/.test(card.range);   // a year card (src/month/year-card.js) shows more than Folio keeps
  const part = isPeriod(card.range) && card.range.length > 4 && (card.range.length > 7 ? 'week' : 'month');
  const row = (label, value, warn) => `<div class="py-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1"><dt class="fx-muted">${label}</dt><dd class="font-medium ${warn ? 'text-amber-700 dark:text-amber-300' : 'text-slate-900 dark:text-white'}">${value}</dd></div>`;
  const live = c.live;
  el.innerHTML = `<div id="verify-card" class="rounded-2xl overflow-hidden shadow-xl ring-1 ring-black/5 aspect-[1200/630] bg-[#0b1220]"></div>
    <div class="fx-card p-5 sm:p-6">
      <h2 class="font-semibold text-slate-900 dark:text-white">This is the original</h2>
      <p class="fx-muted mt-1 leading-relaxed">Folio saved it on ${escapeHtml(when.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}. ${year ? 'If the card you saw shows another return, it was edited. The code covers the return, not the other boxes on it.' : 'If the image you saw shows anything different, it was edited.'}${card.until ? ` This code works until ${escapeHtml(fmtShortDate(`${card.until}T12:00:00`))}, and each check keeps it going for another year.` : ''}</p>
      <dl class="mt-3 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
        ${part ? row('Period', `One ${part} the member picked, not their whole record`) : ''}
        ${row('Numbers', 'Calculated by Folio with real closing prices')}
        ${row('Trades', c.src === 'broker' ? 'Match a linked brokerage' : 'Typed in by the member, not confirmed by a brokerage', c.src !== 'broker')}
        ${c.odd ? row('Trade prices', `${fmtCount(c.odd)} typed at a price the stock never traded at that day`, true) : ''}
        ${c.edits ? row('Edits to past trades, prior 90 days', fmtCount(c.edits), true) : ''}
        ${c.miss ? row('Left out, no price history', `${fmtCount(c.miss)} holding${c.miss === 1 ? '' : 's'}`) : ''}
        ${live ? row(`Return since Folio began tracking it, ${escapeHtml(fmtShortDate(`${live.since}T12:00:00`))}`, `${escapeHtml(signPct(live.p))} <span class="fx-muted font-normal">vs ${escapeHtml(signPct(live.b))}</span>`) : ''}
      </dl>
      ${card.profile || card.mine ? `<div class="flex flex-wrap gap-2 mt-4 text-xs">${card.profile ? `<button type="button" data-card-member="${escapeHtml(card.profile)}" class="fx-chip">See @${escapeHtml(card.profile)}’s profile</button>` : ''}${card.mine ? '<button type="button" data-card-delete class="fx-chip">Delete this card</button>' : ''}</div>` : ''}
    </div>`;
  drawCard(document.getElementById('verify-card'), { ...cardModel({ ...card.snap, code }, card.range), who: card.who || '' });
}

function bindImportAndShareEvents() {
  document.getElementById('footer-year').textContent = TODAY_STR.slice(0, 4);
  document.getElementById('btn-open-import').addEventListener('click', window.openImportModal);
  const closeImp = () => document.getElementById('import-modal').classList.add('hidden');
  document.getElementById('btn-close-import').addEventListener('click', closeImp);
  document.getElementById('btn-cancel-import').addEventListener('click', closeImp);

  document.getElementById('import-paste-area').addEventListener('input', (e) => updateImportPreview(e.target.value));
  const previewBody = document.getElementById('import-preview-body');
  previewBody.addEventListener('change', (e) => { if (e.target.dataset.f) editImportRow(e.target); });
  previewBody.addEventListener('input', (e) => { if (e.target.dataset.f && e.target.tagName === 'INPUT' && e.target.type !== 'date') editImportRow(e.target); });
  previewBody.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove]');
    if (!rm) return;
    const skipped = pendingImportTrades.skipped;
    pendingImportTrades = pendingImportTrades.filter((_, i) => i !== Number(rm.dataset.remove));
    pendingImportTrades.skipped = skipped;
    renderImportPreview();
  });
  const shotInput = document.getElementById('shot-file-input');
  shotInput.addEventListener('change', () => { importScreenshot(shotInput.files && shotInput.files[0]); shotInput.value = ''; });
  const drop = document.getElementById('shot-drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('!border-slate-500', '!bg-slate-500/10'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove('!border-slate-500', '!bg-slate-500/10')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); importScreenshot([...(e.dataTransfer?.files || [])].find(f => f.type.startsWith('image/'))); });
  // Paste a screenshot straight from the clipboard while the import window is open.
  document.addEventListener('paste', (e) => {
    if (document.getElementById('import-modal').classList.contains('hidden')) return;
    const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
    if (file) { e.preventDefault(); importScreenshot(file); }
  });
  document.getElementById('shot-status').addEventListener('click', (e) => {
    const signIn = e.target.closest('[data-shot-signin]'), plans = e.target.closest('[data-shot-plans]');
    if (!signIn && !plans) return;
    document.getElementById('import-modal').classList.add('hidden');
    if (signIn) window.openAuthModal('signup'); else window.switchTab('membership');
  });
  document.getElementById('import-file-input').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      document.getElementById('import-paste-area').value = String(reader.result || '');
      updateImportPreview(String(reader.result || ''));
    };
    reader.readAsText(file);
  });

  document.getElementById('btn-import-csv-headings').addEventListener('click', () => {
    const area = document.getElementById('import-paste-area');
    const header = 'Ticker,Date,Action,Shares,Price\n';
    if (!area.value.startsWith(header)) area.value = header + area.value;
    updateImportPreview(area.value);
    area.focus();
  });

  document.getElementById('import-by-name').addEventListener('change', (e) => { document.getElementById('import-account').disabled = e.target.checked; });
  document.getElementById('btn-confirm-import').addEventListener('click', async () => {
    if (!pendingImportTrades.length) return;
    const trades = pendingImportTrades.filter(t => /^[A-Z][A-Z0-9.\-]{0,9}$/.test(t.ticker) && t.shares > 0), noPrice = trades.filter(t => !(t.price > 0));
    if (trades.length !== pendingImportTrades.length || noPrice.some(t => t.action === 'Sell')) {
      window.showToast('Check symbols, share counts and sale prices. No trades imported.', 'error');
      return;
    }
    // A quote lookup may outlive the dialog or the user's choice of destination.
    const picked = document.getElementById('import-account').value, byName = document.getElementById('import-by-name').checked;
    const replace = document.getElementById('import-replace-check').checked;
    const preview = pendingImportTrades, snapshot = JSON.stringify(preview), portfolio = state.activePortfolioId;
    const btn = document.getElementById('btn-confirm-import');
    btn.disabled = true;
    try {
      if (noPrice.length) await MarketClient.fetchQuotes([...new Set(noPrice.map(t => t.ticker))], { silent: true });
    } catch {
      window.showToast('Couldn’t load quotes. Add prices or try again.', 'error');
      return;
    } finally { if (preview === pendingImportTrades) btn.disabled = false; }
    if (preview !== pendingImportTrades || document.getElementById('import-modal').classList.contains('hidden')) return;
    if (portfolio !== state.activePortfolioId || snapshot !== JSON.stringify(preview)
        || picked !== document.getElementById('import-account').value || byName !== document.getElementById('import-by-name').checked
        || replace !== document.getElementById('import-replace-check').checked) {
      return window.showToast('Import changed. Review the rows and confirm again.');
    }
    if (noPrice.some(t => !getMeta(t.ticker).live || !(getMeta(t.ticker).price > 0))) {
      window.showToast('Some quotes were unavailable. Add missing prices or remove those rows. No trades imported.', 'error');
      return;
    }
    noPrice.forEach(t => { t.price = getMeta(t.ticker).price; t.priceUnknown = true; });
    pendingImportTrades = [];
    const accountFor = (name) => {
      if (!byName || !name) return picked;
      const hit = state.accounts.find(a => a.name.toLowerCase() === name.slice(0, 40).toLowerCase());
      if (hit) return hit.id;
      const type = /roth/i.test(name) ? 'roth' : /401|403/.test(name) ? 'k401' : /hsa|health/i.test(name) ? 'hsa' : /529|college|education/i.test(name) ? 'college' : /\bira\b|rollover/i.test(name) ? 'ira' : 'brokerage';
      return addAccount(type, name).id;
    };
    firstHoldings(); noteAction('import');
    if (replace) {
      state.transactions = [];
      state.selectedTickers.clear();
    }
    trades.forEach(t => {
      state.transactions.unshift({
        id: state.nextTxId++, ticker: t.ticker, date: t.date, action: t.action, shares: t.shares, price: t.price,
        account: accountFor(t.accountName), ...(t.priceUnknown ? { priceUnknown: true } : {}), ...(t.dateUnknown ? { dateUnknown: true } : {}), collapsed: true
      });
      state.selectedTickers.add(t.ticker);
      state.openBuckets.add(getDateBucket(t.date));
    });
    state.btCustomWeights = null;
    window.markPortfolioUnsaved();
    closeImp();
    window.showToast(`Imported ${trades.length}.${noPrice.length ? ' Add missing costs in Transactions for gains and taxes.' : ''}`);
    window.switchTab('holdings');
    fetchLiveStockPrices(window.getTrackedTickers(), { silent: true });
  });

  bindShare();
  bindFeed();
  bindProfileSocial();
}
