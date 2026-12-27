import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, parseCompany, documents, sentences, cut, calm, readPress, announcement, textLines } from '../lib/announce.mjs';
import { companyList, companyName } from '../lib/names.mjs';
import { newYork, due, complete, upcoming, runningOut, readRates, ratesItem, figures, pricesItem, jobsItem, SERIES } from '../lib/economy.mjs';
import { RATES, PRICES, JOBS } from '../lib/dates.mjs';
import { runNews, forAll, PARSER } from '../lib/news.mjs';

const page = (...lines) => `<html><head><title>x</title></head><body>${lines.map(l => `<p>${l}</p>`).join('\n')}</body></html>`;
const entry = (acc, cik, name, items, form = '8-K') => `<entry><title>${form} - ${name} (${cik}) (Filer)</title><summary type="html">&lt;b&gt;Filed:&lt;/b&gt; 2026-12-10 &lt;b&gt;AccNo:&lt;/b&gt; ${acc} ${items.map(i => `&lt;br&gt;Item ${i}: Words`).join('')}</summary><updated>2026-12-10T16:15:41-05:00</updated></entry>`;

test('the list of new filings: announcements only, with every company a filing is for', () => {
  const list = parseFeed(`<feed>${entry('0000909832-26-000101', '0000909832', 'COSTCO WHOLESALE CORP /NEW', ['2.02', '9.01'])}${entry('0000000001-26-000002', '0000000001', 'A INC', ['8.01'], '8-K/A')}${entry('0000000009-26-000001', '0000000010', 'UTILITY CO', ['8.01'])}${entry('0000000009-26-000001', '0000000009', 'PARENT &amp; CO', ['8.01'])}</feed>`);
  assert.deepEqual(list, [{ accession: '0000909832-26-000101', cik: '909832', ciks: ['909832'], at: '2026-12-10T16:15:41-05:00', items: ['2.02', '9.01'] },
    { accession: '0000000009-26-000001', cik: '10', ciks: ['10', '9'], at: '2026-12-10T16:15:41-05:00', items: ['8.01'] }]);
  const recent = { form: ['8-K', '4', '8-K', '8-K/A'], filingDate: ['2026-12-10', '2026-12-09', '2026-10-01', '2026-12-08'], accessionNumber: ['a', 'b', 'c', 'd'], acceptanceDateTime: ['2026-12-10T21:15:41.000Z', '', '', ''], items: ['2.02,9.01', '', '8.01', '8.01'], primaryDocument: ['m.htm', '', '', ''] };
  assert.deepEqual(parseCompany({ cik: '0000909832', filings: { recent } }, '2026-11-01'), [{ accession: 'a', cik: '909832', at: '2026-12-10T21:15:41.000Z', items: ['2.02', '9.01'], main: 'm.htm' }]);
  const heads = '&lt;TYPE&gt;8-K\n&lt;FILENAME&gt;main.htm\n&lt;TYPE&gt;EX-10.1\n&lt;FILENAME&gt;deal.htm\n&lt;TYPE&gt;EX-99.1\n&lt;FILENAME&gt;press.htm\n&lt;TYPE&gt;EX-99.2\n&lt;FILENAME&gt;more.htm\n&lt;TYPE&gt;GRAPHIC\n&lt;FILENAME&gt;logo.jpg';
  assert.deepEqual([documents(heads), documents('')], [{ main: 'main.htm', press: 'press.htm' }, { main: null, press: null }]);
});

test('names the way people say them', () => {
  assert.deepEqual([['COST', 'COSTCO WHOLESALE CORP /NEW'], ['KO', 'COCA COLA CO'], ['SBUX', 'STARBUCKS CORP'], ['NOC', 'NORTHROP GRUMMAN CORP /DE/'], ['SNOW', 'Snowflake Inc.'], ['TXN', 'TEXAS INSTRUMENTS INC'], ['BAC', 'BANK OF AMERICA CORP /DE/'], ['ZZZ', 'ONE LIBERTY PROPERTIES INC']].map(x => companyName(...x)),
    ['Costco', 'Coca-Cola', 'Starbucks', 'Northrop Grumman', 'Snowflake', 'Texas Instruments', 'Bank of America', 'One Liberty Properties']);
  const list = companyList({ 0: { cik_str: 1652044, ticker: 'GOOGL', title: 'Alphabet Inc.' }, 1: { cik_str: 21344, ticker: 'KO', title: 'COCA COLA CO' }, 2: { cik_str: 1652044, ticker: 'GOOG', title: 'Alphabet Inc.' } });
  assert.deepEqual([...list], [['1652044', { tickers: ['GOOGL', 'GOOG'], name: 'Alphabet', rank: 1 }], ['21344', { tickers: ['KO'], name: 'Coca-Cola', rank: 2 }]]);
});

