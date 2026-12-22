// SEC EDGAR: insider trades from Form 4 filings (Statement of Changes in Beneficial Ownership).
// Format: https://www.sec.gov/info/edgar/specifications/ownershipxmltechspec

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`)); return m ? m[1] : null; };
const all = (xml, name) => [...xml.matchAll(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'g'))].map(m => m[1]);
const text = (xml, name) => { const v = xml && tag(xml, name); return v == null ? null : decode(v.replace(/<[^>]+>/g, '')).trim() || null; };
// Most values sit in <value>; a few are bare.
const val = (xml, name) => { const v = xml && tag(xml, name); if (v == null) return null; const inner = tag(v, 'value'); return decode((inner ?? v).replace(/<[^>]+>/g, '')).trim() || null; };
const num = (s) => { if (s == null) return null; const n = Number(String(s).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const flag = (s) => s != null && /^(1|true)$/i.test(s.trim());

/** The latest-filings Atom feed: one entry per filer role, so the same accession shows up more than once. */
export function parseCurrentFeed(atom) {
  const out = new Map();
  for (const entry of all(atom, 'entry')) {
    const title = text(entry, 'title') || '';
    const t = title.match(/^(.*?) - (.*) \((\d+)\) \((.*)\)$/);
    if (!t || !/^4(\/A)?$/.test(t[1].trim())) continue;
    const summary = decode(tag(entry, 'summary') || '').replace(/<[^>]+>/g, ' ');
    const acc = summary.match(/AccNo:\s*([\d-]+)/)?.[1];
    if (!acc || out.has(acc)) continue;
    out.set(acc, { accession: acc, form: t[1].trim(), cik: String(Number(t[3])), filedAt: text(entry, 'updated') });
  }
  return [...out.values()];
}

/** Lines of an EDGAR daily form index (form.YYYYMMDD.idx) for Form 4. */
export function parseDailyIndex(idx) {
  const out = [];
  for (const line of idx.split('\n')) {
    const m = line.match(/^(4|4\/A)\s{2,}.*?\s(\d{1,10})\s+(\d{4}-?\d{2}-?\d{2})\s+(edgar\/data\/\S+\.txt)\s*$/);
    if (!m) continue;
    const accession = m[4].match(/(\d{10}-\d{2}-\d{6})\.txt$/)?.[1];
    if (accession) out.push({ accession, form: m[1], cik: m[2], filedAt: m[3].replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') });
  }
  return out;
}

export const filingTextUrl = (cik, accession) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}/${accession}.txt`;
export const filingIndexUrl = (cik, accession) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}/${accession}-index.htm`;

/** Raise this after changing the parser: filings it couldn't read before are then read again. */
export const PARSER = 1;
/** The ownership XML inside a full submission text file (or the XML itself). */
export function ownershipXml(submission) {
  const m = submission.match(/<ownershipDocument>[\s\S]*?<\/ownershipDocument>/);
  return m ? m[0] : null;
}

const CODE_NAMES = { P: 'Open-market purchase', S: 'Open-market sale', A: 'Grant or award', M: 'Option exercise', F: 'Tax withholding', G: 'Gift', D: 'Returned to company', C: 'Conversion', X: 'Option exercise', J: 'Other' };
export const codeName = (c) => CODE_NAMES[c] || 'Other';

/** Rows from one Form 4's non-derivative table (common stock bought, sold, granted...). */
export function parseForm4(xml, { accession, filedAt, url = null } = {}) {
  const doc = ownershipXml(xml) || xml;
  const issuer = tag(doc, 'issuer') || '';
  let ticker = (text(issuer, 'issuerTradingSymbol') || '').toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  if (!ticker || /^(NONE|NA|N)$/.test(ticker)) ticker = null;
  const owners = all(doc, 'reportingOwner');
  const owner = owners[0] || '';
  const rel = tag(owner, 'reportingOwnerRelationship') || '';
  const isDirector = flag(text(rel, 'isDirector')), isOfficer = flag(text(rel, 'isOfficer')), isTenPct = flag(text(rel, 'isTenPercentOwner'));
  const title = text(rel, 'officerTitle') || (isDirector ? 'Director' : isTenPct ? '10% owner' : text(rel, 'otherText')) || null;
  const names = owners.map(o => text(o, 'rptOwnerName')).filter(Boolean);
  const footnotes = all(doc, 'footnotes').join(' ');
  const plannedDoc = flag(text(doc, 'aff10b5One')) || /10b5-1/i.test(footnotes);
  const table = tag(doc, 'nonDerivativeTable') || '';
  return all(table, 'nonDerivativeTransaction').map((t, i) => {
    const shares = num(val(t, 'transactionShares')), price = num(val(t, 'transactionPricePerShare'));
    const code = (text(tag(t, 'transactionCoding') || '', 'transactionCode') || '').toUpperCase();
    return {
      id: `${accession}-n${i + 1}`, accession, ticker,
      company: text(issuer, 'issuerName'), issuer_cik: text(issuer, 'issuerCik')?.replace(/^0+/, '') || null,
      insider: names.join(' & ') || 'Unknown', insider_cik: text(owner, 'rptOwnerCik')?.replace(/^0+/, '') || null,
      title, is_director: isDirector, is_officer: isOfficer, is_ten_pct: isTenPct,
      code: code || '?', acq_disp: val(t, 'transactionAcquiredDisposedCode') || null,
      shares, price, value: shares != null && price != null ? Math.round(shares * price * 100) / 100 : null,
      shares_after: num(val(t, 'sharesOwnedFollowingTransaction')),
      planned: code === 'S' && plannedDoc,
      trade_date: (val(t, 'transactionDate') || '').slice(0, 10) || null,
      filed_at: filedAt, url
    };
  });
}
