import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAdvText, classify, snapshots, sizeAndGrowth } from '../lib/adv.mjs';
import { mergeFilings, FUNDS } from '../lib/thirteenf.mjs';
import { asReported, periodStart } from '../lib/arena.mjs';

test('Form ADV text: filing date and each private fund\'s gross asset value', () => {
  const p = parseAdvText(readFileSync(new URL('./fixtures/adv-pershing.txt', import.meta.url), 'utf8'));
  assert.equal(p.crd, 132982);
  assert.equal(p.filed, '2026-06-03');
  assert.equal(p.kind, 'other');
  assert.deepEqual(p.funds[0], { id: '805-3454124007', name: 'PERSHING SQUARE HOLDINGS, LTD.', gav: 17881531504 });
  assert.equal(p.funds.length, 2);
});

test('fund size counts known hedge funds and leaves out unclassified ones', () => {
  const c = classify(132982, [{ id: '805-3454124007', gav: 100 }, { id: '805-0000000000', gav: 5 }]);
  assert.deepEqual(c.gav, { '805-3454124007': 100 });
  assert.equal(c.unknown, 1);
});

test('fund size growth compares the same funds about 1 and 3 years apart, per year', () => {
  const g = sizeAndGrowth([
    { filed: '2023-03-31', gav: { a: 100, b: 50 } },
    { filed: '2025-03-28', gav: { a: 150, c: 10 } },
    { filed: '2026-03-31', gav: { a: 133.1, c: 20, d: 999 } }
  ]);
  assert.equal(g.filed, '2026-03-31');
  assert.equal(g.size, Math.round(133.1 + 20 + 999));
  // 3 years: only fund a is in both (100 -> 133.1), about 10% a year.
  assert.ok(Math.abs(g.g3 - 10) < 0.2, String(g.g3));
  // 1 year: a and c (160 -> 153.1).
  assert.ok(g.g1 < 0 && g.g1 > -5, String(g.g1));
  assert.equal(sizeAndGrowth([]), null);
  // No snapshot near 3 years back: no 3-year growth.
  assert.equal(sizeAndGrowth([{ filed: '2024-09-01', gav: { a: 1 } }, { filed: '2026-03-31', gav: { a: 2 } }]).g3, undefined);
});

test('history from the SEC data files joins later filings', () => {
  const s = snapshots(132982, [{ filed: '2026-06-03', gav: { x: 1 } }]);
  assert.equal(s[s.length - 1].filed, '2026-06-03');
  assert.ok(s.length >= 4 && s.every((x, i) => !i || s[i - 1].filed < x.filed));
});

test('13F filings from a new filer win for quarters both reported', () => {
  const m = mergeFilings([
    { cik: 'new', filings: [{ period: '2026-09-30', filed: '2026-11-16' }, { period: '2026-06-30', filed: '2026-08-14' }] },
    { cik: 'old', filings: [{ period: '2026-06-30', filed: '2026-08-14' }, { period: '2026-03-31', filed: '2026-05-15' }] }
  ]);
  assert.deepEqual(m.map(x => [x.period, x.cik]), [['2026-09-30', 'new'], ['2026-06-30', 'new'], ['2026-03-31', 'old']]);
});

test('fund list: unique filers, each with a name check', () => {
  const ciks = FUNDS.flatMap(f => f.ciks);
  assert.equal(new Set(ciks).size, ciks.length);
  assert.ok(FUNDS.length >= 90);
  for (const f of FUNDS) assert.ok(f.match instanceof RegExp && f.name && f.ciks.length);
});

test('3Y is reported as a yearly rate', () => {
  assert.equal(periodStart('2026-12-17', '3Y'), '2023-12-17');
  const r = asReported('3Y', 33.1, '2023-12-17', '2026-12-17');
  assert.ok(Math.abs(r - 10) < 0.05, String(r));
  assert.equal(asReported('1Y', 12, '2025-12-17', '2026-12-17'), 12);
});

