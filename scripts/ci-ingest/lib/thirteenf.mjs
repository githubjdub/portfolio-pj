// Hedge funds' 13F-HR filings: the long US stock positions they report each quarter (45 days after it ends).
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
// Tags may carry a namespace prefix (ns1:infoTable), so match on the local name.
const tagRe = (name, flags = '') => new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, flags);
const tag = (xml, name) => xml.match(tagRe(name))?.[1] ?? null;

// Well-known funds. The job checks each CIK's filer name before using it and skips any that don't match.
export const FUNDS = [
  { cik: '1067983', name: 'Berkshire Hathaway', manager: 'Warren Buffett', match: /berkshire/i },
  { cik: '1336528', name: 'Pershing Square', manager: 'Bill Ackman', match: /pershing/i },
  { cik: '1649339', name: 'Scion Asset Management', manager: 'Michael Burry', match: /scion/i },
  { cik: '1350694', name: 'Bridgewater Associates', manager: 'Ray Dalio', match: /bridgewater/i },
  { cik: '1037389', name: 'Renaissance Technologies', manager: 'Jim Simons (founder)', match: /renaissance/i },
  { cik: '1656456', name: 'Appaloosa', manager: 'David Tepper', match: /appaloosa/i },
  { cik: '1040273', name: 'Third Point', manager: 'Dan Loeb', match: /third point/i },
  { cik: '1536411', name: 'Duquesne Family Office', manager: 'Stanley Druckenmiller', match: /duquesne/i },
  { cik: '1167483', name: 'Tiger Global', manager: 'Chase Coleman', match: /tiger global/i },
  { cik: '1061768', name: 'Baupost Group', manager: 'Seth Klarman', match: /baupost/i },
  { cik: '1079114', name: 'Greenlight Capital', manager: 'David Einhorn', match: /greenlight/i },
  { cik: '921669', name: 'Icahn Capital', manager: 'Carl Icahn', match: /icahn/i },
  { cik: '1135730', name: 'Coatue Management', manager: 'Philippe Laffont', match: /coatue/i },
  { cik: '1103804', name: 'Viking Global', manager: 'Andreas Halvorsen', match: /viking/i },
  { cik: '1061165', name: 'Lone Pine Capital', manager: 'Stephen Mandel', match: /lone pine/i },
  { cik: '1423053', name: 'Citadel Advisors', manager: 'Ken Griffin', match: /citadel/i },
  { cik: '1709323', name: 'Himalaya Capital', manager: 'Li Lu', match: /himalaya/i },
  { cik: '1697748', name: 'ARK Investment Management', manager: 'Cathie Wood', match: /ark invest/i }
];

export const submissionsUrl = (cik) => `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`;
export const filingIndexJsonUrl = (cik, acc) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g, '')}/index.json`;
export const fileUrl = (cik, acc, name) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.replace(/-/g, '')}/${name}`;

/** Original 13F-HR filings (not amendments) from the submissions JSON, newest first. */
export function recent13F(subs, limit = 7) {
  const r = subs?.filings?.recent || {};
  const out = [];
  for (let i = 0; i < (r.form || []).length && out.length < limit; i++) {
    if (r.form[i] !== '13F-HR') continue;
    out.push({ accession: r.accessionNumber[i], filed: r.filingDate[i], period: r.reportDate[i] });
  }
  return out;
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
