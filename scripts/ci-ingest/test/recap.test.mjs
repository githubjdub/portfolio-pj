import test from 'node:test';
import assert from 'node:assert/strict';
import { weekOf, fridayOff, says, lineOf, spanOf, signPct } from '../../../supabase/functions/_shared/recap.mjs';
import { runRecap, noteOf, mailer } from '../lib/recap.mjs';
import { pushToMembers } from '../lib/push.mjs';

// Weekdays without the days the market was closed.
const days = (from, to, shut = []) => { const out = []; for (let d = new Date(`${from}T12:00:00Z`); d <= new Date(`${to}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) { const s = d.toISOString().slice(0, 10); if (d.getUTCDay() % 6 && !shut.includes(s)) out.push(s); } return out; };
const line = (dates, price) => ({ bars: dates.map(date => { const close = typeof price === 'function' ? price(date) : price; return { date, close, adjClose: close }; }), splits: [], type: 'EQUITY', name: '' });
const cal = days('2026-10-01', '2026-12-18'), buy = (ticker, date, shares = 1, action = 'Buy') => ({ ticker, date, shares, price: 100, action });
const steps = (list) => (d) => list.findLast(([from]) => d >= from)[1];
const series = { SPY: line(cal, steps([['2026-01-01', 500], ['2026-12-18', 505]])), AAA: line(cal, steps([['2026-01-01', 100], ['2026-12-15', 104], ['2026-12-17', 102]])), BBB: line(cal, 100) };

test('a week against the S&P 500, day by day, with the best holding', () => {
  const w = weekOf([buy('AAA', '2026-10-05'), buy('BBB', '2026-10-05')], series, '2026-12-14');
  assert.deepEqual([w.whole, w.from, w.p, w.b, w.best, w.without], [true, '2026-12-14', 1, 1, { t: 'AAA', p: 2 }, []]);
  assert.deepEqual(w.days.map(x => [x.p, x.b]), [[0, 0], [2, 0], [0, 0], [-0.98, 0], [0, 1]]);
  assert.equal(weekOf([buy('AAA', '2026-10-05')], series, '2026-12-14').best, null, 'one holding isn’t the best of anything');
  assert.deepEqual(weekOf([buy('AAA', '2026-10-05'), buy('ODD', '2026-10-05'), buy('OLD', '2026-10-05'), buy('OLD', '2026-11-05', 1, 'Sell')], series, '2026-12-14').without, ['ODD'], 'only what’s still owned');
});
test('a first week counts from its first trade, and no trades are no week', () => {
  const w = weekOf([buy('AAA', '2026-12-16')], series, '2026-12-14');
  assert.deepEqual([w.whole, w.from, w.p, w.days.map(x => x.p ?? null)], [false, '2026-12-16', -1.92, [null, null, null, -1.92, 0]]);
  for (const t of [[], [buy('AAA', '2026-12-18')], [buy('AAA', '')], [buy('ODD', '2026-10-05')], null]) assert.equal(weekOf(t, series, '2026-12-14'), null);
});
test('days the market was closed', () => {
  const some = days('2026-10-01', '2026-12-31', ['2026-11-26', '2026-12-25']), s = { SPY: line(some, 500), AAA: line(some, 100) };
  assert.deepEqual(weekOf([buy('AAA', '2026-10-05')], s, '2026-11-23').days[3], { d: '2026-11-26', off: true });
  assert.deepEqual(weekOf([buy('AAA', '2026-10-05')], s, '2026-12-21').days[4], { d: '2026-12-25', off: true });
  assert.deepEqual(['2026-12-25', '2027-01-01', '2027-03-26', '2027-06-18', '2027-12-24', '2026-07-03', '2025-07-04', '2024-03-29'].map(fridayOff), Array(8).fill(true));
  assert.deepEqual(['2026-12-18', '2027-01-08', '2027-12-31', '2021-12-31', '2026-11-27', '2027-04-02', '2027-07-02', '2027-07-09'].map(fridayOff), Array(8).fill(false));   // no day off for a New Year's Day on Saturday
});
test('how a week reads', () => {
  assert.deepEqual([[1.2, .7], [-1, -3], [.1, .2], [1.2, 3], [-2.04, -1], [-.02, -.48], [1, 0]].map(([p, b]) => [says({ p, b }).mood, lineOf({ p, b })]), [
    ['ahead', 'Your week: 0.5 points ahead of the S&P 500'], ['ahead', 'Your week: 2.0 points ahead of the S&P 500'], ['quiet', 'Your week: a quiet week'], ['up', 'Your week: up 1.2%'], ['down', 'Your week: down 2.0%'],
    ['ahead', 'Your week: 0.5 points ahead of the S&P 500'], ['ahead', 'Your week: 1.0 point ahead of the S&P 500']]);
  assert.deepEqual([spanOf('2026-12-14', '2026-12-18'), spanOf('2026-12-28', '2027-01-01'), signPct(-0.02, 2), signPct(0.001, 2), signPct(3)], ['Dec\u00a014–18', 'Dec\u00a028–Jan\u00a01', '−0.02%', '0.00%', '+3.0%']);
  const n = noteOf(weekOf([buy('AAA', '2026-10-05'), buy('BBB', '2026-10-05')], series, '2026-12-14'), '2026-12-14');
  assert.deepEqual(n, { title: 'Your week: up 1.0%', body: 'You +1.00%, S&P 500 +1.00%. See how each day went.', url: '/#/top-holdings?from=recap', tag: 'week-2026-12-14' });
  assert.ok(!/AAA|BBB|\$/.test(JSON.stringify(n)), 'no stock and no amount on a locked screen');
});

// A database that hands out these members, and keeps what's written.
function fake(members, { taken = [], left = [0] } = {}) {
  const kept = { rows: [], updates: [], pushed: [], mails: 0, config: [] };
  const loader = Object.assign(async (t) => series[t] || null, { failed: new Set(['SLOW']) });
  return { kept, args: { prices: loader, now: new Date('2026-12-19T15:10:00Z'), log: () => {},
    send: async (s, payload, ttl) => { kept.pushed.push([s.endpoint, payload.title, ttl]); return s.endpoint.endsWith('gone') ? 'gone' : 'ok'; },
    mail: async () => { const l = left[Math.min(kept.mails++, left.length - 1)]; return l === null ? null : typeof l === 'object' ? l : { ready: true, sent: 1, failed: 0, left: l }; },
    db: {
      rpc: async (fn, a) => { if (fn === 'recap_mail') return kept.config.push({ key: 'recap_mail', value: a.p_limit }); assert.equal(fn, 'recaps_due'); return members.filter(m => !a.p_after || m.user_id > a.p_after).slice(0, a.p_limit); },
      insertNew: async (table, rows, on) => { assert.deepEqual([table, on], ['weekly_recaps', 'user_id,week']); const fresh = rows.filter(r => !taken.includes(r.user_id)); kept.rows.push(...fresh); return fresh; },
      select: async (table, q) => ['u1', 'u3', 'u5'].filter(u => q.includes(u)).flatMap(u => [{ endpoint: `https://p/${u}`, user_id: u, fail_count: 0 }, ...(u === 'u1' ? [{ endpoint: 'https://p/gone', user_id: u, fail_count: 0 }] : [])]),
      update: async (table, q, patch) => { if (table === 'weekly_recaps') kept.updates.push([q, patch]); }, remove: async (table, q) => { kept.updates.push(['removed', q]); },
      upsert: async (table, rows) => { kept.config.push(...rows); } } } };
}
const member = (user_id, transactions, more = {}) => ({ user_id, week: '2026-12-14', due: '2026-12-19T15:00:00+00:00', by_email: true, by_push: false, name: null, transactions, facts: { place: 2, total: 9 }, ...more });
const both = [buy('AAA', '2026-10-05'), buy('BBB', '2026-10-05')];

