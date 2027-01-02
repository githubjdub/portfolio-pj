import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseForm4, parseCurrentFeed, parseDailyIndex, ownershipXml } from '../lib/sec.mjs';
import { parsePtrLines, parseIndex, amountRange, usDate } from '../lib/house.mjs';
import { parseReportList, parsePtrTable } from '../lib/senate.mjs';
import { buildMembers, matchHouse, matchSenate } from '../lib/members.mjs';
import { buildPushes, messagePushes, followPushes, syndicatePushes } from '../lib/push.mjs';

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

test('Form 4: Snowflake exercise and sale rows', () => {
  const rows = parseForm4(fx('form4.snow.xml'), { accession: '0001-22-000001', filedAt: '2022-12-15' });
  assert.ok(rows.length >= 2);
  for (const r of rows) {
    assert.equal(r.ticker, 'SNOW');
    assert.equal(r.insider, 'Scarpelli Michael');
    assert.equal(r.trade_date, '2022-12-13');
    assert.match(r.id, /^0001-22-000001-n\d+$/);
    assert.ok(['A', 'D'].includes(r.acq_disp));
  }
  assert.equal(rows[0].code, 'M');
  const ids = new Set(rows.map(r => r.id)); assert.equal(ids.size, rows.length);
});

test('Form 4: award rows, 10b5-1 flag off', () => {
  const rows = parseForm4(fx('374WaterForm4.xml'), { accession: 'x', filedAt: '2025-05-01' });
  assert.ok(rows.length >= 1);
  assert.equal(rows[0].ticker, 'SCWO');
  assert.equal(rows[0].code, 'A');
  assert.ok(rows.every(r => r.planned === false));
});

test('Form 4: derivative-only filing gives no common-stock trades', () => {
  assert.deepEqual(parseForm4(fx('VertexForm4.derivative-only.xml'), { accession: 'y' }), []);
});

test('Form 4: open-market sale under a 10b5-1 plan, value computed', () => {
  const xml = `<SEC-DOCUMENT><XML><ownershipDocument><aff10b5One>1</aff10b5One><issuer><issuerCik>1</issuerCik><issuerName>Acme &amp; Co</issuerName><issuerTradingSymbol>acme</issuerTradingSymbol></issuer>
  <reportingOwner><reportingOwnerId><rptOwnerCik>2</rptOwnerCik><rptOwnerName>Doe Jane</rptOwnerName></reportingOwnerId><reportingOwnerRelationship><isOfficer>1</isOfficer><officerTitle>CEO</officerTitle></reportingOwnerRelationship></reportingOwner>
  <nonDerivativeTable><nonDerivativeTransaction><transactionDate><value>2026-12-01</value></transactionDate><transactionCoding><transactionCode>S</transactionCode></transactionCoding>
  <transactionAmounts><transactionShares><value>1,000</value></transactionShares><transactionPricePerShare><value>12.5</value></transactionPricePerShare><transactionAcquiredDisposedCode><value>D</value></transactionAcquiredDisposedCode></transactionAmounts>
  <postTransactionAmounts><sharesOwnedFollowingTransaction><value>9000</value></sharesOwnedFollowingTransaction></postTransactionAmounts></nonDerivativeTransaction></nonDerivativeTable></ownershipDocument></XML></SEC-DOCUMENT>`;
  assert.ok(ownershipXml(xml));
  const [r] = parseForm4(xml, { accession: 'z', filedAt: '2026-12-03' });
  assert.equal(r.ticker, 'ACME'); assert.equal(r.company, 'Acme & Co'); assert.equal(r.title, 'CEO');
  assert.equal(r.shares, 1000); assert.equal(r.value, 12500); assert.equal(r.planned, true); assert.equal(r.is_officer, true);
});

