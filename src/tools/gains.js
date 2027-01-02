// --- GAINS & LOSSES: what was sold from taxable accounts, split by how long it was held, and what isn't sold yet. ---
// The sales are the same ones as on the taxes page (computePortfolio, then saleRows and saleTable there), so the two always agree.
const GL = { year: '', term: 'all', rows: false, soon: false, loss: false };   // year: '' until one is picked, then '2026' or 'all'. rows, soon, loss: whether the whole list shows
const GL_ROWS = 25, GL_SOON = 5;
const GL_TERMS = [
  ['short', 'Short-term', 'Held a year or less', 'A gain is taxed like your pay.'],
  ['long', 'Long-term', 'Held longer than a year', 'A gain is taxed at 0%, 15% or 20%.']
];

// Gains and losses apart, for each length of time. A sale whose cost isn't known counts in neither.
function gainSums(sales) {
  const of = (list) => {
    const up = list.reduce((n, s) => n + Math.max(0, s.gain), 0), down = list.reduce((n, s) => n + Math.min(0, s.gain), 0);
    return { n: new Set(list.map(s => s.sellId)).size, up, down, net: up + down };
  };
  const known = sales.filter(s => !s.missing);
  return { ...of(known), short: of(known.filter(s => !s.long)), long: of(known.filter(s => s.long)) };
}
// A year's short-term and long-term results put together, in the order the IRS counts them: what's left to be taxed as each, what comes off other income, and what waits for the next year.
const lossLimit = () => TAX2026.capLossLimit[state.taxReturn?.status === 'mfs' ? 'mfs' : 'other'];   // half for a couple that files separately
function capitalBuckets(st, lt) {
  const out = { st: 0, lt: 0, deduct: 0, carry: 0 }, net = st + lt;
  if (st >= 0 && lt >= 0) return { ...out, st, lt };
  if (net >= 0) return st < 0 ? { ...out, lt: net } : { ...out, st: net };
  const deduct = Math.min(lossLimit(), -net); return { ...out, deduct, carry: -net - deduct };
}
// What a year's losses do to that year's tax.
function gainMeaning({ short, long }, year) {
  const b = capitalBuckets(short.net, long.net), some = (v) => v > 0.005;
  if (some(b.deduct)) return `Losses cancel gains first. Of the ${fmtUSD(b.deduct + b.carry)} left over, ${some(b.carry) ? `${fmtUSD(b.deduct)} can come off your other income for ${year} and ${fmtUSD(b.carry)} waits for the next year` : `all can come off your other income for ${year}`}.`;
  if (some(-short.net) && some(b.lt)) return `Your short-term loss cancels part of your long-term gain. That leaves ${fmtUSD(b.lt)} to be taxed at the long-term rate.`;
  if (some(-long.net) && some(b.st)) return `Your long-term loss cancels part of your short-term gain. That leaves ${fmtUSD(b.st)} to be taxed like your pay.`;
  return '';
}

function renderGains(pData = computePortfolio()) {
  const $ = (id) => document.getElementById(id), view = state.accountView, taxed = state.accounts.filter(a => isTaxable(a.id)), none = view === 'all' ? !taxed.length : !isTaxable(view);
  ['gl-open', 'gl-loss', 'gl-fine'].forEach(id => $(id).classList.toggle('hidden', none));
  blankNote('gl-sold', none ? {
    pic: 'quiet', title: view === 'all' ? 'Nothing to split here' : `Nothing to split in ${accountById(view).name}`, text: 'Selling inside a retirement account isn’t taxed, so how long you held something makes no difference there.',
    ...(view !== 'all' && taxed.length ? { label: 'Show all accounts', go: () => setAccountView('all') } : {})
  } : pData.sales.length ? null : { pic: 'sapling', title: 'Nothing sold yet', text: 'Once you log a sale, its gain or loss shows up here, split by how long you held it.', label: 'Log a trade', go: () => window.logTradeWindow() });
  if (none) return;
  if (pData.sales.length) drawSold(saleRows(pData.sales));
  drawUnsold(pData.taxLots); drawLosses(pData.taxLots); showPart('gl-loss');
  const first = { FIFO: 'The shares you bought first count as sold first.', LIFO: 'The shares you bought last count as sold first.', AVG: 'Each share costs the average of what you paid.' }[state.settings.accountingMethod || 'FIFO'];
  putHtml('gl-fine', `From your taxable accounts: selling inside an IRA, a 401(k) or another retirement account isn’t taxed, so it isn’t here. ${first} When your broker’s 1099 arrives, go by its numbers. An estimate, not tax advice.
    <span class="gl-links"><button type="button" data-page="tax-estimator" class="fx-link">Your ${TAX_YEAR} taxes</button></span>`);
}

