import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tally, formatProblem, dropProblem, findProblems, withSince, clockProblem, issueBody, signature } from '../lib/health.mjs';
import { isTyped } from '../lib/house.mjs';

const NOW = Date.parse('2026-12-21T18:00:00Z'), h = (n) => new Date(NOW - n * 36e5).toISOString();
const healthy = ['sec', 'house', 'senate', 'members', 'arena'].map(source => ({ source, last_run: h(1), last_ok: h(1), last_error: null, health: [] }));

test('a changed format is caught, a few odd filings are not', () => {
  assert.equal(formatProblem([]), null);
  assert.equal(formatProblem([1, 1, 1, 0, 0, 0, 0]), null, 'four bad ones could be chance');
  assert.equal(formatProblem(tally(Array(30).fill(1), [0, 0, 0, 0, 0])), null, 'five of thirty');
  assert.match(formatProblem(tally(Array(30).fill(1), Array(15).fill(0))), /15 of the last 30/);
  assert.equal(formatProblem(tally(Array(15).fill(0), Array(16).fill(1))), null, 'clears once filings read again');
});
test('House filings that must hold text are told apart from scanned paper', () => { assert.ok(isTyped('20031234')); assert.ok(!isTyped('8221234')); assert.ok(!isTyped('9115810')); });
test('a list that shrinks is a problem, a steady or new one is not', () => {
  assert.match(dropProblem(40, 97, 'funds'), /Only 40 funds, down from 97/);
  assert.equal(dropProblem(90, 97, 'funds'), null); assert.equal(dropProblem(3, 0, 'filings'), null);
});
test('healthy sources give no problems, and ones never set up are ignored', () => { assert.deepEqual(findProblems(healthy, { sec: h(3), house: h(24 * 5), senate: h(24 * 9) }, NOW), []); assert.deepEqual(findProblems([], {}, NOW), []); });
test('late, unreadable and quiet sources are each named', () => {
  const rows = healthy.map(s => s.source === 'senate' ? { ...s, last_ok: h(80), last_error: 'Senate search returned 403' } : s.source === 'house' ? { ...s, health: ['6 of the last 8 filings couldn’t be read.'] } : s);
  const p = findProblems(rows, { sec: h(24 * 9) }, NOW);
  assert.deepEqual(p.map(x => `${x.source}/${x.kind}`), ['sec/quiet', 'house/format', 'senate/late']);
  assert.match(p[2].text, /No successful run for 3 days\. Last error: Senate search returned 403/);
  const first = withSince(p, [{ source: 'senate', kind: 'late', since: '2026-12-18T00:00:00Z' }], h(0));
  assert.equal(first[2].since, '2026-12-18T00:00:00Z'); assert.equal(first[0].since, h(0));
  assert.equal(signature(first), 'house/format,sec/quiet,senate/late');
  assert.match(issueBody(first, 'https://example.com/run'), /\*\*Senate trades\*\*: No successful run for 3 days.*\(since 2026-12-18\)/);
});
test('the clock is in the list only when an admin can do something about it', () => {
  for (const c of [null, undefined, {}, { key: false, ready: true }, { key: true, status: 204 }, { key: true, problem: 'silent' }]) assert.equal(clockProblem(c), null);
  const soon = clockProblem({ problem: 'soon', until: '2027-12-31T23:59:59+00:00' }), refused = clockProblem({ problem: 'refused', status: 401 });
  assert.match(soon.text, /until 2027-12-31/); assert.ok(clockProblem({ problem: 'stopped' }));
  assert.match(issueBody([refused], ''), /\*\*The clock that starts this job\*\*: GitHub doesn’t accept its key anymore\.\n[^]*\*The clock\*: open Studio/);
  assert.equal(signature([refused]), 'clock/refused'); assert.ok(!issueBody([], '').includes('The clock'));
});