test('EDGAR feed and daily index', () => {
  const atom = `<feed><entry><title>4 - DOE JANE (0001234567) (Reporting)</title><summary type="html"> &lt;b&gt;Filed:&lt;/b&gt; 2026-12-17 &lt;b&gt;AccNo:&lt;/b&gt; 0001234567-26-000123 &lt;b&gt;Size:&lt;/b&gt; 5 KB</summary><updated>2026-12-17T16:01:02-05:00</updated></entry>
  <entry><title>4 - ACME CO (0000000042) (Issuer)</title><summary type="html">&lt;b&gt;Filed:&lt;/b&gt; 2026-12-17 &lt;b&gt;AccNo:&lt;/b&gt; 0001234567-26-000123</summary><updated>2026-12-17T16:01:02-05:00</updated></entry>
  <entry><title>8-K - ACME CO (0000000042) (Filer)</title><summary>AccNo: 0000000042-26-000001</summary></entry></feed>`;
  const f = parseCurrentFeed(atom);
  assert.equal(f.length, 1); assert.equal(f[0].accession, '0001234567-26-000123'); assert.equal(f[0].cik, '1234567');
  const idx = `Form Type   Company Name   CIK   Date Filed   File Name\n----\n4           ACME CO                                      42          20261217    edgar/data/42/0000000042-26-000009.txt\n10-K        OTHER                                         7          20261217    edgar/data/7/0000000007-26-000001.txt\n`;
  assert.deepEqual(parseDailyIndex(idx), [{ accession: '0000000042-26-000009', form: '4', cik: '42', filedAt: '2026-12-17' }]);
});

test('House: amounts and dates', () => {
  assert.deepEqual(amountRange('$1,001 - $15,000'), [1001, 15000]);
  assert.deepEqual(amountRange('Over $50,000,000'), [50000000, null]);
  assert.equal(usDate('8/3/2026'), '2026-08-03');
  assert.equal(usDate('13/3/2026'), null);
});

test('House: PTR lines incl. wrapped amount, wrapped description, partial sale, filing id', () => {
  const rows = parsePtrLines([
    'SP Apple Inc. - Common Stock (AAPL) [ST] P 08/13/2026 08/18/2026 $1,001 - $15,000',
    'JT Microsoft Corporation - Common Stock (MSFT) [ST] S (partial) 07/01/2026 07/10/2026 $15,001 -',
    '$50,000',
    'Fidelity National Information S 06/02/2026 06/20/2026 $1,001 - $15,000',
    'Services, Inc. (FIS) [ST]',
    '20012345 NVIDIA Corporation - Common Stock (NVDA) [ST] P 05/05/2026 05/09/2026 $100,001 - $250,000',
    'Filing ID #20012345'
  ]);
  assert.equal(rows.length, 4);
  assert.deepEqual([rows[0].ticker, rows[0].owner, rows[0].type, rows[0].trade_date, rows[0].amount_max], ['AAPL', 'spouse', 'purchase', '2026-08-13', 15000]);
  assert.deepEqual([rows[1].ticker, rows[1].owner, rows[1].type, rows[1].amount_min, rows[1].amount_max], ['MSFT', 'joint', 'sale_partial', 15001, 50000]);
  assert.deepEqual([rows[2].ticker, rows[2].type, rows[2].asset_type], ['FIS', 'sale', 'ST']);
  assert.match(rows[2].asset, /Fidelity National Information Services/);
  assert.deepEqual([rows[3].ticker, rows[3].owner], ['NVDA', 'self']);
});

test('House: yearly index keeps PTRs only', () => {
  const txt = 'Prefix\tLast\tFirst\tSuffix\tFilingType\tStateDst\tYear\tFilingDate\tDocID\nHon.\tDoe\tPat\t\tP\tCA12\t2026\t12/16/2026\t20031234\n\tRoe\tSam\t\tO\tTX02\t2026\t5/15/2026\t10055555\n';
  assert.deepEqual(parseIndex(txt, 2026), [{ last: 'Doe', first: 'Pat', stateDst: 'CA12', year: 2026, filed: '2026-12-16', docId: '20031234' }]);
});