test('sentences, shortened texts and headlines in capitals', () => {
  assert.deepEqual(sentences('Acme Inc. said so. The U.S. unit grew 3.5% to $4.2 billion. Mr. Doe agreed.'), ['Acme Inc. said so.', 'The U.S. unit grew 3.5% to $4.2 billion.', 'Mr. Doe agreed.']);
  assert.deepEqual([cut('one two three', 20), cut('one two, three four', 12)], ['one two three', 'one two…']);
  assert.equal(calm('COSTCO WHOLESALE CORPORATION REPORTS FIRST QUARTER RESULTS WITH EPS UP', 'Costco Wholesale Corporation today reported results for the first quarter. EPS rose with sales, up from a year ago.'), 'Costco Wholesale Corporation reports first quarter results with EPS up');
  assert.equal(calm('Amgen SECURES Pathway for U.S. Launch', ''), 'Amgen Secures Pathway for U.S. Launch');
  assert.deepEqual(textLines('<style>p{}</style><p>&Eacute;lan&nbsp;&#146;s <b>caf&eacute;</b></p><p>​</p><div>two</div>'), ['Élan ’s café', 'two']);
});

const quarter = page('Exhibit 99.1', 'CONTACTS: Investor Relations', 'COSTCO WHOLESALE CORPORATION REPORTS FIRST QUARTER OPERATING RESULTS', 'ISSAQUAH, Wash., December 10, 2026 (GLOBE NEWSWIRE) - Costco Wholesale Corporation (“Costco” or the “Company”) (Nasdaq: COST) today announced its operating results for the first quarter of fiscal 2027, ended November 22, 2026.',
  'Net sales for the quarter increased 12.7 percent, to $74.4 billion, from $66.0 billion last year.', 'Net income for the quarter was $2,517 million, $5.66 per diluted share, compared to $4.50 per diluted share last year.', 'The Company expects net sales of $300 billion for the year, up 10 percent.', 'Net sales $ 74,420 $ 65,980');
