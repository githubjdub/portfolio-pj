// Runs after every ingest: checks the data, saves the result for Studio and the site, and keeps one GitHub issue up to date.
import { db as makeDb } from './lib/db.mjs';
import { findProblems, withSince, clockProblem, issueBody, signature, nameOf, ISSUE_TITLE } from './lib/health.mjs';

const env = process.env, db = makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });
const at = new Date().toISOString();
const newestOf = async (table, col, where = '') => (await db.select(table, `select=${col}&${col}=not.is.null${where}&order=${col}.desc&limit=1`))[0]?.[col] || null;

const rows = await db.select('ci_ingest_state', 'select=source,last_run,last_ok,last_error,health:cursor->health,problems:cursor->problems');
const [sec, house, senate, news] = await Promise.all([newestOf('insider_trades', 'filed_at'), newestOf('congress_trades', 'disclosed', '&chamber=eq.house'), newestOf('congress_trades', 'disclosed', '&chamber=eq.senate'), newestOf('market_news', 'at_', '&kind=eq.company').catch(() => null)]);   // no news table before the database update
const problems = withSince(findProblems(rows, { sec, house, senate, news }), rows.find(r => r.source === 'health')?.problems, at);
await db.upsert('ci_ingest_state', [{ source: 'health', last_run: at, last_ok: at, last_error: null, rows_added: 0, cursor: { problems, newest: { sec, house, senate, news } } }], 'source');
// Studio asks the clock itself, so this one only goes into the issue.
const clock = clockProblem(await db.rpc('clock_state', {}).catch(() => null));   // no clock before the database update
if (clock) problems.push(clock);
for (const p of problems) console.log(`::warning::${nameOf(p)}: ${p.text}`);
if (!problems.length) console.log('Data is healthy.');

// One issue at a time: opened when something breaks, updated when the list changes, closed when it's fixed.
if (env.GITHUB_TOKEN && env.GITHUB_REPOSITORY) {
  const api = async (path, method = 'GET', body) => {
    const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${path}`, { method, body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'folio-data-health' } });
    if (!r.ok) throw new Error(`GitHub ${method} ${path.split('?')[0]}: ${r.status}`);
    return r.json();
  };
  try {
    const open = (await api('/issues?state=open&creator=github-actions%5Bbot%5D&per_page=50')).find(i => i.title === ISSUE_TITLE && !i.pull_request);
    const mark = `<!-- ${signature(problems)} -->`, body = `${issueBody(problems, env.RUN_URL)}\n\n${mark}`;
    if (problems.length && !open) await api('/issues', 'POST', { title: ISSUE_TITLE, body });
    else if (problems.length && !open.body?.includes(mark)) { await api(`/issues/${open.number}`, 'PATCH', { body }); await api(`/issues/${open.number}/comments`, 'POST', { body: 'The list above changed.' }); }
    else if (!problems.length && open) { await api(`/issues/${open.number}/comments`, 'POST', { body: 'Everything is healthy again.' }); await api(`/issues/${open.number}`, 'PATCH', { state: 'closed' }); }
  } catch (e) { console.log(`::warning::Couldn't update the GitHub issue: ${e.message}`); }
}
