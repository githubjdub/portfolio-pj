// ---- How Coins work (#/coins-guide): what they're for, how to get them and the few rules worth knowing.
// Numbers come from the database settings. Signed-out visitors get them from coin_public_settings.
const coinRules = { s: null, asked: false };
async function loadCoinRules() {
  if (coinRules.asked || !supabaseClient) return; coinRules.asked = true;
  const { data } = await supabaseClient.rpc('coin_public_settings');
  if (data) { coinRules.s = data; renderCoinsGuide(); }
}
// Cred and Coins side by side, on both guide pages.
function credAndCoins() {
  const rows = [
    ['What it is', 'Your reputation.', 'Something to spend or give.'],
    ['How you get it', 'Upvotes, followers, sharing your holdings and clean books.', `Gifts, ${window.folioFirsts.daily()?.coins ? 'a few every day, ' : ''}${window.folioFounding.friend() ? 'friends you bring, ' : ''}the leaderboard, Pro, and awards from members.`],
    ['What it does', 'Sets your tier, and opens some things for your Foo that Coins can’t buy.', 'Buys things for your Foo, and thanks members who help you.'],
    ['Does it run out?', 'It’s never spent. Tiers count your past 30 days.', 'They never expire. You choose when to use them.']
  ];
  return `<div class="fx-card p-5"><h2 class="sec-title">Cred and Coins</h2><p class="fx-muted mt-0.5">Two separate things. Neither one turns into the other.</p>
    <div class="cc-table"><i></i><b>${credIcon('w-4 h-4 text-amber-500')}Cred</b><b>${coinIcon('w-4 h-4')}Coins</b>
      ${rows.map(([k, a, b]) => `<span class="cc-key">${k}</span><span>${a}</span><span>${b}</span>`).join('')}</div></div>`;
}
function renderCoinsGuide() {
  const el = document.getElementById('coins-guide-body');
  if (!el || state.activeTab !== 'coins-guide') return;
  const signedIn = Boolean(accountPlan.user);
  if (signedIn) refreshCoins(); else loadCoinRules(); // repaint when they land
  window.folioFounding.load(); window.folioMonth.load(); window.folioFirsts.load();
  const d = signedIn && myCoins.uid === accountPlan.user.id ? myCoins.data : null;
  const s = { stipend: 300, pair_cap: 600, hold_days: 30, sizes: [25, 100, 300], fee_pct: 0, ...(d?.settings || coinRules.s || {}) };
  const F = window.folioFounding, launch = F.open(), seasons = F.seasons(), start = F.coins(), gifts = window.folioGifts.waiting();
  const steps = window.folioGifts.steps(), first = firstStepsHtml(), month = window.folioMonth.rows(), board = F.board(), friend = F.friend(), daily = window.folioFirsts.daily()?.coins, worth = Object.fromEntries(steps.map(x => [x.id, fmtCount(x.coins)]));
  const have = (Number(d?.gift) || 0) + (Number(d?.earned) || 0);

  const you = !signedIn
    ? `<div class="cg-you"><img src="${giftPic(launch ? 'launch' : seasons.length ? giftBox(seasons[0].id) : 'coin')}" alt="" width="84" height="84" />
        <div class="min-w-0 flex-1"><h2 class="cg-big">${start ? `Start with ${fmtCount(start)} Coins` : 'Start your Coins'}</h2><p class="fx-muted mt-1">${launch ? `Join by ${F.lastDay()} and ${F.gifts().toLowerCase()} waiting for you, with the Founding 2026 badge inside.` : seasons.length ? `${F.gifts()} waiting for you${seasons.length === 1 && F.seasonEnds(seasons[0]) ? ` until ${F.seasonEnds(seasons[0])}` : ''}.` : 'Make a free account and dress up your own Foo.'}</p></div>
        <button type="button" onclick="window.openAuthModal('signup')" class="btn btn-main">Join free</button></div>`
    : `<div class="cg-you"><img src="${giftPic(gifts ? 'launch' : 'coin')}" alt="" width="84" height="84" />
        <div class="min-w-0 flex-1"><p class="fx-muted">You have</p><p class="cg-big font-mono">${d ? fmtCount(have) : '…'}</p>${gifts ? `<p class="fx-muted mt-1">${gifts === 1 ? 'A gift is' : `${gifts} gifts are`} waiting for you.</p>` : ''}</div>
        ${gifts ? `<button type="button" data-gift-open class="btn btn-main">Open ${gifts === 1 ? 'your gift' : 'your gifts'}</button>` : '<button type="button" data-page="profile" data-ptab="rewards" class="btn">See your Coins</button>'}</div>`;

  const use = (pic, title, text, page, label) => `<div class="fx-card p-5 cg-use"><img src="${giftPic(pic)}" alt="" width="96" height="96" loading="lazy" /><div class="min-w-0"><h3 class="sec-title">${title}</h3><p class="fx-muted mt-1">${text}</p><button type="button" data-page="${page}" class="fx-link mt-2">${label}</button></div></div>`;
  const way = (pic, title, text, amount) => `<li><img src="${giftPic(pic)}" alt="" width="40" height="40" loading="lazy" /><span class="min-w-0 flex-1"><b>${title}</b><span class="block fx-muted">${text}</span></span><span class="cg-amt">${amount}</span></li>`;
  const sizes = s.sizes.map(fmtCount), sizeText = sizes.length > 1 ? `${sizes.slice(0, -1).join(', ')} or ${sizes.at(-1)}` : sizes[0];
  const ways = [
    launch ? way('launch-s', 'Grand Opening gift', `For every member who logs in at least once by ${F.lastDay()}. The Founding 2026 badge comes with it.`, `+${fmtCount(F.launchCoins())}`) : '',
    seasons.length ? seasons.map(x => way(`${giftBox(x.id)}-s`, `${seasonName(x.id)} gift`, `For every member who logs in at least once${F.seasonEnds(x) ? ` by ${F.seasonEnds(x)}` : ' while it’s on'}${x.items ? `, with ${x.items === 1 ? 'something' : 'things'} for your Foo` : ''}. Each season and holiday brings a new one.`, x.coins ? `+${fmtCount(x.coins)}` : 'Gift')).join('')
      : way('winter-s', 'Season and holiday gifts', 'Coins and things for your Foo, many times a year. Log in at least once while one is on to get it.', 'Gift'),
    steps.length ? way('team-s', 'First steps', [worth.holding ? `${worth.holding} for adding your first holding` : '', worth.trade ? `${worth.trade} for sharing your first trade` : ''].filter(Boolean).join(', and ') + '. For every member, once.', `+${fmtCount(steps.reduce((n, x) => n + x.coins, 0))}`) : '',
    friend ? way('friend-s', 'Bring a friend', `When someone new joins with your link and adds a first stock. Your friend gets the same. Up to ${fmtCount(friend.most)} friends a ${friend.per || 'month'}.`, `+${fmtCount(friend.coins)}<small>a friend</small>`) : '',
    board ? way('board-s', 'Leaderboard', `For ${boardPart(board.share)} when a month ends, by that month’s return.`, `+${fmtCount(board.coins)}<small>a month</small>`) : '',
    daily ? way('coin-s', 'Daily Coins', 'Free, once a day, for every member. Collect them on Home.', `+${fmtCount(daily)}<small>a day</small>`) : '',
    F.checkin() ? way('coin-s', 'Monthly check-in', 'Confirm what you own and see how your month went.', `+${fmtCount(F.checkin())}<small>a month</small>`) : '',
    way('coins', 'Pro', 'Added the first time you open Folio each month. What you don’t use stays with you.', `+${fmtCount(s.stipend)}<small>a month</small>`),
    way('coin-s', 'Awards from members', 'When a post, report or comment of yours helps someone.', `+${sizes.length > 1 ? `${sizes[0]} to ${sizes.at(-1)}` : sizes[0]}`)
  ].join('');
  const open = s.cashout_enabled === true;
  const bars = [[0, 'Under 5,000 members'], [5000, '5,000 to 50,000'], [50000, 'Over 50,000']].map(([n, label]) => { const b = coinsBar(n); return `<li class="flex justify-between gap-3 py-1.5"><span>${label}</span><span class="font-mono text-slate-800 dark:text-slate-100">${b.min}+ Cred and top ${Math.round(b.top * 100)}%</span></li>`; }).join('');
  const know = [
    ['They never expire', 'Save up for as long as you like.'],
    ['What you buy stays yours', 'Your Foo can wear it all year round.'],
    s.hold_days > 0 ? [`Awards land after ${s.hold_days} days`, 'Until then your Profile shows them as on the way.'] : null,
    [`Up to ${fmtCount(s.pair_cap)} a month to one member`, 'It keeps awards fair for everyone.'],
    open ? null : ['Cash-out is coming soon', 'It will be for Pro members with a steady Cred record. The rules for which Coins qualify will come with it.']
  ].filter(Boolean).map(([t, x]) => `<li><b>${t}</b><span class="block fx-muted">${x}</span></li>`).join('');

  el.innerHTML = `${you}
    ${[first, month].filter(Boolean).map(x => `<div class="fx-card p-5">${x}</div>`).join('')}
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      ${use('item-hat-earmuffs', 'Dress up your Foo', 'Hats, pets, places and more. Prices start at 100 Coins, and half of everything is 400 or less.', 'avatar', 'See what they buy')}
      ${use('coins', 'Thank a member', `Award ${sizeText} Coins to a post, report or comment that helped you. They go to whoever wrote it.`, 'feed', 'See recent posts')}
    </div>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
      <div class="fx-card p-5"><h2 class="sec-title">How to get them</h2><ul class="cg-ways">${ways}</ul></div>
      <div class="fx-card p-5"><h2 class="sec-title">Good to know</h2><ul class="cg-know">${know}</ul></div>
    </div>
    ${open ? `<div class="fx-card p-5"><h2 class="sec-title">Cashing out</h2><p class="fx-muted mt-0.5">100 Coins = $1${s.fee_pct ? `, and Folio keeps ${s.fee_pct}% to cover payment costs` : ''}. It’s for Coins members have awarded you, and it needs Pro, an account older than a week, Stripe payouts and a steady Cred record.</p>
      <ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${bars}</ul><p class="mt-2 fx-muted">The bar uses your past 30 days of Cred and rises as Folio grows. Your Profile shows what you still need.</p></div>` : ''}
    ${credAndCoins()}`;
}