test('results: one title for every company, then its own sentences with the numbers', () => {
  assert.deepEqual(announcement({ items: ['2.02', '9.01'], name: 'Costco', press: quarter }), { title: 'Costco reported its quarter', body: 'Net sales for the quarter increased 12.7 percent, to $74.4 billion, from $66.0 billion last year. Net income for the quarter was $2,517 million, $5.66 per diluted share, compared to $4.50 per diluted share last year.' });
  assert.deepEqual(announcement({ items: ['2.02'], name: 'Berkshire Hathaway', press: null, main: page('Item 2.02 Results of Operations', 'On November 1, 2026 it issued a press release.') }), { title: 'Berkshire Hathaway reported its results', body: null });
  const year = page('Accenture Reports Fourth-Quarter and Full-Year Fiscal 2026 Results', 'NEW YORK; September 25, 2026 — Accenture (NYSE: ACN) reported financial results for the fourth quarter and full fiscal year ended August 31, 2026 today.', '• Total revenue was $18.2 billion, an increase of 6% in U.S. dollars');
  assert.deepEqual(announcement({ items: ['2.02'], name: 'Accenture', press: year }), { title: 'Accenture reported its quarter and year', body: 'Total revenue was $18.2 billion, an increase of 6% in U.S. dollars.' });
});
test('other news: the company’s headline and first sentence', () => {
  const board = page('FOR IMMEDIATE RELEASE', 'Contact: Investors 404-676-0001', 'Howard G. Buffett to Rejoin Board of Directors', 'of The Coca-Cola Company', 'ATLANTA, Dec. 14, 2026 – The Coca-Cola Company (NYSE: KO) today announced that Howard G. Buffett has been elected as a director. He served from 2010 to 2017.', 'About The Coca-Cola Company');
  assert.deepEqual(announcement({ items: ['5.02', '9.01'], name: 'Coca-Cola', press: board }), { title: 'Howard G. Buffett to Rejoin Board of Directors of The Coca-Cola Company', body: 'The Coca-Cola Company today announced that Howard G. Buffett has been elected as a director.' });
  assert.equal(readPress(page('Realty INCOME announces holding company reorganization'.toUpperCase(), 'SAN DIEGO, December 15, 2026 /PRNewswire/ -- ...Realty Income Corporation, The Monthly Dividend Company, today announced plans to reorganize the holding company; income stays monthly and the reorganization is simple.'), 'Realty Income').title, 'Realty Income announces holding company reorganization');
  // No press release: a plain title, and what the filing says, ending with how it turned out.
  const talks = page('Item 8.01 Other Events.', 'As previously disclosed, the Board of Directors of Tesla, Inc. had formed a special committee to explore a business combination with SpaceX.', 'The special committees of both companies have been unable to reach agreement on the terms, including on valuation, over the last months.', 'The companies have terminated discussions regarding a potential business combination.', 'SIGNATURES');
  assert.deepEqual(announcement({ items: ['8.01'], name: 'Tesla', main: talks }), { title: 'Tesla: company update', body: 'The Board of Directors of Tesla, Inc. had formed a special committee to explore a business combination with SpaceX. The companies have terminated discussions regarding a potential business combination.' });
  const left = page('Item 5.02. Departure of Directors or Certain Officers; Election of Directors; Appointment of Certain Officers; Compensatory Arrangements of Certain Officers.', 'On November 23, 2026, Brent A. Woodford notified the Company of his decision to retire from the Company.');
  assert.deepEqual(announcement({ items: ['5.02'], name: 'Disney', main: left }), { title: 'Disney: change in leadership', body: 'On November 23, 2026, Brent A. Woodford notified the Company of his decision to retire from the Company.' });
});
test('routine paperwork is no news', () => {
  const release = (title) => page(title, 'NEW YORK, December 1, 2026 – Acme Inc. today announced something that it has to say in a sentence that is long enough to read.');
  for (const t of ['Acme Announces Pricing of $1.5 Billion of Senior Notes Offering', 'Acme to Present at the Goldman Sachs Technology Conference', 'Acme Announces Date of Annual Meeting of Shareholders', 'Acme CEO Updates Shareholders at the UBS Global Media Conference on Dec. 7']) assert.equal(announcement({ items: ['8.01'], name: 'Acme', press: release(t) }), null, t);
  assert.equal(announcement({ items: ['5.07'], name: 'Acme', main: page('Item 5.07 Votes', 'x') }), null, 'a vote');
  assert.equal(announcement({ items: ['5.04', '5.02'], name: 'Acme', main: page('x') }), null, 'a pause in the retirement plan');
  assert.equal(announcement({ items: ['1.01'], name: 'Acme', main: page('Item 1.01 Entry into a Material Definitive Agreement', 'On December 1, 2026, Acme Inc. entered into a credit agreement with a group of banks for $2 billion.') }), null, 'a loan');
  assert.equal(announcement({ items: ['5.02'], name: 'Acme', main: page('Item 5.02 Departure of Directors', 'On December 1, 2026, the committee approved a performance stock award to the officers of the Company named below.') }), null, 'pay');
  assert.equal(announcement({ items: ['8.01'], name: 'Acme', main: page('Item 8.01 Other Events', 'Acme Inc. is filing exhibits to its registration statement for general use and nothing else today.') }), null, 'nothing an owner would want to know');
});
test('what everyone sees, and what only owners see', () => {
  const all = (title, body = null) => forAll({ title, body });
  assert.deepEqual([all('Costco reported its quarter'), all('CrowdStrike to Acquire Zscaler'), all('NVIDIA Board Reinstates Jensen Huang as President, CEO and Board Director'), all('Acme: change in leadership', 'Jo Doe will succeed Al Roe as Chief Financial Officer.')], Array(4).fill(true));
  assert.deepEqual([all('JPMorganChase Elects Paul Ryan to its Board of Directors'), all('Deere & Company Announces Quarterly Dividend'), all('Merck: change in leadership', 'Jo Doe will retire as a director.')], Array(3).fill(false));
});

