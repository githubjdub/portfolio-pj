// The news that matters to every portfolio, straight from the source: the Fed's interest rate decisions (its own statement), and the
// monthly inflation and jobs reports (the Bureau of Labor Statistics' figures). Each becomes one line and a sentence.
import { textLines } from './announce.mjs';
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

const API = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
export const SERIES = { prices: ['CUUR0000SA0', 'CUSR0000SA0'], jobs: ['CES0000000001', 'LNS14000000'] };   // all prices (as measured, and adjusted for the season), jobs in thousands and the unemployment rate
/** Asks for the figures of one report: series id → Map of '2026-11' → value. */
export async function figures(web, kind) {
  const j = JSON.parse(await web(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: SERIES[kind] }) }));
  if (j.status !== 'REQUEST_SUCCEEDED') throw new Error(`figures refused: ${[].concat(j.message || []).join(' ').slice(0, 160) || j.status}`);
  return new Map((j.Results?.series || []).map(s => [s.seriesID, new Map((s.data || []).filter(d => /^M(0\d|1[0-2])$/.test(d.period) && Number.isFinite(Number(d.value))).map(d => [`${d.year}-${d.period.slice(1)}`, Number(d.value)]))]));
}
const back = (month, n) => { const [y, m] = month.split('-').map(Number), i = y * 12 + m - 1 - n; return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`; };
const monthName = (month) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
const change = (now, then) => Math.round((now / then - 1) * 1000) / 10 || 0;

/** null while that month's figures aren't out. */
export function pricesItem(sets, month) {
  const [raw, adj] = SERIES.prices.map(id => sets.get(id)), now = raw?.get(month), then = raw?.get(back(month, 12)), a = adj?.get(month), b = adj?.get(back(month, 1));
  if (!now || !then) return null;
  const year = change(now, then), step = a && b ? change(a, b) : null, name = monthName(month);
  const said = step === null ? '' : step > 0 ? ` Prices rose ${step.toFixed(1)}% in the month.` : step < 0 ? ` Prices slipped ${(-step).toFixed(1)}% in the month.` : ' Prices didn’t change in the month.';
  return { title: year > 0 ? `Prices rose ${year.toFixed(1)}% in a year` : year < 0 ? `Prices fell ${(-year).toFixed(1)}% in a year` : 'Prices are the same as a year ago', body: `The ${name} inflation report.${said}`, data: { month, year, step } };
}
export function jobsItem(sets, month) {
  const [jobs, rate] = SERIES.jobs.map(id => sets.get(id)), before = back(month, 1), now = jobs?.get(month), then = jobs?.get(before), r = rate?.get(month), was = rate?.get(before);
  if (!now || !then || r == null) return null;
  const added = Math.round((now - then) * 1000), n = Math.abs(added).toLocaleString('en-US');
  return { title: added > 0 ? `Employers added ${n} jobs in ${monthName(month)}` : added < 0 ? `Employers cut ${n} jobs in ${monthName(month)}` : `The number of jobs didn’t change in ${monthName(month)}`,
    body: was == null ? `Unemployment is ${r.toFixed(1)}%.` : r === was ? `Unemployment stayed at ${r.toFixed(1)}%.` : `Unemployment is ${r.toFixed(1)}%, ${r > was ? 'up' : 'down'} from ${was.toFixed(1)}% in ${monthName(before)}.`, data: { month, added, rate: r } };
}
