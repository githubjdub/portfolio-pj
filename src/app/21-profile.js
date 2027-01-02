// ---- The Profile page's own tabs: Profile, Sharing, Cred & Coins, Account ----
const PROFILE_TABS = [['profile', 'Profile'], ['sharing', 'Sharing'], ['rewards', 'Cred & Coins'], ['account', 'Account']];
let profileTab = 'profile';
function showProfileTab(tab) {
  profileTab = PROFILE_TABS.some(([k]) => k === tab) ? tab : 'profile';
  document.querySelectorAll('[data-ppane]').forEach(p => p.classList.toggle('hidden', p.dataset.ppane !== profileTab));
  document.querySelectorAll('#profile-tabs [data-ptab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ptab === profileTab)));
}
// Opens the page on the tab that holds a card, and brings the card into view.
window.openProfileCard = function openProfileCard(id) {
  if (state.activeTab !== 'profile') window.openProfileModal();
  const card = document.getElementById(id); if (!card) return;
  showProfileTab(card.closest('[data-ppane]')?.dataset.ppane);
  setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 60);
};
// Any link can name the tab it wants with data-ptab.
document.addEventListener('click', (e) => { const t = e.target.closest('[data-ptab]')?.dataset.ptab; if (t) showProfileTab(t); }, true);

