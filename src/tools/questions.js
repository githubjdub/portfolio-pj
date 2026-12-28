// ---- What Foo asks the first time someone opens a page that needs a few answers (askFirst in src/app/10-steps.js) ----
const usd0 = (v) => fmtUSD0(v), given = (v) => v !== undefined && v !== null, asNumber = (id) => inputNumber(id) ?? undefined;
// The same number as at the top of the page, so cash from sales counts when it counts there.
const folioWorth = () => Math.round(computePortfolio().totalWithCash);
const folioChip = () => { const v = folioWorth(); return v > 0 ? [[v, `Use my portfolio, ${usd0(v)}`]] : []; };

pageAsks.retirement = {
  intro: 'A few quick questions, and I’ll try your plan 5,000 times.', doneLabel: 'See my plan', show: '#ret-results .stats',
  known: () => ['ret-age', 'ret-savings', 'ret-spend'].some(id => given(asNumber(id))),
  now() {
    const age = asNumber('ret-age'), target = asNumber('ret-target-age');
    return { ...(given(age) && given(target) ? { status: target <= age ? 'retired' : 'working' } : {}), age, target: target > age ? target : undefined,
      savings: asNumber('ret-savings'), monthly: asNumber('ret-monthly'), spend: asNumber('ret-spend'), ss: asNumber('ret-ss') };
  },
  save(a) {
    const retired = a.status === 'retired', put = (id, v) => { if (given(v)) rememberInput(id, v); };
    put('ret-age', a.age); put('ret-target-age', retired ? a.age : a.target); put('ret-savings', a.savings); put('ret-monthly', retired ? 0 : a.monthly); put('ret-spend', a.spend); put('ret-ss', a.ss);
    // A long-run mix of stocks and bonds after inflation, unless they've set their own.
    if (given(a.age)) for (const [id, v] of [['ret-return', '6.5'], ['ret-vol', '15']]) if (!given(asNumber(id))) rememberInput(id, v);
  },
  steps: [
    { id: 'status', type: 'choice', q: 'Have you retired yet?', opts: [['working', 'Not yet', 'I’m still working or saving'], ['retired', 'Yes, I have', 'I live on my savings and income']] },
    { id: 'age', type: 'num', q: 'How old are you?', min: 18, max: 100, unit: 'years old' },
    { id: 'target', type: 'num', foo: 'quiet', when: a => a.status !== 'retired', q: 'When would you like to retire?', hint: 'A rough guess is fine.', min: 19, max: 100, unit: 'years old',
      chips: a => [55, 60, 62, 65, 67, 70].filter(c => c > a.age), check: (v, a) => v > a.age ? '' : 'Pick an age older than you are now.' },
    { id: 'savings', type: 'money', lead: a => a.status !== 'retired' && a.target > a.age ? `That’s ${a.target - a.age} ${a.target - a.age === 1 ? 'year' : 'years'} from now.` : '',
      q: a => a.status === 'retired' ? 'How much do you have in savings and investments?' : 'How much have you saved for it so far?', hint: 'Count your 401(k), IRAs, brokerage and savings. A round number is fine.', chips: folioChip },
    { id: 'monthly', type: 'money', when: a => a.status !== 'retired', q: 'How much do you add each month?', hint: 'Leave it blank if nothing right now.', chips: [[100, '$100'], [250, '$250'], [500, '$500'], [1000, '$1,000']] },
    { id: 'spend', type: 'money', need: 'Type an amount above 0. A rough guess is fine.', lead: a => a.status !== 'retired' && a.monthly > 0 ? `That’s ${usd0(a.monthly * 12)} a year.` : '',
      q: a => a.status === 'retired' ? 'How much do you spend in a typical year?' : 'How much would you spend in a year once you’re retired?', hint: a => a.status === 'retired' ? 'Everything: housing, food, travel, health care.' : 'Many people plan on 70–80% of what they spend now.' },
    { id: 'ss', type: 'money', q: a => a.status === 'retired' ? 'How much do you get a year from Social Security or a pension?' : 'And how much a year from Social Security or a pension?', hint: 'Your statement at ssa.gov has an estimate. Not sure? Leave it blank and add it later.' }
  ]
};

