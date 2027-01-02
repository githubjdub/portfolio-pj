// --- TAXES PAGE: plain questions on the left, one result that stays in view. The math is in tax.js. ---
const TX_NEXT = TAX_YEAR + 1;
const FILING = {
  single: ['Single', 'Unmarried, or legally separated.'],
  mfj: ['Married, filing together', 'One return for both of you. Usually the lowest tax.'],
  mfs: ['Married, filing separately', 'Each of you files alone. Rarely lower, and some tax breaks are lost.'],
  hoh: ['Head of household', 'Unmarried, and you paid over half the cost of a home for a child or relative.']
};
const TX_FIELDS = {
  wages: ['Pay before taxes', 'Box 1 on your W-2, or the year-to-date total on your last pay stub.'],
  spouseWages: ['Your spouse’s pay before taxes', 'Box 1 on their W-2.'],
  withheld: ['Federal tax already taken out', 'Box 2 on your W-2, or “federal” on your last pay stub.'],
  stateWithheld: ['State tax already taken out', 'Box 17 on your W-2.'],
  ordDiv: ['Dividends', 'Most are taxed at the lower rate, so we use it for all of them.'],
  stGain: ['Short-term gain or loss', 'Sold within a year of buying. A gain is taxed like pay.'],
  ltGain: ['Long-term gain or loss', 'Held longer than a year. A gain is taxed at 0%, 15% or 20%.'],
  kids: ['Children under 17', 'With a Social Security number. Up to $2,200 off your tax for each.'],
  otherDeps: ['Other dependents', 'Older children, students or relatives you support. $500 off for each.'],
  interest: ['Interest', 'From banks and bonds. Box 1 on form 1099-INT.'],
  seProfit: ['Profit from your side job or business', 'What it brought in, minus what it cost you.'],
  estimated: ['Quarterly payments to the IRS', `All of them for ${TAX_YEAR}, including one made in January ${TX_NEXT}.`],
  stateEstimated: ['Quarterly payments to your state', `All of them for ${TAX_YEAR}.`],
  lossCarry: [`Losses left over from ${TAX_YEAR - 1}`, 'The amount carried over on last year’s Schedule D.'],
  mortgageInt: ['Mortgage interest', 'Box 1 on form 1098.'],
  salt: ['State, local and property tax', 'Up to $40,400 counts.'],
  charity: ['Gifts to charity', 'Cash gifts. Up to $1,000 ($2,000 filing together) counts even with the standard deduction.'],
  medical: ['Medical and dental costs', 'Only the part above 7.5% of your income counts.'],
  ira: ['Money you put into a traditional IRA', 'Counts if you have no retirement plan at work, or your income is under the IRS limit.'],
  hsa: ['Money you put into an HSA yourself', 'Not what came out of your paycheck. That’s already left out of your pay.'],
  studentLoan: ['Student loan interest', 'Form 1098-E. Up to $2,500. The limit for higher incomes isn’t applied here.'],
  tips: ['Tips', 'Already in your pay. Up to $25,000 of them isn’t taxed.'],
  overtime: ['Extra pay for overtime', 'Only the “half” in time-and-a-half. Up to $12,500 ($25,000 filing together) isn’t taxed.'],
  carInterest: ['Car loan interest', 'For a new car assembled in the US and bought after 2024. Up to $10,000.'],
  retirement: ['Withdrawals from an IRA, 401(k) or pension', 'The taxable amount, box 2a on form 1099-R. Roth money is usually tax-free.'],
  socialSecurity: ['Social Security', 'Box 5 on form SSA-1099. We work out how much of it is taxed.'],
  qualDiv: ['Dividends at the lower rate', 'Box 1b on form 1099-DIV (“qualified”). The rest is taxed like pay.'],
  otherIncome: ['Other income', 'Unemployment, prizes, gambling wins, jury duty.'],
  otherCredits: ['Credits you know you get', 'Education, child care and others, added up.']
};
const TX_CHECKS = {
  you65: `I was born before January 2, ${TAX_YEAR - 64}`, youBlind: 'I’m legally blind',
  sp65: `My spouse was born before January 2, ${TAX_YEAR - 64}`, spBlind: 'My spouse is legally blind'
};
// Questions most people can skip. Each opens from its own button.
const TX_MORE = [
  ['family', 'Kids or dependents', ['kids', 'otherDeps']],
  ['interest', 'Bank interest', ['interest']],
  ['business', 'Side job or business', ['seProfit']],
  ['lastyear', `Losses from ${TAX_YEAR - 1}`, ['lossCarry']],
  ['quarterly', 'Quarterly tax payments', ['estimated', 'stateEstimated']],
  ['home', 'Home, charity or medical costs', ['mortgageInt', 'salt', 'charity', 'medical']],
  ['saving', 'IRA or HSA', ['ira', 'hsa']],
  ['student', 'Student loan', ['studentLoan']],
  ['work', 'Tips, overtime or a car loan', ['tips', 'overtime', 'carInterest']],
  ['age', '65 or older, or blind', ['you65', 'youBlind', 'sp65', 'spBlind']],
  ['retired', 'Retirement income', ['retirement', 'socialSecurity']],
  ['dividends', 'Dividends taxed like pay', ['qualDiv']],
  ['other', 'Other income', ['otherIncome']],
  ['credits', 'Other credits', ['otherCredits']]
];