// ---- What visitors see: everything a public profile shows, item by item, with its controls ----
const visUI = { busy: false, msg: '', tone: '', loading: false };
const VIS_DELAYS = [[0, 'Live'], [1, '1 day'], [7, '1 week'], [30, '30 days'], [45, '45 days'], [90, 'Quarterly']];
const visIcon = (d, cls = 'w-4 h-4') => `<svg class="${cls} shrink-0" fill="none" stroke="currentColor" stroke-width="1.75" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="${d}"/></svg>`;
const VIS_ICONS = { talk: LINE_ICON.talk, chat: 'M4 5h16v11h-8l-4 4v-4H4z', pie: 'M11 3.06A9 9 0 1 0 20.94 13H11zM15 3.5A9 9 0 0 1 20.5 9H15z', swap: 'M7 4v14m0 0-3-3m3 3 3-3M17 20V6m0 0-3 3m3-3 3 3', eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', lock: 'M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9.5h-13z' };
// Who can see each part of a member's page: 'everyone', 'followers', 'pro' (trades only) or 'nobody'. A database from before "Followers
// only" doesn't say, so there it follows from what shows.
function pageSeenBy(sc) {
  if (sc?.seen_by) return sc.seen_by;
  const a = memberView.activity, show = sc?.show || {}, yes = (v) => v ? 'everyone' : 'nobody';
  return { performance: yes(sc && show.performance !== false), holdings: yes(sc && show.holdings !== 'none'), amounts: yes(show.values || sc?.size), trades: a?.posting && a.trades !== false ? a.audience || 'everyone' : 'nobody' };
}
// The same as a small tag next to a title. On their own page it's a button that opens the choices.
const AUDIENCE = { everyone: ['Public', 'globe'], followers: ['Followers only', 'key'], pro: ['Pro members', 'star'], nobody: ['Private', 'lock'] };
function audTag(who) {
  const [label, icon] = AUDIENCE[who] || AUDIENCE.nobody, inner = `${lineIcon(icon)}${label}`, own = memberView.name === accountPlan.username && !memberView.asVisitor;
  if (own) return `<button type="button" data-member-share class="aud aud-${who}" title="Change who sees this">${inner}</button>`;
  const name = memberView.data?.display_name || `@${memberView.name}`;
  const why = { everyone: 'Anyone can see this.', followers: `Only people who follow ${name} can see this.${memberView.follow?.i_follow ? ' You’re one of them.' : memberView.follow?.approve ? ` ${name} says yes or no to everyone who asks.` : ''}`, pro: 'Only Pro members can see these trades.' }[who] || `${name} keeps this private.`;
  return `<span class="aud aud-${who}" ${pillNote(label, why)}>${inner}</span>`;
}
const audHead = (title, who) => `<div class="aud-head"><h2 class="sec-title">${title}</h2>${audTag(who)}</div>`;
// Who gets in: anyone ('public'), people they said yes to ('followers'), or nobody ('private').
const pageMode = () => !accountPlan.isPublic ? 'private' : window.folioAsks.on() ? 'followers' : 'public';
const visDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const visAddDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// The day a trade made today shows, for a wait. Quarterly: 45 days after this quarter ends.
function visShowsOn(wait, today = TODAY_STR) {
  if (wait !== 90) return visAddDays(today, wait);
  const [y, m] = today.split('-').map(Number);
  return visAddDays(new Date(Date.UTC(y, Math.ceil(m / 3) * 3, 0)).toISOString().slice(0, 10), 45);
}
// "If you buy a stock today": when it shows in the holdings, and when the trade itself shows.
function visTimeline(set, trades) {
  const wait = tradeWait(set.delay, set.tradeDelay), holds = set.holdings !== 'none';
  const when = (w) => w ? visDay(visShowsOn(w)) : 'Right away';
  const inHoldings = set.holdings === 'all' ? 'It shows in your holdings' : 'It can show in your top 5 holdings';
  const steps = [['Today', 'You add it to Folio', 'is-now']];
  if (holds && trades && wait === set.delay) steps.push([when(wait), `${inHoldings}, and followers get a post`, 'is-on']);
  else {
    steps.push(holds ? [when(set.delay), inHoldings, 'is-on'] : ['Never', 'Your holdings stay hidden', 'is-off']);
    steps.push(trades ? [when(wait), 'The trade shows, and followers get a post', 'is-on'] : ['Never', 'The trade itself stays private', 'is-off']);
  }
  return `<div class="vis-time"><div class="fx-muted">If you buy a stock today</div><ol>${steps.map(([d, t, c]) => `<li class="${c}"><b>${escapeHtml(d)}</b><span>${escapeHtml(t)}</span></li>`).join('')}</ol></div>`;
}
// The whole section in a sentence or two, in the words a friend would use.
function visSummary(set, trades) {
  const b = (t) => `<b class="font-semibold text-slate-900 dark:text-white">${escapeHtml(t)}</b>`;
  const parts = [[set.perf ? 'your returns' : '', set.perfFor], [set.holdings === 'all' ? 'all your holdings' : set.holdings === 'top' ? 'your top 5 holdings' : '', set.holdingsFor]].filter(([t]) => t);
  const of = (who) => parts.filter(([, w]) => w === who).map(([t]) => t).join(' and '), what = of('everyone'), inner = of('followers'), up = (t) => t[0].toUpperCase() + t.slice(1);
  const wait = tradeWait(set.delay, set.tradeDelay);
  const report = showcaseReportDate();
  const timing = set.delay === 90 ? `as of ${visDay(report)}` : set.delay ? `${DELAY_WORDS[set.delay]} behind` : 'live';
  const first = what ? `${b(up(what))}, ${b(timing)}.${inner ? ` People who follow you also see ${b(inner)}.` : ''}` : inner ? `Only ${b('people who follow you')} see ${b(inner)}, ${b(timing)}.` : `${b('No returns or holdings')}, because both are off.`;
  const proOnly = { pro: ` Only ${b('Pro members')} see them.`, followers: ` Only ${b('people who follow you')} see them.` }[commentPrefs.audience] || '';
  const second = !trades ? 'Your trades stay private.' : set.delay === 90 ? `Trades come out ${b('with each quarterly report')}.${proOnly}` : wait === set.delay ? `Trades show ${b(wait ? 'at the same time' : 'as you make them')}.${proOnly}` : `Trades show ${b(`${DELAY_WORDS[wait]} after you make them`)}.${proOnly}`;
  const money = set.values ? `${b('Dollar amounts are visible')}${inner ? ' to people who follow you' : ''}.` : set.size && !showcase.noSize ? `Your size shows${inner ? ' to people who follow you' : ''} as a range, never the exact amount.` : 'Percentages only: your balance stays private.';
  return `${first} ${second} ${money}`;
}
// Trades of the owner's that visitors can't see yet, soonest first: [ticker, the day it shows].
function visWaiting(set) {
  const wait = tradeWait(set.delay, set.tradeDelay);
  if (!wait || wait === 90) return [];
  const hide = window.folioBroker?.hidden || new Set();
  return recentTrades(set.window).filter(t => !hide.has(String(t.t).toUpperCase())).map(t => [t.t, visAddDays(t.d, wait)]).filter(([, d]) => d > TODAY_STR).sort((x, y) => x[1].localeCompare(y[1]));
}
// One sentence about the owner's newest trade, so nobody has to guess where it went: which ones are waiting and until when, that it's
// showing, or why it never will.
function visNewest(set, row) {
  if (!sharedHere() || window.isExamplePortfolio()) return '';
  const last = state.transactions.reduce((m, t) => !m || Number(t.id) > Number(m.id) ? t : m, null);
  if (last?.ticker && Number(last.shares) > 0 && (last.dateUnknown || !last.date)) return `Not showing: ${last.ticker}, because it has no date. Add one in Transactions.`;
  const queue = visWaiting(set);
  if (queue.length) return queue.length === 1 ? `Waiting: ${queue[0][0]}, shows ${visDay(queue[0][1])}.` : `${fmtCount(queue.length)} trades are waiting. Next is ${queue[0][0]} on ${visDay(queue[0][1])}.`;
  const t = recentTrades('all').find(x => x.d <= TODAY_STR); if (!t) return '';
  const it = `${t.t} on ${visDay(t.d)}`, since = activitySince(set.window);
  if (window.folioBroker?.hidden?.has(String(t.t).toUpperCase())) return `Not showing: ${it}, because you hide ${t.t}.`;
  if (t.d < since) return `Not showing: ${it}, because ${set.window === 'start' ? `you started sharing on ${visDay(since)}` : 'it’s older than that'}. Pick a longer time under How far back.`;
  if (set.delay === 90) { const next = showcaseNextReport(); return t.d <= showcaseReportDate() ? '' : t.d <= next.end ? `${it} comes out on ${visDay(next.at)}.` : `${it} comes out with a later report.`; }
  return (row?.snapshot?.trades || []).some(x => x.k === t.k) ? `Newest one showing: ${it}.` : `${it} shows with your next update${showcase.delayInfo?.by_date || !set.delay ? ', in a minute or two' : ''}.`;
}
function renderProfileVisibility() {
  const el = document.getElementById('profile-visibility-card'); if (!el) return;
  const a = accountPlan;
  const show = Boolean(a.user && a.hasProfile && a.username && supabaseClient);
  el.classList.toggle('hidden', !show);
  if (!show) return;
  if (showcase.uid !== a.user.id && !visUI.loading) { visUI.loading = true; loadShowcase().finally(() => { visUI.loading = false; renderProfileIdentity(); }); }
  const row = showcase.row, on = Boolean(row?.enabled), set = showcaseSettings(row), mode = pageMode();
  loadCommentPrefs().catch(() => {}); loadBoardPref().catch(() => {});
  if (monthly.status === 'idle' && !monthly.missing) loadMonthly().then(() => { renderProfileVisibility(); renderProfileCred(); });
  const trades = set.activity && !showcase.noActivity, whereNow = on && trades ? visNewest(set, row) : '';
  const key = JSON.stringify([a.user.id, mode, window.folioAsks.ready(), a.username, showcase.uid, showcase.unavailable, on, set, whereNow, row?.snapshot?.asOf, row?.released_at, showcase.delayInfo, visUI.busy, visUI.msg, monthly.data, monthly.missing, commentPrefs.who, commentPrefs.audience, window.folioDM.who(), window.folioDM.blocked(), boardPref.on, boardPref.returns, Boolean(showcase.noDelay), Boolean(showcase.noActivity), Boolean(showcase.noTradeDelay), window.isExamplePortfolio()]);
  if (el.dataset.key === key && el.contains(document.activeElement)) return;
  el.dataset.key = key;
  if (showcase.uid !== a.user.id) { el.innerHTML = skeletonHtml('lines', 4); return; }
  if (showcase.unavailable) { el.innerHTML = '<h2 class="sec-title">What visitors see</h2><p class="fx-muted mt-1">Sharing isn’t available yet. Check back soon.</p>'; return; }
  const dis = visUI.busy ? 'disabled' : '';
  const text = (label, note) => `<span class="min-w-0"><span class="block font-medium text-slate-800 dark:text-slate-100">${label}</span><span class="block fx-muted mt-0.5 leading-relaxed">${note}</span></span>`;
  const switchRow = (id, label, note, checked, extra = '') => `<label class="flex items-start justify-between gap-4 py-3 cursor-pointer ${extra}">${text(label, note)}<input type="checkbox" class="fx-switch mt-0.5" data-vis="${id}" ${checked ? 'checked' : ''} ${dis} /></label>`;
  const segRow = (id, label, note, opts, val, aria = label) => `<div class="vis-row py-3">${text(label, note)}<div class="fx-seg" role="group" aria-label="${escapeHtml(aria)}" data-seg-key="vis-${id}">${opts.map(([v, t]) => `<button type="button" data-vis-seg="${id}" data-v="${v}" aria-pressed="${String(v) === String(val)}" ${dis}>${t}</button>`).join('')}</div></div>`;
  const group = (icon, title, rows, tone = '') => `<section class="vis-group ${tone}"><h3>${visIcon(VIS_ICONS[icon])}${title}</h3><div class="divide-y divide-slate-100 dark:divide-slate-800">${rows}</div></section>`;
  const pid = escapeHtml(row?.snapshot?.portfolio || state.portfolios[state.activePortfolioId]?.name || DEFAULT_NAME);
  const wait = tradeWait(set.delay, set.tradeDelay);

  let body = '';
  if (on) {
    // Portfolio: what shows, then how soon.
    const money = set.values ? 'exact' : set.size && !showcase.noSize ? 'range' : 'none';
    const range = sizeRange(computePortfolio(null, 'all').totalSelectedMV) || '$100K–$250K';
    // Reports of the holdings: how often, and the one choice about them.
    const known = Boolean(monthly.data) && !monthly.missing, pace = known ? reportPace(set) : '', every = pace === 'quarter' || (!pace && set.delay === 90 && 'pace' in (monthly.data || {})) ? 'quarter' : 'month';
    const newest = monthly.data?.filed?.[0], lastOne = newest ? ` Last one: ${pace === 'quarter' ? quarterLabel(newest.period) : escapeHtml(reportMonth(newest.period))}${newest.public_at > TODAY_STR ? `, public on ${visDay(newest.public_at)}` : ''}.` : '';
    const report1 = (title, note, act = '', label = '') => `<div class="vis-row py-3" data-vis-reports>${text(title, note)}${act ? `<button type="button" data-vis-report="${act}" class="fx-chip justify-self-start sm:justify-self-end" ${dis}>${label}</button>` : ''}</div>`;
    const reportRow = !known || set.holdings === 'none' || set.holdingsFor === 'followers' ? ''
      : pace === 'quarter' ? report1('Quarterly reports', `Each quarter’s report stays on your profile and earns you 10 Cred.${lastOne} Share sooner than quarterly and it’s 10 Cred every month.`)
      : pace && set.delay === 90 ? report1('Monthly reports', `On. Your month-end holdings go public three weeks later, sooner than your quarterly report. Each one earns you 10 Cred.${lastOne}`, 'off', 'Quarterly only')
      : pace ? report1('Monthly reports', `Folio keeps a dated copy of these holdings at every month end, so your track record builds by itself. People see it ${set.delay > 21 ? DELAY_WORDS[set.delay] : 'three weeks'} later, and you get 10 Cred.${lastOne}`, 'off', 'Turn off')
      : report1(`Monthly reports${credTag('+10 Cred a month')}`, 'Off. Folio can keep a dated copy of these holdings at every month end, public three weeks later, and you get 10 Cred for each one.', 'on', 'Turn on');
    const next = nextUpdateText(row) && ` ${escapeHtml(nextUpdateText(row))}`;
    const report = showcaseNextReport();
    const soon = set.delay === 90 ? `Once a quarter, like a hedge fund. ${quarterLabel(showcaseReportDate())} shows now, and ${quarterLabel(report.end)} on ${visDay(report.at)}.` : set.delay ? `People see your portfolio as it was ${DELAY_WORDS[set.delay]} ago.${next}` : 'Updates as your portfolio changes.';
    const gains = 'Your gains over time and your risk scorecard, next to the S&P 500.', level = followersLevel(), kept = (set.perf && set.perfFor === 'followers') || set.holdingsFor === 'followers';
    const portfolio = (level ? segRow('perf', 'Returns', !set.perf ? 'Private. Nobody else sees your gains.' : set.perfFor === 'followers' ? `${gains} For people who follow you, so they don’t count in the Arena.` : `${gains} Also puts you in the Arena.`, [['everyone', 'Everyone'], ['followers', 'Followers'], ['nobody', 'Only me']], set.perf ? set.perfFor : 'nobody', 'Who can see my returns')
        : switchRow('perf', 'Returns', `${gains} Also puts you in the Arena.`, set.perf))
      + segRow('holdings', `Holdings${pace || (known && set.holdings === 'none') ? credTag(`+10 Cred a ${every}`) : ''}`, set.holdings === 'none' ? `Hidden. Nobody sees which stocks you own.${known ? ' Show them and every report earns you 10 Cred.' : ''}` : 'The stocks you own, how big a slice each one is, and how it’s doing.', [['none', 'Hidden'], ['top', 'Top 5'], ['all', 'All']], set.holdings, 'Holdings')
      + (!level || set.holdings === 'none' ? '' : segRow('holdingsFor', 'Who can see my holdings', set.holdingsFor === 'followers' ? `Only people who follow you.${known ? ' Dated reports are for everyone, so yours are hidden, and no new ones are filed for Cred.' : ''}` : 'Anyone who opens your page.', [['everyone', 'Everyone'], ['followers', 'Followers']], set.holdingsFor))
      + segRow('money', 'Dollar amounts', money === 'exact' ? `Your balance, gains and the value of each holding are visible${kept ? ' to people who follow you' : ''}.` : money === 'range' ? `People ${kept ? 'who follow you ' : ''}see roughly how big it is: ${escapeHtml(range)}.` : 'Hidden. People see percentages only.', [['none', 'Hidden'], ...(showcase.noSize ? [] : [['range', 'Rough size']]), ['exact', 'Exact']], money)
      + (showcase.noDelay ? '' : segRow('delay', 'When it updates', soon, VIS_DELAYS, set.delay, 'How soon your portfolio shows'))
      + reportRow;

    // Trades: on or off, then their own timer.
    const options = [[0, set.delay ? 'With my portfolio' : 'Right away'], ...[[1, 'Next day'], [7, '1 week'], [30, '30 days'], [45, '45 days']].filter(([d]) => d > set.delay)];
    const tradeSoon = (set.delay === 90 ? 'Trades come out with each quarterly report.' : wait > set.delay ? `Each trade shows ${wait === 1 ? 'the day' : DELAY_WORDS[wait]} after you make it.${set.holdings === 'none' ? '' : ' A new stock can still show in your holdings sooner.'}`
      : set.delay ? `Each trade shows with your portfolio, ${DELAY_WORDS[set.delay]} after you make it.` : 'Each trade shows as soon as you add it.') + (whereNow && ` ${escapeHtml(whereNow)}`);
    const since = set.window === 'start' ? `From ${escapeHtml(fmtShortDate(`${activitySince('start')}T12:00:00`))}, when you started sharing.` : set.window === 'all' ? 'Your whole trade history.' : `Trades from the last ${set.window === '365' ? 'year' : `${set.window} days`}.`;
    const tradeRows = showcase.noActivity ? '' : switchRow('activity', 'Share my trades', trades ? 'Each buy and sell is a post on your profile that people can upvote and comment on. You can hide any of them.' : 'Off. Your buys and sells stay private.', trades)
      + (!trades || !commentPrefs.audience ? '' : segRow('audience', 'Who can see my trades', commentPrefs.audience !== 'everyone' ? `${commentPrefs.audience === 'pro' ? 'Pro members only' : 'Only people who follow you'}. Everyone else sees how many you have, never which.${set.holdings !== 'none' && set.holdingsFor === 'everyone' ? ' A new stock can still show up in your holdings, which everyone sees.' : ''}` : isPro() ? 'Everyone. Switch to Pro members to keep them between people on Pro.' : 'Everyone. Sharing with Pro members only is part of Pro.', [['everyone', 'Everyone'], ...(level ? [['followers', 'Followers']] : []), ['pro', 'Pro members']], commentPrefs.audience))
      + (!trades ? '' : (showcase.noTradeDelay || options.length < 2 ? (showcase.noDelay ? '' : `<div class="py-3">${text('When trades show', tradeSoon)}</div>`) : segRow('wait', 'When trades show', tradeSoon, options, wait > set.delay ? wait : 0, 'How soon each trade shows'))
        + (showcase.noWindow ? '' : segRow('window', 'How far back', `${since} Each one is a post on your profile. Followers only hear about new ones.`, [['start', 'Since I started'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['all', 'All']], set.window)));

    body = `<div class="vis-now">
        <div class="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">${visIcon(VIS_ICONS.eye)}${a.isPublic ? 'What people see' : 'What people will see'}</div>
        <p class="mt-1 text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">${visSummary(set, trades)}</p>
        ${showcase.noDelay ? '' : visTimeline(set, trades)}
      </div>
      ${group('pie', 'Your portfolio', portfolio)}
      ${tradeRows ? group('swap', 'Your trades', tradeRows) : ''}
      ${kept || (trades && commentPrefs.audience === 'followers') ? `<p class="vis-key">${lineIcon('key')}<span>${mode === 'followers' ? 'You approve your followers, so only people you said yes to see what’s for followers. Requests come to your Inbox.' : `Anyone with a free account can follow you, so Followers only isn’t a secret: it’s a reason to follow. ${window.folioAsks.ready() && mode === 'public' ? 'Want to choose who gets in? <button type="button" data-prof-act="vis-followers" class="fx-link">Approve your followers</button>' : 'You can block anyone from their page.'}`}</span></p>` : mode === 'followers' ? `<p class="vis-key">${lineIcon('key')}<span>You approve your followers, but everyone sees all of this. Pick Followers for the parts you want to keep for them.</span></p>` : ''}
      ${commentPrefs.who && (trades || pace) ? group('chat', 'Comments', segRow('comments', 'Who can comment on my posts', commentPrefs.who === 'off' ? 'Nobody can add comments. Ones already there stay until you remove them.' : `${commentPrefs.who === 'followers' ? 'People who follow you can comment.' : 'Any member can comment.'} You can remove any comment on your posts.`, [['everyone', 'Everyone'], ['followers', 'Followers'], ['off', 'Nobody']], commentPrefs.who)) : ''}`;
  }
  const messagesRows = () => {
    const who = window.folioDM.who(), blocked = window.folioDM.blocked(); if (!who) return '';
    return group('talk', 'Messages', segRow('dm', 'Who can message me', who === 'nobody' ? 'Nobody can write to you, and you can’t write to anyone. Your conversations stay in your Inbox.' : 'People you follow who follow you back. The Folio team only sees messages that someone reports.', [['follows', 'Mutual follows'], ['nobody', 'Nobody']], who)
      + `<div class="py-3">${text('Blocked people', blocked.length ? 'They can’t message you, follow you or comment on your posts. They aren’t told.' : 'Nobody. You can block someone from their page or from a conversation.')}${blocked.length ? `<ul class="vis-blocked">${blocked.map(b => `<li>${avatarImg(b.u, 'w-8 h-8')}<span><b>${escapeHtml(b.name || `@${b.u}`)}</b>${b.name ? ` <small>@${escapeHtml(b.u)}</small>` : ''}</span><button type="button" data-block="${escapeHtml(b.u)}" data-on="no" data-name="${escapeHtml(b.name || `@${b.u}`)}" class="fx-chip">Unblock</button></li>`).join('')}</ul>` : ''}</div>`);
  };
  const example = window.isExamplePortfolio();
  el.innerHTML = `<div class="space-y-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0"><h2 class="sec-title">What visitors see <span class="ml-1 px-2 py-0.5 rounded-full text-[11px] font-semibold align-middle ${mode === 'public' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}">${{ public: 'Public', followers: 'Followers', private: 'Private' }[mode]}</span></h2>
        <p class="fx-muted mt-0.5 max-w-xl">${a.isPublic ? 'Share your picks and keep your privacy. You choose what shows, and how soon.' : 'Your profile is private, so nobody sees this yet. Set it up now, and it shows once you go public.'}</p></div>
      <div class="flex flex-wrap items-center gap-3"><span role="status" class="empty:-mr-3 ${visUI.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(visUI.msg)}</span><button type="button" data-prof-act="preview" class="fx-chip">Preview as a visitor</button></div>
    </div>
    <div class="vis-group">${switchRow('on', `Share my portfolio${on || monthly.missing ? '' : credTag('Earns Cred')}`, on ? `You’re sharing ${pid}. People can follow you, compare results and learn from your picks.` : example ? 'Open one of your own portfolios to share it. Example portfolios can’t be shown.' : `Show how you invest and let people follow along. Shares ${pid}, in percentages unless you choose otherwise.${monthly.missing ? '' : ' Every report of your holdings earns you 10 Cred.'}`, on, example && !on ? 'opacity-60 pointer-events-none' : '')}</div>
    ${body}
    ${boardPref.on == null ? '' : `<div class="vis-group divide-y divide-slate-100 dark:divide-slate-800">${switchRow('board', 'Show me on the leaderboard', !boardPref.on ? 'Off. You keep your Cred and Coins, you just aren’t listed.' : !a.isPublic ? 'On, but only public profiles are listed.' : boardPref.returns == null ? 'You can place for returns and Cred. Only what your profile already shows is used.' : 'You can place for Cred.', boardPref.on)}
      ${boardPref.on && boardPref.returns != null ? switchRow('returns', 'Rank my returns', boardPref.returns ? `The Returns board shows ${set.perf && set.perfFor === 'followers' ? 'everyone ' : ''}your percentage, updated after each market day. Nothing else about your portfolio shows there.` : 'Off. Turn it on for a place on the Returns board. Only a percentage shows.', boardPref.returns) : ''}
      ${boardPref.on && boardPref.home !== undefined ? `<div class="vis-row py-3">${text('My home state', boardPref.home ? 'You compete there and in its region. It shows next to your name on the Local board, and nowhere else.' : 'Not set. Pick one to compete there on the Local board. It shows next to your name on that board only.')}<select data-vis-home aria-label="My home state" class="fx-input !w-auto max-w-full" ${dis}>${homeOptions(boardPref.home, 'Not set')}</select></div>` : ''}</div>`}
    ${messagesRows()}
    <div class="grid sm:grid-cols-2 gap-x-6 gap-y-2 fx-muted leading-relaxed">
      <p class="flex gap-2">${visIcon(VIS_ICONS.eye, 'w-3.5 h-3.5 mt-0.5')}<span><b class="font-semibold text-slate-700 dark:text-slate-200">Always visible:</b> your name, Foo, bio, social links, join date, follower counts and badges.</span></p>
      <p class="flex gap-2">${visIcon(VIS_ICONS.lock, 'w-3.5 h-3.5 mt-0.5')}<span><b class="font-semibold text-slate-700 dark:text-slate-200">Never visible:</b> share counts, what you paid, cash, notes, account names, other portfolios and stocks you hide.</span></p>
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
    visUI.msg = !next.enabled ? 'Your portfolio is no longer on your profile.' : accountPlan.isPublic ? (next.delay || tradeWait(next.delay, next.tradeDelay) || [next.perfFor, next.holdingsFor].includes('followers') ? 'Saved.' : 'Saved. Visitors see this now.') : 'Saved. It shows once your profile is public.';
    visUI.tone = 'ok';
    if (memberView.name === accountPlan.username) memberView.status = 'stale';
    loadBoardPref(true).catch(() => {});   // members who share live are on the Returns board unless they chose otherwise
  } catch (err) { visUI.msg = `Couldn't save: ${err.message || err}`; visUI.tone = 'error'; }
  visUI.busy = false; renderProfileVisibility();
}
document.getElementById('profile-visibility-card')?.addEventListener('change', (e) => {
  if (e.target.matches('[data-vis-home]')) {
    const code = e.target.value; visUI.busy = true; visUI.msg = ''; renderProfileVisibility();
    return void setHomeState(code).then(() => { visUI.msg = code ? `You compete ${homeIn(code)} now.` : 'Your home state is off.'; visUI.tone = 'ok'; }, (err) => { visUI.msg = `Couldn't save: ${err.message}`; visUI.tone = 'error'; })
      .finally(() => { visUI.busy = false; renderProfileVisibility(); });
  }
  const k = e.target.dataset?.vis; if (!k) return;
  const v = e.target.checked;
  if (k === 'board' || k === 'returns') {
    visUI.busy = true; visUI.msg = ''; renderProfileVisibility();
    const board = k === 'board' ? 'the leaderboard' : 'the Returns board';
    (k === 'board' ? setBoardPref : setBoardReturns)(v).then(() => { visUI.msg = v ? `You’re on ${board}.` : `You’re off ${board}.`; visUI.tone = 'ok'; }, (err) => { visUI.msg = `Couldn't save: ${err.message}`; visUI.tone = 'error'; })
      .finally(() => { visUI.busy = false; renderProfileVisibility(); });
    return;
  }
  changeVisibility(k === 'on' ? { enabled: v } : k === 'perf' ? { perf: v } : k === 'activity' ? { activity: v } : {});
});
document.getElementById('profile-visibility-card')?.addEventListener('click', (e) => {
  const act = e.target.closest('[data-prof-act]')?.dataset.profAct; if (act) return profileAction(act);
  const rep = e.target.closest('[data-vis-report]')?.dataset.visReport;
  if (rep && !visUI.busy) {
    visUI.busy = true; visUI.msg = ''; renderProfileVisibility();
    setMonthly(rep === 'on').then(() => { visUI.msg = rep === 'on' ? 'Monthly reports are on. This month’s report files itself once prices load.' : reportPace() ? 'Done. Your quarterly report still earns you 10 Cred.' : 'Monthly reports are off. Past ones are hidden from visitors.'; visUI.tone = 'ok'; },
      (err) => { visUI.msg = `Couldn't save: ${err.message || err}`; visUI.tone = 'error'; })
      .finally(() => { visUI.busy = false; renderProfileVisibility(); renderProfileCred(); });
    return;
  }
  const b = e.target.closest('[data-vis-seg]'); if (!b || b.disabled || b.getAttribute('aria-pressed') === 'true') return;
  // Slide the thumb now; the save follows.
  b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  const k = b.dataset.visSeg, v = b.dataset.v;
  if (k === 'audience') {
    const done = () => { document.getElementById('profile-visibility-card').dataset.key = ''; renderProfileVisibility(); };
    if (v === 'pro' && !isPro()) { window.showToast('Sharing with Pro members only is part of Pro.', 'info', { label: 'See Pro', run: () => window.switchTab('membership') }); return void setTimeout(done, 260); }
    return void setTradeAudience(v).then(() => { visUI.msg = 'Saved.'; visUI.tone = 'ok'; }, (err) => { visUI.msg = `Couldn't save: ${err.message}`; visUI.tone = 'error'; }).finally(done);
  }
  if (k === 'dm') {
    window.folioDM.allow(v).then(() => { visUI.msg = 'Saved.'; visUI.tone = 'ok'; }, (err) => { visUI.msg = `Couldn't save: ${err.message}`; visUI.tone = 'error'; }).finally(renderProfileVisibility);
    return;
  }
  if (k === 'comments') {
    setCommentPrefs(v).then(() => { visUI.msg = 'Saved.'; visUI.tone = 'ok'; }, (err) => { visUI.msg = `Couldn't save: ${err.message}`; visUI.tone = 'error'; }).finally(renderProfileVisibility);
    return;
  }
  setTimeout(() => changeVisibility(k === 'perf' ? { perf: v !== 'nobody', ...(v === 'nobody' ? {} : { perfFor: v }) } : k === 'holdingsFor' ? { holdingsFor: v } : k === 'holdings' ? { holdings: v } : k === 'window' ? { window: v } : k === 'money' ? { values: v === 'exact', size: v === 'range' } : k === 'wait' ? { tradeDelay: Number(v) } : { delay: Number(v) }), 220);
});

function renderProfileIdentity() {
  renderProfileCred();
  renderProfileCoins();
  renderProfileBadges();
  renderProfileVisibility();
  renderProfileBroker();
  renderProfileSocial();
  const el = document.getElementById('profile-identity-card');
  const a = accountPlan, out = document.getElementById('profile-sharing-out');
  out.classList.toggle('hidden', !document.getElementById('profile-visibility-card').classList.contains('hidden'));
  if (a.user) out.textContent = 'Pick a username on the Profile tab first. Then choose here what people can see.';
  document.getElementById('profile-rewards-out').classList.toggle('hidden', Boolean(a.user));
  document.getElementById('prof-local-name-row').classList.toggle('hidden', Boolean(a.user));
  // Redraw only when something it shows changes, so typing is never interrupted by background updates.
  const key = JSON.stringify([a.user?.id, a.status, a.hasProfile, a.username, a.usernameCredits, a.displayName, a.bio, a.isPublic, a.nameChangedAt, profEdit.usernameOpen, profEdit.busy, profEdit.msg, profEdit.going, window.folioAsks.ready(), pageMode(), window.folioAsks.on() && window.folioAsks.forAllText(), following.followers, following.status === 'ready' && following.count]);
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  // Keep what the person typed across redraws (say, a save error), unless the saved value itself changed.
  const drafts = ['prof-display-name', 'prof-bio'].map(id => [id, document.getElementById(id)?.value, document.getElementById(id)?.dataset.base]);
  if (!a.user) {
    el.innerHTML = `<h2 class="sec-title">Your profile</h2>
      <p class="fx-muted mt-1">Create a free account to pick a username and get a profile page you can share.</p>
      <button type="button" data-acct-action="signup" class="btn btn-main mt-3">Create free account</button>`;
    return;
  }
  if (a.status === 'loading') { el.innerHTML = skeletonHtml('people', 2); return; }
  if (!a.hasProfile) { el.innerHTML = '<h2 class="sec-title">Your profile</h2><p class="fx-muted mt-1">Profiles are being set up. Check back soon.</p>'; return; }

  const locked = nameLocked();
  const mode = pageMode(), going = profEdit.going ?? mode, still = mode === 'followers' ? window.folioAsks.forAllText() : '';   // while saving, show where the switch is going
  const modeBtn = (k, label, icon, tone = '') => `<button type="button" data-prof-act="vis-${k}" ${tone} aria-pressed="${going === k}" ${profEdit.busy ? 'disabled' : ''}><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${label}</button>`;
  const needsName = !a.username;
  const editing = needsName || profEdit.usernameOpen;
  const saveLabel = needsName ? 'Save username' : a.usernameCredits > 0 ? 'Use paid change' : 'Pay $10 and change';
  const msg = profEdit.msg ? `<p role="status" class="${profEdit.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(profEdit.msg)}</p>` : '';
  el.innerHTML = `<div class="space-y-5">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
      <div class="flex items-center gap-4 min-w-0">
        <button type="button" data-page="avatar" title="Customize your avatar" aria-label="Customize your avatar" class="relative shrink-0 group">${avatarImg('@me', 'w-20 h-20 sm:w-24 sm:h-24')}<span class="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-200 group-hover:text-slate-900 dark:hover:text-white" aria-hidden="true"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg></span></button>
        <div class="min-w-0">
          <div class="text-lg font-semibold tracking-tight text-slate-900 dark:text-white truncate">${escapeHtml(a.displayName || (a.username ? `@${a.username}` : 'Your profile'))}</div>
          <div class="${a.displayName ? 'font-mono ' : ''}fx-muted truncate">${!a.username ? 'No username yet' : a.displayName ? `@${escapeHtml(a.username)}` : 'No display name yet'}</div>
          ${a.username ? `<div class="mt-1.5">${trustTag(a.username, 'full')}</div>` : ''}
        </div>
      </div>
      ${a.username && !following.unavailable ? `<div class="mt-2.5">${followPop.stats(a.username, following.followers, following.status === 'ready' ? following.count : null)}</div>` : ''}
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Who can see your profile" data-seg-key="profile-visibility" class="fx-seg fx-seg-lg">
          ${modeBtn('public', 'Public', '<circle cx="12" cy="12" r="9"/><path stroke-linecap="round" d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>', 'data-tone="public"')}
          ${window.folioAsks.ready() ? modeBtn('followers', 'Followers', `<path stroke-linecap="round" stroke-linejoin="round" d="${LINE_ICON.key}"/>`) : ''}
          ${modeBtn('private', 'Private', '<rect x="5" y="11" width="14" height="9" rx="2"/><path stroke-linecap="round" d="M8 11V8a4 4 0 018 0v3"/>')}
        </div>
        ${a.username ? `<button type="button" data-prof-act="view" class="fx-chip">View profile</button><button type="button" data-prof-act="copy" class="fx-chip" title="Send your profile link to friends"><svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M8.7 10.7l6.6-3.4M8.7 13.3l6.6 3.4M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zm12 7a3 3 0 100-6 3 3 0 000 6z"/></svg>Share profile</button>` : ''}
      </div>
    </div>

    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2"><span class="font-medium text-slate-700 dark:text-slate-200">Username</span>${!editing ? '<button type="button" data-prof-act="username-open" class="text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current font-semibold hover:underline">Change</button>' : ''}</div>
      ${editing ? `<div class="p-3 rounded-xl border ${needsName ? 'border-amber-500/40 bg-amber-500/5' : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-folio-darkSurface/60'} space-y-2">
        ${needsName ? '<p class="font-medium text-slate-800 dark:text-slate-100">Choose your username. Your first one is free.</p>' : ''}
        <div class="flex flex-wrap gap-2">
          <div class="relative flex-1 min-w-[180px]"><span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-mono" aria-hidden="true">@</span>
            <input id="prof-username" type="text" maxlength="20" autocapitalize="none" spellcheck="false" value="${escapeHtml(profEdit.draft)}" placeholder="${escapeHtml(a.username || 'yourname')}" aria-label="New username" aria-describedby="prof-username-status" class="${fieldCls} pl-7 font-mono" /></div>
          <button type="button" data-prof-act="username-save" class="btn btn-main" ${profEdit.busy ? 'disabled' : ''}>${saveLabel}</button>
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
        <span class="block font-semibold text-slate-900 dark:text-white">${{ public: 'Your profile is public', followers: 'You approve your followers', private: 'Your profile is private' }[mode]}</span>
        <span class="block fx-muted mt-0.5">${{ public: 'Anyone with the link can see it, and people can find and follow you. Choose what they see in the Sharing tab.',
          followers: `People find you and ask to follow. Once you say yes, or follow them back, they see what you keep for followers.${still ? ` Everyone still sees your ${still}. <button type="button" data-page="profile" data-ptab="sharing" class="fx-link">Change that</button>` : ''}`,
          private: 'Only you can see it. People can\'t open your link, find you in search or the Arena, or start following you. Switch to Public above any time.' }[mode]}</span>
      </div>
      <div class="sm:col-span-2">
        <div class="flex items-center justify-between mb-1"><label for="prof-bio" class="font-medium text-slate-700 dark:text-slate-200">Bio</label><span id="prof-bio-count" class="text-[11px] fx-muted font-mono">${a.bio.length}/280</span></div>
        <textarea id="prof-bio" rows="3" maxlength="280" placeholder="A line or two about you and how you invest" aria-describedby="prof-bio-help" class="${fieldCls} resize-y">${escapeHtml(a.bio)}</textarea>
        <p id="prof-bio-help" class="mt-1 text-[11px] ${bioLinkProblem(a.bio) ? 'text-rose-600 dark:text-rose-400' : 'fx-muted'}">${escapeHtml(bioLinkProblem(a.bio) || BIO_HELP)}</p>
      </div>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-3">${msg}<button type="button" data-prof-act="save" class="btn btn-main" ${profEdit.busy ? 'disabled' : ''}>Save profile</button></div>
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
    const link = ownLink();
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
      window.showToast(`Your username is now @${name}.`, 'success', { label: 'See your profile', run: () => window.openMember(name) });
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

  if (act.startsWith('vis-')) {
    const to = act.slice(4), asks = window.folioAsks, going = () => { profEdit = { ...profEdit, busy: true, msg: '', going: to }; renderProfileIdentity(); };
    if (to === pageMode()) return;
    try {
      if (to === 'followers') await asks.approve(going);
      else if (to === 'public' && asks.on()) await asks.letAnyone(going);
      else {
        going();
        const { error } = await supabaseClient.from('profiles').update({ is_public: to === 'public' }).eq('id', a.user.id);
        if (error) throw error;
        await loadAccountPlan(a.user);
        if (memberView.name && memberView.name === a.username) memberView.status = 'stale';
        window.showToast?.(to === 'public' ? 'Your profile is public. Anyone with the link can see it.' : 'Your profile is private. Only you can see it now.');
      }
      profEdit = { ...profEdit, busy: false, going: undefined }; renderProfileIdentity();
    } catch (err) {
      const said = err.message || "Couldn't change who can see your profile.";
      profEdit.going = undefined; done(said, 'error'); if (profileTab !== 'profile') window.showToast(said, 'error');
    }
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

// ---- Following people: 10 on the free plan, 250 on Pro (checked by the database). No limit (null there, Infinity here) for the creator's account, which follows new members automatically ----
const FOLLOW_LIMIT = { free: 10, pro: 250 };
const following = { uid: null, list: null, count: 0, waiting: 0, followers: null, limit: FOLLOW_LIMIT.free, status: 'idle', unavailable: false };   // waiting: asked, without a yes yet. They take a place too
// How many follow me. My username can arrive after the follow list does, so this waits for it.
async function loadFollowers(force = false) {
  const name = accountPlan.username;
  if (!name || !supabaseClient || (!force && following.asked === name)) return;
  following.asked = name;
  const { data } = await supabaseClient.rpc('member_follow_info', { name }).then(r => r, () => ({}));
  if (accountPlan.username !== name || data?.followers == null) return;
  following.followers = data.followers; renderProfileIdentity();
}
async function loadFollowing(force = false) {
  const uid = accountPlan.user?.id || null;
  if (!force && uid === following.uid && following.status !== 'idle') return loadFollowers();
  if (uid !== following.uid) { followPop.forget(); following.followers = null; following.asked = ''; }
  Object.assign(following, { uid, status: uid ? 'loading' : 'idle', list: null });
  renderFollowing();
  if (!uid || !supabaseClient) return;
  const [l, c] = await Promise.all([supabaseClient.rpc('my_following'), supabaseClient.rpc('my_follow_limit'), loadFollowers(true)]);
  if (following.uid !== uid) return;
  if (l.error) { following.unavailable = l.error.code === 'PGRST202'; following.status = 'error'; return renderFollowing(); }
  // People who haven't picked a username yet have nothing to show: leave them out of the list and the count.
  const all = l.data || [], list = all.filter(f => f.username);
  Object.assign(following, { list, count: Math.max(0, (c.data?.count ?? all.length) - (all.length - list.length)), waiting: Number(c.data?.asked) || 0, limit: c.data ? c.data.limit ?? Infinity : isPro() ? FOLLOW_LIMIT.pro : FOLLOW_LIMIT.free, status: 'ready' });
  renderFollowing();
  renderProfileIdentity();
}
function limitReached(limit) {
  const asks = following.waiting ? ', requests included' : '';
  if (isPro()) return window.showToast(`You're following ${limit} people${asks}, the most Pro allows. Unfollow someone to add another.`, 'error');
  window.showToast(`You're following ${Math.max(limit, following.count + following.waiting)} people${asks}; the free plan allows ${limit}. Pro lets you follow up to ${FOLLOW_LIMIT.pro}.`, 'error', { label: 'See Pro', run: () => window.switchTab('membership') });
}
async function followMember(name, on) {
  if (!accountPlan.user) return window.openAuthModal('signup');
  if (memberView.asVisitor && state.activeTab === 'member') return window.showToast('That button is for visitors. You can\'t follow yourself.');
  if (following.busy) return;
  following.busy = true;
  const A = window.folioAsks, there = memberView.name === name && memberView.follow, hadAsked = A.asked(name) || Boolean(there && there.asked);
  try {
    const { data, error } = await supabaseClient.rpc(on ? 'follow_member' : 'unfollow_member', { name });
    if (error) {
      if (error.message === 'follow_limit') return limitReached(Number(error.details) || following.limit);
      if (error.message === 'username') return window.showToast(error.hint, 'info', { label: 'Pick one', run: () => window.openProfileCard('profile-identity-card') });
      throw new Error(error.hint || error.message);
    }
    // Someone who approves their followers was only asked: nothing of theirs opens yet. Taking that back changes no count either.
    const asked = Boolean(data.requested), now = on && !asked, step = asked || (!on && hadAsked) ? 0 : on ? 1 : -1;
    Object.assign(following, { count: data.count, waiting: Number(data.asked) || 0, limit: data.limit ?? Infinity });
    A.followed(name, data); followPop.changed(name, now); window.folioFollowers.changed(name, now); if (on) window.folioFirsts.did('follow');
    boardPref.changed = Date.now();
    if (memberView.follow && memberView.name === accountPlan.username) {
      memberView.follow = { ...memberView.follow, following: Math.max(0, memberView.follow.following + step) };
      renderMember();
    }
    const f = memberView.name === name && memberView.follow, turned = Boolean(f) && Boolean(f.i_follow) !== now;
    if (f) { memberView.follow = { ...f, i_follow: now, asked, ...(data.let_in ? { asks: false, follows_me: true } : {}), followers: Math.max(0, f.followers + (turned ? now ? 1 : -1 : 0)) }; renderMember(); }
    const opens = turned && memberView.status === 'ready' && Object.values(pageSeenBy(memberView.showcase)).includes('followers');   // more of their page opens, or closes again
    if (opens) { if (state.activeTab === 'member') window.openMember(name, { push: false, quiet: true }); else memberView.status = 'stale'; }
    const used = data.limit == null ? '' : ` ${data.count + (Number(data.asked) || 0)} of ${data.limit} used.`;
    window.showToast(asked ? `You asked to follow @${name}. You’ll hear if they say yes.` : on ? `Following @${name}${data.let_in ? ', and they follow you now' : ''}.${opens ? ' What they keep for followers is open to you now.' : ''}${used}` : hadAsked ? `You took back your request to follow @${name}.` : `Unfollowed @${name}.`, 'info', !now ? undefined : state.activeTab === 'member' && memberView.name === name ? { label: 'See your feed', run: () => window.switchTab('feed') } : { label: 'See their trades', run: () => window.openMember(name, { tab: 'changes' }) });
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
  const asked = window.folioAsks.mine(), total = following.count + following.waiting, capped = Number.isFinite(following.limit), pct = Math.min(100, Math.round(total / Math.max(1, following.limit) * 100));
  const head = `<div class="flex flex-wrap items-start justify-between gap-3"><div><h2 class="sec-title">Following</h2>
      <p class="fx-muted mt-0.5">People whose public profiles you follow. Their delays apply to you too.</p></div>
      <div class="text-right"><div class="font-mono font-semibold text-slate-900 dark:text-white">${total}${capped ? ` / ${following.limit}` : ''}</div>
      ${capped ? `<div class="mt-1 w-28 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span class="block h-full rounded-full ${pct >= 100 ? 'bg-amber-500' : 'bg-emerald-600 dark:bg-emerald-400'}" style="width:${pct}%"></span></div>` : '<div class="mt-0.5 fx-muted">No limit</div>'}</div></div>`;
  if (following.status === 'loading') { el.innerHTML = `${head}<div class="mt-3">${skeletonHtml('people', 3)}</div>`; return; }
  if (following.status === 'error') { el.innerHTML = `${head}<p class="mt-4 fx-muted">Couldn't load who you follow.</p>`; return; }
  const list = following.list || [];
  const row = (f) => `<li class="flex items-center gap-3 py-2.5">
      ${avatarImg(f.username, 'w-8 h-8')}
      <button type="button" data-follow-open="${escapeHtml(f.username)}" class="min-w-0 flex-1 text-left">
        <span class="block font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(f.display_name || `@${f.username}`)}</span>
        <span class="block fx-muted truncate">${f.is_public ? `@${escapeHtml(f.username)}${f.delay_days ? ` · delayed ${DELAY_WORDS[f.delay_days] || `${f.delay_days} days`}` : ''}` : 'Profile is private now'}</span></button>
      ${trustTag(f.username, 'icon')}
      ${f.ret != null ? `<span class="text-right"><span class="block font-mono font-semibold ${f.ret >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}">${signPct(Number(f.ret))}</span><span class="block text-[11px] fx-muted">${f.period === '1Y' ? 'past year' : 'this year'}</span></span>` : ''}
      <button type="button" data-follow-remove="${escapeHtml(f.username)}" class="fx-chip">Unfollow</button></li>`;
  const askRow = (p) => `<li class="flex items-center gap-3 py-2.5">${avatarImg(p.u, 'w-8 h-8')}
      <button type="button" data-follow-open="${escapeHtml(p.u)}" class="min-w-0 flex-1 text-left"><span class="block font-semibold text-slate-900 dark:text-white truncate">${escapeHtml(p.name || `@${p.u}`)}</span><span class="block fx-muted truncate">${p.name ? `@${escapeHtml(p.u)} · ` : ''}asked ${escapeHtml(fmtShortDate(p.at))}</span></button>
      <button type="button" data-follow-remove="${escapeHtml(p.u)}" class="fx-chip" aria-label="Take back your request to follow ${escapeHtml(p.name || `@${p.u}`)}">Take back</button></li>`;
  const waits = !asked.length ? '' : `<h3 class="mt-4 font-semibold text-slate-900 dark:text-white">Requested</h3><p class="fx-muted mt-0.5">They approve their followers. You’ll hear if they say yes.</p><ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${asked.map(askRow).join('')}</ul>`;
  const upsell = !isPro() && total >= following.limit
    ? `<div class="mt-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2"><span class="text-amber-800 dark:text-amber-200">${total > following.limit ? `You're following ${total} people${following.waiting ? ', requests included' : ''}. The free plan now allows ${following.limit}, so you can keep these but can't add more.` : `You've reached the free limit of ${following.limit}.`} Pro lets you follow up to ${FOLLOW_LIMIT.pro} people.</span><button type="button" data-page="membership" class="btn btn-main">See Pro</button></div>` : '';
  el.innerHTML = `${head}${upsell}${list.length ? `<ul class="mt-3 divide-y divide-slate-100 dark:divide-slate-800">${list.map(row).join('')}</ul>` : waits ? '' : '<p class="mt-4 fx-muted">You aren\'t following anyone yet. Search for people at the top, then press Follow on their profile.</p>'}${waits}`;
}

function memberActivityHtml(prof, ownerView) {
  const a = memberView.activity;
  if (!a) return '';
  if (!a.posting) return ownerView && !showcase.noActivity ? `<div class="fx-card p-5 text-xs flex flex-wrap items-center justify-between gap-3"><div><div class="text-sm font-semibold text-slate-900 dark:text-white">Activity</div><p class="fx-muted mt-0.5">Your changes aren't posted. Turn on “Share my trades” or show your holdings to post here and in your followers' feeds.</p></div><button type="button" data-member-share class="fx-chip">Turn on posting</button></div>` : '';
  if (a.v >= 2) return memberPostsHtml(prof, ownerView);
  const isStart = (p) => Array.isArray(p.items) && p.items.length && p.items.every(i => i.k === 'started');
  const all = a.posts || [];
  const starts = all.filter(isStart);
  const posts = all.filter(p => !isStart(p)).map(p => postHtml(p)).join('');
  const first = starts[starts.length - 1]; // oldest: when they first started sharing
  const marker = first ? `<div class="flex items-center gap-2 pt-3 fx-muted"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Started sharing trades ${escapeHtml(new Date(first.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}</div>` : '';
  if (!posts && (memberView.trades?.trades || []).length) return marker ? `<div class="px-1 text-xs">${marker}</div>` : '';
  const who = escapeHtml(prof.display_name || `@${prof.username}`), hasTrades = a.trades !== false;
  return `<div class="fx-card p-5 sm:p-6 text-xs"><h2 class="sec-title">Posts</h2>
    <p class="fx-muted mt-0.5">${!hasTrades ? `${who}'s reports. Upvote one or add a comment` : `${who}'s trades${a.trades ? ' and reports' : ''} as they come out${((w) => w ? w === 90 ? ', with each quarterly report' : `, ${DELAY_WORDS[w] || `${w} days`} after each trade` : '')(tradeWait(memberView.trades?.delay_days ?? memberView.showcase?.delay_days, memberView.trades?.trade_delay_days))}`}.</p>
    ${posts ? `<div class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${posts}</div>` : `<p class="mt-3 fx-muted">${ownerView ? 'Nothing posted yet. Add a trade in Transactions and it posts here within a few seconds.' : 'Nothing posted yet.'}</p>`}${marker}</div>`;
}
// Previewing your own profile: trades for followers or for Pro look the way they do to a visitor.
function postsAsSeen(a, asVisitor) {
  if (!a || !asVisitor || (a.audience || 'everyone') === 'everyone') return a;
  const n = (a.total?.buy || 0) + (a.total?.sell || 0);
  return { ...a, locked: n, total: { ...a.total, buy: 0, sell: 0 }, posts: (a.posts || []).filter(p => p.items?.[0]?.k === 'report') };
}
// Trades shared with Pro members only, as everyone else sees them: how many, never which.
function lockedTradesHtml(n, name) {
  return `<div class="pf-locked"><span class="pf-lock">${visIcon(VIS_ICONS.lock, 'w-5 h-5')}</span>
    <div class="min-w-0 flex-1"><div class="text-sm font-semibold text-slate-900 dark:text-white">${fmtCount(n)} trade${n === 1 ? '' : 's'} for Pro members</div><p class="fx-muted mt-0.5">@${escapeHtml(name)} shares ${n === 1 ? 'it' : 'these'} with Pro members only.</p></div>
    <button type="button" data-page="membership" class="btn btn-main">See Pro</button></div>`;
}
const postDay = (d) => d === TODAY_STR ? 'Today' : d === shiftDate(TODAY_STR, { days: -1 }) ? 'Yesterday' : fmtShortDate(`${d}T12:00:00`);
// Every trade and report on a profile, each its own post, under the day it happened.
function memberPostsHtml(prof, ownerView) {
  const a = postsAsSeen(memberView.activity, memberView.asVisitor), t = a.total || {};
  if (a.locked && a.audience === 'followers' && !a.posts?.length) return '';   // the card about following says it
  const pv = a.locked || (!ownerView && memberView.postView?.side === 'hidden') ? { side: 'all', year: '' } : memberView.postView || { side: 'all', year: '' };
  const who = escapeHtml(prof.display_name || `@${prof.username}`);
  const trades = (t.buy || 0) + (t.sell || 0), hidden = ownerView ? a.hidden || 0 : 0, all = trades + (t.report || 0);
  const set = memberView.trades, wait = tradeWait(set?.delay_days ?? memberView.showcase?.delay_days, set?.trade_delay_days);
  const older = ownerView ? olderTrades() : [];
  const offer = older.length ? `<div class="post-offer"><p><span class="font-semibold text-slate-900 dark:text-white">${fmtCount(older.length)} older trade${older.length === 1 ? ' isn’t' : 's aren’t'} shown</span><span class="block fx-muted mt-0.5">Share your whole history, back to ${escapeHtml(fmtShortDate(`${older[older.length - 1].d}T12:00:00`))}. Followers aren’t notified.</span></p><button type="button" data-post-history class="fx-chip shrink-0">Share all</button></div>` : '';
  let day = '', list = '';
  (a.posts || []).forEach(p => {
    const d = p.day || String(p.created_at).slice(0, 10);
    if (d !== day) { list += `${day ? '</section>' : ''}<section class="pf-day"><h3>${escapeHtml(postDay(d))}</h3>`; day = d; }
    list += postHtml(p, { under: true });
  });
  if (day) list += '</section>';
  const sides = [['all', 'All'], ...(t.buy && t.sell || pv.side === 'buy' || pv.side === 'sell' ? [['buy', 'Buys'], ['sell', 'Sells']] : []), ...(hidden || pv.side === 'hidden' ? [['hidden', `Hidden (${fmtCount(hidden)})`]] : [])];
  const years = a.locked ? [] : a.years || [];
  const tools = sides.length < 2 && years.length < 2 ? '' : `<div class="mt-4 flex flex-wrap items-center justify-between gap-2">
      ${sides.length < 2 ? '<span></span>' : `<div class="fx-seg" role="group" aria-label="Show posts" data-seg-key="member-posts">${sides.map(([k, l]) => `<button type="button" data-post-side="${k}" aria-pressed="${k === pv.side}">${l}</button>`).join('')}</div>`}
      ${years.length < 2 || pv.side === 'hidden' ? '' : `<select id="post-year" aria-label="Start from" class="fx-chip">${['', ...years.slice(1)].map(y => `<option value="${y}" ${String(y) === String(pv.year) ? 'selected' : ''}>${y ? `${y}${y === years[years.length - 1] ? '' : ' and earlier'}` : 'Newest first'}</option>`).join('')}</select>`}</div>`;
  const about = [trades ? `${fmtCount(trades)} trade${trades === 1 ? '' : 's'}${a.first ? ` since ${escapeHtml(fmtShortDate(`${a.first}T12:00:00`))}` : ''}` : '', t.report ? `${fmtCount(t.report)} report${t.report === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
  const later = trades && wait ? ` Trades show ${wait === 90 ? 'with each quarterly report' : `${escapeHtml(DELAY_WORDS[wait] || `${wait} days`)} after they’re made`}.` : '';
  const lead = pv.side === 'hidden' ? 'Only you see these.' : about ? `${about}.${trades ? ` ${set?.detail === 'range' ? 'Sizes are dollar ranges' : 'Sizes are percentages'}, never share counts.` : ''}${later}` : a.locked ? '' : ownerView ? 'Nothing here yet. Add a trade in Transactions and it posts within a few seconds.' : 'Nothing posted yet.';
  const empty = !list && !a.locked && all ? '<p class="fx-muted py-6 text-center">Nothing here for that choice.</p>' : '';
  const marker = a.started && !a.more && !a.locked ? `<div class="flex items-center gap-2 pt-4 fx-muted"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Started sharing ${escapeHtml(fmtShortDate(a.started))}</div>` : '';
  return `<div class="fx-card p-5 sm:p-6 text-xs">
    <div class="flex items-start justify-between gap-3"><div class="min-w-0">${audHead('Posts', a.trades === false || (a.locked && a.audience === 'followers') ? 'everyone' : a.audience || 'everyone')}${lead ? `<p class="fx-muted mt-0.5 max-w-xl">${lead}</p>` : ''}</div>
      ${trades ? `<button type="button" data-member-share-trades class="fx-chip shrink-0" aria-label="Share a link to ${who}’s posts">Share</button>` : ''}</div>
    ${a.locked && a.audience !== 'followers' ? lockedTradesHtml(a.locked, prof.username) : ''}${tools}${offer}
    <div class="${pv.busy === 'list' ? 'opacity-50 pointer-events-none' : ''} transition-opacity">${list}${empty}</div>
    ${a.more && !(a.locked && memberView.asVisitor) ? `<div class="mt-3 text-center"><button type="button" data-post-more class="fx-chip" ${pv.busy ? 'disabled' : ''}>${pv.busy === 'more' ? 'Loading…' : 'Show older posts'}</button></div>` : ''}${marker}</div>`;
}
async function setNotify(name, on) {
  if (!isPro()) return window.showToast('Alerts for people you follow are part of Pro.', 'error', { label: 'See Pro', run: () => window.switchTab('membership') });
  const { error } = await supabaseClient.rpc('set_follow_notify', { name, on_off: on });
  if (error) return window.showToast(`Couldn't change alerts: ${error.hint || error.message}`, 'error');
  if (memberView.name === name && memberView.follow) { memberView.follow = { ...memberView.follow, notify: on }; renderMember(); }
  window.showToast(on ? `You'll get an alert when @${name} posts.` : `Alerts for @${name} are off.`);
}