// What the questions wrote is replaced when they're answered again. Rows typed by hand stay.
const NW_ASKS = { cash: ['cash', 'Cash & savings'], invest: ['investments', 'Outside Folio'], other: ['other', 'Other assets'], debts: ['debts', 'Other debts'] };
// What they typed by hand, their portfolio, and the answers so far.
const nwSoFar = (a) => {
  const nw = netWorthState(), typed = Object.fromEntries(NW_SECTIONS.map(x => [x.key, nw[x.key].filter(r => !r.fromIntro)]));
  const v = netWorthTotals({ ...nw, ...typed }).net + (a.cash || 0) + (a.invest || 0) + (a.home === 'yes' ? (a.homeValue || 0) - (a.mortgage || 0) : 0) + (a.other || 0);
  return v ? `So far: ${usd0(v)}` : '';
};
pageAsks['net-worth'] = {
  intro: 'A few quick questions, and I’ll add it all up.', doneLabel: 'See my net worth', show: '#nw-main .stats',
  known: () => !nwIsEmpty(netWorthState()),
  now() {
    const nw = netWorthState(), mine = (key) => nw[key].filter(r => r.fromIntro), home = mine('realEstate')[0];
    return { ...Object.fromEntries(Object.entries(NW_ASKS).map(([id, [key]]) => [id, mine(key)[0]?.amount])), ...(home ? { home: 'yes', homeValue: home.value, mortgage: home.mortgage } : {}) };
  },
  save(a) {
    const nw = netWorthState(), put = (key, row) => { nw[key] = nw[key].filter(r => !r.fromIntro); if (row) nw[key].push({ id: nwId(), ...row, fromIntro: true }); };
    Object.entries(NW_ASKS).forEach(([id, [key, name]]) => { if (given(a[id])) put(key, a[id] > 0 && { name, amount: a[id] }); });
    if (a.home) put('realEstate', a.home === 'yes' && (a.homeValue > 0 || a.mortgage > 0) && { name: 'Home', value: a.homeValue || 0, mortgage: a.mortgage || 0 });
    markLocalEdit();
  },
  steps: [
    { id: 'cash', type: 'money', q: 'How much do you have in cash and savings?', hint: 'Checking, savings, CDs and cash at your broker, all together. A round number is fine.' },
    { id: 'invest', type: 'money', lead: nwSoFar, q: 'Anything invested outside Folio?', hint: () => { const v = folioPortfolioValue(); return `${v > 0 ? 'What you have in Folio is already counted. ' : ''}A 401(k) at work, crypto or an old account. Leave it blank if there’s none.`; } },
    { id: 'home', type: 'choice', lead: nwSoFar, q: 'Do you own a home or other property?', opts: [['yes', 'Yes', 'A home, a rental or land'], ['no', 'No', 'Then I’ll skip those questions']] },
    { id: 'homeValue', type: 'money', when: a => a.home !== 'no', q: 'About what would it sell for today?', hint: 'A recent estimate from a home-value site is fine. You can add more properties later.' },
    { id: 'mortgage', type: 'money', lead: nwSoFar, when: a => a.home !== 'no', q: 'How much is left on the mortgage?', hint: 'Leave it blank if it’s paid off.' },
    { id: 'other', type: 'money', lead: nwSoFar, q: 'Anything else worth a lot?', hint: 'A car, a business, valuables. What they would sell for today.' },
    { id: 'debts', type: 'money', lead: nwSoFar, q: 'And any other debts?', hint: 'Credit cards, car loans, student loans.' }
  ]
};

