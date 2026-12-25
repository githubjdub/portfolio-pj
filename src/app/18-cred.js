// ---- Cred: reputation earned from upvotes, followers, on-time reports, clean books, badges and a linked
// brokerage. The database works it all out (cred_ledger); the page only reads it and casts upvotes.
const CRED_TIERS = {
  contributor: { name: 'Contributor', perk: 'Contributor flair on your profile', color: '#0284c7', bg: 'rgba(14,165,233,.14)' },
  trusted: { name: 'Trusted', perk: 'Listed higher in Member portfolios', color: '#7c3aed', bg: 'rgba(139,92,246,.15)' },
  top_voice: { name: 'Top voice', perk: 'Featured first in Member portfolios, gold ring on your avatar', color: '#b45309', bg: 'rgba(245,158,11,.18)' }
};
const CRED_KINDS = {
  upvote: ['Upvotes', '+1 each'], follower: ['Followers', '+2 each'],
  monthly_report: ['Monthly reports', '+10 each'], report: ['Quarterly reports', '+10 each'], welcome: ['Welcome bonus', '+10 once'],
  clean_month: ['Clean Books months', '+10 each'], badge: ['Badges', '+5 each'], broker: ['Brokerage linked', '+25 once'],
  edit: ['Edits to past trades', '−5 each, at most −25 a day'], adjustment: ['Adjustments by the Folio team', '']
};
const credIcon = (cls = 'w-3.5 h-3.5') => `<svg class="${cls}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg>`;
function credTierChip(tier) {
  const t = CRED_TIERS[tier]; if (!t) return '';
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200" ${pillTip(`tier:${tier}`)}><span style="color:${t.color}">${credIcon('w-3 h-3')}</span>${escapeHtml(t.name)}</span>`;
}