test('ticked boxes: the odd picture in the fund type row is the ticked one', async () => {
  const { readCheckboxes } = await import('../lib/adv.mjs');
  const word = (x, y, w) => `<word xMin="${x}" yMin="${y}" xMax="${x + 20}" yMax="${y + 9}">${w}</word>`;
  const typeRow = (y) => ['hedge', 'fund', 'liquidity', 'fund', 'private', 'equity', 'fund'].map((w, i) => word(60 + i * 40, y, w)).join('');
  const feederRow = (y) => [word(40, y, '(c)'), word(60, y, 'Is'), word(80, y, 'this'), word(100, y, 'a'), word(120, y, '&#34;feeder')].join('');
  const bbox = `<page width="768" height="1008">${feederRow(100)}${typeRow(200)}</page><page width="768" height="1008">${feederRow(100)}${typeRow(200)}</page>`;
  const img = (top, left, src) => `<image top="${top}" left="${left}" width="13" height="16" src="${src}"/>`;
  const types = (ticked) => Array.from({ length: 7 }, (_, i) => img(196, 42 + i * 40 + (i ? 60 : 0), i === ticked ? 'on' : 'off')).join('');
  const xml = `<page number="1">${img(96, 700, 'off')}${img(96, 730, 'on')}${types(0)}</page><page number="2">${img(96, 700, 'on')}${img(96, 730, 'off')}${types(2)}</page>`;
  const r = readCheckboxes(bbox, xml, (src) => src);
  assert.deepEqual(r, [{ hedge: true, feeder: false }, { hedge: false, feeder: true }]);
});

test('fund size growth compares totals when funds were re-registered under new ids', () => {
  const g = sizeAndGrowth([{ filed: '2023-06-01', gav: { old: 100 } }, { filed: '2026-06-01', gav: { new1: 80, new2: 53.1 } }]);
  assert.ok(Math.abs(g.g3 - 10) < 0.2, String(g.g3));
});

test('13F cache keeps the largest positions and the coverage', async () => {
  const { toCache, fromCache } = await import('../lib/thirteenf.mjs');
  const { weightsFrom } = await import('../lib/arena.mjs');
  const holdings = Array.from({ length: 80 }, (_, i) => ({ cusip: String(100000000 + i), name: 'N' + i, value: 80 - i }));
  const c = toCache(holdings);
  assert.equal(c.holdings.length, 60);
  const back = fromCache(c.holdings, c.total);
  const a = weightsFrom(holdings, (x) => x, () => true), b = weightsFrom(back, (x) => x === 'REST' ? null : x, () => true);
  assert.equal(a.coverage, b.coverage);
  assert.deepEqual([...a.weights], [...b.weights]);
});

test('13F alerts: changes by share count, wording per side', async () => {
  const { diff13F, fundAlertTexts } = await import('../lib/thirteenf.mjs');
  const prev = [
    { cusip: 'AAA000001', name: 'APPLE INC', value: 500, shares: 100 },
    { cusip: 'BBB000002', name: 'BOEING CO', value: 300, shares: 100 },
    { cusip: 'CCC000003', name: 'CISCO SYSTEMS INC', value: 199, shares: 100 },
    { cusip: 'TINY00004', name: 'TINY CORP', value: 1, shares: 1 }
  ];
  const next = [
    { cusip: 'AAA000001', name: 'APPLE INC', value: 900, shares: 100 },   // price up only: not a trade
    { cusip: 'BBB000002', name: 'BOEING CO', value: 100, shares: 40 },    // cut 60%
    { cusip: 'DDD000004', name: 'DELL TECHNOLOGIES INC CL C', value: 200, shares: 50 } // new
  ];
  const d = diff13F(prev, next);
  assert.deepEqual(d.opened.map(h => h.cusip), ['DDD000004']);
  assert.deepEqual(d.closed.map(h => h.cusip), ['CCC000003']); // TINY is too small to mention
  assert.deepEqual(d.added, []);
  assert.deepEqual(d.trimmed.map(h => [h.cusip, Math.round(h.change * 100)]), [['BBB000002', -60]]);
  const t = fundAlertTexts('Pershing Square', '2026-09-30', d, c => ({ BBB000002: 'BA' })[c]);
  assert.equal(t.both.title, 'Pershing Square: new quarterly holdings show changes');
  assert.match(t.both.body, /^New: Dell Technologies \(17%\)\. Sold out: Cisco Systems\. Cut: BA \(-60% shares\)\. Holdings at 2026-09-30/);
  assert.match(t.buy.body, /^New: Dell/);
  assert.doesNotMatch(t.buy.body, /Sold out/);
  assert.match(t.sell.body, /^Sold out: Cisco Systems\. Cut: BA/);
  const none = fundAlertTexts('X', '2026-09-30', { opened: [], closed: [], added: [], trimmed: [] });
  assert.deepEqual(none, { both: null, buy: null, sell: null });
});

test('every fund has a known style', () => {
  const styles = new Set(['value', 'activist', 'growth', 'picker', 'multi', 'quant', 'macro', 'event']);
  for (const f of FUNDS) assert.ok(styles.has(f.style), `${f.name}: ${f.style}`);
  assert.equal(FUNDS.filter(f => f.cub).length, 5);
});