// The tax tables are in files that come after this one, so they're looked up when a question is asked.
const filings = () => Object.entries(FILING).map(([k, [name, about]]) => [k, name, about]);
// Unless they've said there's no pay to take tax out of.
const mayEarn = (a) => a.wages === undefined || a.wages > 0 || a.spouseWages > 0 || (a.status === 'mfj' && a.spouseWages === undefined);
const TX_ASKS = ['wages', 'spouseWages', 'withheld', 'stateWithheld', 'kids'], stateName = (a) => US_STATES[a.state] || 'your state';
pageAsks['tax-estimator'] = {
  foo: 'read', intro: 'I’ve already added your sales and dividends.', doneLabel: 'See my taxes', show: '#tx-bar, #tx-result',
  known: () => Object.entries(state.taxReturn || {}).some(([k, v]) => k === 'status' ? v !== 'single' : Array.isArray(v) ? v.length : given(v) && v !== '' && v !== false),
  now() { const r = taxReturnState(); return { status: r.status, state: r.state || '', ...Object.fromEntries(TX_ASKS.map(k => [k, r[k] === '' ? undefined : r[k]])) }; },
  save(a) {
    const r = taxReturnState(); if (a.status) r.status = a.status; if (given(a.state)) r.state = a.state;
    TX_ASKS.forEach(k => { if (given(a[k])) r[k] = a[k] || ''; }); markLocalEdit();
  },
  steps: [
    { id: 'status', type: 'choice', q: 'How do you file your taxes?', opts: filings },
    { id: 'state', type: 'select', q: 'Where do you live?', hint: () => `Your state on December 31, ${TAX_YEAR}.`, none: 'I’ll add it later', opts: Object.entries(US_STATES).sort((a, b) => a[1].localeCompare(b[1])) },
    { id: 'wages', type: 'money', lead: a => STATE_TAX_2026[a.state]?.none ? `${stateName(a)} has no tax on pay.` : '', q: () => `How much did you earn in ${TAX_YEAR}?`, hint: 'Before taxes. It’s Box 1 on your W-2, or the total for the year on your last pay stub. A rough number is fine.' },
    { id: 'spouseWages', type: 'money', when: a => !a.status || a.status === 'mfj', q: 'And your spouse?', hint: 'Box 1 on their W-2. Leave it blank if nothing.' },
    { id: 'withheld', type: 'money', when: mayEarn, q: 'How much federal tax was already taken out of your pay?', hint: 'Box 2 on your W-2, or “federal” on your last pay stub. Until it’s in, the result looks higher than it is.' },
    { id: 'stateWithheld', type: 'money', when: a => mayEarn(a) && (a.state === undefined || Boolean(STATE_TAX_2026[a.state] && !STATE_TAX_2026[a.state].none)), q: a => `And for ${stateName(a)}?`, hint: 'Box 17 on your W-2, or “state” on your last pay stub.' },
    { id: 'kids', type: 'num', q: 'Any children under 17?', hint: 'Each one can take up to $2,200 off your tax.', min: 0, max: 20, chips: [[0, 'None'], 1, 2, 3, 4] }
  ]
};

// A bracket from what someone earns: pay minus the standard deduction, before anything else.
const bracketOf = (status, pay) => { const i = TAX2026.brackets[status].findIndex(top => Math.max(0, pay - TAX2026.standard[status]) <= top); return Math.round(TAX2026.rates[i < 0 ? 6 : i] * 100); };
pageAsks['tax-harvester'] = {
  foo: 'read', intro: 'One quick question, so I can tell you what a loss would save.', doneLabel: 'See my losses', show: '#harv-bracket-wrap',
  known: () => harvestRates() !== null || !computePortfolio().taxLots.some(l => l.pnl < 0),   // nothing at a loss: nothing to ask about yet
  now: () => ({ bracket: document.getElementById('harv-bracket').value || undefined }),
  save(a) { const v = a.bracket === 'help' ? a.pay > 0 && a.status && bracketOf(a.status, a.pay) : a.bracket; if (v) rememberInput('harv-bracket', v); },
  steps: [
    { id: 'bracket', type: 'choice', q: 'What’s your federal tax bracket?', opts: () => [...TAX2026.rates.map(r => [Math.round(r * 100), `${Math.round(r * 100)}%`]), ['help', 'I’m not sure']] },
    { id: 'status', type: 'choice', lead: 'No problem, two more and I’ll work it out.', when: a => a.bracket === 'help', q: 'How do you file your taxes?', opts: filings },
    { id: 'pay', type: 'money', when: a => a.bracket === 'help', need: 'Type an amount above 0. A rough number is fine.', q: 'About how much do you earn in a year?', hint: a => a.status === 'mfj' ? 'Before taxes, for both of you.' : 'Before taxes.' }
  ]
};

