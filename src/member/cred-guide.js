// ---- How Cred works (#/cred-guide): every rule from cred_ledger_rows in plain words, live tier numbers, and the
// signed-in member's own month with next steps. Keep the rules here in step with 20270130000000_cred.sql.
const CRED_DEFAULT_TIERS = [{ tier: 'contributor', min: 10, top: null }, { tier: 'trusted', min: 40, top: null }, { tier: 'top_voice', min: 100, top: null }];
const CRED_GUIDE_EARN = [
  ['upvote', '+1', 'Each upvote on your posts and quarterly reports', 'From members with a username, an account at least a week old and one trade or more.'],
  ['follower', '+2', 'Each new follower', 'Real follows only: the automatic follow a new member makes at sign-up doesn’t count.'],
  ['welcome', '+10', 'Finishing your profile', 'Once, when you have a username, a bio and a public profile.'],
  ['monthly_report', '+10', 'Each monthly report', 'Switch on monthly reports in Profile and your holdings at each month end are filed for you when you open Folio. Public three weeks later. Counts if filed within 45 days.'],
  ['report', '+10', 'Each quarterly report filed on time', 'Filed within 46 days of the quarter’s end, the same deadline big funds get.'],
  ['clean_month', '+10', 'Each Clean Books month', 'A full calendar month with no edits, backdated adds or deletions of past trades. Added when the month ends.'],
  ['badge', '+5', 'Each badge you earn', 'Every badge on your profile counts once.'],
  ['broker', '+25', 'Linking a brokerage', 'Once, the first time a linked brokerage account connects. Part of Pro.']
];
function renderCredGuide() {
  const el = document.getElementById('cred-guide-body');
  if (!el || state.activeTab !== 'cred-guide') return;
  const signedIn = Boolean(accountPlan.user);
  if (signedIn) { refreshCred(); if (monthly.status === 'idle') loadMonthly().then(renderCredGuide); } // repaint when they land
  const d = signedIn && myCred.uid === accountPlan.user.id ? myCred.data : null;
  const order = ['contributor', 'trusted', 'top_voice'];
  const tiers = Array.isArray(d?.tiers) && d.tiers.length ? d.tiers : CRED_DEFAULT_TIERS;
  const by = d?.by_kind || {};
  const h2 = (t, sub = '') => `<h2 class="text-sm font-semibold text-slate-900 dark:text-white">${t}</h2>${sub ? `<p class="fx-muted mt-0.5 max-w-2xl">${sub}</p>` : ''}`;
  const amt = (v, neg) => `<span class="inline-flex justify-center min-w-[2.75rem] px-1.5 py-0.5 rounded-md font-mono font-bold text-[11px] ${neg ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}">${v}</span>`;
  const mine = (k) => { const v = by[k]; const mo = Number(v?.month) || 0; return d && mo ? `<span class="block font-mono text-[10px] ${mo < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${mo > 0 ? '+' : '−'}${fmtCount(Math.abs(mo))} for you in 30 days</span>` : ''; };
  const ruleRow = ([k, v, what, detail], neg = false) => `<li class="flex items-start gap-3 py-2.5">${amt(v, neg)}<span class="min-w-0 flex-1"><span class="block font-medium text-slate-800 dark:text-slate-100">${what}</span><span class="block fx-muted mt-0.5">${detail}</span></span>${mine(k) ? `<span class="shrink-0 text-right">${mine(k)}</span>` : ''}</li>`;

  // You, this month
  let you;
  if (!signedIn) {
    you = `<div class="fx-card p-5 flex flex-wrap items-center justify-between gap-3"><div>${h2('Your Cred', 'Sign in to see your Cred, your tier and exactly what would raise it.')}</div>
      <button type="button" onclick="window.openAuthModal('login')" class="px-3 py-2 rounded-xl font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900">Sign in</button></div>`;
  } else if (!d) {
    you = `<div class="fx-card p-5">${h2('Your Cred')}<p class="fx-muted mt-2">${myCred.status === 'error' || myCred.missing ? 'Couldn’t load your Cred right now. The rules below still apply.' : 'Loading your Cred…'}</p></div>`;
  } else {
    const month = Number(d.month) || 0;
    const nextT = tiers.find(t => order.indexOf(t.tier) > order.indexOf(d.tier || ''));
    const need = nextT ? Math.max(Number(nextT.needs) || Number(nextT.min) || 0, 1) : 0;
    const pct = nextT ? Math.min(100, Math.max(0, month / need * 100)) : 100;
    const got = (k) => (Number(by[k]?.total) || 0) > 0;
    const steps = [
      [got('welcome'), 'Finish your profile', '+10 once: a username, a short bio and a public profile, so members can find, follow and upvote you.', 'profile'],
      [(Number(by.monthly_report?.month) || 0) > 0 || Boolean(monthly.data?.enabled), 'Switch on monthly reports', '+10 every month, filed for you. Find it under What visitors see in Profile.', 'profile'],
      [(Number(by.upvote?.month) || 0) > 0, 'Post something worth upvoting', 'Trades, notes and quarterly reports in the Feed collect upvotes (+1 each).', 'feed'],
      [got('broker'), 'Link a brokerage', '+25 once, and it can earn you the verified mark. Part of Pro.', 'profile'],
      [(Number(by.edit?.month) || 0) === 0, 'Keep your books clean', '+10 for each month with no edits to past trades. Edits after the 7-day grace period also cost 5 each.', '']
    ];
    const step = ([done, title, why, page]) => `<li class="flex items-start gap-3 py-2.5">
      <span class="mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${done ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'border border-slate-300 dark:border-slate-600'}">${done ? '<svg class="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>' : ''}</span>
      <span class="min-w-0 flex-1"><span class="block font-medium ${done ? 'text-slate-500 dark:text-slate-400' : 'text-slate-800 dark:text-slate-100'}">${title}</span><span class="block fx-muted mt-0.5">${why}</span></span>
      ${!done && page ? `<button type="button" data-page="${page}" class="fx-chip shrink-0">${page === 'feed' ? 'Open Feed' : 'Go to Profile'}</button>` : ''}</li>`;
    you = `<div class="fx-card p-5">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>${h2('Your Cred')}<div class="mt-2 flex items-center gap-2">${d.tier ? credTierChip(d.tier) : '<span class="font-semibold text-slate-800 dark:text-slate-100">No tier yet</span>'}${d.rank && d.active ? `<span class="fx-muted">#${fmtCount(d.rank)} of ${fmtCount(d.active)} this month</span>` : ''}</div></div>
        <div class="flex gap-6 text-right">
          <div><div class="text-2xl font-bold font-mono ${month < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}">${month < 0 ? '−' : ''}${fmtCount(Math.abs(month))}</div><div class="text-[10px] fx-muted">past 30 days</div></div>
          <div><div class="text-2xl font-bold font-mono text-slate-900 dark:text-white">${fmtCount(Number(d.cred) || 0)}</div><div class="text-[10px] fx-muted">lifetime</div></div>
        </div>
      </div>
      <div class="mt-4"><div class="flex justify-between gap-2 fx-muted"><span>${nextT ? `${fmtCount(Math.max(0, need - month))} more Cred in the next 30 days to reach ${escapeHtml(CRED_TIERS[nextT.tier].name)}` : 'You’re at the top tier. Keep earning to stay there.'}</span><span class="font-mono">${fmtCount(month)}${nextT ? ` of ${fmtCount(need)} Cred` : ''}</span></div>
        <div class="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"><div class="h-full rounded-full" style="width:${pct.toFixed(0)}%;background:${nextT ? CRED_TIERS[nextT.tier].color : '#f59e0b'}"></div></div></div>
      ${d.can_vote === false ? '<p class="mt-3 text-amber-700 dark:text-amber-300">You can upvote others once you have a username, your account is a week old and you’ve added a trade.</p>' : ''}
      <h3 class="mt-5 text-[11px] font-semibold fx-muted">What to do next</h3>
      <ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${steps.map(step).join('')}</ul>
    </div>`;
  }

  const tierCard = (t) => {
    const T = CRED_TIERS[t.tier]; if (!T) return '';
    const here = d && order.indexOf(d.tier || '') >= order.indexOf(t.tier);
    return `<div class="p-4 rounded-xl border ${here ? 'border-slate-300 dark:border-slate-600' : 'border-slate-200 dark:border-slate-800'} bg-white dark:bg-folio-darkSurface">
      <div class="flex items-center justify-between gap-2">${credTierChip(t.tier)}${here ? '<span class="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">You’re here</span>' : ''}</div>
      <div class="mt-3 font-mono text-lg font-bold text-slate-900 dark:text-white">${fmtCount(t.min)}+</div>
      <div class="fx-muted">Cred in the past 30 days${t.top ? `, and the top ${Math.round(t.top * 100)}% of members${Number(t.needs) > Number(t.min) ? `. About <strong class="text-slate-700 dark:text-slate-200">${fmtCount(t.needs)}</strong> right now` : ''}` : ''}</div>
      <div class="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-200">${escapeHtml(T.perk)}</div></div>`;
  };
  const bars = [[5000, 'Under 5,000 members'], [50000, '5,000 to 50,000'], [Infinity, 'Over 50,000']].map(([n, label], i) => {
    const b = coinsBar(i === 0 ? 0 : i === 1 ? 5000 : 50000);
    return `<li class="flex justify-between gap-3 py-1.5"><span>${label}</span><span class="font-mono text-slate-800 dark:text-slate-100">${b.min}+ Cred and top ${Math.round(b.top * 100)}%</span></li>`;
  }).join('');

  el.innerHTML = `${you}
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      <div class="fx-card p-5">${h2('Ways to earn', 'Each one is counted automatically from what happens on Folio. Your Profile lists every entry with its date.')}
        <ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${CRED_GUIDE_EARN.map(r => ruleRow(r)).join('')}</ul></div>
      <div class="space-y-4">
        <div class="fx-card p-5">${h2('Ways to lose it')}
          <ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            ${ruleRow(['edit', '−5', 'Each change to a past trade', 'Editing, backdating or deleting a trade after its 7-day grace period. At most −25 in one day, so a big clean-up can’t sink you.'], true)}
            ${ruleRow(['adjustment', '±', 'Adjustments by the Folio team', 'Rare, for things like removed spam or abuse. Each one shows in your history with the reason.'], true)}
          </ul></div>
        <div class="fx-card p-5">${h2('The 30-day window')}
          <p class="mt-2 leading-relaxed text-slate-700 dark:text-slate-200">You have two numbers. <strong>Lifetime Cred</strong> only grows with what you’ve earned and shows on your profile. <strong>30-day Cred</strong> counts just the past 30 days and decides your tier, so a tier reflects what you’re doing now. As each day’s Cred turns 31 days old, it drops out of the window.</p></div>
      </div>
    </div>
    <div class="fx-card p-5">${h2('Tiers', tiers.some(t => t.top) ? 'A tier needs both a minimum and a rank, so it means the same thing as Folio grows. The rank part always lets the top member through.' : 'Reach the number in any 30 days and the tier is yours. It renews as long as you keep earning, so it reflects what you’re doing now.')}
      <div class="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">${tiers.map(tierCard).join('')}</div></div>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      <div class="fx-card p-5">${h2('Fair play', 'Limits that stop anyone from farming Cred.')}
        <ul class="mt-2 space-y-2 list-disc pl-4 text-slate-700 dark:text-slate-200">
          <li>Upvotes only count from members with a username, an account at least a week old and at least one trade.</li>
          <li>One upvote per post or report, and you can’t upvote your own.</li>
          <li>One member can give you at most <strong>10 Cred a month</strong>, so a friend can’t carry you.</li>
          <li>Upvotes add at most <strong>100 Cred a day</strong>, and each member can cast at most 200 upvotes a day.</li>
          <li>Cred can’t be bought, sold, transferred or cashed out. Coin awards don’t add Cred.</li>
        </ul></div>
      <div class="fx-card p-5">${cashoutOpen() ? `${h2('Cred and Coins', 'Cashing out Coins you’ve been awarded needs a steady record, so new or throwaway accounts can’t pull money out.')}
        <ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${bars}</ul>
        <p class="mt-2 fx-muted">The bar uses 30-day Cred and rises as Folio grows. Cash-out also needs Pro, an account older than a week and Stripe payouts set up. Your Coins card on Profile shows what you still need.</p>` : `${h2('Cred and Coins', 'Two separate things.')}
        <p class="mt-2 text-slate-700 dark:text-slate-200 leading-relaxed">Cred is your reputation. It’s earned, never spent, and it unlocks items for your Foo. Coins are given by members or come with Pro, and you spend them.</p>
        <p class="mt-2 fx-muted">Cashing out Coins is coming soon. When it opens, it will need a steady Cred record.</p>`}</div>
    </div>`;
}
