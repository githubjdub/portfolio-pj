// Is the filing data still good? Filing sites change their format without warning, and a changed page usually doesn't
// fail: it just reads as "nothing new". These rules turn that silence into a named problem.
const HOUR = 36e5, DAY = 24 * HOUR;
export const SOURCES = {
  sec: { name: 'Insider trades (SEC Form 4)', late: 12 * HOUR, quiet: 6 * DAY },
  house: { name: 'House trades', late: DAY, quiet: 35 * DAY },
  senate: { name: 'Senate trades', late: 2 * DAY, quiet: 60 * DAY },
  members: { name: 'Members of Congress', late: 4 * DAY },
  arena: { name: 'Hedge funds and return estimates', late: 4 * DAY },
  returns: { name: 'Checked returns on profiles', late: 4 * DAY },
  board: { name: 'Leaderboard results', late: 4 * DAY },
  recap: { name: 'Weekly recap', late: 4 * DAY },
  news: { name: 'Market news', late: 2 * DAY, quiet: 8 * DAY }
};
const KEEP = 30;

/** The last readings of a source, oldest first: 1 = read, 0 = should have been readable and wasn't. */
export const tally = (before, now) => [...(before || []), ...now].slice(-KEEP);
/** Half or more of the latest filings unreadable (and at least 5) means the format changed, not a few odd files. */
export function formatProblem(recent) {
  const bad = (recent || []).filter(x => !x).length;
  return bad >= 5 && bad * 2 >= recent.length ? `${bad} of the last ${recent.length} filings couldn’t be read. The filing format has probably changed.` : null;
}
/** A list that should only grow, or hold steady, lost more than `share` of its entries since the last run. */
export const dropProblem = (now, before, what, share = .3) => before >= 10 && now < before * (1 - share) ? `Only ${now} ${what}, down from ${before} last time.` : null;

const ago = (ms) => ms < 2 * DAY ? `${Math.round(ms / HOUR)} hours` : `${Math.round(ms / DAY)} days`;
/**
 * Everything that needs a person, one line each. `states` are ci_ingest_state rows (`health` holds what the last run
 * noticed), `newest` is the latest filing date we hold per source. Sources that never ran aren't set up, so they're left out.
 */
export function findProblems(states, newest = {}, now = Date.now()) {
  const out = [];
  for (const [source, rule] of Object.entries(SOURCES)) {
    const s = states.find(x => x.source === source); if (!s?.last_run) continue;
    const since = s.last_ok ? now - Date.parse(s.last_ok) : Infinity, add = (kind, text) => out.push({ source, kind, text });
    if (since > rule.late) add('late', `${s.last_ok ? `No successful run for ${ago(since)}` : 'It has never finished a run'}.${s.last_error ? ` Last error: ${s.last_error}` : ''}`);
    for (const text of s.health || []) add('format', text);
    const quiet = rule.quiet && newest[source] ? now - Date.parse(newest[source]) : 0;
    if (quiet > rule.quiet) add('quiet', `No new filings for ${ago(quiet)}, which is unusually long.`);
  }
  return out;
}

/** What an admin has to do about the clock that starts this job (clock_state in the database), if anything. Studio shows it with the steps. */
export function clockProblem(c) {
  const text = { refused: 'GitHub doesn’t accept its key anymore.', stopped: 'The database stopped asking for runs.', soon: `Its key only works until ${c?.until?.slice(0, 10)}.` }[c?.problem];
  return text ? { source: 'clock', kind: c.problem, text } : null;
}

/** Keeps the date a problem was first seen, so a long-running one looks long-running. */
export const withSince = (problems, before, at) => problems.map(p => ({ ...p, since: (before || []).find(b => b.source === p.source && b.kind === p.kind)?.since || at }));

export const nameOf = (p) => SOURCES[p.source]?.name || 'The clock that starts this job';
export const ISSUE_TITLE = 'Folio data needs attention';
export function issueBody(problems, runUrl) {
  return ['Something about the Congress, insider or hedge fund data needs a look. This issue closes by itself once everything is healthy again.', '',
    ...problems.map(p => `- **${nameOf(p)}**: ${p.text}${p.since ? ` (since ${p.since.slice(0, 10)})` : ''}`), '',
    '**What to do**', '', '- *Couldn’t be read*: the filing format changed. The parser is in `scripts/ci-ingest/lib`. After fixing it, raise its `PARSER` number and the skipped filings are read again.',
    '- *No successful run*: open the latest run and read its error. Outages on the filing sites usually pass within a day.', '- *No new filings*: check the filing site by hand. It may simply be quiet.',
    ...(problems.some(p => p.source === 'clock') ? ['- *The clock*: open Studio on Folio, which shows the steps. Until then GitHub’s own schedule starts this job, often hours late.'] : []), ...(runUrl ? ['', `[Latest run](${runUrl})`] : [])].join('\n');
}
/** Same problems as before? Wording that counts hours changes every run, so only source and kind are compared. */
export const signature = (problems) => problems.map(p => `${p.source}/${p.kind}`).sort().join(',');
