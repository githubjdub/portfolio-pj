// Market news on Home (20270323000000_market_news.sql). Companies' own announcements to the SEC, for the largest companies and for every
// stock a member owns or watches; plus the Fed's rate decisions, inflation and jobs. No news sites: headlines there belong to them.
import { parseFeed, parseCompany, documents, headersUrl, folder, topicOf, readPress, announcement } from './announce.mjs';
import { companyList } from './names.mjs';
import { due, complete, earlier, upcoming, runningOut, statementUrl, reportUrl, readRates, ratesItem, report, pricesItem, jobsItem } from './economy.mjs';
import { tally, formatProblem } from './health.mjs';

const DAY = 864e5, HOUR = 36e5;
export const PARSER = 1;         // raise it after fixing the reader: what couldn't be read is read again
const LARGEST = 500, BIG = 150;  // companies whose news is stored for whoever looks, and whose news everyone sees
const HISTORY = 45, KEEP = 90;   // days: how far back a company starts, and how long its news stays
const FEED = (start) => `https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&company=&dateb=&owner=include&start=${start}&count=100&output=atom`;

/** News about the board and dividends is for the people who own the stock. The rest of a big company's news is for everyone. */
export const forAll = ({ title, body }) => /\b(chief (executive|financial)|C[EF]O)\b/i.test(title) || !/\b(dividend|board|directors?)\b/i.test(title) && !(/change in leadership$/.test(title) && !/\bchief (executive|financial)|\bC[EF]O\b/i.test(body || ''));

/**
 * db: see db.mjs. sec(url): a page of the SEC's site as text, null when it isn't there. web(url, init): any other page as text.
 * state: what the last run left behind. Returns { added, state } for the next one.
 */
