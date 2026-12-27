// The news that matters to every portfolio, straight from the source: the Fed's interest rate decisions (its own statement), and the
// monthly inflation and jobs reports (from the Bureau of Labor Statistics). Each becomes one line and a sentence.
import { textLines, decode } from './announce.mjs';
import { RATES, PRICES, JOBS } from './dates.mjs';

const DAY = 864e5;
/** A day and time in New York, as a moment. */
export function newYork(day, time) {
  for (const zone of ['-05:00', '-04:00']) { const at = new Date(`${day}T${time}:00${zone}`); if (at.toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }) === time) return at; }
  return new Date(`${day}T${time}:00-05:00`);
}
const REPORTS = [
  ...RATES.map(day => ({ kind: 'rates', id: `rates-${day}`, day, at: newYork(day, '14:00') })),
  ...Object.entries(PRICES).map(([month, day]) => ({ kind: 'prices', id: `prices-${month}`, month, day, at: newYork(day, '08:30') })),
  ...Object.entries(JOBS).map(([month, day]) => ({ kind: 'jobs', id: `jobs-${month}`, month, day, at: newYork(day, '08:30') }))
].sort((a, b) => a.at - b.at);

/** What came out in the last 45 days and isn't stored yet, oldest first. With a rate decision come the earlier ones of its year, to count "the second raise this year". */
export function due(now, have) {
  const open = REPORTS.filter(r => r.at <= now && !have.has(r.id)), late = (r) => now - r.at < 45 * DAY, years = new Set(open.filter(r => r.kind === 'rates' && late(r)).map(r => r.day.slice(0, 4)));
  return open.filter(r => late(r) || r.kind === 'rates' && years.has(r.day.slice(0, 4)));
}
/** Whether every earlier decision of that year is stored, so counting is safe. */
export const complete = (day, have) => RATES.every(d => d.slice(0, 4) !== day.slice(0, 4) || d >= day || have.has(`rates-${d}`));
/** What comes next, for the site: [{ kind, day }]. */
export const upcoming = (now) => REPORTS.filter(r => now - r.at < DAY).map(({ kind, day }) => ({ kind, day }));
/** The kinds whose known dates end within 40 days. */
export const runningOut = (now) => ['rates', 'prices', 'jobs'].filter(k => !REPORTS.some(r => r.kind === k && r.at - now > 40 * DAY));

const compact = (day) => { const [y, m, d] = day.split('-'); return { ymd: y + m + d, mdy: m + d + y }; };
export const statementUrl = (day) => `https://www.federalreserve.gov/newsevents/pressreleases/monetary${compact(day).ymd}a.htm`;
export const reportUrl = (kind, day) => `https://www.bls.gov/news.release/archives/${kind === 'prices' ? 'cpi' : 'empsit'}_${compact(day).mdy}.htm`;

// "4", "4-1/4", "3‑1/2", "1/4"
const number = (s) => { const [whole, part] = s.replace(/[\u2010-\u2015]/g, '-').replace(/\s/g, '').split(/-(?=\d\/)/), frac = (x) => { const [a, b] = x.split('/'); return b ? a / b : Number(a); }; return part ? Number(whole) + frac(part) : frac(whole); };
const RANGE = /\bto (raise|increase|lower|reduce|maintain|keep|leave) the target range for the federal funds rate (?:unchanged )?(?:by [\d/\s-]+(?:a )?percentage points?,? )?(?:at|to) ([\d/\s\u2010-\u2015-]+?) to ([\d/\s\u2010-\u2015-]+?) percent/i;
/** The Fed's statement: { move: 'raise' | 'cut' | 'keep', low, high }, or null when it doesn't say. */
export function readRates(html) {
  const m = textLines(html).join(' ').match(RANGE); if (!m) return null;
  const low = number(m[2]), high = number(m[3]);
  return low >= 0 && high > low && high < 30 ? { move: /raise|increase/i.test(m[1]) ? 'raise' : /lower|reduce/i.test(m[1]) ? 'cut' : 'keep', low, high } : null;
}
const NTH = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
/** nth: how many times it moved this way this year, this one included. */
export function ratesItem({ move, low, high }, nth) {
  const range = `${low.toFixed(2)}% to ${high.toFixed(2)}%`;
  return move === 'keep' ? { title: 'The Fed left interest rates unchanged', body: `They stay in a range of ${range}.` }
    : { title: `The Fed ${move === 'raise' ? 'raised' : 'cut'} interest rates`, body: `To a range of ${range}${NTH[nth] ? `, the ${NTH[nth]} ${move} this year` : ''}.` };
}