test('the Fed’s decision, from its own words', () => {
  const say = (s) => readRates(page('For release at 2:00 p.m. EST', `In support of its goals, the Committee decided ${s}. In considering`));
  assert.deepEqual([say('to raise the target range for the federal funds rate by 1/4 percentage point to 4 to 4‑1/4 percent'), say('to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/2 to 3-3/4 percent'), say('to maintain the target range for the federal funds rate at 4 to 4-1/4 percent'), say('to raise the target range for the federal funds rate to 0 to 1/4 percent'), say('to wait')],
    [{ move: 'raise', low: 4, high: 4.25 }, { move: 'cut', low: 3.5, high: 3.75 }, { move: 'keep', low: 4, high: 4.25 }, { move: 'raise', low: 0, high: .25 }, null]);
  assert.deepEqual([ratesItem({ move: 'raise', low: 4, high: 4.25 }, 2), ratesItem({ move: 'cut', low: 3.5, high: 3.75 }, 0), ratesItem({ move: 'keep', low: 4, high: 4.25 }, 1)], [
    { title: 'The Fed raised interest rates', body: 'To a range of 4.00% to 4.25%, the second raise this year.' }, { title: 'The Fed cut interest rates', body: 'To a range of 3.50% to 3.75%.' }, { title: 'The Fed left interest rates unchanged', body: 'They stay in a range of 4.00% to 4.25%.' }]);
});
const answer = (kind, a, b) => ({ status: 'REQUEST_SUCCEEDED', message: [], Results: { series: [a, b].map((values, i) => ({ seriesID: SERIES[kind][i], data: Object.entries(values).map(([m, value]) => ({ year: m.slice(0, 4), period: `M${m.slice(5)}`, periodName: 'x', value, footnotes: [{}] })) })) } });
const PRICED = answer('prices', { '2026-11': '336.120', '2026-10': '336.400', '2025-11': '324.122', '2025-10': '-' }, { '2026-11': '336.500', '2026-10': '336.840' });
const HIRED = answer('jobs', { '2026-11': '159552', '2026-10': '159488' }, { '2026-11': '4.6', '2026-10': '4.5' });
test('inflation and jobs, from the published figures', async () => {
  const get = (j) => figures(async (url, init) => { assert.deepEqual([url, init.method], ['https://api.bls.gov/publicAPI/v1/timeseries/data/', 'POST']); return JSON.stringify(j); }, j === HIRED ? 'jobs' : 'prices');
  const p = await get(PRICED), j = await get(HIRED);
  assert.deepEqual(pricesItem(p, '2026-11'), { title: 'Prices rose 3.7% in a year', body: 'The November inflation report. Prices slipped 0.1% in the month.', data: { month: '2026-11', year: 3.7, step: -.1 } });
  assert.deepEqual([pricesItem(p, '2026-12'), pricesItem(p, '2026-10')], [null, null], 'not out yet, and a month without a figure a year earlier');
  assert.deepEqual(jobsItem(j, '2026-11'), { title: 'Employers added 64,000 jobs in November', body: 'Unemployment is 4.6%, up from 4.5% in October.', data: { month: '2026-11', added: 64000, rate: 4.6 } });
  assert.equal(jobsItem(j, '2026-12'), null);
  await assert.rejects(get({ status: 'REQUEST_NOT_PROCESSED', message: ['daily threshold reached'] }), /daily threshold/);
});
test('the calendar', () => {
  assert.deepEqual([newYork('2027-01-27', '14:00'), newYork('2027-07-28', '14:00')].map(d => d.toISOString()), ['2027-01-27T19:00:00.000Z', '2027-07-28T18:00:00.000Z']);
  const now = new Date('2027-01-02T15:00:00Z'), ids = due(now, new Set()).map(r => r.id);
  assert.deepEqual([ids.filter(i => i.startsWith('rates')).length, ids.at(-1), ids.includes('jobs-2026-11')], [8, 'prices-2026-11', true], 'the whole year of rate decisions comes with the last one');
  assert.deepEqual(due(now, new Set(ids)), []);
  assert.deepEqual([complete('2026-12-09', new Set(ids)), complete('2026-12-09', new Set()), complete('2027-01-27', new Set())], [true, false, true]);
  assert.deepEqual(upcoming(now).slice(0, 3), [{ kind: 'jobs', day: '2027-01-08' }, { kind: 'prices', day: '2027-01-13' }, { kind: 'rates', day: '2027-01-27' }]);
  assert.deepEqual([runningOut(now), runningOut(new Date('2029-01-01T00:00:00Z'))], [[], ['rates', 'prices', 'jobs']]);
  for (const days of [RATES, Object.values(PRICES), Object.values(JOBS)]) assert.ok(days.every((d, i) => /^20\d\d-\d\d-\d\d$/.test(d) && (!i || d > days[i - 1]) && new Date(`${d}T12:00:00Z`).getUTCDay() % 6), 'in order, on weekdays');
});

