import test from 'node:test';
import assert from 'node:assert/strict';
import { checkReturns } from '../lib/returns.mjs';

const NOW = new Date('2027-01-15T22:00:00Z');   // a Friday, after the close
const days = (from, to) => { const out = []; for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += 864e5) if (new Date(t).getUTCDay() % 6) out.push(new Date(t).toISOString().slice(0, 10)); return out; };
const line = (rate) => { let c = 100; return { bars: days('2025-06-02', '2027-01-15').map((date, i) => { if (i) c *= 1 + rate; return { date, close: c, adjClose: c, low: c, high: c }; }), splits: [] }; };
const market = { SPY: line(.0004), AAA: line(.001), BBB: line(-.0002) };
// Says who is due 200 at a time, like the database, and keeps what comes back.
function fakeDb(members, { refuse = [] } = {}) {
  const saved = new Map(), calls = [], left = () => members.filter(m => !saved.has(m.id));
  return { saved, calls, rpc: async (fn, a) => {
    calls.push([fn, a]);
    if (fn === 'returns_due') return left().filter(m => !a.p_after || m.id > a.p_after).slice(0, 200).map(m => ({ user_id: m.id }));
    const m = members.find(x => x.id === a.p_user);
    if (fn === 'share_facts') { if (m.broken) throw new Error(`Supabase POST /rpc/share_facts: 500 {"details":"Failing row contains (${m.id}, secret)"}`); return { name: 'Main', transactions: m.trades, broker: false, hidden: [], log: [], updates: [{ id: null, seen: 's1', snapshot: m.snapshot }] }; }
    if (fn === 'apply_return_check') { if (refuse.includes(m.id)) return false; saved.set(m.id, a.p_snapshot); return true; }
  } };
}
const loader = (market, failing = []) => { const asked = [], failed = new Set(); return Object.assign(async (s) => { asked.push(s); if (failing.includes(s)) { failed.add(s); return null; } return market[s] || null; }, { failed, asked }); };
const buy = (ticker, date = '2025-07-01') => ({ ticker, date, action: 'Buy', shares: 5, price: 0 });
const snap = (more = {}) => ({ v: 1, asOf: '2027-01-15', bench: 'S&P 500 (SPY)', returns: { '1Y': { p: 999, b: 0 } }, series: [['2026-01-02', 1, 1], ['2027-01-15', 999, 1]], ...more });
const one = (id, trades, more = {}) => ({ id, trades, snapshot: snap(), ...more });

test('what a browser claimed is replaced by the real result', async () => {
  const db = fakeDb([one('u1', [buy('AAA')])]), r = await checkReturns({ db, load: loader(market), now: NOW }), s = db.saved.get('u1');
  const grew = (x) => { const b = market[x].bars, at = (d) => b.filter(y => y.date <= d).at(-1).close; return (at('2027-01-15') / at('2026-01-15') - 1) * 100; };
  assert.deepEqual(r, { done: 1, waiting: 0, failed: 0 });
  assert.ok(Math.abs(s.returns['1Y'].p - grew('AAA')) < .02 && Math.abs(s.returns['1Y'].b - grew('SPY')) < .02);
  assert.equal(s.checked.src, 'typed');
  assert.deepEqual(await checkReturns({ db, load: loader(market), now: NOW }), { done: 0, waiting: 0, failed: 0 });   // once is enough
});

test('nobody due: no prices are asked for', async () => {
  const load = loader({}); assert.deepEqual(await checkReturns({ db: fakeDb([]), load, now: NOW }), { done: 0, waiting: 0, failed: 0 }); assert.deepEqual(load.asked, []);
});

test('a price that didn’t arrive waits, a symbol nobody knows is only counted', async () => {
  const db = fakeDb([one('u1', [buy('AAA'), buy('DOWN')]), one('u2', [buy('AAA'), buy('NOPE')])]), r = await checkReturns({ db, load: loader(market, ['DOWN']), now: NOW });
  assert.deepEqual([r.done, r.waiting, db.saved.has('u1'), db.saved.get('u2').checked.miss], [1, 1, false, 1]);
  await assert.rejects(checkReturns({ db: fakeDb([one('u1', [buy('AAA')])]), load: loader({}, ['SPY']), now: NOW }), /S&P 500/);
});

test('one member’s trouble stops nobody else, and the log never says who', async () => {
  const log = [], db = fakeDb([one('u1', null, { broken: true }), one('u2', 'nonsense'), one('u3', [buy('BBB')])]), r = await checkReturns({ db, load: loader(market), now: NOW, log: (x) => log.push(x) });
  assert.deepEqual([r.done, r.failed, db.saved.has('u3')], [2, 1, true]);
  assert.ok(log.every(l => !/u1|u2|u3|secret|BBB/.test(l)), log.join('\n'));
  assert.equal(log.at(-1), 'returns: checked 2, 1 not worked out');
});

test('everyone gets a turn when more than 200 are due, even past ones that wait', async () => {
  const id = (n) => `u${String(n).padStart(4, '0')}`, db = fakeDb(Array.from({ length: 430 }, (_, i) => one(id(i), [buy(i < 210 ? 'DOWN' : 'AAA')])));
  const r = await checkReturns({ db, load: loader(market, ['DOWN']), now: NOW });
  assert.deepEqual([r.done, r.waiting, db.calls.filter(c => c[0] === 'returns_due').length], [220, 210, 3]);
});

test('a quarterly portfolio is measured up to its own day', async () => {
  const db = fakeDb([one('u1', [buy('AAA')], { snapshot: snap({ asOf: '2026-12-31' }) }), one('u2', [buy('AAA')], { snapshot: snap({ asOf: '2099-01-01' }) })]); await checkReturns({ db, load: loader(market), now: NOW });
  assert.equal(db.saved.get('u1').series.at(-1)[0], '2026-12-31'); assert.equal(db.saved.get('u2').series.at(-1)[0], '2027-01-15');
});

test('before the database update it says so instead of counting everyone as failed', async () => {
  const missing = new Error('Supabase POST /rpc/apply_return_check: 404 {"code":"PGRST202"}'), db = fakeDb([one('u1', [buy('AAA')])]), rpc = db.rpc; db.rpc = async (fn, a) => { if (fn === 'apply_return_check') throw missing; return rpc(fn, a); };
  await assert.rejects(checkReturns({ db, load: loader(market), now: NOW }), missing);
});
