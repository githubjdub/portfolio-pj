// ---- What Foo asks the first time someone opens a page that needs a few answers (askFirst in src/app/10-steps.js) ----
const usd0 = (v) => fmtUSD0(v), given = (v) => v !== undefined && v !== null;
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
