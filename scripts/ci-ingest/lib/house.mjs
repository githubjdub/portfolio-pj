// House of Representatives: Periodic Transaction Reports from the Clerk (disclosures-clerk.house.gov).
// Each year's index is a zip holding {year}FD.txt (tab separated); each PTR is a PDF. Filings typed into the
// e-filing system have a text layer; scanned paper filings don't and are skipped.

/** Raise this after changing the parser: filings it couldn't read before are then read again. */
export const PARSER = 1;
/** Filings typed into the Clerk's site have 8-digit ids starting with 20 and always hold text. The rest are scanned paper. */
export const isTyped = (docId) => /^20\d{6}$/.test(docId);
export const indexZipUrl = (year) => `https://disclosures-clerk.house.gov/public_disc/financial-pdfs/${year}FD.zip`;
export const ptrPdfUrl = (year, docId) => `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${docId}.pdf`;

/** M/D/YYYY to YYYY-MM-DD. */
export function usDate(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, mo, d, y] = m.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** PTR rows ("P" filing type) from the yearly tab-separated index. */
export function parseIndex(text, year) {
  return text.split(/\r?\n/).slice(1).map(line => line.split('\t')).filter(c => c.length >= 9 && c[4] === 'P')
    .map(([, last, first, , , stateDst, , filed, docId]) => ({ last: last.trim(), first: first.trim(), stateDst: stateDst.trim(), year, filed: usDate(filed), docId: docId.trim() }));
}

/** "$1,001 - $15,000", "Over $50,000,000", "$1,000,001 +" to [min, max]. */
export function amountRange(s) {
  const nums = [...String(s || '').matchAll(/\$\s*([\d,]+)/g)].map(m => Number(m[1].replace(/,/g, '')));
  if (!nums.length) return [null, null];
  if (/over/i.test(s) || nums.length === 1) return [nums[0], null];
  return [nums[0], nums[1]];
}

// The transaction type and both dates never wrap, so they anchor each row.
const ANCHOR = /(?:^|\s)([PSE])(?:\s*\(([^)]*)\))?\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+\d{1,2}\/\d{1,2}\/\d{4}\s+((?:Over\s+)?\$[\d,]+(?:\s*-\s*(?:\$[\d,]+)?)?)\s*$/;
const ASSET_CODE = /\[[A-Za-z]{1,3}\]/;
const TICKER_SUFFIX = /\(([A-Za-z][A-Za-z.]{0,5})\)\s*$/;
const OWNER_PREFIX = /^(?:\d{6,}\s+)?(SP|DC|JT)\s+/;
const OWNERS = { SP: 'spouse', JT: 'joint', DC: 'child' };
const TYPES = { P: 'purchase', S: 'sale', E: 'exchange' };

/** Transactions from the text lines of one PTR. */
export function parsePtrLines(lines) {
  const rows = [];
  lines.forEach((line, i) => {
    const m = line.match(ANCHOR);
    if (!m) return;
    const head = line.slice(0, m.index + (m[0].startsWith(' ') ? 1 : 0)).replace(/\s+$/, '');
    const next = (lines[i + 1] || '').trim();
    let amount = m[4].trim();
    const code = next.match(ASSET_CODE);
    const descTail = code ? next.slice(0, code.index).trim() : '';
    const amountTail = code ? next.slice(code.index + code[0].length).trim() : next;
    const headCode = head.match(ASSET_CODE);
    let desc = head.replace(ASSET_CODE, '').trim();
    if (!headCode && descTail) desc = `${desc} ${descTail}`.trim();
    if (amount.endsWith('-') && /^\$[\d,]+/.test(amountTail)) amount = `${amount} ${amountTail.match(/^\$[\d,]+/)[0]}`;
    const ownerCode = desc.match(OWNER_PREFIX)?.[1];
    desc = desc.replace(OWNER_PREFIX, '').replace(/^\d{6,}\s+/, '').trim();
    const ticker = desc.match(TICKER_SUFFIX)?.[1]?.toUpperCase() || null;
    const asset = desc.replace(TICKER_SUFFIX, '').trim();
    const assetType = (headCode || code)?.[0]?.slice(1, -1).toUpperCase() || null;
    const [min, max] = amountRange(amount);
    rows.push({
      ticker, asset, asset_type: assetType, owner: OWNERS[ownerCode] || 'self',
      type: m[1] === 'S' && /partial/i.test(m[2] || '') ? 'sale_partial' : TYPES[m[1]],
      trade_date: usDate(m[3]), amount_text: amount, amount_min: min, amount_max: max
    });
  });
  return rows;
}

/** Text lines from a PDF, rebuilt from positioned text pieces (top to bottom, left to right). */
export async function pdfLines(bytes) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, isEvalSupported: false, verbosity: 0 }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { items } = await page.getTextContent();
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find(r => Math.abs(r.y - y) < 2.5);
      if (!row) rows.push(row = { y, parts: [] });
      row.parts.push({ x, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) lines.push(r.parts.sort((a, b) => a.x - b.x).map(p => p.s.trim()).join(' ').replace(/\s+/g, ' ').trim());
  }
  await doc.destroy();
  return lines;
}