// How fast things could grow, in the numbers the page works with: dividends, then prices.
const DRIP_GROWTH = { slow: ['3', '4'], usual: ['5', '6.5'], fast: ['7', '9'] };
const allSheltered = () => { const lots = computePortfolio().selectedOpen.flatMap(h => h.lots); return lots.length > 0 && lots.every(l => !isTaxable(l.account)); };
const putDrip = (id, key, v) => { rememberInput(id, v); state[key] = String(v); };
pageAsks['drip-sim'] = {
  foo: 'garden', intro: 'Let’s see what your dividends could grow into.', doneLabel: 'See it grow', show: '#drip-results .stats',
  known: () => ['dripYears', 'dripDivGrowth', 'dripPriceGrowth', 'dripTaxRate'].some(k => given(state[k]) && state[k] !== ''),
  now: () => ({ years: state.dripYears, tax: state.dripTaxRate, growth: Object.keys(DRIP_GROWTH).find(k => DRIP_GROWTH[k][0] === state.dripDivGrowth && DRIP_GROWTH[k][1] === state.dripPriceGrowth) }),
  save(a) {
    if (a.years) putDrip('drip-years', 'dripYears', a.years);
    if (a.years && allSheltered()) putDrip('drip-tax-rate', 'dripTaxRate', '0'); else if (a.tax) putDrip('drip-tax-rate', 'dripTaxRate', a.tax);
    if (a.growth) { putDrip('drip-div-growth', 'dripDivGrowth', DRIP_GROWTH[a.growth][0]); putDrip('drip-price-growth', 'dripPriceGrowth', DRIP_GROWTH[a.growth][1]); }
  },
  steps: [
    { id: 'years', type: 'choice', q: 'How far ahead should we look?', opts: [['3', '3 years'], ['5', '5 years'], ['10', '10 years'], ['15', '15 years'], ['20', '20 years']] },
    { id: 'tax', type: 'choice', when: () => !allSheltered(), q: 'Where do you keep these stocks?', opts: [['0', 'In a retirement account', 'An IRA or a 401(k): no tax on dividends each year'], ['15', 'In a regular account', 'Most people pay 15% on dividends'], ['20', 'In a regular account, with a high income', 'The highest earners pay 20%']] },
    { id: 'growth', type: 'choice', q: 'How fast do you think things will grow?', hint: 'Nobody knows. Pick one to start with. You can change it any time.',
      opts: Object.entries({ slow: 'Slower than usual', usual: 'About as usual', fast: 'Faster than usual' }).map(([k, t]) => [k, t, `Prices up ${DRIP_GROWTH[k][1]}% a year, dividends ${DRIP_GROWTH[k][0]}%`]) }
  ]
};

pageAsks['mc-lab'] = {
  foo: 'crystal', intro: 'Nobody can see the future. But we can try 5,000 of them.', doneLabel: 'Show me', show: '#mcl-results .stats',
  known: () => ['mcl-start', 'mcl-monthly', 'mcl-horizon', 'mcl-goal'].some(id => id in state.prefInputs),
  now: () => ({ start: asNumber('mcl-start'), monthly: asNumber('mcl-monthly'), years: asNumber('mcl-horizon'), goal: asNumber('mcl-goal') }),
  save(a) {
    // The value of their portfolio isn't written down: the page keeps following it.
    if (a.start > 0 && a.start !== folioWorth()) { rememberInput('mcl-start', a.start); typedValue.add('mcl-start'); }
    if (given(a.monthly)) rememberInput('mcl-monthly', a.monthly); if (a.years) rememberInput('mcl-horizon', a.years); if (given(a.goal)) rememberInput('mcl-goal', a.goal || '');
  },
  steps: [
    { id: 'start', type: 'money', need: 'Type an amount above 0.', q: 'How much are you starting with?', chips: folioChip },
    { id: 'monthly', type: 'money', q: 'How much could you add each month?', hint: 'Leave it blank if nothing.', chips: [[100, '$100'], [250, '$250'], [500, '$500'], [1000, '$1,000']] },
    { id: 'years', type: 'num', lead: a => a.monthly > 0 ? `That’s ${usd0(a.monthly * 12)} a year.` : '', q: 'How long can you leave it?', min: 3, max: 30, unit: 'years', chips: [5, 10, 15, 20, 30] },
    { id: 'goal', type: 'money', lead: a => `That takes us to ${Number(TODAY_STR.slice(0, 4)) + a.years}.`, q: 'Is there an amount you’d like to reach?', hint: 'A house, college, a comfortable retirement. Leave it blank if you’re just curious.', chips: [[100000, '$100,000'], [250000, '$250,000'], [500000, '$500,000'], [1000000, '$1 million']] }
  ]
};