test('each member gets it the way they asked for, once', async () => {
  const { kept, args } = fake([member('u1', both, { by_push: true }), member('u2', both, { name: 'Retirement' }), member('u3', both, { by_email: false, by_push: true }), member('u4', [buy('AAA', '2026-12-18')]), member('u5', both, { by_push: true })], { taken: ['u5'] });
  const total = await runRecap(args);
  assert.deepEqual([total.made, total.phones, total.sent, total.waiting], [3, 2, 1, 0]);
  const [u1, u2, u3, u4] = kept.rows; assert.equal(kept.rows.length, 4);
  assert.deepEqual([u1.email, u1.phones, u1.data.p, u1.data.place], ['waiting', 0, 1, 2]); assert.deepEqual([u2.email, u2.phones, u2.data.name], ['waiting', null, 'Retirement']);
  assert.deepEqual([u3.email, u3.phones, u3.data], [null, 0, null], 'no numbers are kept for a notification'); assert.deepEqual([u4.email, u4.phones, u4.data], [null, null, null], 'nothing to say about a week the trades don’t cover');
  assert.deepEqual(kept.pushed.map(x => x[0]), ['https://p/u1', 'https://p/gone', 'https://p/u3'], 'u5 was already done by another run'); assert.ok(kept.pushed.every(x => x[2] === 86400));
  assert.deepEqual(kept.updates, [['removed', 'endpoint=eq.https%3A%2F%2Fp%2Fgone'], ['user_id=eq.u1&week=eq.2026-12-14', { phones: 1 }], ['user_id=eq.u3&week=eq.2026-12-14', { phones: 1 }]]);
});
test('it waits a day for a price that didn’t arrive, and for Friday’s close', async () => {
  const slow = [...both, buy('SLOW', '2026-10-05')], first = fake([member('u1', slow), member('u2', both)]);
  assert.deepEqual([(await runRecap(first.args)).waiting, first.kept.rows.map(r => r.user_id)], [1, ['u2']]);
  const late = fake([member('u1', slow)]); await runRecap({ ...late.args, now: new Date('2026-12-20T15:10:00Z') }); assert.deepEqual(late.kept.rows[0].data.without, ['SLOW'], 'then it goes out and says what’s missing');
  const early = fake([member('u1', both, { week: '2026-12-21', due: '2026-12-26T15:00:00+00:00' })]); series.SPY.bars.push({ date: '2026-12-21', close: 505, adjClose: 505 });
  assert.equal((await runRecap({ ...early.args, now: new Date('2026-12-26T15:10:00Z') })).waiting, 0, 'Christmas Day has no close to wait for'); series.SPY.bars.pop();
  const unfinished = fake([member('u1', both, { week: '2027-01-04', due: '2027-01-09T15:00:00+00:00' })]); assert.equal((await runRecap({ ...unfinished.args, now: new Date('2027-01-09T15:10:00Z') })).waiting, 1);
  await assert.rejects(runRecap({ ...first.args, prices: Object.assign(async () => null, { failed: new Set() }) }), /S&P 500/);
});
test('emails go out in rounds until none are left, and a missing sender takes the choice off the site', async () => {
  const run = async (left) => { const f = fake([], { left }), t = await runRecap(f.args); return [f.kept.mails, t.sent, t.left, f.kept.config.map(x => `${x.key} ${x.value}`)]; };
  assert.deepEqual(await run([200, 100, 0]), [3, 3, 0, []]); assert.deepEqual(await run([null]), [1, 0, 0, ['recap_email off', 'recap_mail 0']], 'and clears out what’s too old itself');
  assert.deepEqual(await run([{ ready: true, sent: 0, failed: 0, left: 40, error: 'too many today' }]), [1, 0, 40, []], 'no point in asking again right away');
});
test('more members than fit in one answer', async () => {
  const many = fake(Array.from({ length: 450 }, (_, i) => member(`m${String(i).padStart(3, '0')}`, both))); assert.equal((await runRecap(many.args)).made, 450);
  assert.equal(new Set(many.kept.rows.map(r => r.user_id)).size, 450);
});
test('asking the email sender', async () => {
  const real = globalThis.fetch, asked = [], answer = (status, body) => { globalThis.fetch = async (...a) => { asked.push(a); return new Response(body, { status }); }; }, mail = mailer({ url: 'https://x.example/', key: 'k' });
  try {
    answer(200, '{"ready":true,"sent":2,"left":0}'); assert.deepEqual(await mail(), { ready: true, sent: 2, left: 0 }); assert.equal(asked[0][0], 'https://x.example/functions/v1/weekly-recap'); assert.equal(asked[0][1].headers.apikey, 'k');
    answer(404, '{"code":"NOT_FOUND"}'); assert.equal(await mail(), null); answer(500, 'oops'); await assert.rejects(mail(), /weekly-recap 500: oops/);
  } finally { globalThis.fetch = real; }
});

test('a device turned on for the recap gets that, and no trade alerts', async () => {
  const rows = [{ endpoint: 'all', user_id: 'm' }, { endpoint: 'also all', user_id: 'm', alerts: true }, { endpoint: 'recap only', user_id: 'm', alerts: false }, { endpoint: 'someone else', user_id: 'n', alerts: true }];   // the first as an older database has it
  const to = async (more) => { const got = [], db = { select: async () => rows, update: async () => {}, remove: async () => {} }; const n = await pushToMembers({ db, send: async (s) => { got.push(s.endpoint); return 'ok'; }, messages: [{ user: 'm', payload: {} }], ...more }); return [got, n.get('m')]; };
  assert.deepEqual(await to({}), [['all', 'also all'], 2]); assert.deepEqual(await to({ recap: true }), [['all', 'also all', 'recap only'], 3]);
});