function drawSold(sales) {
  const now = TODAY_STR.slice(0, 4), years = [...new Set(sales.map(s => s.sold.slice(0, 4)))].sort().reverse(), all = years.includes(now) ? years : [now, ...years].sort().reverse();
  if (GL.year !== 'all' && !all.includes(GL.year)) GL.year = years[0];   // the newest year with a sale in it, so January doesn't open on an empty page
  const whole = GL.year === 'all', list = whole ? sales : sales.filter(s => s.sold.startsWith(GL.year)), sum = gainSums(list), when = whole ? `since ${years.at(-1)}` : GL.year === now ? `in ${now} so far` : `in ${GL.year}`;
  const near = all.slice(0, 4), chips = near.length > 1 ? [...near, ...(whole || near.includes(GL.year) ? [] : [GL.year])].map(y => [y, y]).concat([['all', 'All']]) : [];
  const widest = Math.max(1, ...['short', 'long'].flatMap(k => [sum[k].up, -sum[k].down])), bar = (name, v, cls) => `<div><span>${name}</span><i class="${cls}"><u style="width:${(Math.abs(v) / widest * 100).toFixed(1)}%"></u></i><b>${v < -0.005 ? '−' : ''}${fmtUSD(Math.abs(v))}</b></div>`;
  const many = (n) => `${fmtCount(n)} sale${n === 1 ? '' : 's'}`, names = (rows) => escapeHtml(andMore([...new Set(rows.map(s => s.ticker))], 3));
  // What isn't in the numbers, or may be counted in the wrong half, with the way to fix it.
  const blind = list.filter(s => s.noCost), lost = list.filter(s => s.missing && !s.noCost), undated = list.filter(s => !s.missing && s.dateUnknown);
  const twice = sum.short.n + sum.long.n - sum.n;   // one sale can use up shares of both kinds
  const notes = [blind.length && `${names(blind)} isn’t counted, because Folio doesn’t know what you paid. ${addCostHtml(blind[0].ticker)}`,
    lost.length && `Some ${names(lost)} isn’t counted, because its purchase isn’t in Folio. <button type="button" data-page="transactions" class="fx-link">Add the purchase</button>`,
    undated.length && `${names(undated)} counts as short-term until Folio knows when you bought it. <button type="button" data-fix-date="${escapeHtml(String(undated[0].buyId))}" class="fx-link">Add the date</button>`, !whole && gainMeaning(sum, GL.year), twice > 0 && `${many(twice)} ${twice === 1 ? 'is' : 'are'} in both, because you bought the shares at different times.`].filter(Boolean);
  const tone = sum.net > 0.005 ? 'fx-up' : sum.net < -0.005 ? 'fx-down' : '';
  putHtml('gl-sum', `${chips.length ? `<div class="fx-seg" role="group" aria-label="Year" data-seg-key="gl-year">${chips.map(([y, t]) => `<button type="button" data-gl-year="${y}" aria-pressed="${y === GL.year}">${t}</button>`).join('')}</div>` : ''}
    <div class="gl-net">${sum.n ? `<b class="${tone}">${sum.net > 0.005 ? '+' : sum.net < -0.005 ? '−' : ''}${fmtUSD(Math.abs(sum.net))}</b><span>${tone === 'fx-down' ? 'Lost' : 'Made'} on what you sold ${when}, from ${many(sum.n)}</span>` : `<span>${list.length ? `What you made or lost ${when} isn’t known yet.` : `You haven’t sold anything ${when}.`}</span>`}</div>
    ${sum.n ? `<div class="gl-two">${GL_TERMS.map(([k, name, held, tax]) => `<section><h3 class="sec-title">${name} <small>${held}</small></h3>${txSigned(sum[k].net)}${bar('Gains', sum[k].up, 'fx-up')}${bar('Losses', sum[k].down, 'fx-down')}<p>${sum[k].n ? `${many(sum[k].n)}. ` : 'None sold. '}${tax}</p></section>`).join('')}</div>` : ''}
    ${notes.map(n => `<p class="gl-note">${n}</p>`).join('')}
    ${whole && years.length > 1 ? `<div class="overflow-x-auto"><table class="tx-table gl-years"><caption>Year by year</caption><thead><tr><th>Year</th><th class="is-num">Short-term</th><th class="is-num">Long-term</th><th class="is-num">Total</th></tr></thead><tbody>
      ${years.map(y => { const s = gainSums(sales.filter(x => x.sold.startsWith(y))); return `<tr><td><button type="button" data-gl-year="${y}" class="fx-link">${y}</button></td><td class="is-num">${txSigned(s.short.net)}</td><td class="is-num">${txSigned(s.long.net)}</td><td class="is-num">${txSigned(s.net)}</td></tr>`; }).join('')}</tbody></table></div>` : ''}`);

  // One row for each purchase that was sold, as on a 1099.
  const both = sum.short.n > 0 && sum.long.n > 0; if (!both) GL.term = 'all';
  const picked = GL.term === 'all' ? list : list.filter(s => !s.missing && s.long === (GL.term === 'long')), rows = GL.rows ? picked : picked.slice(0, GL_ROWS);
  putHtml('gl-list', !list.length ? '' : `<div class="gl-head"><h3 class="sec-title">What you sold</h3>${both ? `<div class="fx-seg" role="group" aria-label="Which sales" data-seg-key="gl-term">${[['all', 'All'], ['short', 'Short-term'], ['long', 'Long-term']].map(([k, t]) => `<button type="button" data-gl-term="${k}" aria-pressed="${k === GL.term}">${t}</button>`).join('')}</div>` : ''}<button type="button" data-gl-csv class="btn">Download</button></div>
    ${saleTable(rows)}${picked.length > rows.length ? `<button type="button" data-gl-more="rows" class="fx-link">Show all ${fmtCount(picked.length)}</button>` : ''}`).classList.toggle('hidden', !list.length);
}

