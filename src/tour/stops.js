// ---- What Foo says on each page: a few stops, short and general ----
// Named after the pages. 'start' is the first stock, on the card that shows while a portfolio is empty.
// A stop whose part isn't on the page (nothing to show yet, or a phone) is left out by itself.
const TAB_YOU = '.tabbar [data-nav="you"], #side-menu [data-nav="you"], .hdr [data-nav="you"]';
const cardOf = (sel) => () => document.querySelector(sel)?.closest('.inst-card, .fx-card, .fx-first, section');
// Phones lay some pages out in another order. This goes down the page.
const topOf = (s) => tourFind(s.at)[0]?.getBoundingClientRect().top ?? 1e9, downward = (list) => list.map((s, i) => [topOf(s), { ...s, n: i + 1 }]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
const TOURS = {
  start: () => [
    { say: ['Hi, I’m Foo!', 'Tell me one stock you own, and this whole place becomes about you. How do you want to start?'],
      picks: [['Add a stock', ({ go }) => go()], ['Upload a screenshot', ({ end }) => { end('later'); window.openImportModal({ screenshot: true }); }], ['Just look around', ({ go }) => go(4)]] },
    { at: ['#hd-ticker', '#hd-dropdown', '#hd-picked'], pad: 6, tap: '#hd-ticker', first: true, until: () => Boolean(hdTicker), auto: true, say: ['What do you own?', 'Type a name or a symbol, like Apple or VOO, and pick it from the list.'] },
    { at: '#holding-form .hd-row', tap: '#hd-shares', until: () => parseFloat(hd('shares').value) > 0, say: ['How many shares?', 'Not sure about the date or the price? Leave them blank.'] },
    { act: '#hd-save', go: 'Add it', final: true, say: ['That’s all I need', 'Press “Add it” and watch this page change.'] },
    { at: '.hdr-find, .hdr [data-page="search"]', aside: true, foo: 'cheer', say: ['Then start here', 'Look up any stock, or see what other investors own. Come back whenever you’re ready.'] }
  ],
  home: ({ added, back }) => [
    added ? { foo: 'cheer', fun: true, go: 'Show me', say: ['You did it!', 'That’s your first one, and this page is now about you. Let me show you around. It’s quick.'] }
      : back ? { foo: 'cheer', go: 'Let’s go', say: ['Let’s look around', 'A few stops, and you can skip the rest any time.'] }
        : { go: 'Let’s go', say: ['Hi, I’m Foo!', 'Let me show you around. It’s quick, and you can skip it any time.'] },
    { at: '#home-strip', say: ['Your portfolio, live', 'What it’s worth, how today is going, and how you’re doing next to the market. Press it for more.'] },
    { at: '#panel-home .pills', say: ['Pick what you read', '“For you” is about your own stocks. “Following” is the people you follow.'] },
    { at: () => { const first = tourFind('#feed-body li, #feed-body article')[0]; return first ? [...first.children] : document.getElementById('feed-body'); }, say: ['News about your stocks', 'Trades by company insiders, members of Congress and people you follow. Each one says why you see it.'] },
    { at: '#btn-log-trade', pad: 4, say: ['Bought or sold something?', 'Log it here, and every page updates by itself.'] },
    { act: TAB_YOU, go: 'Open You', say: ['Now press You', 'Your returns, your dividends, your taxes and your own Foo are all in there.'] }
  ],
  // Shown around as a visitor, and now they have an account
  joined: () => [
    { foo: 'cheer', fun: true, go: 'Show me', say: ['Welcome to Folio!', 'You’re in, and everything you added came with you. Two things are new.'] },
    { at: '.tabbar [data-nav="inbox"], #side-menu [data-nav="inbox"], .hdr [data-nav="inbox"]', say: ['Your own inbox', 'Replies, gifts and alerts wait for you here.'] },
    { act: TAB_YOU, go: 'Open You', say: ['And your own Foo', 'Press You to meet it.'] }
  ],
  inbox: () => [
    { at: '#notif-list', say: ['Only what’s meant for you', 'Replies, gifts, new followers and alerts you asked for. News about your stocks stays on Home.'] },
    { at: '#notif-bar .pills', say: ['One thing at a time', 'Show only what you haven’t read yet, or only your messages.'] },
    { at: '#panel-inbox [data-page="alert-settings"]', say: ['Too much, or too little?', 'Choose what I tell you about, and if it goes to your phone.'] }
  ],
  you: () => [
    { at: '.you-foo', say: accountPlan.user ? ['This one is yours', 'Every member has a Foo. Press it any time to dress it up.'] : ['This is me', 'Make a free account and you get a Foo of your own to dress up.'] },
    { at: '#panel-you .you-pf', say: state.transactions.length ? ['Your whole portfolio', 'What it’s worth and what you’ve made. The eye covers the amounts when someone’s looking.'] : ['Your portfolio goes here', 'Add your first stock, and this shows what it’s worth and what you’ve made.'] },
    { at: '#you-cards', say: ['One card for each question', 'How am I doing? What do I get paid? What will I owe? Each one opens a tool, and I’ll show you around there too.'] },
    { at: '#panel-you .you-rows', say: ['And the rest is here', 'Your settings, and “Show me around” if you ever want this again.'] }
  ],
  search: () => [
    { at: '.hdr-find', say: ['Find anything', 'A stock, a person or a tool. A few letters are enough.'] },
    { at: '#find-fit', say: ['Investors who own what you own', 'See how much they hold, compare it with yours, and follow the ones you like.'] },
    { at: '#panel-search .rows', say: ['Or just look around', 'Big funds, Congress, a list of your own to watch, and a way to find new stocks.'] }
  ],
  holdings: () => downward([
    { at: '#kpi-strip', say: ['The short version', 'What it’s all worth, what you’ve gained, and what it pays you in a year.'] },
    { at: cardOf('#ov-story'), say: ['In plain English', 'How it’s going, in a few sentences.'] },
    { at: '#ov-treemap', say: ['A map of your money', 'The bigger the tile, the bigger the holding. Green is up since you bought it, red is down.'] },
    { at: '#ov-list', say: ['Every stock on its own row', 'Press one to open its page.'] }
  ]),
  transactions: () => [
    { at: '#tx-quick-form', say: ['Log what you buy and sell', 'Everything else in Folio is worked out from this list.'] },
    { at: () => document.getElementById('btn-open-import')?.closest('.fx-card, .rounded-xl, .rounded-2xl'), say: ['Or bring them all at once', 'Upload a file or a screenshot from your broker instead of typing.'] },
    { at: '#tx-groups-container', say: ['Made a typo?', 'Every trade can be changed or taken off here.'] }
  ],
  structure: () => [
    { at: '#panel-structure .stats', say: ['How spread out are you?', 'Your biggest holding, your top five, and the sector you lean on most.'] },
    { at: '#chart-sector-stacked', say: ['How your mix has moved', 'One bar for each quarter. Press one to see it up close.'] },
    { at: '#reb-card > summary', say: ['Have a different mix in mind?', 'Type it in here, and Folio works out which trades would get you there.'] }
  ],
  performance: () => [
    { at: '#panel-performance .perf-stats', say: ['You and the market', 'Your return next to the S&P 500, over the same days.'] },
    { at: '#chart-perf-line', say: ['Your line, day by day', 'The dashed line is the market. The small marks are your own buys and sells.'] },
    { at: '#panel-performance .perf-range', say: ['Any stretch of time', 'A month, this year, or dates you pick yourself.'] }
  ],
  arena: () => [
    { at: cardOf('#ar-bench'), say: ['You and the big names', 'Your return next to the market and some famous investors. ≈ means an estimate from public reports.'] },
    { at: cardOf('#ar-radar'), say: ['What kind of investor are you?', 'Six traits, scored from your last 12 months.'] }
  ],
  retrospective: () => [
    { at: '#panel-retrospective .stats', say: ['Did your trades help?', 'Every buy and sell at today’s prices, added up.'] },
    { at: '#chart-retro-impact', say: ['One bar for each trade', 'Green helped, red hurt. It’s for learning, not for regrets.'] }
  ],
  dividends: () => [
    { at: '#div-results .stats', say: ['What you’ve been paid', 'Real payments, for the shares you owned on each cut-off day.'] },
    { at: '#chart-div-monthly', say: ['Month by month', 'Many companies pay every three months, so some months are quiet.'] },
    { at: '#div-ledger', say: ['Where it came from', 'Open a stock to see each payment, or why there wasn’t one.'] }
  ],
  'passive-income': () => [
    { at: '#pi-results .stats', say: ['What you could be paid', 'If your stocks keep paying what they pay now.'] },
    { at: cardOf('#chart-pi-calendar'), say: ['The next 12 months', 'An estimate of which months bring something in.'] },
    { at: '#pi-security-cards', say: ['Who pays you the most?', 'The biggest payer comes first.'] }
  ],
  'drip-sim': () => [
    { at: '#drip-results .stats', say: ['Reinvest, or keep the cash?', 'Both, side by side, and what the difference comes to.'] },
    { at: '#chart-drip-growth', say: ['It starts small', 'New shares pay dividends too, so the gap can widen over time.'] },
    { at: () => document.getElementById('drip-years')?.closest('.grid'), say: tourFind('#drip-results .stats').length ? ['Try other numbers', 'Change anything up here and the page follows.'] : ['Start here', 'Pick a few numbers, and I’ll show you what your dividends could grow into.'] }
  ],
  retirement: () => [
    { at: '#ret-results .stats', say: ['Your plan, tried 5,000 times', 'How often the money lasted, the middle result, and a bad run.'] },
    { at: '#chart-mc-fan', say: ['Good times and bad', '8 in 10 futures stay inside the shaded part. The line is the middle one.'] },
    { at: cardOf('#ret-age'), say: tourFind('#ret-results .stats').length ? ['Nothing is final', 'Change a number, press “Update my plan”, and see what moves.'] : ['Start here', 'Fill in what you know, and I’ll try your plan 5,000 times.'] }
  ],
  'net-worth': () => [
    { at: '#nw-main .stats', say: ['Own, minus owe', 'That’s your net worth. The rest of the page is how you got there.'] },
    { at: '#nw-chart', say: ['One bar for each month', 'Update it now and then, and you’ll see where you’re heading.'] },
    { at: '#nw-sections', say: ['The details', 'Add a savings account, a home, a car or a loan here.'] }
  ],
  'tax-estimator': () => [
    { at: '#tx-result, #tx-bar', say: ['The answer stays in view', 'It moves with every number you type. What you sold in Folio is already counted.'] },
    { at: '#tx-form', say: ['Fill in what you know', 'A few answers are enough. The rest can stay empty.'] },
    { at: '#tx-lines > summary', say: ['Want to check the math?', 'Every line is worked out in here.'] }
  ],
  'tax-harvester': () => [
    { at: '#panel-tax-harvester .harv-sum', say: ['Your gains and losses', 'What you’ve sold this year, and what you haven’t sold yet.'] },
    { at: '#harv-bracket-wrap', say: ['Pick your tax bracket', 'Then you can see what a loss would save you.'] },
    { at: () => document.getElementById('harv-lots-body')?.closest('table'), say: ['One row for each purchase', 'Tick one that’s at a loss to see the tax saved and the 30-day rule.'] }
  ],
  backtester: () => [
    { at: cardOf('#bt-weights-list'), say: ['Try any mix', 'Drag a slider or add a stock. Your real portfolio stays as it is.'] },
    { at: '#panel-backtester .stats', say: ['What would have happened', 'Worked out from real past prices. The past doesn’t promise anything about the future.'] },
    { at: '#chart-bt-growth', say: ['Your mix and the market', 'The same money in both, from the same day.'] }
  ],
  'risk-corr': () => [
    { at: '#panel-risk-corr .stats', say: ['How bumpy is the ride?', 'How much your portfolio swings, and what a bad month could look like.'] },
    { at: '#chart-rc-heatmap', say: ['Who moves with whom?', 'Close to 1 means two stocks rise and fall together. Close to 0 means they go their own way.'] }
  ],
  'mc-lab': () => [
    { at: '#mcl-results .stats', say: ['Good, bad and in between', 'Where 5,000 possible futures ended up. Nobody knows which one you’ll get.'] },
    { at: '#chart-mcl-paths', say: ['Every thin line is one of them', '8 in 10 stay inside the shaded part.'] },
    { at: cardOf('#mcl-start'), say: ['Play with it', 'More each month, or more years? Change something and watch.'] }
  ],
  watchlist: () => [
    { at: '#panel-watchlist .fx-input:has(#wl-search-input), #wl-search-input', say: ['Curious about a stock?', 'Look it up and keep an eye on it here. You don’t have to own it.'] },
    { at: () => document.querySelector('#panel-watchlist [onclick*="loadWatchlistPack"]')?.parentElement, say: ['Not sure where to start?', 'Add a ready-made list with one press. You can take any of them off again.'] },
    { at: '#wl-table-body tr', say: ['Name your price', 'Type the price you’d like, and I’ll tell you when it gets there.'] }
  ],
  'hedge-funds': () => [
    { at: '#hf-win', say: ['What the winners own', 'The stocks the best funds of the past year hold most, next to yours.'] },
    { at: '#hf-top', say: ['How the big funds are doing', 'Our estimate, from what they have to report every three months.'] },
    { at: '#hf-overlap', say: ['They own what you own', 'Funds that have some of your stocks among their biggest.'] },
    { at: '#hf-select', say: ['Look inside one', 'Pick a fund to see what it owns.'] }
  ],
  'ci-congress': () => [
    { at: () => document.querySelector('#panel-ci-congress table.pl')?.parentElement, say: ['What Congress bought and sold', 'They have to report their trades, up to 45 days later. The newest reports come first.'] },
    { at: () => document.getElementById('ci-con-ticker')?.parentElement, say: ['Make it shorter', 'One stock, one party, or only the stocks you own.'] }
  ],
  'ci-insiders': () => [
    { at: () => document.querySelector('#panel-ci-insiders table')?.parentElement, say: ['What company insiders do', 'Directors and top managers have to report their own trades. The newest come first.'] }
  ],
  screener: () => [
    { at: '#sc-presets', say: ['What are you looking for?', 'Press one, and the list below follows.'] },
    { at: () => document.getElementById('sc-body')?.closest('table'), say: ['Found something?', 'Press one to read more about it, or to keep an eye on it.'] }
  ],
  research: () => [
    { at: () => document.getElementById('rs-price')?.closest('.fx-card, .flex-wrap, .flex.justify-between') || document.getElementById('rs-price'), say: ['All about one stock', 'Its price, its chart and its numbers, in one place.'] },
    { at: '#rs-watch', say: ['Not ready to buy?', 'Watch it, and it’s on your watchlist next time.'] },
    { at: '#rs-chart', say: ['Look closer', 'Move along the line to see any day.'] },
    { at: '#rs-owners', say: ['Who else owns it?', 'Members who share what they own. Press one to open their page.'] }
  ],
  profile: () => [
    { at: '#profile-tabs', say: ['Four short pages', 'Who you are, what you share, what you’ve earned, and your account.'] },
    { at: '#profile-identity-card', say: ['This is how people see you', 'Pick a name and write a line about yourself. Sharing your portfolio is always up to you.'] }
  ],
  'alert-settings': () => [
    { at: '#ci-auto', say: ['Your own stocks are covered', 'I keep an eye on what you own by myself. Here you choose how much you hear.'] },
    { at: '#ci-push', say: ['On your phone too', 'Turn this on to hear about it when Folio is closed.'] },
    { at: '#ci-w-card', say: ['Anything else?', 'Add a stock you don’t own yet, or a person.'] }
  ],
  avatar: () => [
    { at: '#av-side .av-frame', say: ['Meet your Foo', 'It’s your face on Folio, next to everything you post.'] },
    { at: '#av-tabs', say: ['Hats, clothes, pets, places', 'In color is yours to wear. Gray is still out there: press it to see how to get it.'] },
    { at: '#av-purse', say: ['What you’ve collected', 'Coins buy things for your Foo. Cred opens others by itself.'] }
  ],
  member: () => memberView.data?.username === accountPlan.username ? [
    { at: '#panel-member .mb-head', say: ['This page is yours', 'It’s what people find when they press your name.'] },
    { at: '#panel-member .mb-tabs', say: ['Your own lists', 'Posts you saved, comments you wrote and what you upvoted. Only you can open them.'] }
  ] : [
    { at: '#panel-member .mb-head', say: ['Someone’s own page', 'What they chose to share, and how it’s doing.'] },
    { at: '#panel-member [data-member-follow="on"]', say: ['Like what you see?', 'Follow them, and what they do shows up on your Home.'] },
    { at: '#panel-member [data-compare-report]', say: ['Side by side', 'See what you both own, and where you’re different.'] }
  ]
};
// n: which step it is as written, whatever the order on the page. keep: how many are left of a tour an admin made shorter. One that ends
// with a button to press still ends there.
function tourStops(id, { keep = 0, ...how } = {}) {
  const all = (TOURS[id]?.(how) || []).map((s, i) => ({ n: i + 1, ...s })), end = all.find(s => s.n === all.length && s.act);
  return !keep || keep >= all.length || id === 'start' ? all : all.filter(s => s.n <= (end ? keep - 1 : keep) || s === end);
}
