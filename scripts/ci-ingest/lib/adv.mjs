// Hedge fund size from Form ADV, Schedule D Section 7.B.(1): each private fund's gross asset value (GAV).
// GAV is what the fund holds before debts, reported about once a year. Its growth mixes investment
// returns with money investors add or take out (and leverage), so it measures fund size, not performance.
import { readFileSync } from 'node:fs';

const HISTORY = JSON.parse(readFileSync(new URL('./adv-history.json', import.meta.url), 'utf8')).advisers;

/** The adviser's current Form ADV as a PDF on the SEC's Investment Adviser Public Disclosure site. */
export const advPdfUrl = (crd) => `https://reports.adviserinfo.sec.gov/reports/ADV/${Number(crd)}/PDF/${Number(crd)}.pdf`;

const isoDate = (m, d, y) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * Reads the text of a Form ADV PDF (pdftotext -layout): when it was filed, and each private fund's
 * id (805-…), name and gross asset value. Check boxes (fund type, feeder) are pictures in the PDF, so
 * they are not read here; history from the SEC data files tells which funds are hedge funds.
 */
export function parseAdvText(text) {
  const s = String(text || '');
  const head = s.slice(0, 2000);
  const crd = Number(head.match(/CRD Number:\s*(\d+)/)?.[1]) || null;
  const when = head.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\s+\d{1,2}:\d{2}:\d{2}\s*[AP]M/);
  const filed = when ? isoDate(when[1], when[2], when[3]) : null;
  const kind = /Annual Amendment/i.test(head) && !/Other-Than-Annual/i.test(head) ? 'annual' : 'other';
  const funds = [];
  // Each fund's section starts with "1. (a) Name of the private fund:".
  const parts = s.split(/\(a\)\s*Name of the private fund:/).slice(1);
  for (const part of parts) {
    const name = part.split('\n').map(x => x.trim()).find(Boolean) || '';
    const id = part.match(/\b805-\d{6,12}\b/)?.[0] || null;
    const g = part.match(/Current gross asset value of the private fund:\s*\$\s*([\d,]+)/);
    if (!id || !g) continue;
    funds.push({ id, name, gav: Number(g[1].replace(/,/g, '')) });
  }
  return { crd, filed, kind, funds };
}

