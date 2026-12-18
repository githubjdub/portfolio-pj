// Hedge funds' 13F-HR filings: the long US stock positions they report each quarter (45 days after it ends).
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
// Tags may carry a namespace prefix (ns1:infoTable), so match on the local name.
const tagRe = (name, flags = '') => new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, flags);
const tag = (xml, name) => xml.match(tagRe(name))?.[1] ?? null;

export { FUNDS } from './funds.mjs';

export const submissionsUrl = (cik) => `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`;
export const filingIndexJsonUrl = (cik, acc) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g, '')}/index.json`;
export const fileUrl = (cik, acc, name) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g, '')}/${name}`;

/** Original 13F-HR filings (not amendments) from the submissions JSON, newest first. */
export function recent13F(subs, limit = 14) {
  const r = subs?.filings?.recent || {};
  const out = [];
  for (let i = 0; i < (r.form || []).length && out.length < limit; i++) {
    if (r.form[i] !== '13F-HR') continue;
    out.push({ accession: r.accessionNumber[i], filed: r.filingDate[i], period: r.reportDate[i] });
  }
  return out;
}

/**
 * One list from several filers' 13F-HR filings (a manager whose reports moved to a new filer, such as
 * a public parent). lists: newest filer first; for a quarter both filed, the newer filer's report wins.
 */
export function mergeFilings(lists, limit = 14) {
  const by = new Map();
  for (const { cik, filings } of lists) for (const f of filings) if (!by.has(f.period)) by.set(f.period, { ...f, cik });
  return [...by.values()].sort((a, b) => b.period.localeCompare(a.period)).slice(0, limit);
}

/** The information-table XML in a filing's index.json (it isn't the primary document). */
export function infoTableName(indexJson) {
  const items = indexJson?.directory?.item || [];
  const xml = items.map(i => i.name).filter(n => /\.xml$/i.test(n) && !/primary_doc/i.test(n));
  return xml.find(n => /info|table|13f/i.test(n)) || xml[0] || null;
}

/** Long stock positions from an information table, merged by CUSIP. Options (put/call) are left out. */
export function parseInfoTable(xml) {
  const by = new Map();
  for (const m of String(xml || '').matchAll(tagRe('infoTable', 'g'))) {
    const row = m[1];
    if (tag(row, 'putCall')) continue;
    const cusip = decode(tag(row, 'cusip')).toUpperCase();
    const value = Number(decode(tag(row, 'value')).replace(/,/g, ''));
    const type = decode(tag(row, 'sshPrnamtType'));
    if (!/^[0-9A-Z]{9}$/.test(cusip) || !(value > 0) || (type && type !== 'SH')) continue;
    const cur = by.get(cusip) || { cusip, name: decode(tag(row, 'nameOfIssuer')), value: 0 };
    cur.value += value;
    by.set(cusip, cur);
  }
  return [...by.values()].sort((a, b) => b.value - a.value);
}

/** What arena_13f keeps of a filing: the 60 largest positions and the total of all of them. */
export function toCache(holdings, max = 60) {
  return { total: holdings.reduce((s, h) => s + h.value, 0), positions: holdings.length, holdings: holdings.slice(0, max).map(({ cusip, name, value }) => ({ cusip, name, value })) };
}
/** Back from the cache: the rest of the book becomes one unmatched line, so coverage stays right. */
export function fromCache(top, total) {
  const rest = total - top.reduce((s, h) => s + h.value, 0);
  return rest > 0 ? [...top, { cusip: 'REST', name: 'Other positions', value: rest }] : [...top];
}