// Upvotes. Buttons carry data-cred-vote, data-u (author's username) and data-t (p:<post id> or f:<quarter end>).
const credVotes = new Map(); // "u|t" -> { count, mine }
const arrowUp = '<svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M3.5 8 8 3.5 12.5 8"/></svg>';
// mid: more buttons to sit between the upvote and the award.
function credVoteBtn(u, t, label = '', mid = '') {
  if (!u || !t) return '';
  return `<span class="inline-flex items-center gap-1.5"><button type="button" data-cred-vote data-u="${escapeHtml(u)}" data-t="${escapeHtml(t)}" aria-pressed="false" class="cred-vote inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors">${arrowUp}<span data-cred-n class="font-mono">·</span>${label ? `<span>${escapeHtml(label)}</span>` : ''}</button>${mid}${coinAwardBtn(u, t)}</span>`;
}
// A post starts at 1: its author's own upvote. It only shows; Cred and the leaderboard count other people's.
const ownUpvote = (t) => String(t).startsWith('p:') ? 1 : 0;
function paintCredVotes(root = document) {
  root.querySelectorAll('[data-cred-vote]').forEach(b => {
    const v = credVotes.get(`${b.dataset.u}|${b.dataset.t}`);
    const own = accountPlan.username && b.dataset.u === accountPlan.username;
    const base = ownUpvote(b.dataset.t), on = Boolean(v?.mine) || Boolean(own && base);
    b.setAttribute('aria-pressed', String(on));
    b.querySelector('[data-cred-n]').textContent = v ? fmtCount(v.count + base) : '·';
    setTip(b, 'up', own ? 'Your upvotes' : on ? 'You upvoted this' : 'Upvote', own ? `${base ? 'Yours starts it at 1. ' : ''}Each one from another member gives you 1 Cred.` : on ? 'Press again to take it back.' : `Gives @${b.dataset.u} 1 Cred.`);
    b.style.color = on ? '#059669' : '';
    b.style.borderColor = on ? 'rgba(16,185,129,.55)' : '';
    b.style.background = on ? 'rgba(16,185,129,.12)' : '';
    if (own) b.dataset.own = '1'; else delete b.dataset.own;
  });
  paintCoinAwards(root);
}
let credHydrating = false;
async function hydrateCredVotes() {
  hydrateComments().catch(() => {});
  if (!supabaseClient || credHydrating) return;
  const want = [...document.querySelectorAll('[data-cred-vote]')].map(b => ({ u: b.dataset.u, t: b.dataset.t }))
    .filter((x, i, a) => !credVotes.has(`${x.u}|${x.t}`) && a.findIndex(y => y.u === x.u && y.t === x.t) === i).slice(0, 100);
  if (!want.length) { paintCredVotes(); return; }
  credHydrating = true;
  try {
    const { data, error } = await supabaseClient.rpc('cred_vote_counts', { items: want });
    if (error) throw error;
    want.forEach(x => credVotes.set(`${x.u}|${x.t}`, { count: 0, mine: false }));
    (Array.isArray(data) ? data : []).forEach(r => credVotes.set(`${r.u}|${r.t}`, { count: Number(r.count) || 0, mine: Boolean(r.mine), coins: r.coins, awards: Number(r.awards) || 0 }));
  } catch { document.querySelectorAll('[data-cred-vote],[data-coin-award]').forEach(b => b.classList.add('hidden')); } // migration not run yet
  finally { credHydrating = false; }
  paintCredVotes();
}
async function toggleCredVote(b) {
  if (!accountPlan.user) return window.openAuthModal('signup');
  if (b.dataset.own) return window.showToast('That’s your own. Upvotes from other members give you Cred.', 'info', { label: 'How Cred works', run: () => window.switchTab('cred-guide') });
  const key = `${b.dataset.u}|${b.dataset.t}`;
  const was = credVotes.get(key) || { count: 0, mine: false };
  const on = !was.mine;
  credVotes.set(key, { ...was, count: Math.max(0, was.count + (on ? 1 : -1)), mine: on }); paintCredVotes();
  const { data, error } = await supabaseClient.rpc('cred_vote', { name: b.dataset.u, target: b.dataset.t, on_off: on });
  if (error) {
    credVotes.set(key, was); paintCredVotes();
    return window.showToast(error.hint || 'Couldn’t save your upvote. Try again.', 'error');
  }
  credVotes.set(key, { ...was, count: Number(data?.count) || 0, mine: on }); paintCredVotes();
}
// "Turn on" next to monthly reports: show the choice (or, before that, the one that comes first).
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-cred-monthly]')) return;
  const card = document.getElementById('profile-visibility-card'), sw = card?.querySelector('[data-vis-report="on"]') || card?.querySelector('[data-vis-seg="holdings"][aria-pressed="true"]') || card?.querySelector('[data-vis="on"]'); if (!sw) return;
  showProfileTab('sharing');
  const row = sw.closest('label, .vis-row'); row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  sw.focus({ preventScroll: true }); row.classList.add('fx-point'); setTimeout(() => row.classList.remove('fx-point'), 2400);
});
document.addEventListener('click', (e) => { const b = e.target.closest('[data-cred-vote]'); if (b) { e.preventDefault(); e.stopPropagation(); toggleCredVote(b); } }, true);