let txFacts = null;      // what Folio counted
let txBefore = null;     // the result before the answer being given, to say what it changed
const txSign = {};       // Gain or Loss picked while the amount is still empty
const txHas = (v) => Boolean(v) && Number(v) !== 0;
const txOpen = (r, [id, , fields]) => r.more.includes(id) || fields.some(k => txHas(r[k]));
const taxedState = (r) => Boolean(STATE_TAX_2026[r.state]) && !STATE_TAX_2026[r.state].none;
const usesFolio = (r, key) => TX_FOLIO.includes(key) && (r[key] === null || r[key] === undefined);
const amountOf = (r, key) => usesFolio(r, key) ? txFacts[key] : r[key];
const amountText = (v) => { if (v === '' || v === null || v === undefined) return ''; const n = Math.round(Math.abs(Number(v) || 0) * 100) / 100; return n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
const signOf = (r, key) => Math.sign(Number(amountOf(r, key)) || 0) || txSign[key] || 1;
// "35,000", "$35,000.50", "-35000" and "(35,000)" all read as amounts. Empty stays empty.
function readAmount(text) {
  const n = parseFloat(String(text).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : null;
}
const isMinus = (text) => /^\s*\$?\s*[-−–(]/.test(text);

function renderTaxEstimator() {
  txFacts = folioTaxFacts();
  // Live price updates re-render the page; don't rebuild the questions while someone is answering them.
  if (!document.getElementById('tx-form').contains(document.activeElement)) { txBefore = null; drawTaxForm(); }
  drawTaxResult();
  drawTaxFrom();
}

const txSource = (r, key) => usesFolio(r, key)
  ? '<span class="is-folio">From Folio</span>'
  : `<button type="button" data-tx-folio="${key}" class="fx-link">Use Folio’s ${txFacts[key] < 0 ? '−' : ''}${fmtUSD0(Math.abs(txFacts[key]))}</button>`;
const txRow = (key, label, help, control) => `<div class="tx-row"><label for="tx-${key}"><b>${escapeHtml(label)}</b><small id="tx-${key}-help">${escapeHtml(help)}</small></label><div class="tx-in">${control}</div></div>`;
function txAmount(r, key, signed = false) {
  const [label, help] = TX_FIELDS[key], folio = TX_FOLIO.includes(key), up = signOf(r, key) > 0;
  const toggle = signed ? `<span class="fx-seg" role="group" aria-label="${escapeHtml(label)}">${[[1, 'Gain'], [-1, 'Loss']].map(([v, t]) => `<button type="button" data-tx-sign="${key}" value="${v}" aria-pressed="${(v > 0) === up}">${t}</button>`).join('')}</span>` : '';
  return txRow(key, label, help, `<div class="tx-line">${toggle}<span class="tx-money"><i aria-hidden="true">$</i><input id="tx-${key}" data-tx="${key}" ${signed ? 'data-signed' : ''} type="text" inputmode="decimal" autocomplete="off" value="${amountText(amountOf(r, key))}" placeholder="0" class="fx-input" aria-describedby="tx-${key}-help"></span></div>
    ${folio ? `<div id="tx-${key}-src" class="tx-src">${txSource(r, key)}</div>` : ''}`);
}
const txCount = (r, key) => txRow(key, ...TX_FIELDS[key], `<input id="tx-${key}" data-tx="${key}" type="number" inputmode="numeric" min="0" max="20" step="1" value="${r[key] || ''}" placeholder="0" class="fx-input tx-count" aria-describedby="tx-${key}-help">`);
const txCheck = (r, key) => `<label class="tx-check"><input id="tx-${key}" type="checkbox" data-tx="${key}" ${r[key] ? 'checked' : ''}> <span>${TX_CHECKS[key]}</span></label>`;
const txSelect = (key, label, help, options) => txRow(key, label, help, `<select id="tx-${key}" data-tx="${key}" class="fx-input" aria-describedby="tx-${key}-help">${options}</select>`);

function drawTaxForm() {
  const r = taxReturnState(), joint = r.status === 'mfj';
  const states = Object.entries(US_STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => `<option value="${c}" ${r.state === c ? 'selected' : ''}>${escapeHtml(n)}</option>`).join('');
  const nSales = new Set(txFacts.sales.map(s => `${s.ticker} ${s.sold} ${s.account}`)).size, nDivs = txFacts.divs.length;
  const counted = [nSales && `${fmtCount(nSales)} ${nSales === 1 ? 'sale' : 'sales'}`, nDivs && `${fmtCount(nDivs)} dividend ${nDivs === 1 ? 'payment' : 'payments'}`].filter(Boolean).join(' and ');
  const show = (key) => key === 'kids' || key === 'otherDeps' ? txCount(r, key) : TX_CHECKS[key] ? (key.startsWith('sp') && !joint ? '' : txCheck(r, key)) : key === 'stateEstimated' && !taxedState(r) ? '' : txAmount(r, key);
  document.getElementById('tx-form').innerHTML = `
    <section class="tx-sec"><h3 class="sec-title">You</h3>
      ${txSelect('status', 'How you file', FILING[r.status][1], Object.entries(FILING).map(([k, [name]]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${escapeHtml(name)}</option>`).join(''))}
      ${txSelect('state', 'Where you live', `Your state on December 31, ${TAX_YEAR}. Moved this year? Pick the one you lived in longest.`, `<option value="">Pick your state</option>${states}`)}
    </section>
    <section class="tx-sec"><h3 class="sec-title">Your pay in ${TAX_YEAR}</h3>
      ${txAmount(r, 'wages')}${joint ? txAmount(r, 'spouseWages') : ''}${txAmount(r, 'withheld')}${taxedState(r) ? txAmount(r, 'stateWithheld') : ''}
    </section>
    <section class="tx-sec"><h3 class="sec-title">Your investments in ${TAX_YEAR}</h3>
      <p class="tx-lead">${counted ? `Folio counted ${counted} in your taxable accounts. <button type="button" data-tx-open="tx-from" class="fx-link">See them</button>` : `Folio has no sales or dividends for ${TAX_YEAR} in your taxable accounts.`} Own anything elsewhere? Type your totals.</p>
      ${txAmount(r, 'ordDiv')}${txAmount(r, 'stGain', true)}${txAmount(r, 'ltGain', true)}
      <div id="tx-loss"></div>
    </section>
    <section class="tx-sec"><h3 class="sec-title">Did any of these apply in ${TAX_YEAR}?</h3>
      <p class="tx-lead">Tap the ones that do and skip the rest.</p>
      <div class="tx-picks">${TX_MORE.map(g => `<button type="button" data-tx-more="${g[0]}" aria-pressed="${txOpen(r, g)}">${escapeHtml(g[1])}</button>`).join('')}</div>
      ${TX_MORE.filter(g => txOpen(r, g)).map(([id, , fields]) => `<div class="tx-group" id="tx-group-${id}">${fields.map(show).join('')}<div id="tx-note-${id}"></div></div>`).join('')}
    </section>`;
}

const txMinus = (v) => `${v < -0.5 ? '−' : ''}${fmtUSD0(Math.abs(v))}`;
// Where the year's losses go: gains first, then up to $3,000 of other income, then next year.
function txLossNote(r, L) {
  const { total, cancels, income, next, limit } = L.loss;
  if (!(total >= 0.5)) return '';
  const saved = lossSaving(r, txFacts), gains = [L.stGain > 0 && 'short-term', L.ltGain > 0 && 'long-term'].filter(Boolean);
  const row = (v, text, small = '') => v >= 0.5 ? `<li><b>${fmtUSD0(v)}</b><span>${text}${small ? `<small>${small}</small>` : ''}</span></li>` : '';
  const earns = L.totalIncome - L.capital - L.ordDiv > 0;
  return `<div class="tx-loss"><h4>Where your ${fmtUSD0(total)} loss goes</h4><ul>
    ${row(cancels, `cancels your ${gains.length === 1 ? `${gains[0]} ` : ''}gains`)}
    ${row(income, `comes off the rest of your ${TAX_YEAR} income`, income >= limit - 0.5 ? `The most the IRS allows in one year${limit < 3000 ? ' when you file separately' : ''}.` : '')}
    ${row(next, `carries over to ${TX_NEXT}`, `Use it against gains then, or against more gains this year. It lasts until it’s used up.`)}
    </ul><p>${saved >= 0.5 ? `It takes <b>${fmtUSD0(saved)}</b> off your ${TAX_YEAR} federal tax.` : earns ? 'It doesn’t change this year’s federal tax.' : 'Add your pay above to see what it saves you this year.'}</p></div>`;
}

// "$360 less to pay": what the last answer changed.
function txMoved(now) {
  const d = txBefore === null ? 0 : now - txBefore;
  if (Math.abs(d) < 0.5) return '';
  const amt = fmtUSD0(Math.abs(d)), good = d > 0;
  const words = Math.max(now, txBefore) < 0.5 ? `${good ? 'less' : 'more'} to pay` : Math.min(now, txBefore) > -0.5 ? `${good ? 'more' : 'less'} back` : good ? 'better than before' : 'worse than before';
  return `<p class="tx-moved${good ? ' is-good' : ''}">${amt} ${words}</p>`;
}

function drawTaxResult() {
  const r = taxReturnState(), L = computeReturn(r, txFacts), owes = L.result < -0.5, back = L.result > 0.5;
  const say = back ? 'You’d get back about' : owes ? 'You’d owe about' : 'You’d owe', amount = fmtUSD0(Math.abs(L.result));
  const file = fullDate(TAX_DATES.file), moved = txMoved(L.result);
  const paid = L.withheld + L.estimated, tax = L.tax + L.seTax + L.niit + L.addlMedicare, credits = L.childCreditUsed + L.otherCredits + L.actc;
  const onlyInvesting = L.totalIncome - L.capital - L.ordDiv <= 0;
  const line = (label, v, cls = '') => `<div${cls ? ` class="${cls}"` : ''}><dt>${label}</dt><dd>${txMinus(v)}</dd></div>`;
  const place = L.state ? escapeHtml(US_STATES[L.state]) : '';
  document.getElementById('tx-bar').innerHTML = `<span class="tx-year">${TAX_YEAR}</span><span>${say} <b>${amount}</b></span>${moved}`;
  document.getElementById('tx-result').innerHTML = `
    <div class="tx-top"><span class="tx-year">Tax year ${TAX_YEAR}</span><span>${escapeHtml(FILING[r.status][0].replace(/^Married, /, ''))}${place ? `, ${place}` : ''}</span></div>
    <p class="tx-say">${say}</p><p class="tx-big">${amount}</p>
    <p class="tx-when">${back ? `File by ${file} to get it` : owes ? `Pay by ${file}` : `File by ${file}`}</p>${moved}
    ${onlyInvesting ? '<p class="tx-hint">That’s your investments alone. Add your pay to see the full result.</p>' : ''}
    <dl>
      ${line('Pay and other income', L.totalIncome - L.capital)}
      ${Math.abs(L.capital) >= 0.5 ? line(L.capital < 0 ? 'Loss from selling' : 'Gain from selling', L.capital) : ''}
      ${L.adjustments ? line('IRA, HSA and similar', -L.adjustments) : ''}
      ${line(L.itemizes ? 'Itemized deductions' : 'Standard deduction', -L.deduction)}
      ${L.extraDeductions ? line('Other deductions', -L.extraDeductions) : ''}
      ${line('Income that’s taxed', L.taxable, 'is-line')}
      ${line(`Federal tax${L.effective > 0 ? ` <small>${(L.effective * 100).toFixed(1)}% of income</small>` : ''}`, tax)}
      ${credits ? line('Credits', -credits) : ''}
      ${line('Already paid', -paid)}
      ${line(back ? 'You’d get back' : 'You’d owe', Math.abs(L.result), 'is-line is-total')}
      ${L.state && !L.stateNone ? line(`${place}${L.stateResult >= 0 ? ' refund' : ', you’d owe'}`, Math.abs(L.stateResult), 'is-line') : ''}
    </dl>
    ${L.state ? (L.stateNone ? `<p class="tx-hint">${place} has no state income tax.</p>` : '') : '<button type="button" data-tx-focus="tx-state" class="fx-link">Pick your state to add its tax</button>'}
    <button type="button" data-tx-open="tx-lines" class="fx-link">See every line</button>`;
  const put = (id, html) => { const el = document.getElementById(id); if (el && el.innerHTML !== html) el.innerHTML = html; };
  put('tx-loss', txLossNote(r, L));
  put('tx-note-family', L.childCredit ? `<p class="tx-note">Worth ${fmtUSD0(L.childCreditUsed + L.actc)} off your ${TAX_YEAR} tax.</p>` : '');
  put('tx-note-home', `<p class="tx-note">${L.itemizes ? `These add up to ${fmtUSD0(L.itemized)}, more than the ${fmtUSD0(L.standard)} standard deduction, so we use them.` : `Everyone gets a ${fmtUSD0(L.standard)} standard deduction. These help once they add up to more${L.itemized ? ` (${fmtUSD0(L.itemized)} so far)` : ''}.`}</p>`);
  put('tx-note-work', r.status === 'mfs' ? '<p class="tx-note">The tips and overtime breaks aren’t available when you file separately.</p>' : '');
  drawTaxHelp(r, L);
  document.getElementById('tx-lines-body').innerHTML = txLines(r, L);
}

// --- Under the questions: ways to pay less, dates, and where every number comes from ---
const dayOf = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const plusDays = (iso, n) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
const daysTo = (d) => Math.round((new Date(`${d}T12:00:00Z`) - new Date(`${TODAY_STR}T12:00:00Z`)) / 864e5);
const daysLeft = (n) => n <= 0 ? 'Today' : `${n} ${n === 1 ? 'day' : 'days'} left`;
// The last day of the year the US market is open: a sale after it counts for the next tax year.
function lastMarketDay(year) {
  const closed = getUSMarketHolidays(year);
  let d = `${year}-12-31`;
  while ([0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay()) || closed.has(d)) d = plusDays(d, -1);
  return d;
}
function drawTaxHelp(r, L) {
  const running = TODAY_STR.startsWith(String(TAX_YEAR));
  const marginal = marginalRate(r, txFacts), earns = L.totalIncome - L.capital - L.ordDiv > 0, tips = [];
  const room = Math.min(TAX2026.cg0[r.status] - L.taxable, txFacts.unsoldLong), all = room >= txFacts.unsoldLong - 1;
  if (running && txFacts.unsoldLoss > 100 && L.loss.next < 0.5) tips.push(`You have ${fmtUSD0(txFacts.unsoldLoss)} of losses you haven’t sold. Selling by ${dayOf(lastMarketDay(TAX_YEAR))} would cancel gains first, then up to ${fmtUSD0(L.loss.limit)} of other income. <button type="button" data-page="gains" data-at="gl-loss" class="fx-link">See which ones</button>`);
  if (running && earns && !L.loss.next && room > 500 && L.capital >= 0) tips.push(`${all ? `Your ${fmtUSD0(txFacts.unsoldLong)}` : `About ${fmtUSD0(room)} of your ${fmtUSD0(txFacts.unsoldLong)}`} in long-term gains you haven’t sold would be taxed at 0% if you sold in ${TAX_YEAR}.`);
  if (TODAY_STR <= TAX_DATES.file && marginal > 0.099 && r.status !== 'mfs') tips.push(`Each $1,000 you put into a traditional IRA by ${dayOf(TAX_DATES.file)} would cut this bill by about ${fmtUSD0(marginal * 1000)}, if you’re allowed to deduct it.`);
  if (L.result <= -1000) tips.push(`Owing $1,000 or more can add a penalty, unless what you paid covers 90% of this year’s tax or 100% of last year’s (110% if you made over $150,000).${TODAY_STR <= TAX_DATES.quarterly ? ` A payment by ${dayOf(TAX_DATES.quarterly)} can shrink it.` : ''}`);
  if (L.at0 >= 1) tips.push(`${fmtUSD0(L.at0)} of your dividends and long-term gains is taxed at 0%.`);
  if (L.state && L.stateTax > 0 && !txHas(r.salt) && L.stateTax + (Number(r.mortgageInt) || 0) + (Number(r.charity) || 0) > L.standard) tips.push(`Your ${escapeHtml(US_STATES[L.state])} income tax can count as a deduction. Add it under “Home, charity or medical costs” to see if it helps.`);
  const dates = [
    [lastMarketDay(TAX_YEAR), `Last day to sell at a loss for ${TAX_YEAR}`],
    [TAX_DATES.quarterly, `Last quarterly payment for ${TAX_YEAR}, if you make them`],
    [`${TX_NEXT}-02-28`, 'Your W-2 and your broker’s 1099 arrive. Use their numbers in place of ours', `February ${TX_NEXT}`],
    [TAX_DATES.file, `File your ${TAX_YEAR} return and pay. Also the last day to put ${TAX_YEAR} money into an IRA or HSA`],
    [TAX_DATES.extended, 'Last day to file if you asked for more time. Any payment is still due in April']
  ].filter(([d]) => d >= TODAY_STR);
  const left = dates.length ? daysTo(dates[0][0]) : 99;
  document.getElementById('tx-help').innerHTML = `
    ${tips.length ? `<section><h3 class="sec-title">Good to know</h3><ul class="tx-tips">${tips.slice(0, 4).map(t => `<li>${t}</li>`).join('')}</ul></section>` : ''}
    ${dates.length ? `<section><h3 class="sec-title">Dates for your ${TAX_YEAR} taxes</h3><ol class="tx-dates">${dates.map(([d, what, when], i) => `<li><b>${when || dayOf(d)}</b><span>${what}.${!i && !when && left <= 60 ? ` <em>${daysLeft(left)}</em>` : ''}</span></li>`).join('')}</ol></section>` : ''}`;
}

// A loss may not count yet when more of the same stock was bought within 30 days (a "wash sale").
function boughtAround(sale, buys, open) {
  const from = plusDays(sale.sold, -30), to = plusDays(sale.sold, 30);
  return buys.find(b => b.ticker === sale.ticker && b.date > sale.sold && b.date <= to)?.date
    || open.find(l => l.ticker === sale.ticker && l.date >= from && l.date <= sale.sold)?.date || null;
}
function saleRows(sales) {
  const open = computePortfolio(null, 'all').openLots;
  const buys = viewTransactions('all').filter(t => t.action !== 'Sell' && t.ticker && t.date).map(t => ({ ticker: t.ticker.toUpperCase().trim(), date: t.date }));
  return [...sales].sort((a, b) => b.sold.localeCompare(a.sold) || a.ticker.localeCompare(b.ticker)).map(s => ({ ...s, wash: s.gain < -0.005 ? boughtAround(s, buys, open) : null }));
}
const txSigned = (v) => `<b class="${v > 0.005 ? 'fx-up' : v < -0.005 ? 'fx-down' : ''}">${v > 0.005 ? '+' : v < -0.005 ? '−' : ''}${fmtUSD(Math.abs(v))}</b>`;
// One row for each purchase that was sold, here and on Gains & losses. What's missing can be added from its own place in the row.
function saleTable(sales) {
  const bought = (s) => s.missing && !s.noCost ? 'Not in Folio' : s.dateUnknown ? `<button type="button" data-fix-date="${escapeHtml(String(s.buyId))}" class="fx-link">Add the date</button>` : fullDate(s.bought);
  const made = (s) => s.noCost ? addCostHtml(s.ticker) : s.missing ? '<button type="button" data-page="transactions" class="fx-link">Add the purchase</button>' : `${txSigned(s.gain)}<small>${s.long ? 'Long-term' : 'Short-term'}</small>`;
  return `<div class="overflow-x-auto pl-box"><table class="tx-table pl"><thead><tr><th>Sold</th><th>Bought</th><th class="is-num">Sold for</th><th class="is-num">Paid</th><th class="is-num">Gain or loss</th></tr></thead><tbody>
      ${sales.map(s => `<tr><td class="pl-a"><b>${escapeHtml(s.ticker)}</b> <span>${fmtNum(s.shares)} on ${fullDate(s.sold)}</span></td><td class="pl-f" data-l="Bought">${bought(s)}</td><td class="pl-f is-num" data-l="Sold for">${fmtUSD(s.proceeds)}</td><td class="${s.missing ? 'pl-gone' : 'pl-f'} is-num" data-l="Paid">${s.missing ? '–' : fmtUSD(s.basis)}</td>
        <td class="pl-b is-num">${made(s)}</td></tr>${s.wash ? `<tr class="is-note"><td colspan="5">You also bought ${escapeHtml(s.ticker)} on ${fullDate(s.wash)}, within 30 days of this sale. The IRS may make you wait to use this loss (a “wash sale”).</td></tr>` : ''}`).join('')}</tbody></table></div>`;
}
function txDividendRows() {
  const by = {};
  txFacts.divs.forEach(d => { const x = (by[d.ticker] ||= { ticker: d.ticker, n: 0, total: 0, estimated: false }); x.n++; x.total += d.taxable; x.estimated ||= d.estimated; });
  return Object.values(by).sort((a, b) => b.total - a.total);
}
function drawTaxFrom() {
  const box = document.getElementById('tx-from'), sales = saleRows(txFacts.sales), divs = txDividendRows();
  box.classList.toggle('hidden', !sales.length && !divs.length);
  document.getElementById('tx-from-body').innerHTML = `
    <div class="tx-from-top"><p class="tx-lead">From your taxable accounts. When your broker’s 1099 arrives, go by its numbers: it’s what the IRS sees.</p><button type="button" id="btn-tx-csv" class="btn">Download as a spreadsheet</button></div>
    ${sales.length ? saleTable(sales) : ''}
    ${divs.length ? `<div class="overflow-x-auto"><table class="tx-table"><thead><tr><th>Dividends</th><th>Payments</th><th class="is-num">Total</th></tr></thead><tbody>
      ${divs.map(d => `<tr><td><b>${escapeHtml(d.ticker)}</b></td><td>${d.n}${d.estimated ? ' <span>(estimated)</span>' : ''}</td><td class="is-num"><b>${fmtUSD(d.total)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}`;
}
const n2 = (v) => v === null ? '' : v.toFixed(2);
// A sale in a spreadsheet: stock, shares, bought, sold, sold for, cost, gain or loss, how long it was held. And what to know about it.
const saleCells = (s) => [s.ticker, +s.shares.toFixed(6), s.missing || s.dateUnknown ? '' : s.bought, s.sold, n2(s.proceeds), n2(s.basis), s.missing ? '' : n2(s.gain), s.missing ? '' : s.long ? 'Long-term' : 'Short-term'];
const saleWhy = (s) => s.noCost ? 'What you paid isn’t known' : s.missing ? 'No purchase in Folio' : s.wash ? `Possible wash sale: also bought ${s.wash}` : '';
function downloadTaxCsv() {
  downloadCsv(`folio-${TAX_YEAR}-taxes.csv`, ['Type', 'Stock', 'Shares', 'Bought', 'Sold or paid', 'Sold for', 'Cost', 'Gain or loss', 'Held', 'Dividend', 'Note'], [
    ...saleRows(txFacts.sales).map(s => ['Sale', ...saleCells(s), '', saleWhy(s)]),
    ...[...txFacts.divs].sort((a, b) => a.payDate.localeCompare(b.payDate)).map(d => ['Dividend', d.ticker, +d.shares.toFixed(6), '', d.payDate, '', '', '', '', n2(d.taxable), d.estimated ? 'Estimated' : ''])
  ]);
}

// Every step of the math, for anyone who wants to check it.
function txLines(r, L) {
  const row = (label, v, strong) => `<tr${strong ? ' class="is-strong"' : ''}><td>${label}</td><td class="is-num">${txMinus(v)}</td></tr>`;
  const some = (label, v, strong) => Math.abs(v) >= 0.5 ? row(label, v, strong) : '';
  const tops = TAX2026.brackets[r.status], S = STATE_TAX_2026[L.state], place = L.state ? escapeHtml(US_STATES[L.state]) : '';
  // Where the ordinary taxable income falls in the brackets (filled = income taxed at that rate).
  const bands = TAX2026.rates.map((rate, i) => { const low = i ? tops[i - 1] : 0, high = i < tops.length ? tops[i] : null; return { rate, low, high, inBand: Math.max(0, Math.min(L.ordinaryTaxable, high ?? Infinity) - low) }; })
    .filter((b, i) => b.inBand > 0 || i < 3);
  const stateNotes = [S?.note && escapeHtml(S.note), L.stateSplit && 'You two pay less filing separately on the same state return, so that’s what we used.', L.state && !L.stateNone && 'Uses the state’s standard deduction and exemptions. Itemized state deductions, credits for low incomes and part-year moves aren’t included.'].filter(Boolean);
  return `<div class="tx-two">
    <table class="tx-table"><caption>Federal, ${TAX_YEAR}</caption><tbody>
      ${row('Pay', L.wages)}${some('Interest', L.interest)}${some('Dividends', L.ordDiv)}${some('Retirement withdrawals', L.retirement)}${some('Social Security that’s taxed', L.taxableSs)}
      ${some(L.capital < 0 ? 'Loss from selling' : 'Gain from selling', L.capital)}${some('Business and other income', L.seProfit + L.otherIncome)}${row('Total income', L.totalIncome, true)}
      ${some('IRA, HSA, student loan and half of self-employment tax', -L.adjustments)}${L.adjustments ? row('Adjusted gross income', L.agi, true) : ''}
      ${row(L.itemizes ? 'Itemized deductions' : 'Standard deduction', -L.deduction)}${some('Senior, tips, overtime, car loan and charity', -L.extraDeductions)}${row('Income that’s taxed', L.taxable, true)}
      ${row('Tax on it', L.tax)}${some('Self-employment tax', L.seTax)}${some('Extra 3.8% on investment income', L.niit)}${some('Extra Medicare tax', L.addlMedicare)}${some('Credits', -(L.childCreditUsed + L.otherCredits))}${row('Total tax', L.totalTax, true)}
      ${row('Taken out of your pay', -L.withheld)}${some('Quarterly payments', -L.estimated)}${some('Child credit paid to you', -L.actc)}${row(L.result > 0.5 ? 'You’d get back' : 'You’d owe', Math.abs(L.result), true)}
    </tbody></table>
    <div class="tx-side">
      <section><h4>Your tax brackets</h4><p class="tx-lead">Only the part inside each bracket is taxed at its rate. Your next dollar of pay would be taxed at ${(marginalRate(r, txFacts) * 100).toFixed(1).replace('.0', '')}%.${L.at0 + L.at15 + L.at20 >= 1 ? ` Dividends and long-term gains have their own rates: ${[[L.at0, '0%'], [L.at15, '15%'], [L.at20, '20%']].filter(([v]) => v >= 1).map(([v, p]) => `${fmtUSD0(v)} at ${p}`).join(', ')}.` : ''}</p>
        <div class="tx-bands">${bands.map(b => `<div><b>${Math.round(b.rate * 100)}%</b><i><u style="width:${(Math.min(1, b.inBand / ((b.high ?? b.low + b.inBand) - b.low)) * 100).toFixed(1)}%"></u></i><span>${b.inBand ? fmtUSD0(b.inBand) : '–'}</span></div>`).join('')}</div></section>
      ${L.state && !L.stateNone ? `<table class="tx-table"><caption>${place}, ${TAX_YEAR}</caption><tbody>${row('Income the state taxes', L.stateTaxable)}${row('State income tax', L.stateTax, true)}${row('Already paid', -L.statePaid)}${row(L.stateResult >= 0 ? 'You’d get back' : 'You’d owe', Math.abs(L.stateResult), true)}</tbody></table>` : ''}
      ${stateNotes.length ? `<p class="tx-lead">${stateNotes.join(' ')}</p>` : ''}
    </div></div>`;
}

function bindTaxReturn() {
  const form = document.getElementById('tx-form'), $ = (id) => document.getElementById(id);
  const result = () => computeReturn(taxReturnState(), txFacts).result;
  let saveTimer = 0;
  const saveSoon = () => { markLocalEdit(); clearTimeout(saveTimer); saveTimer = setTimeout(() => StorageEngine.save(), 400); };
  // Every answer goes through here: remember the result before it, take it, and show what it changed.
  const answer = (take, { typing = false, redraw = false } = {}) => { if (!typing) txBefore = result(); take(taxReturnState()); saveSoon(); if (redraw) drawTaxForm(); drawTaxResult(); };
  const pressSign = (key, dir) => { txSign[key] = dir; form.querySelectorAll(`[data-tx-sign="${key}"]`).forEach(b => b.setAttribute('aria-pressed', String(Number(b.value) === dir))); };

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('focusin', (e) => { if (e.target.dataset.tx) txBefore = result(); });
  form.addEventListener('input', (e) => {
    const el = e.target, key = el.dataset.tx;
    if (!key || el.matches('select, [type="checkbox"]')) return;
    const n = readAmount(el.value), signed = el.hasAttribute('data-signed');
    if (signed && isMinus(el.value)) pressSign(key, -1);
    const dir = signed ? Number(form.querySelector(`[data-tx-sign="${key}"][aria-pressed="true"]`)?.value) || 1 : 1;
    answer(r => { r[key] = n === null ? (TX_FOLIO.includes(key) ? 0 : '') : dir * n; }, { typing: true });
    const src = $(`tx-${key}-src`);
    if (src && !src.querySelector('button')) src.innerHTML = txSource(taxReturnState(), key);
  });
  form.addEventListener('change', (e) => {
    const el = e.target, key = el.dataset.tx, id = el.id;
    if (!key) return;
    if (el.matches('select')) { const v = el.value; answer(r => { r[key] = v; }, { redraw: true }); $(id).focus({ preventScroll: true }); }
    else if (el.type === 'checkbox') answer(r => { r[key] = el.checked; });
    else if (el.type === 'text') el.value = amountText(taxReturnState()[key]);
  });
  $('panel-tax-estimator').addEventListener('click', (e) => {
    const at = (name) => e.target.closest(`[data-tx-${name}]`)?.getAttribute(`data-tx-${name}`);
    const sign = e.target.closest('[data-tx-sign]');
    if (sign) {
      const key = sign.dataset.txSign, dir = Number(sign.value), r = taxReturnState(), now = Number(amountOf(r, key)) || 0, box = $(`tx-${key}`);
      // Folio's own number isn't flipped: the box empties for the amount to be typed.
      if (now && Math.sign(now) !== dir) { answer(x => { x[key] = usesFolio(x, key) ? 0 : -now; }); if (!taxReturnState()[key]) box.value = ''; $(`tx-${key}-src`).innerHTML = txSource(taxReturnState(), key); }
      pressSign(key, dir); box.focus(); return;
    }
    const folio = at('folio');
    if (folio) { delete txSign[folio]; answer(r => { r[folio] = null; }, { redraw: true }); return; }
    const more = at('more');
    if (more) {
      const group = TX_MORE.find(g => g[0] === more), [id, label, fields] = group, r = taxReturnState();
      if (!txOpen(r, group)) { answer(x => { x.more.push(id); }, { redraw: true }); $(`tx-group-${id}`).querySelector('input')?.focus(); return; }
      // Closing one takes its answers out too, so nothing hidden is counted.
      const old = Object.fromEntries(fields.filter(k => txHas(r[k])).map(k => [k, r[k]]));
      answer(x => { x.more = x.more.filter(m => m !== id); fields.forEach(k => { delete x[k]; }); }, { redraw: true });
      form.querySelector(`[data-tx-more="${id}"]`).focus({ preventScroll: true });
      if (Object.keys(old).length) window.showToast(`${label}: answers removed.`, 'info', { label: 'Undo', run: () => answer(x => Object.assign(x, old), { redraw: true }) });
      return;
    }
    const open = at('open');
    if (open) { $(open).open = true; $(open).scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    const focus = at('focus');
    if (focus) return $(focus).focus();
    const tab = at('tab');
    if (tab) return window.switchTab(tab);
    if (e.target.closest('#btn-tx-csv')) downloadTaxCsv();
  });
  $('btn-tx-reset').addEventListener('click', () => {
    if (!window.confirm('Clear every answer and start over?')) return;
    state.taxReturn = null; Object.keys(txSign).forEach(k => delete txSign[k]); markLocalEdit(); StorageEngine.save(); askAgain('tax-estimator');
  });
  $('btn-tx-print').addEventListener('click', () => {
    // Paper gets everything unfolded, in dark ink.
    const shut = ['tx-from', 'tx-lines'].map($).filter(d => !d.open), page = document.documentElement, dark = page.classList.contains('dark');
    shut.forEach(d => { d.open = true; }); page.classList.remove('dark');
    window.addEventListener('afterprint', () => { shut.forEach(d => { d.open = false; }); page.classList.toggle('dark', dark); }, { once: true });
    window.print();
  });
}
