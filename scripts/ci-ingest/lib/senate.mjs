// Senate: Periodic Transaction Reports from efdsearch.senate.gov. The site shows a usage agreement first and
// sits behind bot protection, so this drives a real (headless) browser.
import { amountRange, usDate } from './house.mjs';

export const ROOT = 'https://efdsearch.senate.gov';

/** Rows from the search API: [first, last, office, '<a href="/search/view/ptr/<id>/">...</a>', 'MM/DD/YYYY']. */
export function parseReportList(data) {
  return (data || []).map(r => {
    const href = String(r[3] || '').match(/href="([^"]+)"/)?.[1] || '';
    const id = href.match(/\/view\/(?:ptr|paper)\/([\w-]+)\/?/)?.[1];
    return id ? { first: String(r[0] || '').trim(), last: String(r[1] || '').trim(), office: String(r[2] || '').trim(), id, paper: href.includes('/paper/'), href, filed: usDate(r[4]) } : null;
  }).filter(Boolean);
}

const TYPES = { purchase: 'purchase', 'sale (full)': 'sale', 'sale (partial)': 'sale_partial', sale: 'sale', exchange: 'exchange' };
const OWNERS = { self: 'self', spouse: 'spouse', joint: 'joint', child: 'child', dependent: 'child' };

/** One electronic PTR's table: #, Transaction Date, Owner, Ticker, Asset Name, Asset Type, Type, Amount, Comment. */
export function parsePtrTable(cells) {
  return cells.filter(c => c.length >= 8).map(c => {
    const t = c.map(s => String(s || '').replace(/\s+/g, ' ').trim());
    const ticker = /^[A-Za-z][A-Za-z.\-]{0,6}$/.test(t[3]) && t[3] !== '--' ? t[3].toUpperCase() : null;
    const type = TYPES[t[6].toLowerCase()];
    if (!type) return null;
    const [min, max] = amountRange(t[7]);
    return { trade_date: usDate(t[1]), owner: OWNERS[t[2].toLowerCase()] || t[2].toLowerCase() || 'self', ticker, asset: t[4], asset_type: t[5] || null, type, amount_text: t[7], amount_min: min, amount_max: max };
  }).filter(Boolean);
}

/** Recent electronic PTRs, filed since `since` (YYYY-MM-DD), with their transactions. Skips ids in `seen`. */
export async function fetchSenate(browser, { since, seen = new Set(), maxReports = 40, log = console.log }) {
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' });
  const page = await ctx.newPage();
  try {
    await page.goto(`${ROOT}/search/home/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const agree = page.locator('#agree_statement');
    if (await agree.count()) { await agree.check(); await page.waitForURL(/\/search\/?$/, { timeout: 30000 }).catch(() => {}); }
    const [y, m, d] = since.split('-');
    const list = await page.evaluate(async ({ start }) => {
      const token = document.cookie.match(/csrftoken=([^;]+)/)?.[1] || document.querySelector('[name=csrfmiddlewaretoken]')?.value || '';
      const body = new URLSearchParams({ start: '0', length: '100', report_types: '[11]', filer_types: '[]', submitted_start_date: start, submitted_end_date: '',
        candidate_state: '', senator_state: '', office_id: '', first_name: '', last_name: '', csrfmiddlewaretoken: token });
      const r = await fetch('/search/report/data/', { method: 'POST', body, headers: { 'X-CSRFToken': token, 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) throw new Error(`Senate search returned ${r.status}`);
      return (await r.json()).data;
    }, { start: `${m}/${d}/${y} 00:00:00` });
    const reports = parseReportList(list).filter(r => !seen.has(r.id));
    log(`senate: ${reports.length} new reports`);
    const out = [];
    for (const rep of reports.slice(0, maxReports)) {
      if (rep.paper) { out.push({ report: rep, rows: [] }); continue; }
      await page.goto(ROOT + rep.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
      const cells = await page.$$eval('table tbody tr', trs => trs.map(tr => [...tr.querySelectorAll('td')].map(td => td.innerText)));
      out.push({ report: rep, rows: parsePtrTable(cells) });
      await page.waitForTimeout(1500);
    }
    return out;
  } finally {
    await ctx.close();
  }
}