// Your own Cred (Profile page).
const myCred = { status: 'idle', uid: null, data: null, at: 0, missing: false };
async function refreshCred(force = false) {
  const uid = accountPlan.user?.id;
  if (!uid || !supabaseClient || myCred.missing) return;
  if (!force && myCred.uid === uid && (myCred.status === 'loading' || Date.now() - myCred.at < 60e3)) return;
  Object.assign(myCred, { uid, status: myCred.uid === uid && myCred.data ? 'ready' : 'loading', at: Date.now() });
  const { data, error } = await supabaseClient.rpc('my_cred');
  if (accountPlan.user?.id !== uid) return;
  if (error) { if (/my_cred|function|schema cache/i.test(error.message || '')) myCred.missing = true; myCred.status = 'error'; renderProfileCred(); return; }
  Object.assign(myCred, { status: 'ready', data });
  renderProfileCred();
}
function renderProfileCred() {
  if (state.activeTab === 'cred-guide') updateAll();
  const el = document.getElementById('profile-cred-card'); if (!el) return;
  const signedIn = Boolean(accountPlan.user);
  el.classList.toggle('hidden', !signedIn || myCred.missing);
  if (!signedIn || myCred.missing) return;
  refreshCred(); // at most once a minute
  const d = myCred.uid === accountPlan.user.id ? myCred.data : null;
  if (!d) { el.innerHTML = `<h2 class="sec-title">Cred</h2><p class="fx-muted mt-2">${myCred.status === 'error' ? 'Couldn’t load your Cred. It’ll try again shortly.' : 'Loading your Cred…'}</p>`; return; }
  const tiers = Array.isArray(d.tiers) ? d.tiers : [];
  const order = ['contributor', 'trusted', 'top_voice'];
  const nextT = tiers.find(t => order.indexOf(t.tier) > order.indexOf(d.tier || ''));
  const month = Number(d.month) || 0;
  const need = nextT ? Math.max(Number(nextT.needs) || Number(nextT.min) || 0, 1) : 0;
  const pct = nextT ? Math.min(100, Math.max(0, month / need * 100)) : 100;
  const by = d.by_kind || {};
  const pace = reportPace();
  const row = (k) => {
    const v = by[k]; const [label, rate] = CRED_KINDS[k];
    const tot = Number(v?.total) || 0, mo = Number(v?.month) || 0;
    return `<li class="flex items-center justify-between gap-3 py-2"><span class="min-w-0"><span class="block text-slate-800 dark:text-slate-100 font-medium">${escapeHtml(label)}</span>${rate ? `<span class="block fx-muted text-[11px]">${escapeHtml(rate)}${k === 'monthly_report' && monthly.status === 'ready' && !pace ? ` · <button type="button" data-cred-monthly class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">${showcase.row?.enabled && showcase.row.holdings !== 'none' ? 'Turn on' : 'Share my holdings'}</button>` : ''}</span>` : ''}</span>
      <span class="text-right shrink-0"><span class="block font-mono font-semibold ${tot < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}">${tot > 0 ? '+' : tot < 0 ? '−' : ''}${fmtCount(Math.abs(tot))}</span><span class="block fx-muted text-[11px] font-mono">${mo ? `${mo > 0 ? '+' : '−'}${fmtCount(Math.abs(mo))} in 30 days` : '&nbsp;'}</span></span></li>`;
  };
  const kinds = Object.keys(CRED_KINDS).filter(k => by[k] || k !== 'adjustment' && k !== (pace === 'quarter' ? 'monthly_report' : 'report'));
  const recent = (Array.isArray(d.recent) ? d.recent : []).slice(0, 8);
  const recentLine = (r) => `<li class="flex items-center justify-between gap-3 py-1.5"><span class="min-w-0 truncate">${escapeHtml((CRED_KINDS[r.kind] || [r.kind])[0])}${r.kind === 'adjustment' && r.ref ? ` · ${escapeHtml(r.ref)}` : ''}</span><span class="shrink-0 flex items-center gap-3"><span class="fx-muted">${escapeHtml(timeAgo(r.at))}</span><span class="w-10 text-right font-mono font-semibold ${r.amount < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${r.amount > 0 ? '+' : '−'}${Math.abs(r.amount)}</span></span></li>`;
  const tierRow = (t) => {
    const T = CRED_TIERS[t.tier]; const got = order.indexOf(d.tier || '') >= order.indexOf(t.tier);
    return `<li class="flex items-start gap-3 p-3 rounded-xl border ${got ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-folio-darkSurface' : 'border-dashed border-slate-200 dark:border-slate-700/80'}">
      <span class="mt-0.5 w-7 h-7 rounded-full flex items-center justify-center shrink-0" style="color:${T.color};background:${T.bg}">${credIcon('w-4 h-4')}</span>
      <span class="min-w-0"><span class="flex flex-wrap items-center gap-2"><span class="text-[13px] font-semibold text-slate-900 dark:text-white">${escapeHtml(T.name)}</span>${got ? '<span class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">You’re here</span>' : ''}</span>
      <span class="block fx-muted mt-0.5">${fmtCount(t.min)}+ Cred in the past 30 days${t.top ? ` and the top ${Math.round(t.top * 100)}% of members${Number(t.needs) > Number(t.min) ? ` (about ${fmtCount(t.needs)} right now)` : ''}` : ''}</span>
      <span class="block mt-1 text-slate-700 dark:text-slate-200">${escapeHtml(T.perk)}</span></span></li>`;
  };
  el.innerHTML = `<div class="flex flex-wrap items-start justify-between gap-3">
      <div class="max-w-xl"><div class="flex flex-wrap items-center gap-2"><h2 class="sec-title inline-flex items-center gap-1.5">${credIcon('w-4 h-4 text-amber-500')}Cred</h2><button type="button" data-page="cred-guide" class="text-[11px] font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">How Cred works</button></div>
        <p class="fx-muted mt-0.5">Your reputation on Folio, shown on your profile next to your badges. You earn it when you share your holdings and keep clean books, and when members follow you and upvote your posts. It can't be bought, sold or cashed out.</p></div>
      <div class="flex gap-6 text-right">
        <div><div class="text-2xl font-bold font-mono text-slate-900 dark:text-white">${fmtCount(Number(d.cred) || 0)}</div><div class="text-[11px] fx-muted">lifetime</div></div>
        <div><div class="text-2xl font-bold font-mono ${month < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}">${month < 0 ? '−' : ''}${fmtCount(Math.abs(month))}</div><div class="text-[11px] fx-muted">past 30 days</div></div>
      </div>
    </div>
    <div class="mt-4 p-3 rounded-xl bg-slate-50 dark:bg-folio-darkSurface">
      <div class="flex flex-wrap items-center justify-between gap-2"><span class="flex items-center gap-2">${d.tier ? credTierChip(d.tier) : '<span class="font-semibold text-slate-800 dark:text-slate-100">No tier yet</span>'}${d.rank && d.active ? `<span class="fx-muted">#${fmtCount(d.rank)} of ${fmtCount(d.active)} members this month</span>` : ''}</span>
        <span class="fx-muted">${nextT ? `${fmtCount(month)} of ${fmtCount(need)} Cred for ${escapeHtml(CRED_TIERS[nextT.tier].name)}` : 'Top tier reached'}</span></div>
      <div class="mt-2 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="h-full rounded-full" style="width:${pct.toFixed(0)}%;background:${nextT ? CRED_TIERS[nextT.tier].color : '#f59e0b'}"></div></div>
      <p class="mt-2 text-[11px] fx-muted">Tiers count Cred from the past 30 days, so they renew as you go: one report or one Clean Books month on its own keeps you a Contributor.</p>
    </div>
    ${d.can_vote === false ? '<p class="mt-3 text-amber-700 dark:text-amber-300">You can upvote others once you have a username, your account is a week old and you’ve added a trade.</p>' : ''}
    <div class="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-4">
      <div><h3 class="text-[11px] font-semibold fx-muted">Where it comes from</h3><ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${kinds.map(row).join('')}</ul></div>
      <div><h3 class="text-[11px] font-semibold fx-muted">Tiers</h3><ul class="mt-2 space-y-2">${tiers.map(tierRow).join('')}</ul>
        ${recent.length ? `<h3 class="mt-4 text-[11px] font-semibold fx-muted">Latest</h3><ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${recent.map(recentLine).join('')}</ul>` : ''}</div>
    </div>
    <p class="mt-4 text-[11px] fx-muted">Fair play: upvotes count from members with a username, a week-old account and at least one trade. One member can give you at most 10 Cred a month, and upvotes add at most 100 a day. Upvoting your own posts isn't possible. <button type="button" data-page="cred-guide" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">See every rule</button></p>`;
}