const back = (month, n) => { const [y, m] = month.split('-').map(Number), i = y * 12 + m - 1 - n; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`; };
const monthName = (month) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });

// ---- The two monthly reports. Their own page first: it has the figures in its summary tables, and it's what the news links to ----
/** The latest report is on this page too, until the next one takes its place. */
export const CURRENT = { prices: 'https://www.bls.gov/news.release/cpi.nr0.htm', jobs: 'https://www.bls.gov/news.release/empsit.htm' };
/** One table of such a page: its rows of cells, without footnote marks. */
const rowsOf = (html, id) => [...(html.match(new RegExp(`<table\\b[^>]*\\bid="${id}"[\\s\\S]*?</table>`, 'i'))?.[0] || '').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
  .map(([, row]) => [...row.matchAll(/<(t[hd])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(([, , cell]) => decode(cell.replace(/<sup\b[\s\S]*?<\/sup>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\(\s*\w\s*\)/g, '').replace(/\s+/g, ' ').trim()));
const known = (p) => p.year === null && p.step === null ? null : p;
const amount = (s) => /^-?\d[\d,]*(\.\d+)?$/.test(s || '') ? Number(s.replace(/,/g, '')) : null;
/** What the page says about a month: { year, step } for prices (year is null when nothing was collected a year earlier), { added, rate, was } for jobs.
 *  null when it's about another month, or can't be read. */
export function readReport(html, kind, month) {
  const named = (m) => `${monthName(m).slice(0, 3)}[a-z]*\\.? ${m.slice(0, 4)}`, col = (rows, m) => rows.map(r => r.findIndex(c => new RegExp(`^${named(m)}$`, 'i').test(c))).find(i => i >= 0) ?? -1;
  if (kind === 'prices') {   // the months are under one wide heading; the last column is the change over twelve months
    const rows = rowsOf(html, 'cpi_pressa'), all = rows.find(r => r[0] === 'All items'), i = col(rows, month);
    return !all || i < 0 || !new RegExp(`ended ${named(month)}$`, 'i').test(rows[0].at(-1)) ? null : known({ year: amount(all.at(-1)), step: amount(all[i + 1]) });
  }
  const work = rowsOf(html, 'ces_table10'), people = rowsOf(html, 'cps_empsit_sum'), i = col(work, month), j = col(people, month), before = col(people, back(month, 1));
  const added = i < 0 ? null : amount(work.find(r => r[0] === 'Total nonfarm')?.[i]), rates = people.find(r => r[0] === 'Unemployment rate'), rate = j < 0 ? null : amount(rates?.[j]);
  return added === null || rate === null ? null : { added: Math.round(added * 1000), rate, was: before < 0 ? null : amount(rates[before]) };
}

// The bureau's data service has the same figures, but only answers a few times a day for each address on the internet.
const API = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
export const SERIES = { prices: ['CUUR0000SA0', 'CUSR0000SA0'], jobs: ['CES0000000001', 'LNS14000000'] };   // all prices (as measured, and adjusted for the season), jobs in thousands and the unemployment rate
const change = (now, then) => Math.round((now / then - 1) * 1000) / 10 || 0;
/** The same answer as readReport(), from the service. null while that month isn't out. */
export async function figures(web, kind, month) {
  const j = JSON.parse(await web(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: SERIES[kind] }) }));
  if (j.status !== 'REQUEST_SUCCEEDED') throw new Error(`figures refused: ${[].concat(j.message || []).join(' ').slice(0, 160) || j.status}`);
  const [a, b] = SERIES[kind].map(id => new Map(((j.Results?.series || []).find(s => s.seriesID === id)?.data || []).filter(d => /^M(0\d|1[0-2])$/.test(d.period) && Number.isFinite(Number(d.value))).map(d => [`${d.year}-${d.period.slice(1)}`, Number(d.value)])));
  const now = a.get(month), last = back(month, 1);
  if (kind === 'prices') { const then = a.get(back(month, 12)); return !now ? null : known({ year: then ? change(now, then) : null, step: b.get(month) && b.get(last) ? change(b.get(month), b.get(last)) : null }); }
  return !now || !a.get(last) || b.get(month) == null ? null : { added: Math.round((now - a.get(last)) * 1000), rate: b.get(month), was: b.get(last) ?? null };
}
/** One report's figures and where to read it. null while it isn't out. */
export async function report(web, { kind, month, day }) {
  for (const url of [reportUrl(kind, day), CURRENT[kind]]) { const got = await web(url).then(html => readReport(html, kind, month), () => null); if (got) return { ...got, url }; }
  const got = await figures(web, kind, month);
  return got && { ...got, url: CURRENT[kind] };
}
/** The report before this one, whose page is in the archive by now. */
export const earlier = ({ kind, at }) => REPORTS.filter(r => r.kind === kind && r.at < at).at(-1);

export function pricesItem(month, { year, step }) {
  const name = monthName(month), moved = (when) => step > 0 ? `Prices rose ${step.toFixed(1)}% in ${when}` : step < 0 ? `Prices slipped ${(-step).toFixed(1)}% in ${when}` : `Prices didn’t change in ${when}`;
  return { title: year === null ? moved(name) : year > 0 ? `Prices rose ${year.toFixed(1)}% in a year` : year < 0 ? `Prices fell ${(-year).toFixed(1)}% in a year` : 'Prices are the same as a year ago',
    body: `The ${name} inflation report.${year === null ? ' There’s no figure for the whole year this time.' : step === null ? '' : ` ${moved('the month')}.`}`, data: { month, year, step } };
}
export function jobsItem(month, { added, rate, was }) {
  // The count is a survey of employers. A few thousand either way is no change, and the report itself says so.
  const n = Math.abs(added).toLocaleString('en-US'), name = monthName(month), last = monthName(back(month, 1)), flat = Math.abs(added) < 10_000;
  const rates = was == null ? `Unemployment is ${rate.toFixed(1)}%.` : rate === was ? `Unemployment stayed at ${rate.toFixed(1)}%.` : `Unemployment is ${rate.toFixed(1)}%, ${rate > was ? 'up' : 'down'} from ${was.toFixed(1)}%${flat ? '' : ` in ${last}`}.`;
  return { title: flat ? `The number of jobs barely changed in ${name}` : `Employers ${added > 0 ? 'added' : 'cut'} ${n} jobs in ${name}`, body: flat ? `${added ? `${n} ${added > 0 ? 'more' : 'fewer'} than` : 'The same as'} in ${last}. ${rates}` : rates, data: { month, added, rate } };
}