test('Senate: report list and PTR table', () => {
  const list = parseReportList([
    ['Jane', 'Smith', 'Smith, Jane (Senator)', '<a href="/search/view/ptr/abc-123/" target="_blank">Periodic Transaction Report for 12/01/2026</a>', '12/10/2026'],
    ['John', 'Roe', 'Roe, John (Senator)', '<a href="/search/view/paper/xyz-9/">Paper</a>', '12/09/2026']
  ]);
  assert.equal(list.length, 2);
  assert.deepEqual([list[0].id, list[0].paper, list[0].filed], ['abc-123', false, '2026-12-10']);
  assert.equal(list[1].paper, true);
  const rows = parsePtrTable([
    ['1', '11/20/2026', 'Spouse', 'NVDA', 'NVIDIA Corporation', 'Stock', 'Purchase', '$15,001 - $50,000', '--'],
    ['2', '11/21/2026', 'Self', '--', 'US Treasury Bill', 'Other Securities', 'Sale (Partial)', '$1,001 - $15,000', '--'],
    ['3', '11/21/2026', 'Self', 'XYZ', 'Something', 'Stock', 'Unknown', '$1,001 - $15,000', '--']
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].ticker, rows[0].owner, rows[0].type, rows[0].amount_min], ['NVDA', 'spouse', 'purchase', 15001]);
  assert.deepEqual([rows[1].ticker, rows[1].type], [null, 'sale_partial']);
});

test('Members: committees joined and filers matched', () => {
  const legs = [
    { id: { bioguide: 'D000001' }, name: { first: 'Patricia', nickname: 'Pat', last: 'Doe', official_full: 'Pat Doe' }, terms: [{ type: 'rep', state: 'CA', district: 12, party: 'Democrat' }] },
    { id: { bioguide: 'S000002' }, name: { first: 'Jane', last: 'Smith' }, terms: [{ type: 'sen', state: 'OH', party: 'Republican' }] }
  ];
  const committees = [{ thomas_id: 'HSBA', name: 'House Committee on Financial Services' }, { thomas_id: 'SSAF', name: 'Senate Committee on Agriculture, Nutrition, and Forestry' }];
  const membership = { HSBA: [{ bioguide: 'D000001' }], HSBA01: [{ bioguide: 'D000001' }], SSAF: [{ bioguide: 'S000002' }] };
  const m = buildMembers(legs, membership, committees);
  assert.deepEqual(m[0].committees, ['Financial Services']);
  assert.equal(m[0].district, '12'); assert.equal(m[1].chamber, 'senate');
  assert.equal(matchHouse(m, { last: 'Doe', first: 'Pat', stateDst: 'CA12' })?.bioguide, 'D000001');
  assert.equal(matchHouse(m, { last: 'Doe', first: 'Pat', stateDst: 'NY01' }), null);
  assert.equal(matchSenate(m, { first: 'Jane M.', last: 'Smith' })?.bioguide, 'S000002');
});

test('Push: one per alert, summary when several', () => {
  const p = buildPushes([
    { alert_id: 1, user_id: 'a', title: 'NVDA: insider buy', body: 'x', ticker: 'NVDA' },
    { alert_id: 2, user_id: 'b', title: 'AAPL', body: 'y', ticker: 'AAPL' },
    { alert_id: 3, user_id: 'b', title: 'MSFT', body: 'z', ticker: 'MSFT' }
  ]);
  assert.equal(p.length, 2);
  assert.equal(p[0].payload.url, '/#/alerts?t=NVDA');
  assert.equal(p[1].payload.url, '/#/alerts');
  assert.equal(p[1].payload.title, '2 new Congress & insider trades');
});

test('Push: says which kind of trades, and opens the stock, or the people you follow when there is none', () => {
  const p = buildPushes([
    { alert_id: 1, user_id: 'a', title: 'NVDA: Pat bought', body: 'x', ticker: 'NVDA', source: 'congress' },
    { alert_id: 2, user_id: 'a', title: 'Rep. Pat reported 12 trades', body: 'y', ticker: null, source: 'congress' },
    { alert_id: 3, user_id: 'b', title: 'Rep. Pat reported 12 trades', body: 'y', ticker: null, source: 'congress' },
    { alert_id: 4, user_id: 'c', title: 'NVDA: Pat sold', body: 'x', ticker: 'NVDA', source: 'insider' },
    { alert_id: 5, user_id: 'c', title: 'NVDA: Sam sold', body: 'x', ticker: 'NVDA', source: 'insider' }
  ]).map(x => x.payload);
  assert.deepEqual(p.map(x => [x.title, x.url]), [['2 new Congress trades', '/#/alerts'], ['Rep. Pat reported 12 trades', '/#/feed'], ['2 new insider trades', '/#/alerts?t=NVDA']]);
});

