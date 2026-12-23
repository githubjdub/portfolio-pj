import test from 'node:test';
import assert from 'node:assert/strict';
import { periodStart, align, copycat, congressEstimate, fundEstimate, fundMonths, monthSpans, weightsFrom, idxOnOrBefore } from '../lib/arena.mjs';
import { parseInfoTable, recent13F, infoTableName } from '../lib/thirteenf.mjs';
import { parseChart, closeOn } from '../lib/prices.mjs';

// A weekday calendar from 2025-01-02 to 2026-12-17, and price paths built on it.
const cal = []; for (let d = new Date('2025-01-02T12:00:00Z'); d <= new Date('2026-12-17T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6) cal.push(d.toISOString().slice(0, 10));
const path = (f) => cal.map((date, i) => ({ date, close: f(i) }));
const N = cal.length;
const grows = path(i => 100 * Math.pow(1.5, i / (N - 1)));   // +50% over two years
const flat = path(() => 50);
const falls = path(i => 100 * (1 - 0.4 * i / (N - 1)));      // -40% over two years

test('period starts', () => {
  assert.equal(periodStart('2026-12-17', 'YTD'), '2025-12-31');
  assert.equal(periodStart('2026-12-17', '1Y'), '2025-12-17');
  assert.equal(periodStart('2026-12-17', '3M'), '2026-09-17');
});

test('align carries prices over gaps and is NaN before the first one', () => {
  const a = align(['2026-01-01', '2026-01-02', '2026-01-05'], [{ date: '2026-01-02', close: 10 }]);
  assert.ok(Number.isNaN(a[0])); assert.equal(a[1], 10); assert.equal(a[2], 10);
  assert.equal(closeOn([{ date: '2026-01-02', close: 9 }, { date: '2026-01-06', close: 11 }], '2026-01-05'), 9);
});

test('copycat: buy-and-hold tracks the stock; cash flows do not count as returns', () => {
  const px = new Map([['G', align(cal, grows)], ['F', align(cal, flat)]]);
  const { index } = copycat([{ ticker: 'G', type: 'purchase', t: 0, amount: 1000 }, { ticker: 'F', type: 'purchase', t: 200, amount: 1e6 }], px, N);
  // Before the big flat buy, the index follows G; after, it barely moves (it's mostly F).
  assert.ok(Math.abs(index[199] - grows[199].close / grows[0].close) < 1e-9);
  assert.ok(index[N - 1] < index[199] * 1.01);
});

test('congress estimate: a buyer of a rising stock beats a buyer of a falling one, with a range', () => {
  const prices = new Map([['UP', grows], ['DN', falls], ['FL', flat]]);
  const mk = (ticker, type, date, lo = 15001, hi = 50000) => ({ ticker, type, trade_date: date, amount_min: lo, amount_max: hi });
  const winner = congressEstimate([mk('UP', 'purchase', '2025-02-03'), mk('FL', 'purchase', '2025-03-03', 1001, 15000), mk('UP', 'purchase', '2025-06-02')], prices, cal);
  const loser = congressEstimate([mk('DN', 'purchase', '2025-02-03'), mk('FL', 'purchase', '2025-03-03', 1001, 15000), mk('DN', 'purchase', '2025-06-02')], prices, cal);
  assert.ok(winner.periods['1Y'].est > 0 && loser.periods['1Y'].est < 0);
  const w = winner.periods['1Y'];
  assert.ok(w.low <= w.est && w.est <= w.high && w.high - w.low > 0, JSON.stringify(w));
  assert.equal(winner.coverage, 100);
  // Deterministic for the same seed.
  assert.deepEqual(congressEstimate([mk('UP', 'purchase', '2025-02-03'), mk('FL', 'purchase', '2025-03-03'), mk('UP', 'purchase', '2025-06-02')], prices, cal, { seed: 9 }),
    congressEstimate([mk('UP', 'purchase', '2025-02-03'), mk('FL', 'purchase', '2025-03-03'), mk('UP', 'purchase', '2025-06-02')], prices, cal, { seed: 9 }));
});

test('congress estimate: too few priced trades or a sold-out book gives no estimate', () => {
  const prices = new Map([['UP', grows]]);
  assert.equal(congressEstimate([{ ticker: 'UP', type: 'purchase', trade_date: '2025-02-03', amount_min: 1001, amount_max: 15000 }], prices, cal), null);
  const sold = congressEstimate(['2025-01-06', '2025-01-07'].map(d => ({ ticker: 'UP', type: 'purchase', trade_date: d, amount_min: 1001, amount_max: 15000 }))
    .concat([{ ticker: 'UP', type: 'sale', trade_date: '2025-01-08', amount_min: 1001, amount_max: 15000 }]), prices, cal);
  assert.deepEqual(sold.periods, {}); // nothing invested in any window
});

test('fund estimate: quarter-end vs filing-day rebalancing gives a range', () => {
  const prices = new Map([['UP', grows], ['DN', falls]]);
  const filings = [
    { period: '2026-06-30', filed: '2026-08-14', weights: new Map([['DN', 1]]) },
    { period: '2025-09-30', filed: '2025-11-14', weights: new Map([['UP', 1]]) },
    { period: '2025-06-30', filed: '2025-08-14', weights: new Map([['DN', 1]]) },
    { period: '2025-03-31', filed: '2025-05-15', weights: new Map([['DN', 0.5], ['UP', 0.5]]) }
  ];
  const e = fundEstimate(filings, prices, cal);
  assert.ok(e['1Y'] && e['1Y'].low < e['1Y'].high, JSON.stringify(e));
  assert.ok(e['3M'].est < 0); // all in DN lately
  assert.ok(e['1Y'].high - e['1Y'].low > 1); // six weeks in the wrong stock either way
});

test('months run from the last close of the month before, over the turn of a year too', () => {
  const days = (from, to) => { const out = []; for (let d = new Date(`${from}T12:00:00Z`); d <= new Date(`${to}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10)); return out; };
  const spans = (c) => monthSpans(c).map(s => [s.m, c[s.a], c[s.b]]);
  assert.deepEqual(spans(days('2026-01-02', '2027-01-04')), [['2026-10', '2026-09-30', '2026-10-30'], ['2026-11', '2026-10-30', '2026-11-30'], ['2026-12', '2026-11-30', '2026-12-31'], ['2027-01', '2026-12-31', '2027-01-04']]);
  assert.deepEqual(spans(days('2026-11-10', '2026-12-22')), [['2026-12', '2026-11-30', '2026-12-22']]);   // no close before November, so no November
});

test('monthly results for rivals: a member of Congress and a fund', () => {
  const prices = new Map([['UP', grows], ['DN', falls]]), buy = (d) => ({ ticker: 'UP', type: 'purchase', trade_date: d, amount_min: 1001, amount_max: 15000 });
  const { months } = congressEstimate(['2025-02-03', '2025-02-04', '2025-02-05'].map(buy), prices, cal);
  assert.deepEqual(months.map(x => x.m), ['2026-09', '2026-10', '2026-11', '2026-12']);
  const at = (d) => grows[idxOnOrBefore(cal, d)].close, nov = (at('2026-11-30') / at('2026-10-31') - 1) * 100;
  assert.ok(Math.abs(months[2].est - nov) < 0.01 && months[2].low === months[2].high);   // one stock, so every run agrees
  assert.equal(months[3].to, '2026-12-17');
  // Sold out in October: nothing invested in November, so no result for it.
  const out = congressEstimate([...['2025-02-03', '2025-02-04', '2025-02-05'].map(buy), { ...buy('2026-10-20'), type: 'sale' }], prices, cal).months.map(x => x.m);
  assert.deepEqual(out, ['2026-09', '2026-10']);
  const f = fundMonths([{ period: '2026-09-30', filed: '2026-11-13', weights: new Map([['UP', 1]]) }, { period: '2026-06-30', filed: '2026-08-14', weights: new Map([['DN', 1]]) }], prices, cal);
  assert.deepEqual(f.map(x => x.m), ['2026-09', '2026-10', '2026-11', '2026-12']);
  assert.ok(f[1].low < 0 && f[1].high > 0 && f[1].est > f[1].low && f[1].est < f[1].high);   // October depends on when you copy it
  assert.ok(f[3].low === f[3].high && f[3].est > 0);                                          // by December both ways hold UP
});

test('13F: info table parse merges share classes and skips options', () => {
  const xml = `<informationTable xmlns="http://www.sec.gov/edgar/document/thirteenf/informationtable">
  <infoTable><nameOfIssuer>APPLE INC</nameOfIssuer><titleOfClass>COM</titleOfClass><cusip>037833100</cusip><value>1,000</value><shrsOrPrnAmt><sshPrnamt>10</sshPrnamt><sshPrnamtType>SH</sshPrnamtType></shrsOrPrnAmt></infoTable>
  <infoTable><nameOfIssuer>APPLE INC</nameOfIssuer><cusip>037833100</cusip><value>500</value><shrsOrPrnAmt><sshPrnamt>5</sshPrnamt><sshPrnamtType>SH</sshPrnamtType></shrsOrPrnAmt></infoTable>
  <infoTable><nameOfIssuer>APPLE INC</nameOfIssuer><cusip>037833100</cusip><value>900</value><shrsOrPrnAmt><sshPrnamt>9</sshPrnamt><sshPrnamtType>SH</sshPrnamtType></shrsOrPrnAmt><putCall>Put</putCall></infoTable>
  <ns1:infoTable><ns1:nameOfIssuer>AT&amp;T INC</ns1:nameOfIssuer><ns1:cusip>00206r102</ns1:cusip><ns1:value>2000</ns1:value><ns1:shrsOrPrnAmt><ns1:sshPrnamtType>SH</ns1:sshPrnamtType></ns1:shrsOrPrnAmt></ns1:infoTable>
  <infoTable><nameOfIssuer>SOME NOTE</nameOfIssuer><cusip>123456AB1</cusip><value>700</value><shrsOrPrnAmt><sshPrnamtType>PRN</sshPrnamtType></shrsOrPrnAmt></infoTable>
  </informationTable>`;
  assert.deepEqual(parseInfoTable(xml), [{ cusip: '00206R102', name: 'AT&T INC', value: 2000, shares: 0 }, { cusip: '037833100', name: 'APPLE INC', value: 1500, shares: 15 }]);
  const subs = { filings: { recent: { form: ['13F-HR/A', '13F-HR', '4', '13F-HR'], accessionNumber: ['a', 'b', 'c', 'd'], filingDate: ['2026-11-20', '2026-11-14', 'x', '2026-08-14'], reportDate: ['2026-09-30', '2026-09-30', '', '2026-06-30'] } } };
  assert.deepEqual(recent13F(subs), [{ accession: 'b', filed: '2026-11-14', period: '2026-09-30' }, { accession: 'd', filed: '2026-08-14', period: '2026-06-30' }]);
  assert.equal(infoTableName({ directory: { item: [{ name: 'primary_doc.xml' }, { name: '0001-index.htm' }, { name: 'form13fInfoTable.xml' }] } }), 'form13fInfoTable.xml');
  const w = weightsFrom(parseInfoTable(xml), c => ({ '037833100': 'AAPL', '00206R102': 'T' })[c], () => true);
  assert.ok(Math.abs(w.weights.get('T') - 2000 / 3500) < 1e-9); assert.equal(w.coverage, 1);
});

test('Yahoo chart parse', () => {
  const j = { chart: { result: [{ timestamp: [1765900800, 1765987200], indicators: { quote: [{ close: [10, null] }] } }] } };
  assert.deepEqual(parseChart(j), [{ date: '2025-12-16', close: 10 }]);
  assert.equal(idxOnOrBefore(['a', 'c'], 'b'), 0);
});