const unescape = (t) => t.replace(/&#34;|&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/**
 * Reads each fund's ticked boxes from a Form ADV PDF. The boxes are small pictures, so this pairs
 * words with positions (pdftotext -bbox) and pictures with positions (pdftohtml -xml -zoom 1, same
 * scale) and compares the pictures: in the fund type row exactly one of the seven boxes is ticked,
 * which tells which picture means "ticked".
 * hashOf(src) gives a picture's content hash. Returns one { hedge, feeder } per fund, in order.
 */
export function readCheckboxes(bboxHtml, pagesXml, hashOf) {
  const imgs = new Map();
  for (const page of String(pagesXml).split('<page ').slice(1)) {
    const n = Number(page.match(/^number="(\d+)"/)?.[1]);
    imgs.set(n, [...page.matchAll(/<image top="(-?[\d.]+)" left="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" src="([^"]+)"/g)]
      .map(m => ({ top: +m[1], left: +m[2], height: +m[4], hash: hashOf(m[5]) })));
  }
  const types = [], feeders = [];
  let on = null;
  String(bboxHtml).split('<page ').slice(1).forEach((page, i) => {
    const words = [...page.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map(m => ({ x: +m[1], y0: +m[2], y1: +m[4], w: unescape(m[5]) }));
    const row = (w) => (imgs.get(i + 1) || []).filter(b => b.top < w.y1 && b.top + b.height > w.y0).sort((a, b) => a.left - b.left);
    words.forEach((w, k) => {
      if (w.w === 'hedge' && words[k + 1]?.w === 'fund' && words.slice(k, k + 6).some(v => v.w === 'liquidity' && Math.abs(v.y0 - w.y0) < 3)) {
        const boxes = row(w), hashes = boxes.map(b => b.hash);
        const odd = [...new Set(hashes)].filter(h => hashes.filter(x => x === h).length === 1);
        const mine = boxes.filter(b => b.left < w.x).pop();
        if (boxes.length >= 7 && odd.length === 1 && mine) { on = odd[0]; types.push(mine.hash === on); } else types.push(null);
      }
      if (w.w === '(c)' && words[k + 1]?.w === 'Is' && words.slice(k + 1, k + 6).some(v => v.w.includes('feeder'))) feeders.push(row(w));
    });
  });
  return types.map((hedge, i) => {
    const yesNo = feeders[i];
    return { hedge, feeder: on && yesNo?.length === 2 ? yesNo[0].hash === on : null };
  });
}

const years = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (365.25 * 864e5);
const r1 = (x) => Math.round(x * 10) / 10;

/**
 * Snapshots for an adviser: [{ filed, gav: { fundId: usd } }], from the SEC data files plus later ones.
 * crds: the adviser's CRD numbers, current first; funds keep their 805- id when they move between
 * advisers, so a manager's older firm adds its funds to each year.
 */
export function snapshots(crds, later = []) {
  const byYear = new Map();
  for (const crd of [].concat(crds)) for (const [y, v] of Object.entries(HISTORY[String(crd)]?.years || {})) {
    const cur = byYear.get(y) || { filed: v.filed, gav: {} };
    if (v.filed > cur.filed) cur.filed = v.filed;
    Object.assign(cur.gav, v.gav);
    byYear.set(y, cur);
  }
  const out = [...byYear.values()];
  for (const s of later) if (s?.filed && s.gav && !out.some(o => o.filed === s.filed)) out.push({ filed: s.filed, gav: s.gav });
  return out.sort((a, b) => a.filed.localeCompare(b.filed));
}

/**
 * Which of a filing's funds count: hedge funds that aren't feeders (a feeder's money is already in its
 * master fund). Uses the ticked boxes read from the filing when there are any, else the SEC data files.
 */
export function classify(crds, funds) {
  const hs = [].concat(crds).map(c => HISTORY[String(c)] || { hedge: [], other: [] });
  const hedge = new Set(hs.flatMap(h => h.hedge)), other = new Set(hs.flatMap(h => h.other));
  const gav = {}; let unknown = 0;
  for (const f of funds) {
    const counts = f.hedge != null && f.feeder != null ? f.hedge && !f.feeder : hedge.has(f.id) ? true : other.has(f.id) ? false : null;
    if (counts == null) unknown++;
    else if (counts) gav[f.id] = (gav[f.id] || 0) + f.gav;
  }
  return { gav, unknown };
}

/**
 * Fund size now and its yearly growth over about 1 and 3 years (compared with the filing closest to
 * that far back: 9 to 18 months, or 2.5 to 3.6 years; the rate uses the real gap). It compares the same funds when
 * they hold at least half of the earlier assets, so new or closed side funds don't swing it; otherwise
 * (funds re-registered under new ids) it compares totals. Returns null when there is no snapshot.
 */
export function sizeAndGrowth(snaps) {
  const list = (snaps || []).filter(s => s && Object.keys(s.gav || {}).length);
  if (!list.length) return null;
  const now = list[list.length - 1];
  const sum = (g) => Object.values(g).reduce((a, b) => a + b, 0);
  const out = { size: Math.round(sum(now.gav)), filed: now.filed, funds: Object.keys(now.gav).length };
  for (const [key, span, lo, hi] of [['g1', 1, 0.75, 1.5], ['g3', 3, 2.5, 3.6]]) {
    let best = null;
    for (const s of list) {
      const gap = years(s.filed, now.filed);
      if (gap >= lo && gap <= hi && (!best || Math.abs(gap - span) < Math.abs(best.gap - span))) best = { s, gap };
    }
    if (!best) continue;
    let a = 0, b = 0;
    for (const [id, v] of Object.entries(now.gav)) if (best.s.gav[id] > 0 && v > 0) { a += best.s.gav[id]; b += v; }
    if (a < sum(best.s.gav) / 2) { a = sum(best.s.gav); b = sum(now.gav); }
    if (!(a > 0 && b > 0)) continue;
    out[key] = r1((Math.pow(b / a, 1 / best.gap) - 1) * 100);
    out[`${key}_from`] = best.s.filed;
  }
  return out;
}