// Everything still held in a taxable account: what selling today would bring, and which purchases pass a year next.
function drawUnsold(lots) {
  const sum = gainSums(lots.map(l => ({ gain: l.pnl, long: l.term === 'Long-term', missing: l.noCost, sellId: l.lotId }))), some = lots.length > 0, n = (k) => `${fmtCount(k)} purchase${k === 1 ? '' : 's'}`;
  const soon = lots.filter(l => l.term === 'Short-term' && !l.dateUnknown).map(l => ({ ...l, on: longFrom(l.date) })).sort((a, b) => a.on.localeCompare(b.on) || b.mv - a.mv), rows = GL.soon ? soon : soon.slice(0, GL_SOON);
  const undated = lots.filter(l => l.dateUnknown), left = (d) => `in ${fmtCount(daysTo(d))} day${daysTo(d) === 1 ? '' : 's'}`;
  putHtml('gl-open', !some ? '' : `<h3 class="sec-title">Not sold yet</h3><p class="tx-lead">What you’d gain or lose if you sold today, at the latest prices.</p>
    <dl class="stats">${GL_TERMS.map(([k, name]) => `<div><dt>${name}</dt><dd>${txSigned(sum[k].net)}</dd><dd class="sub">${n(sum[k].n)}</dd></div>`).join('')}<div><dt>Together</dt><dd>${txSigned(sum.net)}</dd><dd class="sub">${n(sum.n)}</dd></div></dl>
    ${undated.length ? `<p class="gl-note">${escapeHtml(andMore([...new Set(undated.map(l => l.ticker))], 3))} counts as short-term until Folio knows when you bought it. <button type="button" data-fix-date="${escapeHtml(String(undated[0].buyId))}" class="fx-link">Add the date</button></p>` : ''}
    ${soon.length ? `<h4 class="gl-next">Next to turn long-term</h4><p class="tx-lead">From that day on, a sale counts as long-term.</p>
      <div class="overflow-x-auto pl-box"><table class="tx-table pl"><thead><tr><th>Purchase</th><th>Bought</th><th>Long-term from</th><th class="is-num">Gain or loss so far</th></tr></thead><tbody>
      ${rows.map(l => `<tr><td class="pl-a"><b>${escapeHtml(l.ticker)}</b> <span>${fmtNum(l.shares)} share${l.shares === 1 ? '' : 's'}</span></td><td class="pl-gone">${fullDate(l.date)}</td><td class="pl-f" data-l="Long-term from">${fullDate(l.on)} <span>${left(l.on)}</span></td><td class="pl-b is-num">${l.noCost ? addCostHtml(l.ticker) : txSigned(l.pnl)}</td></tr>`).join('')}</tbody></table></div>
      ${soon.length > rows.length ? `<button type="button" data-gl-more="soon" class="fx-link">Show all ${fmtCount(soon.length)}</button>` : ''}` : ''}`).classList.toggle('hidden', !some);
}