test('Push: several feed alerts are summarized as feed updates', () => {
  const p = buildPushes([
    { alert_id: 7, user_id: 'a', title: 'Maya made 3 changes', body: 'x', url: '/#/feed' },
    { alert_id: 8, user_id: 'a', title: 'Sam added NVDA (5%)', body: 'y', url: '/#/feed' }
  ]);
  assert.equal(p[0].payload.title, '2 updates from people you follow');
  assert.equal(p[0].payload.url, '/#/feed');
});

test('a message notification says who wrote, never what, and keeps the name out of the open part', () => {
  const p = messagePushes([{ user_id: 'u1', username: 'sorrel', name: 'Sorrel Finch', n: 1, body: 'secret' }, { user_id: 'u2', username: 'theo_grant', name: null, n: 3 },
    ...['ardo', 'wren', 'juniper', 'hollis'].map(username => ({ user_id: 'u3', username, name: `@${username}`, n: 2 }))]);
  assert.deepEqual(p.map(x => x.user), ['u1', 'u2', 'u3']);
  assert.deepEqual(p.map(x => [x.payload.title, x.payload.url]), [['Sorrel Finch sent you a message', '/#/messages/sorrel'], ['@theo_grant sent you 3 messages', '/#/messages/theo_grant'], ['4 people sent you messages', '/#/messages']]);
  assert.equal(p[2].payload.body, '@ardo, @wren, @juniper and 1 more');
  assert.ok(!JSON.stringify(p).includes('secret')); assert.match(p[0].payload.tag, /^dm-[0-9a-f]{16}$/); assert.notEqual(p[0].payload.tag, p[1].payload.tag);
});

test('follow requests on the phone: who asks and who said yes, with no names in the open part', () => {
  const row = (kind, ...who) => ({ user_id: 'u1', kind, who: who.map(name => ({ u: name.toLowerCase().replace(/\W/g, ''), name })), n: who.length });
  const p = followPushes([row('ask', 'Hollis Reed'), row('ask', 'Hollis Reed', '@garnet'), row('yes', 'Wren Ito'), row('yes', '@ardo', '@wren', '@juniper', '@hollis')]);
  assert.deepEqual(p.map(x => [x.payload.title, x.payload.body, x.payload.url]), [['Hollis Reed wants to follow you', 'Say yes or no in your Inbox.', '/#/inbox'], ['2 people want to follow you', 'Hollis Reed, @garnet', '/#/inbox'],
    ['Wren Ito said yes', 'You follow them now.', '/#/u/wrenito'], ['4 people said yes', 'You follow them now: @ardo, @wren, @juniper and 1 more', '/#/feed']]);
  assert.deepEqual([...new Set(p.map(x => x.payload.tag))], ['follow-ask', 'follow-yes']); assert.ok(p.every(x => x.user === 'u1'));
});

test('a syndicate’s notifications: who, never what, and no names in the open part', () => {
  const row = (kind, who, n) => ({ user_id: 'u1', kind, name: 'Harbor Notes', who, n, body: 'secret' });
  const p = syndicatePushes([row('in', null, 1), row('ask', ['Hollis Reed'], 1), row('ask', ['Hollis Reed', '@garnet'], 2), row('new', ['Wren Ito'], 1), row('new', ['@ardo', '@wren', '@juniper', '@hollis'], 9)]);
  assert.deepEqual(p.map(x => [x.payload.title, x.payload.body, x.payload.url]), [['You’re in Harbor Notes', 'Say hi in the chat.', '/#/syndicate'], ['Hollis Reed asks to join Harbor Notes', 'You decide who comes in.', '/#/syndicate/people'],
    ['2 people ask to join Harbor Notes', 'Hollis Reed, @garnet', '/#/syndicate/people'], ['A new message in Harbor Notes', 'From Wren Ito', '/#/syndicate'], ['9 new messages in Harbor Notes', 'From @ardo, @wren, @juniper and 1 more', '/#/syndicate']]);
  assert.ok(!JSON.stringify(p).includes('secret')); assert.deepEqual([...new Set(p.map(x => x.payload.tag))], ['syndicate-in', 'syndicate-ask', 'syndicate-new']);
});
