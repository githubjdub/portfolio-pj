import test from 'node:test';
import assert from 'node:assert/strict';
import { boardResults, mixOf } from '../../../supabase/functions/_shared/record.mjs';
import { kindOf, daysSoFar, lastDayOf, runLeaderboard } from '../lib/board.mjs';
import { parseSeries, priceLoader } from '../lib/prices.mjs';

// Weekdays from one date to another, without New Year's Day.
const days = (from, to) => { const out = []; for (let d = new Date(`${from}T12:00:00Z`); d <= new Date(`${to}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6 && !d.toISOString().includes('-01-01')) out.push(d.toISOString().slice(0, 10)); return out; };
const line = (dates, price) => ({ bars: dates.map((date, i) => { const close = typeof price === 'function' ? price(date, i) : price; return { date, close, adjClose: close }; }), splits: [], type: 'EQUITY', name: '' });
const cal = days('2026-12-01', '2027-02-26'), stock = { fund: false, geared: false }, fund = { fund: true, geared: false };
const get = (rows, period) => rows.find(r => r.period === period);
// Goes from 100 to 110 on one day.
const jumps = (day, from = 100, to = 110) => line(cal, d => d < day ? from : to);

test('a month is measured from the last close before it, over what was on record each day', () => {
  const series = { SPY: line(cal, 500), AAA: jumps('2027-01-12'), BBB: line(cal, 50) };
  const r = get(boardResults([['2026-12-22', { AAA: 1, BBB: 2 }]], series, '2027-01-15', { AAA: stock, BBB: stock }), 'M');
  assert.deepEqual([r.ret, r.idle, r.since, r.as_of], [5, 0, '2026-12-22', '2027-01-15']);   // half of the money made 10%
  assert.ok(r.big > 50 && r.big < 52 && r.big_in === 'AAA');
  assert.equal(get(boardResults([['2026-12-22', { AAA: 1 }]], series, '2027-01-11', { AAA: stock }), 'M').ret, 0);
});

test('a stock added after it jumped earns nothing', () => {
  const series = { SPY: line(cal, 500), AAA: jumps('2027-01-12'), BBB: line(cal, 50) }, kinds = { AAA: stock, BBB: stock };
  // Saved the evening of the 12th, which counts from the 13th, whatever date was typed in.
  assert.equal(get(boardResults([['2026-12-22', { BBB: 2 }], ['2027-01-13', { AAA: 1, BBB: 2 }]], series, '2027-01-20', kinds), 'M').ret, 0);
  // Held at the close before the jump: it counts, and selling later doesn't undo it.
  assert.equal(get(boardResults([['2026-12-22', { AAA: 1, BBB: 2 }], ['2027-01-13', { BBB: 2 }]], series, '2027-01-20', kinds), 'M').ret, 5);
});

test('up to five market days may be missing', () => {
  const series = { SPY: line(cal, 500), AAA: line(cal, (_, i) => 100 + i) }, on = (day) => get(boardResults([[day, { AAA: 1 }]], series, '2027-01-29', { AAA: stock }), 'M');
  assert.equal(on('2026-12-31').idle, 0);
  assert.equal(on('2027-01-02').idle, 1);     // a Saturday: counts from Monday's close
  assert.equal(on('2027-01-08').idle, 5);
  const late = on('2027-01-11'); assert.equal(late.ret, null); assert.ok(late.idle > 5); assert.equal(late.since, '2027-01-11');
  // Sold everything halfway: the days with nothing on record are counted too.
  assert.ok(get(boardResults([['2026-12-22', { AAA: 1 }], ['2027-01-11', {}]], series, '2027-01-29', { AAA: stock }), 'M').idle > 5);
  assert.equal(get(boardResults([], series, '2027-01-29'), 'M').ret, null);
});

test('one big bet is measured as an average over the days, and funds don’t count as one', () => {
  const series = { SPY: line(cal, 500), AAA: line(cal, 90), FUND: line(cal, 10), PENNY: line(cal, 2), TRIPLE: line(cal, 10), ODD: line(cal, 30) };
  const kinds = { AAA: stock, FUND: fund, PENNY: stock, TRIPLE: { fund: true, geared: true } }, m = (held) => get(boardResults([['2026-12-22', held]], series, '2027-01-29', kinds), 'M');
  assert.deepEqual([m({ AAA: 1, FUND: 1 }).big, m({ AAA: 1, FUND: 1 }).big_in], [90, 'AAA']);
  assert.deepEqual([m({ FUND: 9 }).big, m({ FUND: 9 }).big_in, m({ FUND: 9 }).risky], [0, null, 0]);
  assert.equal(m({ PENNY: 10, TRIPLE: 4, FUND: 4 }).risky, 60);
  assert.equal(m({ ODD: 1, FUND: 1 }).big, 0);   // the price source doesn't say what it is, so it isn't held against anyone
});

test('a split in the middle changes nothing', () => {
  const dates = cal, series = { SPY: line(dates, 500), AAA: { ...line(dates, 10), splits: [{ date: '2027-01-13', ratio: 10 }] }, BBB: line(dates, 100) };
  const r = get(boardResults([['2026-12-22', { AAA: 1, BBB: 1 }]], series, '2027-01-29', { AAA: stock, BBB: stock }), 'M');   // $100 a share before the split
  assert.deepEqual([r.ret, r.big, r.risky], [0, 50, 0]);
});

test('longer periods stay empty until the record covers them', () => {
  const long = days('2025-12-01', '2027-02-26'), series = { SPY: line(long, 500), AAA: line(long, (d) => d < '2027-01-01' ? 100 : 110) };
  const rows = boardResults([['2026-12-22', { AAA: 1 }]], series, '2027-02-26', { AAA: stock });
  assert.deepEqual(rows.map(r => [r.period, r.ret]), [['M', 0], ['YTD', 10], ['1Y', null], ['3Y', null]]);
  assert.equal(get(boardResults([['2026-02-20', { AAA: 1 }]], series, '2027-02-26', { AAA: stock }), '1Y').ret, 10);
});

test('for syndicates: the quarter so far, and the S&P 500 over the same days', () => {
  const long = days('2026-06-01', '2027-02-26'), series = { SPY: line(long, d => d < '2027-01-04' ? 500 : d < '2027-02-01' ? 510 : 561), AAA: line(long, d => d < '2027-01-04' ? 100 : d < '2027-02-01' ? 120 : 132) };
  const rows = boardResults([['2026-07-01', { AAA: 1 }]], series, '2027-02-26', { AAA: stock }, true);
  assert.deepEqual(rows.map(r => [r.period, r.ret, r.bench]), [['M', 10, 10], ['Q', 32, 12.2], ['YTD', 32, 12.2], ['1Y', null, null], ['3Y', null, null]]);
  assert.ok(rows.every(r => Object.keys(r).join() === Object.keys(rows[0]).join()));   // saved together, so every row has the same columns
  // October to December counts from September's last close, and nothing changes for the leaderboard.
  const fall = { SPY: line(long, 500), AAA: line(long, d => d < '2026-10-01' ? 100 : d < '2026-12-01' ? 110 : 121) }, log = [['2026-07-01', { AAA: 1 }]];
  assert.equal(get(boardResults(log, fall, '2026-12-30', {}, true), 'Q').ret, 21);
  assert.deepEqual(boardResults(log, fall, '2026-12-30', {}, true).filter(r => r.period !== 'Q').map(({ bench, ...r }) => r), boardResults(log, fall, '2026-12-30'));
});

test('for syndicates: what someone owns, in percent of the whole', () => {
  const series = { AAA: { ...line(cal, 25), splits: [{ date: '2027-01-13', ratio: 4 }] }, BBB: line(cal, 100), OLD: line(cal.filter(d => d < '2027-01-10'), 50) };
  assert.deepEqual(mixOf({ day: '2027-01-05', shares: { AAA: 1, BBB: 3, OLD: 9, NOPE: 5 } }, series, '2027-01-29'), [['BBB', 75], ['AAA', 25]]);   // one share became four
  assert.deepEqual(mixOf({ day: '2027-01-14', shares: { AAA: 4, BBB: 1, OLD: 0 } }, series, '2027-01-15'), [['AAA', 50], ['BBB', 50]]);
  assert.deepEqual(mixOf({ day: '2027-01-14', shares: { OLD: 2 } }, series, '2027-01-11'), [['OLD', 100]]);
  assert.deepEqual([mixOf({ day: '2027-01-14', shares: {} }, series, '2027-01-15'), mixOf({ day: '2027-01-14' }, {}, '2027-01-15')], [[], []]);
});

test('what counts as a fund that borrows', () => {
  const k = (name, type = 'ETF') => kindOf({ type, name });
  for (const n of ['ProShares UltraPro QQQ', 'Direxion Daily Semiconductor Bull 3X Shares', 'GraniteShares 2x Long NVDA Daily ETF', 'ProShares Ultra S&P500', 'ProShares UltraShort 20+ Year Treasury', 'MicroSectors FANG+ Index 3X Leveraged ETN', 'Direxion Daily 1.5X Something ETF']) assert.equal(k(n).geared, true, n);
  for (const n of ['iShares Ultra Short Duration Bond Active ETF', 'JPMorgan Ultra-Short Income ETF', 'Vanguard Total Stock Market Index Fund ETF Shares', 'Direxion Daily S&P 500 Bear 1X Shares', 'ProShares Short QQQ']) assert.equal(k(n).geared, false, n);
  assert.deepEqual(k('Ultra Clean Holdings, Inc.', 'EQUITY'), { fund: false, geared: false });
  assert.equal(k('Vanguard 500 Index Fund', 'MUTUALFUND').fund, true);
  assert.equal(kindOf({}), null);
});

test('today counts once its close is in', () => {
  const bars = ['2027-01-28', '2027-01-29', '2027-02-01'].map(date => ({ date }));
  assert.equal(daysSoFar(bars, new Date('2027-02-01T18:00:00Z')).at(-1), '2027-01-29');
  assert.equal(daysSoFar(bars, new Date('2027-02-01T22:30:00Z')).at(-1), '2027-02-01');
  assert.equal(lastDayOf(['2027-01-28', '2027-01-29', '2027-02-01'], '2027-01-01'), '2027-01-29');
  assert.equal(lastDayOf(['2027-01-29'], '2027-02-01'), null);
});

// A stand-in for the database: members with a daily record, and what the job saved and closed.
function fakeDb({ members, month, close = null, quarter }) {
  const saved = new Map(), calls = [];
  return { saved, calls,
    rpc: async (name, a) => {
      calls.push([name, a]);
      if (name === 'board_job') return { month, close, ...(quarter && { quarter }) };
      if (name === 'board_close') return 2;
      return members.filter(m => (!a.p_after || m.user_id > a.p_after) && (a.p_before || saved.get(`${m.user_id}|M`)?.as_of !== a.p_day)).slice(0, 200);
    },
    upsert: async (table, rows, key) => { if (quarter && table === 'board_mix') { assert.equal(key, 'user_id'); rows.forEach(r => saved.set(`${r.user_id}|mix`, r)); return; } assert.deepEqual([table, key], ['board_perf', 'user_id,period']); rows.forEach(r => saved.set(`${r.user_id}|${r.period}`, r)); } };
}
const loader = (series, failed = []) => () => Object.assign(async (s) => series[s] || null, { failed: new Set(failed) });
const people = (n) => Array.from({ length: n }, (_, i) => ({ user_id: `u${String(i).padStart(4, '0')}`, broker: i === 1, log: [['2026-12-22', { AAA: 1, BBB: 1 }]] }));
const market = { SPY: line(cal, 500), AAA: jumps('2027-01-12'), BBB: line(cal, 100) };

test('a market day: everyone gets a result once, in as many rounds as it takes', async () => {
  const db = fakeDb({ members: people(450), month: '2027-01-01' }), now = new Date('2027-01-15T23:00:00Z');
  const r = await runLeaderboard({ db, prices: loader(market), now });
  assert.deepEqual([r.day, r.done, r.waiting, r.closed], ['2027-01-15', 450, 0, null]);
  assert.deepEqual([db.saved.get('u0449|M').ret, db.saved.get('u0000|M').src, db.saved.get('u0001|M').src, db.saved.size], [5, 'live', 'broker', 1800]);
  assert.equal((await runLeaderboard({ db, prices: loader(market), now })).done, 0);
});

test('with syndicates: the quarter too, what someone owns, and nobody’s return who only shows that', async () => {
  const own = { pf: 'p1', day: '2027-01-14', shares: { AAA: 1, BBB: 1 } }, members = [...people(1), { user_id: 'u1', broker: false, counts: false, log: [], own }, { user_id: 'u2', broker: false, counts: true, log: [['2026-12-22', { AAA: 1, BBB: 1 }]], own },
    { user_id: 'u3', broker: false, counts: true, log: [['2026-12-22', { BBB: 1 }]], own: { ...own, shares: { CCC: 1 } } }];
  const db = fakeDb({ members, month: '2027-01-01', quarter: true }), r = await runLeaderboard({ db, prices: loader(market, ['CCC']), now: new Date('2027-01-15T23:00:00Z') });
  assert.deepEqual([r.done, r.waiting], [3, 1]);
  assert.deepEqual([...db.saved.keys()].filter(k => /^u[123]\|/.test(k)), ['u2|M', 'u2|Q', 'u2|YTD', 'u2|1Y', 'u2|3Y', 'u3|M', 'u3|Q', 'u3|YTD', 'u3|1Y', 'u3|3Y', 'u1|mix', 'u2|mix']);
  assert.deepEqual(db.saved.get('u1|mix').mix, [['AAA', 52.4], ['BBB', 47.6]]);
  assert.deepEqual([db.saved.get('u1|mix').portfolio_id, db.saved.get('u1|mix').as_of, db.saved.get('u2|M').bench], ['p1', '2027-01-15', 0]);
  assert.equal(db.calls[1][1].p_all, true);
  // Closing a month is about the leaderboard only, and before the new SQL nothing changes at all.
  const both = fakeDb({ members: people(2), month: '2027-02-01', close: '2027-01-01', quarter: true });
  await runLeaderboard({ db: both, prices: loader(market), now: new Date('2027-02-01T23:00:00Z') });
  assert.deepEqual(both.calls.filter(c => c[0] === 'board_facts').map(c => c[1].p_all), [undefined, true]);
  const old = fakeDb({ members: people(2), month: '2027-01-01' }); await runLeaderboard({ db: old, prices: loader(market), now: new Date('2027-01-15T23:00:00Z') });
  assert.ok(!('p_all' in old.calls[1][1])); assert.ok(!old.saved.has('u0000|Q') && !('bench' in old.saved.get('u0000|M')));
});

test('a finished month is worked out again, closed once, and stays as it ended until the new month’s first close', async () => {
  const db = fakeDb({ members: people(3), month: '2027-02-01', close: '2027-01-01' });
  const r = await runLeaderboard({ db, prices: loader(market), now: new Date('2027-02-01T13:00:00Z') });
  assert.deepEqual([r.done, r.closed], [0, 2]);
  assert.deepEqual(db.calls.map(c => c[0]), ['board_job', 'board_facts', 'board_close']);
  assert.deepEqual([db.calls[1][1].p_day, db.calls[1][1].p_before, db.calls[2][1].p_month], ['2027-01-29', '2027-02-01T13:00:00.000Z', '2027-01-01']);
  // The same evening, closed already: February starts.
  const later = fakeDb({ members: people(3), month: '2027-02-01' });
  assert.equal((await runLeaderboard({ db: later, prices: loader(market), now: new Date('2027-02-01T23:00:00Z') })).day, '2027-02-01');
  assert.equal(later.saved.get('u0000|M').ret, 0);
  // Missed until the evening: January closes first, then February starts in the same run.
  const both = fakeDb({ members: people(3), month: '2027-02-01', close: '2027-01-01' });
  const b = await runLeaderboard({ db: both, prices: loader(market), now: new Date('2027-02-01T23:00:00Z') });
  assert.deepEqual([b.closed, b.done, both.saved.get('u0000|M').as_of], [2, 3, '2027-02-01']);
  assert.deepEqual(both.calls.map(c => c[1].p_day || c[1].p_month || ''), ['', '2027-01-29', '2027-01-01', '2027-02-01']);
});

test('a price that didn’t arrive holds up that member, and for a few days the month', async () => {
  const members = [...people(2), { user_id: 'u9', broker: false, log: [['2026-12-22', { CCC: 1 }]] }], prices = loader(market, ['CCC']);
  const db = fakeDb({ members, month: '2027-02-01', close: '2027-01-01' }), r = await runLeaderboard({ db, prices, now: new Date('2027-02-01T13:00:00Z') });
  assert.deepEqual([r.done, r.waiting, r.closed, db.saved.has('u9|M'), db.calls.some(c => c[0] === 'board_close')], [2, 1, null, false, false]);
  assert.equal((await runLeaderboard({ db, prices, now: new Date('2027-02-04T13:00:00Z') })).closed, 2);
  await assert.rejects(runLeaderboard({ db, prices: loader({}), now: new Date('2027-02-04T13:00:00Z') }), /S&P 500/);
});

test('prices with dividends, the day’s low and high, splits and what a symbol is', async () => {
  const t = (d) => Date.parse(`${d}T14:30:00Z`) / 1000;
  const json = { chart: { result: [{ meta: { instrumentType: 'ETF', longName: 'ProShares UltraPro QQQ' }, timestamp: [t('2027-01-04'), t('2027-01-05'), t('2027-01-06'), t('2027-01-07')],
    indicators: { quote: [{ close: [10, null, 12, 13], low: [9.5, null, 11, null], high: [10.5, null, 12.5, 14] }], adjclose: [{ adjclose: [9.9, null, 11.9, 13] }] }, events: { splits: { a: { date: t('2027-01-06'), numerator: 2, denominator: 1 } } } }] } };
  assert.deepEqual(parseSeries(json), { bars: [{ date: '2027-01-04', close: 10, adjClose: 9.9, low: 9.5, high: 10.5 }, { date: '2027-01-06', close: 12, adjClose: 11.9, low: 11, high: 12.5 }, { date: '2027-01-07', close: 13, adjClose: 13, low: 13, high: 14 }], splits: [{ date: '2027-01-06', ratio: 2 }], type: 'ETF', name: 'ProShares UltraPro QQQ' });
  // Nobody knows the symbol: no prices, but an answer. No answer from either source: failed.
  const real = globalThis.fetch, answers = { NOPE: 404, DOWN: 500 }; globalThis.fetch = async (url) => { const s = /(NOPE|DOWN|TQQQ)/.exec(url)[1]; return { ok: s === 'TQQQ', status: answers[s] || 200, json: async () => json }; };
  try {
    const load = priceLoader({ supabaseUrl: 'https://x.test', key: 'k', full: true });
    assert.equal((await load('TQQQ')).type, 'ETF'); assert.equal(await load('NOPE'), null); assert.equal(await load('DOWN'), null);
    assert.deepEqual([...load.failed], ['DOWN']);
  } finally { globalThis.fetch = real; }
});
