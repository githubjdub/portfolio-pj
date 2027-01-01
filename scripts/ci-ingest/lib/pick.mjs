// What a run loads, and whether it still has to.
import { SOURCES } from './health.mjs';

// GitHub's own schedule. It's the fallback for Folio's clock, which starts the same work on time (20270402000000_clock.sql).
const WEEKDAYS = '7,27,47 * * * 1-5';
export const SCHEDULE = {
  [WEEKDAYS]: { clock: 'alerts', sources: 'recap returns board sec house news' },
  '17 */4 * * *': { clock: 'full', sources: 'recap returns board sec house senate members news' },
  '3,33 * * * 0,6': { clock: 'alerts', sources: 'recap returns news' },
  '41 10 * * *': { clock: 'daily', sources: 'arena' }
};

/** What's asked for ends up in a command, so only sources Folio knows and a plain number of days get through. */
export function pick({ event, schedule, asked, days }) {
  const own = event === 'schedule' ? SCHEDULE[schedule] || SCHEDULE[WEEKDAYS] : null;
  const sources = (own ? own.sources : asked || '').split(/\s+/).filter(Boolean), odd = sources.filter(s => !Object.hasOwn(SOURCES, s));
  if (odd.length || !sources.length) throw new Error(`${odd.length ? `Not a source: ${odd.map(s => JSON.stringify(s)).join(', ')}` : 'No sources given'}. Choose from: ${Object.keys(SOURCES).join(' ')}`);
  if (!/^\d{0,3}$/.test(days || '')) throw new Error(`Not a number of days: ${JSON.stringify(days)}`);
  return { sources: sources.join(' '), days: Number(days || 0), clock: own?.clock || null };
}

/** Whether the clock has been starting this by itself. When in doubt it hasn't: loading something twice does no harm, never loading it does. */
export async function clockOn(job, rpc, patience = 10e3) {
  let timer;
  try { return await Promise.race([rpc('clock_on', { p_job: job }), new Promise(r => { timer = setTimeout(r, patience); })]) === true; }
  catch { return false; }   // no clock in the database yet, or it can't be reached
  finally { clearTimeout(timer); }
}