// The SEC's pages and the database, just enough of them for a run
function world({ watched = [], feed = [], companies = {}, files = {} } = {}) {
  const kept = { rows: [], config: null, removed: [], asked: [] };
  const sec = async (url) => {
    kept.asked.push(url.replace('https://', ''));
    if (url.includes('company_tickers')) return JSON.stringify({ 0: { cik_str: 21344, ticker: 'KO', title: 'COCA COLA CO' }, 1: { cik_str: 1067983, ticker: 'BRK-B', title: 'BERKSHIRE HATHAWAY INC' }, 2: { cik_str: 1067983, ticker: 'BRK-A', title: 'BERKSHIRE HATHAWAY INC' }, ...Object.fromEntries(Array.from({ length: 600 }, (_, i) => [i + 3, { cik_str: 5e6 + i, ticker: `T${i}`, title: `COMPANY ${i} INC` }])) });
    if (url.includes('getcurrent')) return url.includes('start=0&') ? `<feed>${feed.join('')}</feed>` : '<feed></feed>';
    if (url.includes('data.sec.gov')) return companies[String(Number(url.match(/CIK(\d+)/)[1]))] || JSON.stringify({ cik: '1', filings: { recent: { form: [] } } });
    if (url.endsWith('-index-headers.html')) return '&lt;TYPE&gt;8-K\n&lt;FILENAME&gt;main.htm\n&lt;TYPE&gt;EX-99.1\n&lt;FILENAME&gt;press.htm';
    const acc = url.match(/data\/\d+\/(\d+)\//)[1]; if (files[acc] === 'fail') throw new Error(`SEC 503 for ${url}`);
    return url.endsWith('press.htm') ? files[acc] ?? null : null;
  };
  const db = {
    select: async (table, q) => table === 'market_news' ? kept.rows.filter(r => r.kind !== 'company' && (!q.includes('move=eq.') || r.data?.move === q.match(/move=eq\.(\w+)/)[1] && r.kind === 'rates')).map(r => ({ id: r.id })) : q.includes('offset=0&') ? watched.map(key => ({ key })) : [],
    insertNew: async (table, rows) => { const fresh = rows.filter(r => !kept.rows.some(k => k.id === r.id)); kept.rows.push(...fresh); return fresh; },
    upsert: async (table, rows) => { kept.config = rows[0]; }, remove: async (table, q) => { kept.removed.push(q); } };
  const web = async (url) => { if (url.includes('monetary20261209a')) return page('The Committee decided to raise the target range for the federal funds rate by 1/4 percentage point to 4 to 4-1/4 percent.');
    if (url.includes('monetary2026')) return page('The Committee decided to maintain the target range for the federal funds rate at 3-3/4 to 4 percent.'); if (url.includes('api.bls.gov')) throw new Error('503 for it'); throw new Error(`404 for ${url}`); };
  return { kept, args: { db, sec, web, now: new Date('2026-12-27T15:00:00Z') } };
}
const names = (rows) => rows.filter(r => r.kind === 'company').map(r => `${r.tickers[0]} ${r.title} ${r.big}`);
const press = page('Acme Completes Purchase of Beta', 'NEW YORK, December 23, 2026 – Acme Inc. today announced that it has completed its purchase of Beta Corp., the largest in its history.');
const history = (cik, ...accs) => JSON.stringify({ cik, filings: { recent: { form: accs.map(() => '8-K'), filingDate: accs.map(() => '2026-12-01'), accessionNumber: accs, acceptanceDateTime: accs.map(() => '2026-12-01T21:00:00.000Z'), items: accs.map(() => '8.01'), primaryDocument: accs.map(() => 'main.htm') } } });

test('a run: new announcements of the largest companies and of members’ stocks, each once', async () => {
  const w = world({ watched: ['T590', 'brk.b', 'NOPE'], feed: [entry('0000000001-26-000001', '5000590', 'SMALL', ['8.01']), entry('0000000001-26-000002', '5000595', 'NOBODY OWNS', ['8.01']), entry('0000000001-26-000003', '5000001', 'LARGE', ['8.01']), entry('0000000001-26-000004', '5000002', 'VOTE', ['5.07'])],
    files: { '000000000126000001': press, '000000000126000003': press, '000000000126000009': press }, companies: { 1067983: history('1067983', '0000000001-26-000009') } });
  const first = await runNews({ ...w.args, fill: 3 });
  assert.deepEqual(names(w.kept.rows), ['T590 Acme Completes Purchase of Beta false', 'T1 Acme Completes Purchase of Beta true', 'BRK-B Acme Completes Purchase of Beta true']);
  const row = w.kept.rows.find(r => r.tickers?.[0] === 'BRK-B');
  assert.deepEqual([row.id, row.tickers, row.company, row.url, row.at_], ['sec-0000000001-26-000009', ['BRK-B', 'BRK-A'], 'Berkshire Hathaway', 'https://www.sec.gov/Archives/edgar/data/1067983/000000000126000009/press.htm', '2026-12-01T21:00:00.000Z']);
  assert.ok(!w.kept.asked.some(u => u.includes('000000000126000002') || u.includes('000000000126000004')), 'nothing is downloaded for a company nobody here owns, or for a vote');
  // The Fed's year comes with its last decision; reports that aren't out are asked for again later.
  assert.deepEqual(w.kept.rows.filter(r => r.kind === 'rates').map(r => r.body).slice(-2), ['They stay in a range of 3.75% to 4.00%.', 'To a range of 4.00% to 4.25%, the first raise this year.']);
  assert.deepEqual([Object.keys(first.state.asked), first.state.health], [['jobs-2026-11', 'prices-2026-11'], ['The jobs report of 2026-12-04 hasn’t arrived.', 'The inflation report of 2026-12-10 hasn’t arrived.']]);
  assert.deepEqual([w.kept.config.key, JSON.parse(w.kept.config.value)[0]], ['market_dates', { kind: 'jobs', day: '2027-01-08' }]);
  assert.deepEqual([first.state.covered.length, first.state.parser], [3, PARSER]);
  // Again: nothing twice, the next companies are filled in, and a late report isn't asked for within the hour but still counts as missing.
  const before = w.kept.rows.length, asked = w.kept.asked.length, second = await runNews({ ...w.args, now: new Date('2026-12-27T15:20:00Z'), state: first.state, fill: 3 });
  assert.deepEqual([w.kept.rows.length, second.added, second.state.covered.length, second.state.health.length], [before, 0, 6, 2]);
  assert.equal(w.kept.asked.length - asked, 5, 'the company list, the feed and three companies');
});
test('a stock someone adds later gets the weeks that were passed over', async () => {
  const w = world({ feed: [entry('0000000001-26-000002', '5000595', 'SMALL', ['8.01'])], files: { '000000000126000002': press }, companies: { 5000595: history('5000595', '0000000001-26-000002') } });
  const first = await runNews({ ...w.args, fill: 0 }); assert.equal(names(w.kept.rows).length, 0);
  const later = world({ watched: ['T595'], feed: [entry('0000000001-26-000002', '5000595', 'SMALL', ['8.01'])], files: { '000000000126000002': press }, companies: { 5000595: history('5000595', '0000000001-26-000002') } });
  await runNews({ ...later.args, state: first.state, fill: 1 });
  assert.deepEqual(names(later.kept.rows), ['T595 Acme Completes Purchase of Beta false']);
});
test('when the site is down or a page can’t be read', async () => {
  const many = Array.from({ length: 6 }, (_, i) => entry(`0000000001-26-00010${i}`, '5000001', 'LARGE', ['8.01'])), files = Object.fromEntries(many.map((_, i) => [`00000000012600010${i}`, 'fail'])), lines = [];
  const w = world({ feed: many, files }), out = await runNews({ ...w.args, fill: 2, log: (l) => lines.push(l) });
  assert.deepEqual([names(w.kept.rows).length, out.state.covered, out.state.seen.length], [0, [], 0], 'after three failures the rest waits');
  assert.ok(!lines.some(l => /sec\.gov|T1\b|5000001/.test(l)), 'the public log doesn’t say which company');
  // Unreadable: remembered, and read again once the reader has been fixed.
  const odd = world({ feed: many }), one = await runNews({ ...odd.args, fill: 0 });
  assert.deepEqual([one.state.unread.length, one.state.health.filter(h => /couldn’t be read/.test(h)).length], [6, 1]);
  const fixed = world({ feed: many, files: Object.fromEntries(many.map((_, i) => [`00000000012600010${i}`, press])) }), two = await runNews({ ...fixed.args, fill: 0, state: { ...one.state, parser: 0 } });
  assert.deepEqual([names(fixed.kept.rows).length, two.state.unread.length], [6, 0]);
  assert.match((await runNews({ ...world().args, fill: 0 })).state.health.join(), /came back empty/);
});