// ---- Losses they could use: purchases worth less than they cost, and what selling them would do ----
// Their tax rates, from the taxes page once it has their pay. Nothing is assumed: without it, no saving is worked out. Federal, without the 3.8% some pay on top.
function ownRates() {
  const r = state.taxReturn; if (!(Number(r?.wages) > 0 || Number(r?.spouseWages) > 0)) return null;
  let pay = 0; try { pay = marginalRate(taxReturnState(), folioTaxFacts()); } catch { /* an answer there doesn't add up yet */ }
  return pay > 0 ? { pay, long: pay <= 0.12 ? 0 : pay >= 0.37 ? 0.2 : 0.15 } : null;
}
// What selling these would do to the year's tax. done: the year's results so far, as { st, lt }.
function lossEffect(lots, done, rates) {
  const of = (term) => lots.filter(l => l.term === term).reduce((n, l) => n + l.pnl, 0);
  const was = capitalBuckets(done.st, done.lt), now = capitalBuckets(done.st + of('Short-term'), done.lt + of('Long-term')), st = was.st - now.st, lt = was.lt - now.lt, income = now.deduct - was.deduct;
  return { gains: st + lt, income, later: now.carry - was.carry, saved: rates ? (st + income) * rates.pay + lt * rates.long : null };
}
// The 30-day rule (a "wash sale"): a loss doesn't count yet when the same stock was bought up to 30 days before or after the sale, in any account. In a retirement
// account it's lost for good. Here: what was bought in the last 30 days and would still be there. A purchase without a date was made before it was added.
function lossWait(l, open) {
  const near = open.filter(o => o.ticker === l.ticker && o.buyId !== l.buyId && o.date >= plusDays(TODAY_STR, -30)), t = escapeHtml(l.ticker);
  const dated = near.filter(o => !o.dateUnknown).sort((a, b) => b.date.localeCompare(a.date)), away = dated.find(o => !o.taxable), blind = near.find(o => o.dateUnknown), from = dated[0] && fullDate(plusDays(dated[0].date, 31));
  if (away) return `You also bought ${t} on ${fullDate(away.date)} in ${escapeHtml(accountById(away.account).name)}. Wait until ${from} to sell this one, or some of its loss may be gone for good.`;
  if (from) return `You also bought ${t} on ${fullDate(dated[0].date)}. Sell those shares too, or wait until ${from}. Otherwise this loss may not count yet.`;
  return blind ? `Another purchase of ${t} has no date. If it was in the last 30 days, this loss may not count yet. <button type="button" data-fix-date="${escapeHtml(String(blind.buyId))}" class="fx-link">Add the date</button>` : '';
}
function drawLosses(taxLots) {
  const lots = taxLots.filter(l => !l.noCost && l.pnl < -0.005).sort((a, b) => a.pnl - b.pnl), one = lots.length === 1, rows = GL.loss ? lots : lots.slice(0, GL_SOON), some = (v) => v > 0.005;
  if (!lots.length) return putHtml('gl-loss', '').classList.toggle('hidden', true);
  const all = computePortfolio(null, 'all'), now = Number(TODAY_STR.slice(0, 4)), last = lastMarketDay(now), left = daysTo(last), year = left < 0 ? now + 1 : now;   // after the year's last market day, a sale counts for the next one
  const rates = ownRates(), e = lossEffect(lots, left < 0 ? { st: 0, lt: 0 } : { st: all.ytdStRealized, lt: all.ytdLtRealized }, rates), waits = new Map(lots.map(l => [l, lossWait(l, all.openLots)]));
  const does = [some(e.gains) && `cancel ${fmtUSD(e.gains)} of your ${year} gains`, some(e.income) && `take ${fmtUSD(e.income)} off your other income for ${year}`, some(e.later) && `leave ${fmtUSD(e.later)} for ${year + 1}`].filter(Boolean);
  const save = !rates ? `<button type="button" data-page="tax-estimator" class="fx-link">Fill in your ${TAX_YEAR} taxes</button> to see what that could save.`
    : e.saved >= 1 ? `That’s about ${fmtUSD0(e.saved)} less federal tax, at the rates from your ${TAX_YEAR} taxes.` : e.later > 0 && !some(e.gains + e.income) ? '' : `That wouldn’t change your federal tax, at the rates from your ${TAX_YEAR} taxes.`;
  putHtml('gl-loss', `<h3 class="sec-title">Losses you could use</h3>
    <p class="tx-lead">${one ? 'One purchase is' : `${fmtCount(lots.length)} purchases are`} worth ${fmtUSD(-lots.reduce((n, l) => n + l.pnl, 0))} less than you paid. Once you sell, a loss cancels gains first, then up to ${fmtUSD0(lossLimit())} of other income a year. ${left < 0 ? `The market is done for ${now}, so a sale counts for ${year}.` : `Sell by ${dayOf(last)} for it to count for ${year}${left <= 60 ? ` (${daysLeft(left).toLowerCase()})` : ''}.`}</p>
    <p class="gl-note">Selling ${one ? 'it' : 'all of them'} now would ${nameList(does)}. ${save}</p>
    <div class="overflow-x-auto pl-box"><table class="tx-table pl"><thead><tr><th>Purchase</th><th>Bought</th><th class="is-num">Paid</th><th class="is-num">Worth now</th><th class="is-num">Loss so far</th></tr></thead><tbody>
      ${rows.map(l => `<tr><td class="pl-a"><b>${escapeHtml(l.ticker)}</b> <span>${fmtNum(l.shares)} share${l.shares === 1 ? '' : 's'}</span></td><td class="pl-f" data-l="Bought">${l.dateUnknown ? `<button type="button" data-fix-date="${escapeHtml(String(l.buyId))}" class="fx-link">Add the date</button>` : fullDate(l.date)}</td><td class="pl-f is-num" data-l="Paid">${fmtUSD(l.basis)}</td><td class="pl-f is-num" data-l="Worth now">${fmtUSD(l.mv)}</td><td class="pl-b is-num">${txSigned(l.pnl)}<small>${l.term}</small></td></tr>${waits.get(l) ? `<tr class="is-note"><td colspan="5">${waits.get(l)}</td></tr>` : ''}`).join('')}</tbody></table></div>
    ${lots.length > rows.length ? `<button type="button" data-gl-more="loss" class="fx-link">Show all ${fmtCount(lots.length)}</button>` : ''}
    <p class="gl-note">${[...waits.values()].some(Boolean) ? '' : `Nothing you bought in the last 30 days gets in the way of selling ${one ? 'it' : 'these'}. `}After you sell at a loss, don’t buy the same stock or fund again until ${dayOf(plusDays(TODAY_STR, 31))}, in any account. Retirement accounts and reinvested dividends count too. Otherwise the loss may not count yet (a “wash sale”).</p>`);
}

// The sales on the page, in the order a tax form asks for them.
function downloadGains() {
  const sales = saleRows(computePortfolio().sales).filter(s => GL.year === 'all' || s.sold.startsWith(GL.year));
  downloadCsv(`folio-gains-${GL.year}.csv`, ['Stock', 'Shares', 'Bought', 'Sold', 'Sold for', 'Cost', 'Gain or loss', 'Held', 'Note'], sales.map(s => [...saleCells(s), saleWhy(s)]));
}

// Every button on the page (bound in bind.js).
function pressGains(e) {
  const at = (key) => e.target.closest(`[data-gl-${key}]`)?.getAttribute(`data-gl-${key}`), year = at('year'), term = at('term'), more = at('more');
  if (at('csv') != null) return downloadGains();
  if (year) { GL.year = year; GL.term = 'all'; GL.rows = false; } else if (term) { GL.term = term; GL.rows = false; } else if (more) GL[more] = true; else return;
  keepFocus(() => renderGains());
}
