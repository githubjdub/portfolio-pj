// Folio's Congress & Insiders ingest. Runs on a schedule in GitHub Actions (.github/workflows/congress-insiders.yml).
//   node ingest.mjs sec house          # insider trades and House trades
//   node ingest.mjs senate members     # Senate trades (needs Playwright's Chromium) and member details
//   node ingest.mjs sec --backfill-days 5
// Environment: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SEC_USER_AGENT ("Folio Analyzer you@yourdomain.com"),
// optional VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT for phone notifications.
import { unzipSync, strFromU8 } from 'fflate';
import { db as makeDb } from './lib/db.mjs';
import * as sec from './lib/sec.mjs';
import * as house from './lib/house.mjs';
import { loadMembers, matchHouse, matchSenate } from './lib/members.mjs';
import { pushSender, pushToMembers, buildPushes, messagePushes, followPushes, syndicatePushes } from './lib/push.mjs';
import { priceLoader } from './lib/prices.mjs';
import * as tf from './lib/thirteenf.mjs';
import { figiMapper } from './lib/openfigi.mjs';
import { congressEstimate, fundEstimate, fundMonths, weightsFrom, hashSeed, PERIODS } from './lib/arena.mjs';
import * as adv from './lib/adv.mjs';
import { runLeaderboard } from './lib/board.mjs';
import { checkReturns } from './lib/returns.mjs';
import { runRecap, mailer } from './lib/recap.mjs';
import { runNews } from './lib/news.mjs';
import { tally, formatProblem, dropProblem } from './lib/health.mjs';
import { execFile } from 'node:child_process';
import { writeFile, readFile, rm, mkdtemp } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, basename, isAbsolute } from 'node:path';

const args = process.argv.slice(2);
const sources = args.filter(a => !a.startsWith('--') && !/^\d+$/.test(a));
const backfillDays = Number(args[args.indexOf('--backfill-days') + 1]) || 0;
const env = process.env;
if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
const db = makeDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

