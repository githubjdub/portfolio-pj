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
import { pushSender, buildPushes } from './lib/push.mjs';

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
let lastSec = 0;
async function secFetch(url) {
  if (!/@/.test(SEC_UA)) throw new Error('Set SEC_USER_AGENT to a name and contact email, e.g. "Folio Analyzer admin@example.com" (SEC requires it).');
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = lastSec + 150 - Date.now(); if (wait > 0) await sleep(wait);
    lastSec = Date.now();
    const r = await fetch(url, { headers: { 'User-Agent': SEC_UA, 'Accept-Encoding': 'gzip, deflate' } });
    if (r.ok) return r.text();
    if (r.status === 404) return null;
    if (r.status === 429 || r.status >= 500) { await sleep(2000 * (attempt + 1)); continue; }
    throw new Error(`SEC ${r.status} for ${url}`);
  }
  throw new Error(`SEC kept failing for ${url}`);
}
async function getText(url) { const r = await fetch(url, { headers: { 'User-Agent': 'FolioAnalyzer/1.0 (+https://folioanalyzer.com)' } }); if (!r.ok) throw new Error(`${r.status} for ${url}`); return r.text(); }
async function getBytes(url) { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FolioAnalyzer/1.0; +https://folioanalyzer.com)' } }); if (r.status === 404) return null; if (!r.ok) throw new Error(`${r.status} for ${url}`); return new Uint8Array(await r.arrayBuffer()); }

async function getState(source) { return (await db.select('ci_ingest_state', `source=eq.${source}&select=cursor`))[0]?.cursor || {}; }
async function setState(source, patch) { await db.upsert('ci_ingest_state', [{ source, last_run: new Date().toISOString(), ...patch }], 'source'); }

const send = pushSender({ publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT });
if (env.VAPID_PUBLIC_KEY) await db.upsert('public_config', [{ key: 'vapid_public_key', value: env.VAPID_PUBLIC_KEY, updated_at: new Date().toISOString() }], 'key');

/** Creates alerts for Pro watchers of the new trades, then sends them to their phones. */
async function fanout(source, ids) {
  if (!ids.length) return 0;
  const alerts = [];
  for (let i = 0; i < ids.length; i += 200) alerts.push(...await db.rpc('ci_fanout', { p_source: source, p_trade_ids: ids.slice(i, i + 200) }));
  if (alerts.length && send) {
    const users = [...new Set(alerts.map(a => a.user_id))];
    const subs = await db.select('push_subscriptions', `user_id=in.(${users.join(',')})&select=endpoint,user_id,p256dh,auth,fail_count`);
    for (const { user, payload } of buildPushes(alerts)) {
      for (const s of subs.filter(x => x.user_id === user)) {
        const res = await send(s, payload);
        const q = `endpoint=eq.${encodeURIComponent(s.endpoint)}`;
        if (res === 'ok') await db.update('push_subscriptions', q, { last_ok_at: new Date().toISOString(), fail_count: 0 });
        else if (res === 'gone' || s.fail_count >= 20) await db.remove('push_subscriptions', q);
        else await db.update('push_subscriptions', q, { fail_count: s.fail_count + 1 });
      }
    }
    await db.update('ci_alerts', `id=in.(${alerts.map(a => a.alert_id).join(',')})`, { pushed_at: new Date().toISOString() });
  }
  log(`${source}: ${alerts.length} alerts`);
  return alerts.length;
}

async function runSec() {
  const state = await getState('sec');
  const seen = new Set(state.seen || []);
  let filings = [];
  if (backfillDays) {
    for (let d = backfillDays; d >= 0; d--) {
      const day = new Date(Date.now() - d * 864e5); if ([0, 6].includes(day.getUTCDay())) continue;
      const ymd = day.toISOString().slice(0, 10).replace(/-/g, '');
      const idx = await secFetch(`https://www.sec.gov/Archives/edgar/daily-index/${day.getUTCFullYear()}/QTR${Math.floor(day.getUTCMonth() / 3) + 1}/form.${ymd}.idx`);
      if (idx) filings.push(...sec.parseDailyIndex(idx));
    }
  } else {
    // The latest-filings feed, newest first, until we reach filings we already have.
    for (let start = 0; start < 2000; start += 100) {
      const page = sec.parseCurrentFeed(await secFetch(`https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=4&company=&dateb=&owner=include&start=${start}&count=100&output=atom`) || '');
      const fresh = page.filter(f => !seen.has(f.accession));
      filings.push(...fresh);
      if (!page.length || fresh.length < page.length) break;
    }
  }
  filings = [...new Map(filings.filter(f => !seen.has(f.accession)).map(f => [f.accession, f])).values()];
  const limit = backfillDays ? 6000 : 1500;
  log(`sec: ${filings.length} new Form 4 filings${filings.length > limit ? `, reading the first ${limit}` : ''}`);
  let added = 0, alerts = 0, batch = [];
  const flush = async () => {
    if (!batch.length) return;
    const rows = await db.insertNew('insider_trades', batch);
    added += rows.length; alerts += await fanout('insider', rows.filter(r => r.code === 'P' || r.code === 'S').map(r => r.id));
    batch = [];
  };
  for (const f of filings.slice(0, limit)) {
    try {
      const txt = await secFetch(sec.filingTextUrl(f.cik, f.accession));
      if (txt) batch.push(...sec.parseForm4(txt, { accession: f.accession, filedAt: f.filedAt, url: sec.filingIndexUrl(f.cik, f.accession) }));
      seen.add(f.accession);
    } catch (e) { log(`sec: ${f.accession}: ${e.message}`); }
    if (batch.length >= 200) await flush();
  }
  await flush();
  await setState('sec', { cursor: { seen: [...seen].slice(-5000) }, last_ok: new Date().toISOString(), last_error: null, rows_added: added });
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
  await db.upsert('congress_members', list.map(({ nickname, ...m }) => ({ ...m, updated_at: new Date().toISOString() })), 'bioguide');
  membersCache = null;
  await setState('members', { last_ok: new Date().toISOString(), last_error: null, rows_added: list.length });
  log(`members: ${list.length}`);
}

async function runHouse() {
  const state = await getState('house');
  const done = new Set(state.done || []);
  const year = new Date().getUTCFullYear();
  const entries = [];
  for (const y of new Date().getUTCMonth() === 0 ? [year - 1, year] : [year]) {
    const zip = await getBytes(house.indexZipUrl(y));
    if (!zip) continue;
    const files = unzipSync(zip, { filter: f => f.name === `${y}FD.txt` });
    entries.push(...house.parseIndex(strFromU8(files[`${y}FD.txt`] || new Uint8Array()), y));
  }
  const todo = entries.filter(e => !done.has(e.docId)).sort((a, b) => (b.filed || '').localeCompare(a.filed || '')).slice(0, 60);
  log(`house: ${entries.length} PTRs this year, reading ${todo.length} new`);
  const mem = await members();
  let added = 0, unreadable = 0;
  for (const e of todo) {
    try {
      const pdf = await getBytes(house.ptrPdfUrl(e.year, e.docId));
      const lines = pdf ? await house.pdfLines(pdf).catch(() => []) : [];
      const tx = house.parsePtrLines(lines);
      if (!tx.length) unreadable++;
      const m = matchHouse(mem, e);
      const rows = tx.map((t, i) => ({ id: `h-${e.docId}-${i + 1}`, chamber: 'house', member: m?.name || `${e.first} ${e.last}`.trim(), bioguide: m?.bioguide || null,
        state: e.stateDst.slice(0, 2), district: e.stateDst.slice(2) || null, party: m?.party || null, ...t, disclosed: e.filed || today(), doc_id: e.docId, url: house.ptrPdfUrl(e.year, e.docId) }));
      const inserted = rows.length ? await db.insertNew('congress_trades', rows) : [];
      added += inserted.length;
      await fanout('congress', inserted.map(r => r.id));
      done.add(e.docId);
    } catch (err) { log(`house: ${e.docId}: ${err.message}`); }
    await sleep(300);
  }
  await setState('house', { cursor: { done: [...done].slice(-8000) }, last_ok: new Date().toISOString(), last_error: null, rows_added: added });
  log(`house: ${added} trades added, ${unreadable} filings without readable text (scanned paper)`);
}

async function runSenate() {
  const { chromium } = await import('playwright');
  const { fetchSenate } = await import('./lib/senate.mjs');
  const state = await getState('senate');
  const seen = new Set(state.seen || []);
  const browser = await chromium.launch();
  let added = 0;
  try {
    const reports = await fetchSenate(browser, { since: daysAgo(backfillDays || 30), seen, log });
    const mem = await members();
    for (const { report, rows } of reports) {
      const m = matchSenate(mem, report);
      const out = rows.map((t, i) => ({ id: `s-${report.id}-${i + 1}`, chamber: 'senate', member: m?.name || `${report.first} ${report.last}`.trim(), bioguide: m?.bioguide || null,
        state: m?.state || null, party: m?.party || null, ...t, disclosed: report.filed || today(), doc_id: report.id, url: `https://efdsearch.senate.gov${report.href}` }));
      const inserted = out.length ? await db.insertNew('congress_trades', out) : [];
      added += inserted.length;
      await fanout('congress', inserted.map(r => r.id));
      seen.add(report.id);
    }
  } finally { await browser.close(); }
  await setState('senate', { cursor: { seen: [...seen].slice(-5000) }, last_ok: new Date().toISOString(), last_error: null, rows_added: added });
  log(`senate: ${added} trades added`);
}

const RUN = { members: runMembers, sec: runSec, house: runHouse, senate: runSenate };
let failed = false;
for (const s of sources.length ? sources : ['sec', 'house']) {
  if (!RUN[s]) { console.error(`Unknown source ${s}`); failed = true; continue; }
  try { await RUN[s](); }
  catch (e) {
    // The Senate site sits behind bot protection that may refuse cloud servers; report it without failing the run.
    if (s === 'senate') console.log(`::warning::Senate load failed: ${e.message}`); else { failed = true; console.error(`${s} failed:`, e.message); } await setState(s, { last_error: String(e.message).slice(0, 500) }).catch(() => {}); }
}
process.exit(failed ? 1 : 0);