export async function runNews({ db, sec, web, state = {}, now = new Date(), log = () => {}, limit = 150, fill = 15 }) {
  const have = new Set((await db.select('market_news', 'select=id&kind=neq.company&limit=1000')).map(r => r.id));   // stops here while the table doesn't exist
  const problems = [];
  let added = 0;
  const save = async (rows) => { for (let i = 0; i < rows.length; i += 100) added += (await db.insertNew('market_news', rows.slice(i, i + 100))).length; };

  // ---- The Fed, inflation and jobs ----
  // Asked for as soon as they're out; one that's late is asked for once an hour.
  const asked = {};
  for (const r of due(now, have)) {
    const last = state.asked?.[r.id]; if (last) asked[r.id] = last;
    const missing = now - r.at > 2 * DAY && `The ${{ rates: 'interest rate decision', prices: 'inflation report', jobs: 'jobs report' }[r.kind]} of ${r.day} hasn’t arrived.`;
    if (last && now - r.at > 3 * HOUR && now - Date.parse(last) < 50 * 6e4) { if (missing) problems.push(missing); continue; }
    try {
      let item = null;
      if (r.kind === 'rates') {
        const said = readRates(await web(statementUrl(r.day)));
        if (said) {
          const same = said.move !== 'keep' && complete(r.day, have) ? await db.select('market_news', `select=id&kind=eq.rates&data->>move=eq.${said.move}&at_=gte.${r.day.slice(0, 4)}-01-01&at_=lt.${r.at.toISOString()}`) : null;
          item = { ...ratesItem(said, same ? same.length + 1 : 0), data: said, url: statementUrl(r.day) };
        }
      } else {
        const got = await report(web, r), last = got && earlier(r);
        if (got) item = { ...(r.kind === 'prices' ? pricesItem : jobsItem)(r.month, got), url: got.url };
        if (last) await db.update('market_news', `id=eq.${last.id}`, { url: reportUrl(last.kind, last.day) });   // the one before has its own address by now
      }
      if (item) { await save([{ id: r.id, kind: r.kind, at_: r.at.toISOString(), big: true, ...item }]); have.add(r.id); delete asked[r.id]; continue; }
    } catch (e) { log(`news: ${r.id}: ${e.message}`); }
    asked[r.id] = now.toISOString();
    if (missing) problems.push(missing);
  }
  await db.upsert('public_config', [{ key: 'market_dates', value: JSON.stringify(upcoming(now)), updated_at: now.toISOString() }], 'key');
  const over = runningOut(now); if (over.length) problems.push(`The known dates end soon (${over.join(', ')}). Add the next ones to lib/dates.mjs.`);

  // ---- Companies ----
  const list = companyList(JSON.parse(await sec('https://www.sec.gov/files/company_tickers.json')));
  const owner = new Map([...list].flatMap(([cik, c]) => c.tickers.map(t => [t, cik])));
  const watched = [];
  for (let off = 0; ; off += 1000) { const page = await db.select('ci_watch', `select=key&kind=eq.ticker&order=user_id,key&offset=${off}&limit=1000`); watched.push(...page.map(w => String(w.key).toUpperCase().replace(/\./g, '-'))); if (page.length < 1000) break; }
  const wanted = new Set([...watched.map(t => owner.get(t)).filter(Boolean), ...[...list.keys()].slice(0, LARGEST)]);   // members' own stocks first

  const seen = new Set(state.seen || []), read = [], rows = [];
  const again = state.parser === PARSER ? [] : state.unread || [], unread = new Map((state.parser === PARSER ? state.unread || [] : []).map(f => [f.accession, f]));
  for (const f of again) seen.delete(f.accession);
  let left = limit, failures = 0;
  /** Reads one filing. Nothing to download when its items are routine. */
  async function take(f, cik) {
    seen.add(f.accession);
    if (!topicOf(f.items) || f.items.includes('5.04')) return;
    const c = list.get(cik), docs = documents(await sec(headersUrl(f.cik, f.accession)) || ''), page = (file) => file ? sec(`${folder(f.cik, f.accession)}/${file}`) : null;
    left--;
    const press = await page(docs.press), main = press && readPress(press, c.name).title ? null : await page(docs.main);
    const ok = Boolean(press || main); read.push(ok ? 1 : 0);
    if (!ok) { unread.set(f.accession, { accession: f.accession, cik: f.cik, at: f.at, items: f.items }); return; }
    const item = announcement({ items: f.items, name: c.name, main, press }); if (!item) return;
    rows.push({ id: `sec-${f.accession}`, kind: 'company', tickers: c.tickers.slice(0, 20), company: c.name, ...item, url: `${folder(f.cik, f.accession)}/${docs.press || docs.main}`, at_: f.at, big: c.rank <= BIG && forAll(item) });
  }
  // The log is public, so it doesn't name the company. After three failures the rest waits for the next run.
  const note = (e) => { if (++failures >= 3) left = 0; log(`news: an announcement couldn’t be loaded: ${e.message.replace(/https?:\S+/g, '…')}`); };
  const attempt = async (f, cik) => { try { await take(f, cik); } catch (e) { seen.delete(f.accession); note(e); } };

  // The newest announcements, until the ones that are known already.
  let empty = false, gap = Boolean(state.seen);
  const fresh = [...again];
  for (let start = 0; start < 1000; start += 100) {
    const text = await sec(FEED(start)) || '', page = parseFeed(text), entries = (text.match(/<entry>/g) || []).length;
    if (!start && !entries) empty = true;
    const unknown = page.filter(f => !seen.has(f.accession)); fresh.push(...unknown);
    if (entries < 100 || unknown.length < page.length || !state.seen) { gap = false; break; }   // the first run starts with today; the history below fills in the rest
  }
  for (const f of fresh) {
    const cik = f.ciks?.find(x => wanted.has(x)) || (wanted.has(f.cik) ? f.cik : null);
    if (!cik) seen.add(f.accession); else if (left > 0 && !seen.has(f.accession)) await attempt(f, cik);
  }
  await save(rows.splice(0));

  // A stock that's new here gets its last weeks: a few companies per run, members' own first.
  const covered = new Set((gap ? [] : state.covered || []).filter(cik => wanted.has(cik))), since = new Date(now - HISTORY * DAY).toISOString().slice(0, 10);
  for (const cik of [...wanted].filter(x => !covered.has(x)).slice(0, fill)) {
    if (left <= 0) break;
    try {
      const text = await sec(`https://data.sec.gov/submissions/CIK${cik.padStart(10, '0')}.json`);
      let missed = false;
      for (const f of text ? parseCompany(JSON.parse(text), since) : []) { await attempt(f, cik); missed ||= !seen.has(f.accession); }   // also the ones passed over before anyone here had the stock
      if (!missed) covered.add(cik);
    } catch (e) { note(e); }
  }
  await save(rows);
  await db.remove('market_news', `kind=eq.company&at_=lt.${new Date(now - KEEP * DAY).toISOString()}`);

  const recent = tally(state.recent, read);
  if (empty) problems.push('The SEC’s list of new announcements came back empty.');
  const health = [...problems, formatProblem(recent)].filter(Boolean);
  log(`news: ${added} added, ${read.length} announcements read, ${wanted.size - covered.size} companies left to fill in`);
  return { added, state: { seen: [...seen].slice(-4000), covered: [...covered], unread: [...unread.values()].slice(-300), parser: PARSER, recent, asked, health } };
}