// SEC asks automated tools to identify themselves with a contact address and stay under 10 requests a second.
const SEC_UA = env.SEC_USER_AGENT || '';
// The daily run goes on next to the others, so it takes longer pauses: together they stay under it too.
const SEC_PAUSE = sources.includes('arena') ? 400 : 150;
let lastSec = 0;
async function secFetch(url, { missingOk = false } = {}) {
  if (!/@/.test(SEC_UA)) throw new Error('Set SEC_USER_AGENT to a name and contact email, e.g. "Folio Analyzer admin@example.com" (SEC requires it).');
  // Waits before each retry. SEC also answers 403 when it briefly blocks a busy client, so a 403 is retried
  // with longer pauses than a server error.
  const backoff = [2000, 5000, 15000, 30000];
  let status = 0;
  for (let attempt = 0; attempt <= backoff.length; attempt++) {
    const wait = lastSec + SEC_PAUSE - Date.now(); if (wait > 0) await sleep(wait);
    lastSec = Date.now();
    let r;
    try { r = await fetch(url, { headers: { 'User-Agent': SEC_UA, 'Accept-Encoding': 'gzip, deflate' } }); }
    catch (e) { status = e.message; if (attempt < backoff.length) await sleep(backoff[attempt]); continue; }
    if (r.ok) return r.text();
    if (r.status === 404) return null;
    // SEC answers 403 for archive files that don't exist yet (e.g. today's daily index before day end).
    if (r.status === 403 && missingOk) return null;
    status = r.status;
    if (r.status !== 403 && r.status !== 429 && r.status < 500) throw new Error(`SEC ${r.status} for ${url}`);
    if (attempt < backoff.length) await sleep(backoff[attempt] * (r.status === 403 ? 2 : 1));
  }
  if (status === 403) throw new Error(`SEC 403 for ${url} (still refused after ${backoff.length} retries)`);
  throw new Error(`SEC kept failing for ${url}`);
}
async function getText(url, init = {}) { const r = await fetch(url, { ...init, headers: { 'User-Agent': 'FolioAnalyzer/1.0 (+https://folioanalyzer.com)', ...init.headers } }); if (!r.ok) throw new Error(`${r.status} for ${url}`); return r.text(); }
async function getBytes(url) { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FolioAnalyzer/1.0; +https://folioanalyzer.com)' } }); if (r.status === 404) return null; if (!r.ok) throw new Error(`${r.status} for ${url}`); return new Uint8Array(await r.arrayBuffer()); }

async function getState(source) { return (await db.select('ci_ingest_state', `source=eq.${source}&select=cursor`))[0]?.cursor || {}; }
async function setState(source, patch) { await db.upsert('ci_ingest_state', [{ source, last_run: new Date().toISOString(), ...patch }], 'source'); }

const send = pushSender({ publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT });
if (env.VAPID_PUBLIC_KEY) await db.upsert('public_config', [{ key: 'vapid_public_key', value: env.VAPID_PUBLIC_KEY, updated_at: new Date().toISOString() }], 'key');

const groups = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** Creates alerts for the members watching the new trades (free for everyone; ci_fanout decides what's worth telling), then sends them to their phones. */
async function fanout(source, ids) {
  if (!ids.length) return 0;
  const alerts = [];
  // Small batches: one answer holds at most 1,000 alerts.
  for (const some of groups(ids, 25)) alerts.push(...await db.rpc('ci_fanout', { p_source: source, p_trade_ids: some }));
  await pushAlerts(alerts.map(a => ({ ...a, source })));
  log(`${source}: ${alerts.length} alerts`);
  return alerts.length;
}

/** Sends new alerts to the phones of the members they're for. */
async function pushAlerts(alerts) {
  if (alerts.length && send) {
    await pushToMembers({ db, send, messages: buildPushes(alerts) });
    for (const some of groups(alerts, 500)) await db.update('ci_alerts', `id=in.(${some.map(a => a.alert_id).join(',')})`, { pushed_at: new Date().toISOString() });
  }
}

async function runSec() {
  const state = await getState('sec');
  const seen = new Set(state.seen || []);
  // Filings the parser couldn't read are kept, and read again once the parser has been fixed.
  let unread = state.unread || [], filings = [], feedEmpty = false;
  if (state.parser !== sec.PARSER) { for (const f of unread) seen.delete(f.accession); filings.push(...unread); unread = []; }
  if (backfillDays) {
    for (let d = backfillDays; d >= 0; d--) {
      const day = new Date(Date.now() - d * 864e5); if ([0, 6].includes(day.getUTCDay())) continue;
      const ymd = day.toISOString().slice(0, 10).replace(/-/g, '');
      const idx = await secFetch(`https://www.sec.gov/Archives/edgar/daily-index/${day.getUTCFullYear()}/QTR${Math.floor(day.getUTCMonth() / 3) + 1}/form.${ymd}.idx`, { missingOk: true });
      if (idx) filings.push(...sec.parseDailyIndex(idx));
      else log(`sec: no daily index for ${ymd} yet (published after the day ends, or a market holiday)`);
    }
  } else {
    // The latest-filings feed, newest first, until we reach filings we already have.
    for (let start = 0; start < 2000; start += 100) {
      const page = sec.parseCurrentFeed(await secFetch(`https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=4&company=&dateb=&owner=include&start=${start}&count=100&output=atom`) || '');
      if (!start && !page.length) feedEmpty = true;
      const fresh = page.filter(f => !seen.has(f.accession));
      filings.push(...fresh);
      if (!page.length || fresh.length < page.length) break;
    }
  }
  filings = [...new Map(filings.filter(f => !seen.has(f.accession)).map(f => [f.accession, f])).values()];
  const limit = backfillDays ? 6000 : 1500;
  log(`sec: ${filings.length} new Form 4 filings${filings.length > limit ? `, reading the first ${limit}` : ''}`);
  let added = 0, alerts = 0, batch = [];
  const read = [];
  const flush = async () => {
    if (!batch.length) return;
    const rows = await db.insertNew('insider_trades', batch);
    added += rows.length; alerts += await fanout('insider', rows.filter(r => r.code === 'P' || r.code === 'S').map(r => r.id));
    batch = [];
  };
  for (const f of filings.slice(0, limit)) {
    try {
      const txt = await secFetch(sec.filingTextUrl(f.cik, f.accession));
      if (txt) { const ok = Boolean(sec.ownershipXml(txt)); read.push(ok ? 1 : 0); if (!ok) unread.push(f); }
      if (txt) batch.push(...sec.parseForm4(txt, { accession: f.accession, filedAt: f.filedAt, url: sec.filingIndexUrl(f.cik, f.accession) }));
      seen.add(f.accession);
    } catch (e) { log(`sec: ${f.accession}: ${e.message}`); }
    if (batch.length >= 200) await flush();
  }
  await flush();
  const recent = tally(state.recent, read);
  const health = [feedEmpty && 'The SEC’s list of new filings came back empty.', formatProblem(recent)].filter(Boolean);
  await setState('sec', { cursor: { seen: [...seen].slice(-5000), parser: sec.PARSER, unread: unread.slice(-500), recent, health }, last_ok: new Date().toISOString(), last_error: null, rows_added: added });
  log(`sec: ${added} trades added`);
}

let membersCache = null;
async function members() {
  if (!membersCache) membersCache = await db.select('congress_members', 'select=*&limit=1000');
  if (!membersCache.length) { await runMembers(); membersCache = await db.select('congress_members', 'select=*&limit=1000'); }
  return membersCache;
}

async function runMembers() {
  const list = await loadMembers(getText);
  if (list.length < 400) throw new Error(`Only ${list.length} members in the list; kept the old one`);
  await db.upsert('congress_members', list.map(({ nickname, ...m }) => ({ ...m, updated_at: new Date().toISOString() })), 'bioguide');
  membersCache = null;
  await setState('members', { last_ok: new Date().toISOString(), last_error: null, rows_added: list.length });
  log(`members: ${list.length}`);
}

async function runHouse() {
  const state = await getState('house');
  const done = new Set(state.done || []);
  // Past years whose every PTR has been read; their yearly index isn't downloaded again.
  const finished = new Set(state.finished || []);
  const year = new Date().getUTCFullYear();
  let unread = state.unread || [];
  if (state.parser == null) {   // first run with this check: typed filings marked as read that never gave a trade
    const have = new Set((await selectAll('congress_trades', `select=doc_id&chamber=eq.house&disclosed=gte.${year}-01-01&order=id`)).map(r => r.doc_id));
    unread = [...done].filter(id => house.isTyped(id) && !have.has(id));
  }
  if (state.parser !== house.PARSER) { for (const id of unread) done.delete(id); unread = []; }
  const entries = [], byYear = new Map();
  for (let y = year - CONGRESS_YEARS; y <= year; y++) {
    if (finished.has(y)) continue;
    const zip = await getBytes(house.indexZipUrl(y));
    if (!zip) continue;
    const files = unzipSync(zip, { filter: f => f.name === `${y}FD.txt` });
    const list = house.parseIndex(strFromU8(files[`${y}FD.txt`] || new Uint8Array()), y);
    byYear.set(y, list);
    entries.push(...list);
  }
  // Newest first, so new filings are never held up by the history still being filled in.
  const waiting = entries.filter(e => !done.has(e.docId)).sort((a, b) => (b.filed || '').localeCompare(a.filed || ''));
  const todo = waiting.slice(0, 300); // about 2–3 minutes; clears the 3-year backlog in a few days
  log(`house: ${entries.length} PTRs in ${byYear.size} yearly indexes, ${waiting.length} not read yet, reading ${todo.length}`);
  const mem = await members();
  let added = 0, unreadable = 0;
  const read = [];
  for (const e of todo) {
    try {
      const pdf = await getBytes(house.ptrPdfUrl(e.year, e.docId));
      const lines = pdf ? await house.pdfLines(pdf).catch(() => []) : [];
      const tx = house.parsePtrLines(lines);
      if (!tx.length) unreadable++;
      if (house.isTyped(e.docId)) { read.push(tx.length ? 1 : 0); if (!tx.length) unread.push(e.docId); }
      const m = matchHouse(mem, e);
      const rows = tx.map((t, i) => ({ id: `h-${e.docId}-${i + 1}`, chamber: 'house', member: m?.name || `${e.first} ${e.last}`.trim(), bioguide: m?.bioguide || null,
        state: e.stateDst.slice(0, 2), district: e.stateDst.slice(2) || null, party: m?.party || null, ...t, disclosed: e.filed || today(), doc_id: e.docId, url: house.ptrPdfUrl(e.year, e.docId) }));
      const inserted = rows.length ? await db.insertNew('congress_trades', rows) : [];
      added += inserted.length;
      await fanout('congress', freshIds(inserted));
      done.add(e.docId);
    } catch (err) { log(`house: ${e.docId}: ${err.message}`); }
    await sleep(300);
  }
  // A past year is finished once January is over and all its PTRs are read; its ids are then dropped.
  for (const [y, list] of byYear) if (y < year && new Date().getUTCMonth() > 0 && list.every(e => done.has(e.docId))) {
    finished.add(y);
    for (const e of list) done.delete(e.docId);
  }
  const recent = tally(state.recent, read), count = byYear.get(year)?.length || 0, was = state.year === year ? state.count || 0 : 0;
  const lateJanuary = Date.now() > Date.UTC(year, 0, 25);
  const health = [!count && lateJanuary && `The House list of ${year} filings is missing or empty.`, count && dropProblem(count, was, 'filings in the House list'), formatProblem(recent)].filter(Boolean);
  await setState('house', { cursor: { done: [...done].slice(-20000), finished: [...finished].sort(), parser: house.PARSER, unread: unread.slice(-500), recent, year, count, health }, last_ok: new Date().toISOString(), last_error: null, rows_added: added });
  log(`house: ${added} trades added, ${unreadable} filings without readable text (${read.filter(x => !x).length} of them typed, the rest scanned paper)`);
}

async function runSenate() {
  const { chromium } = await import('playwright');
  const { fetchSenate, PARSER } = await import('./lib/senate.mjs');
  const state = await getState('senate');
  const seen = new Set(state.seen || []);
  let unread = state.unread || [];
  if (state.parser !== PARSER) { for (const id of unread) seen.delete(id); unread = []; }
  const browser = await chromium.launch(), read = [];
  let added = 0;
  try {
    const reports = await fetchSenate(browser, { since: daysAgo(backfillDays || CONGRESS_YEARS * 366), seen, maxReports: 120, log });
    const mem = await members();
    for (const { report, rows } of reports) {
      if (!report.paper) { read.push(rows.length ? 1 : 0); if (!rows.length) unread.push(report.id); }
      const m = matchSenate(mem, report);
      const out = rows.map((t, i) => ({ id: `s-${report.id}-${i + 1}`, chamber: 'senate', member: m?.name || `${report.first} ${report.last}`.trim(), bioguide: m?.bioguide || null,
        state: m?.state || null, party: m?.party || null, ...t, disclosed: report.filed || today(), doc_id: report.id, url: `https://efdsearch.senate.gov${report.href}` }));
      const inserted = out.length ? await db.insertNew('congress_trades', out) : [];
      added += inserted.length;
      await fanout('congress', freshIds(inserted));
      seen.add(report.id);
    }
  } finally { await browser.close(); }
  const recent = tally(state.recent, read);
  await setState('senate', { cursor: { seen: [...seen].slice(-20000), parser: PARSER, unread: unread.slice(-500), recent, health: [formatProblem(recent)].filter(Boolean) }, last_ok: new Date().toISOString(), last_error: null, rows_added: added });
  log(`senate: ${added} trades added`);
}

// Congress history: the Arena replays up to 3 years of trades, so older filings are read a batch per run.
const CONGRESS_YEARS = 3;
const ALERT_DAYS = 14; // older filings (history being filled in) never become alerts
const freshIds = (rows) => rows.filter(r => (r.disclosed || '') >= daysAgo(ALERT_DAYS)).map(r => r.id);

// ---- In the Arena: estimated returns for members of Congress and hedge funds (daily) ----
async function selectAll(table, query) {
  const out = [];
  for (let off = 0; ; off += 1000) {
    const page = await db.select(table, `${query}&offset=${off}&limit=1000`);
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

async function runArena() {
  const price = priceLoader({ supabaseUrl: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, log });
  const spy = await price('SPY');
  if (!spy) throw new Error('No prices for SPY, so no trading calendar');
  const cal = spy.map(b => b.date), asOf = cal[cal.length - 1];
  const prices = new Map();
  const load = async (tickers) => { for (const t of tickers) if (!prices.has(t)) prices.set(t, await price(t)); };
  const now = new Date().toISOString();
  const rows = [], monthly = [];   // monthly: each one's last few months, for members who picked them as a rival

  // Members of Congress: replay their disclosed stock trades from the last three years (CONGRESS_YEARS).
  const trades = await selectAll('congress_trades', `select=id,bioguide,member,chamber,party,state,ticker,type,trade_date,amount_min,amount_max&ticker=not.is.null&trade_date=gte.${cal[0]}&order=id`);
  const byMember = new Map();
  for (const t of trades) { const k = t.bioguide || `name:${t.member}`; (byMember.get(k) || byMember.set(k, []).get(k)).push(t); }
  const active = [...byMember.entries()].filter(([, list]) => list.length >= 3);
  const tickers = [...new Set(active.flatMap(([, list]) => list.map(t => t.ticker)))];
  log(`arena: ${active.length} members with 3+ trades, pricing ${tickers.length} stocks`);
  await load(tickers);
  for (const [key, list] of active) {
    const est = congressEstimate(list, prices, cal, { seed: hashSeed(key) });
    if (!est) continue;
    const m = list[list.length - 1];
    for (const [period, v] of Object.entries(est.periods)) rows.push({ kind: 'congress', key, period, name: m.member, as_of: asOf, updated_at: now, ...v,
      meta: { party: m.party, chamber: m.chamber, state: m.state, trades: est.trades, coverage: est.coverage } });
    if (est.months.length) monthly.push({ kind: 'congress', key, name: m.member, months: est.months, updated_at: now });
  }
  log(`arena: ${new Set(rows.map(r => r.key)).size} members estimated`);

  // Hedge funds: their 13F snapshots, rebalanced at quarter-end and again on filing day.
  let cacheOk = true;
  const figi = figiMapper({ apiKey: env.OPENFIGI_API_KEY || '', log });
  let funds = 0, downloaded = 0, cache13fOk = true, fundAlerts = 0, fundAlertsOk = true, fundTagOk = true;
  // A followed fund's new 13F becomes an alert only while it's news (not when a fund is first loaded).
  const alertSince = new Date(Date.parse(`${asOf}T00:00:00Z`) - 14 * 864e5).toISOString().slice(0, 10);
  const readFull = async (fl) => {
    const idx = JSON.parse(await secFetch(tf.filingIndexJsonUrl(fl.cik, fl.accession)) || 'null');
    const name = tf.infoTableName(idx);
    return name ? tf.parseInfoTable(await secFetch(tf.fileUrl(fl.cik, fl.accession, name))) : [];
  };
  const sizes = await fundSizes(tf.FUNDS.filter(f => f.crd));
  const stale = new Date(Date.parse(`${asOf}T00:00:00Z`) - 200 * 864e5).toISOString().slice(0, 10);
  for (const f of tf.FUNDS) {
    const key = f.ciks[0];
    try {
      const lists = [];
      for (const cik of f.ciks) {
        const subs = JSON.parse(await secFetch(tf.submissionsUrl(cik)) || 'null');
        if (!subs || !f.match.test(subs.name || '')) { log(subs ? `arena: CIK ${cik} is "${subs.name}", not ${f.name}; skipped` : `arena: no SEC record for ${f.name} (CIK ${cik}); skipped`); continue; }
        lists.push({ cik, filings: tf.recent13F(subs) });
      }
      const wanted = tf.mergeFilings(lists);
      // A fund that stopped reporting would otherwise keep its old stocks forever.
      if (!wanted.length || wanted[0].period < stale) { log(`arena: ${f.name}: no 13F since ${wanted[0]?.period || 'ever'}; skipped`); continue; }
      // Filings never change, so each one's largest positions are kept in arena_13f after the first download.
      const filings = [];
      const full = new Map(); // every position of the filings downloaded this run, for alerts
      const cached = new Map();
      if (cache13fOk) {
        try { for (const r of await db.select('arena_13f', `select=accession,total,positions,holdings&accession=in.(${wanted.map(x => x.accession).join(',')})`)) cached.set(r.accession, r); }
        catch (e) { cache13fOk = false; log(`::warning::arena: 13F cache unavailable (${e.message.slice(0, 120)}). Run the latest database update.`); }
      }
      for (const fl of wanted) {
        const c = cached.get(fl.accession);
        if (c) { filings.push({ ...fl, holdings: tf.fromCache(c.holdings, +c.total), positions: c.positions }); continue; }
        const holdings = await readFull(fl);
        if (!holdings.length) continue;
        full.set(fl.accession, holdings);
        const top = tf.toCache(holdings);
        filings.push({ ...fl, holdings: tf.fromCache(top.holdings, top.total), positions: top.positions });
        downloaded++;
        if (cache13fOk) await db.upsert('arena_13f', [{ accession: fl.accession, cik: fl.cik, period: fl.period, filed: fl.filed, ...top }], 'accession').catch(e => { cache13fOk = false; log(`::warning::arena: couldn't save to the 13F cache: ${e.message.slice(0, 120)}`); });
      }
      // Tag this fund's cached filings so the site can tell which fund they belong to (one fund can use several CIKs).
      if (cache13fOk && fundTagOk && wanted.length) {
        await db.update('arena_13f', `accession=in.(${wanted.map(x => x.accession).join(',')})&or=(fund.is.null,fund.neq.${key})`, { fund: key })
          .catch(e => { fundTagOk = false; log(`::warning::arena: couldn't tag 13F filings by fund (${e.message.slice(0, 120)}). Run the latest database update.`); });
      }
      if (!filings.length) { log(`arena: no 13F holdings for ${f.name}`); continue; }
      const cusips = [...new Set(filings.flatMap(x => x.holdings.slice(0, 60).map(h => h.cusip)))];
      const known = new Map();
      // The CUSIP cache only saves OpenFIGI calls: if it can't be read or written, carry on without it.
      if (cacheOk) {
        try { for (let i = 0; i < cusips.length; i += 150) for (const r of await db.select('ci_cusip_map', `select=cusip,ticker&cusip=in.(${cusips.slice(i, i + 150).join(',')})`)) known.set(r.cusip, r.ticker); }
        catch (e) { cacheOk = false; log(`::warning::arena: ticker cache unavailable (${e.message.slice(0, 120)}). Run the latest database update; continuing without it.`); }
      }
      const missing = cusips.filter(c => !known.has(c));
      if (missing.length) {
        const found = await figi(missing);
        const up = [...found.entries()].map(([cusip, v]) => ({ cusip, ticker: v.ticker, name: v.name, updated_at: now }));
        if (up.length && cacheOk) { try { await db.upsert('ci_cusip_map', up, 'cusip'); } catch (e) { cacheOk = false; log(`::warning::arena: couldn't save tickers to the cache: ${e.message.slice(0, 120)}`); } }
        for (const [c, v] of found) known.set(c, v.ticker);
      }
      await load([...new Set(cusips.map(c => known.get(c)).filter(Boolean))]);
      // Pro followers hear about a new filing: what it bought, sold out of, added to and cut.
      const [newest, before] = wanted;
      if (fundAlertsOk && before && full.has(newest.accession) && newest.filed >= alertSince) {
        try {
          const prev = full.get(before.accession) || await readFull(before);
          const texts = prev.length ? tf.fundAlertTexts(f.name, newest.period, tf.diff13F(prev, full.get(newest.accession)), c => known.get(c)) : null;
          if (texts?.both) {
            const made = await db.rpc('ci_fanout_fund', { p_fund: key, p_accession: newest.accession, p_texts: texts });
            await pushAlerts(made.map(a => ({ ...a, url: '/#/feed' })));
            fundAlerts += made.length;
          }
        } catch (e) { fundAlertsOk = false; log(`::warning::arena: fund alerts skipped (${e.message.slice(0, 120)}). Run the latest database update.`); }
      }
      const book = filings.map(x => ({ period: x.period, filed: x.filed, ...weightsFrom(x.holdings, c => known.get(c), t => !!prices.get(t)), positions: x.positions })).filter(x => x.weights.size);
      const est = fundEstimate(book, prices, cal);
      const latest = book[0];
      const size = f.crd ? sizes.get([].concat(f.crd)[0]) : null;
      for (const [period, v] of Object.entries(est)) rows.push({ kind: 'fund', key, period, name: f.name, as_of: asOf, updated_at: now, ...v,
        meta: { manager: f.manager, style: f.style, cub: f.cub || undefined, positions: latest?.positions, coverage: Math.round((latest?.coverage || 0) * 100), quarter: latest?.period, filed: latest?.filed,
          quarters: book.length, ...(size ? { size } : {}) } });
      if (Object.keys(est).length) funds++;
      const months = fundMonths(book, prices, cal);
      if (months.length) monthly.push({ kind: 'fund', key, name: f.name, months, updated_at: now });
    } catch (e) { log(`arena: ${f.name}: ${e.message}`); }
  }
  log(`arena: ${funds} funds estimated (${downloaded} new 13F filings downloaded, ${fundAlerts} fund alerts)`);
  // Save each period on its own, so one the database refuses (e.g. 3Y before its update is run)
  // doesn't throw away the others.
  const refused = [];
  let saved = 0;
  for (const period of [...new Set(rows.map(r => r.period))]) {
    const part = rows.filter(r => r.period === period);
    try {
      for (let i = 0; i < part.length; i += 500) await db.upsert('arena_perf', part.slice(i, i + 500), 'kind,key,period');
      saved += part.length;
    } catch (e) {
      refused.push(period);
      log(`::warning::arena: couldn't save ${period} results (${e.message.slice(0, 160)}). Run the latest database update.`);
    }
  }
  if (!saved && rows.length) throw new Error(`arena: no results saved (refused: ${refused.join(', ')})`);
  const old = `updated_at=lt.${encodeURIComponent(new Date(Date.now() - 7 * 864e5).toISOString())}`;
  await db.remove('arena_perf', old);
  try {
    for (let i = 0; i < monthly.length; i += 500) await db.upsert('arena_months', monthly.slice(i, i + 500), 'kind,key');
    await db.remove('arena_months', old);
  } catch (e) { log(`::warning::arena: couldn't save the monthly results for rivals (${e.message.slice(0, 160)}). Run the latest database update.`); }
  const before = await getState('arena'), counts = { members: new Set(rows.filter(r => r.kind === 'congress').map(r => r.key)).size, funds };
  const health = [dropProblem(counts.members, before.members || 0, 'members of Congress could be estimated'), dropProblem(funds, before.funds || Math.round(tf.FUNDS.length * .8), 'hedge funds could be read')].filter(Boolean);
  // After a drop the old, higher counts stay as the yardstick, so the problem doesn't hide itself tomorrow.
  await setState('arena', { cursor: { members: Math.max(counts.members, health.length ? before.members || 0 : 0), funds: Math.max(funds, health.length ? before.funds || 0 : 0), health }, last_ok: now, last_error: refused.length ? `Not saved: ${refused.join(', ')}` : null, rows_added: saved });
}

// ---- Fund size from Form ADV (Schedule D 7.B.(1) gross asset value) ----
// Current filings come from the adviser's ADV PDF, read at most weekly and kept in arena_adv so later
// years can be compared; earlier years come from the SEC data files (lib/adv-history.json).
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { maxBuffer: 64 << 20 }, (e, out) => e ? rej(e) : res(out)));

/** A Form ADV PDF's private funds with their ticked fund type and feeder boxes (needs poppler-utils). */
async function readAdvPdf(bytes) {
  const dir = await mkdtemp(join(tmpdir(), 'adv-'));
  try {
    const pdf = join(dir, 'f.pdf');
    await writeFile(pdf, bytes);
    const parsed = adv.parseAdvText(await run('pdftotext', ['-layout', pdf, '-']));
    await run('pdftotext', ['-bbox', pdf, join(dir, 'b.html')]);
    await run('pdftohtml', ['-xml', '-zoom', '1', '-q', pdf, join(dir, 'p')]);
    const hashOf = (src) => { try { return createHash('md5').update(readFileSync(isAbsolute(src) ? src : join(dir, basename(src)))).digest('hex'); } catch { return src; } };
    const boxes = adv.readCheckboxes(await readFile(join(dir, 'b.html'), 'utf8'), await readFile(join(dir, 'p.xml'), 'utf8'), hashOf);
    // Only trust the boxes when there is one reading per fund.
    if (boxes.length === parsed.funds.length) parsed.funds.forEach((f, i) => Object.assign(f, boxes[i]));
    return parsed;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

async function fundSizes(list) {
  const out = new Map();
  let saved = [];
  try { saved = await selectAll('arena_adv', 'select=crd,filed,gav,unknown,checked_at&order=crd,filed'); }
  catch (e) { log(`::warning::arena: fund sizes unavailable (${e.message.slice(0, 120)}). Run the latest database update.`); return out; }
  const week = new Date(Date.now() - 7 * 864e5).toISOString();
  const oldest = new Date(Date.now() - 548 * 864e5).toISOString().slice(0, 10);
  let read = 0, failed = 0, noPdf = false;
  for (const f of list) {
    const crds = [].concat(f.crd), crd = crds[0];
    const mine = saved.filter(s => s.crd === crd);
    const fresh = mine.some(s => s.checked_at > week);
    if (!fresh && !noPdf) {
      try {
        const bytes = await getBytes(adv.advPdfUrl(crd));
        if (bytes) {
          const p = await readAdvPdf(bytes);
          if (p.crd === crd && p.filed && p.funds.length) {
            const c = adv.classify(crds, p.funds);
            const row = { crd, filed: p.filed, gav: c.gav, unknown: c.unknown, checked_at: new Date().toISOString() };
            await db.upsert('arena_adv', [row], 'crd,filed');
            mine.push(row); read++;
          } else await db.update('arena_adv', `crd=eq.${crd}`, { checked_at: new Date().toISOString() }).catch(() => {});
        }
        await sleep(300);
      } catch (e) {
        failed++;
        if (e.code === 'ENOENT') { noPdf = true; log('::warning::arena: pdftotext is not installed, so current fund sizes were not read'); }
        else log(`arena: Form ADV for ${f.name}: ${e.message.slice(0, 120)}`);
      }
    }
    const g = adv.sizeAndGrowth(adv.snapshots(crds, mine));
    // An adviser that stopped filing (e.g. became a family office) has no current size.
    if (g && g.filed >= oldest) out.set(crd, { ...g, unknown: mine[mine.length - 1]?.unknown || 0 });
  }
  log(`arena: fund sizes for ${out.size} advisers (${read} Form ADV filings read${failed ? `, ${failed} failed` : ''})`);
  return out;
}

// ---- Members' returns (lib/returns.mjs), the Returns leaderboard (lib/board.mjs) and Foo's weekly recap (lib/recap.mjs) ----
const prices = (range) => priceLoader({ supabaseUrl: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY, log, full: true, range });
async function withLatest(what, run) {
  try { await run(new Date().toISOString()); }
  catch (e) { if (!/PGRST202| 404 /.test(e.message)) throw e; log(`${what}: waiting for the latest database update`); }
}
const runReturns = () => withLatest('returns', async (now) => {
  const { done } = await checkReturns({ db, log, load: prices('5y') });
  await setState('returns', { last_run: now, last_ok: now, last_error: null, rows_added: done });
});
const runBoard = () => withLatest('leaderboard', async (now) => {
  const { day, done } = await runLeaderboard({ db, log, prices });
  await setState('board', { cursor: { day }, last_run: now, last_ok: now, last_error: null, rows_added: done });
});
const runWeek = () => withLatest('recap', async (now) => {
  const { made, error = null } = await runRecap({ db, log, prices: prices('1y'), send, mail: mailer({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY }) });
  await setState('recap', { last_run: now, ...(error ? {} : { last_ok: now }), last_error: error, rows_added: made });
});

// Market news on Home: the largest companies' and members' stocks' own announcements, the Fed, inflation and jobs (lib/news.mjs)
const runMarket = () => withLatest('news', async (now) => {
  const { added, state } = await runNews({ db, log, sec: secFetch, web: getText, state: await getState('news') });
  await setState('news', { cursor: state, last_run: now, last_ok: now, last_error: null, rows_added: added });
});

const RUN = { members: runMembers, sec: runSec, house: runHouse, senate: runSenate, arena: runArena, returns: runReturns, board: runBoard, recap: runWeek, news: runMarket };
const SOFT = { senate: 'Senate load', returns: 'Checking returns', board: 'Leaderboard', recap: 'Weekly recap', news: 'Market news' };
// Private messages, syndicate chats nobody has seen yet and requests to follow go to the phones of the members they're for. Each one is told once. Before the work
// below and after it, so nobody waits for a long run.
async function tellMessages() {
  if (!send) return;
  for (const [what, ask, notes] of [['messages', 'dm_to_push', messagePushes], ['follow requests', 'follow_to_push', followPushes], ['syndicates', 'syndicate_to_push', syndicatePushes]]) {
    try { const told = await db.rpc(ask, {}); if (told.length) { await pushToMembers({ db, send, messages: notes(told) }); log(`${what}: ${told.length} note${told.length === 1 ? '' : 's'} sent`); } }
    catch (e) { if (!/PGRST202| 404 /.test(e.message)) log(`::warning::${what}: notifications skipped (${e.message.slice(0, 120)})`); }
  }
}

let failed = false;
await tellMessages();
for (const s of sources.length ? sources : ['sec', 'house']) {
  if (!RUN[s]) { console.error(`Unknown source ${s}`); failed = true; continue; }
  try { await RUN[s](); }
  catch (e) {
    // The Senate site sits behind bot protection that may refuse cloud servers; report it without failing the run.
    // Returns, the leaderboard and the recap wait for the next run, and the data check speaks up if that goes on for days.
    if (SOFT[s]) console.log(`::warning::${SOFT[s]} failed: ${e.message}`); else { failed = true; console.error(`${s} failed:`, e.message); } await setState(s, { last_error: String(e.message).slice(0, 500) }).catch(() => {}); }
}
// Old alerts delete themselves: read ones after 2 weeks, unread ones after 4 (also scheduled in the database
// with pg_cron where available; this keeps it working without it).
try { const n = await db.rpc('ci_prune_alerts', {}); if (n) log(`alerts: removed ${n} old alerts`); }
catch (e) { if (!/PGRST202| 404 /.test(e.message)) log(`::warning::alerts: cleanup skipped (${e.message.slice(0, 120)})`); }
// Delayed profile updates go public once they've waited out the member's delay.
try { const n = await db.rpc('showcase_release', {}); if (n) log(`profiles: released ${n} delayed update${n === 1 ? '' : 's'}`); }
catch (e) { if (!/PGRST202| 404 /.test(e.message)) log(`::warning::profiles: release skipped (${e.message.slice(0, 120)})`); }
// Pro members' alerts for people they follow (made in the database when someone posts) go to their phones.
try { const made = await db.rpc('ci_member_alerts_to_push', {}); if (made.length) { await pushAlerts(made.map(a => ({ ...a, url: '/#/feed' }))); log(`feed: ${made.length} alert${made.length === 1 ? '' : 's'} sent`); } }
catch (e) { if (!/PGRST202| 404 /.test(e.message)) log(`::warning::feed: alerts skipped (${e.message.slice(0, 120)})`); }
await tellMessages();
process.exit(failed ? 1 : 0);
