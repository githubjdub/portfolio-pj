// Makes the pages behind folioanalyzer.com/u/<username>: a small file with a title, a description and a picture for chat
// apps to show, which sends people on to the profile. Chat apps don't run scripts, so these must be real files.
//   node build.mjs <site folder> [picture cache folder]     needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
//   node build.mjs <site folder> --home <file.jpg>          redraws the picture for the home page (og.jpg)
//   node build.mjs <site folder> --join <file.jpg>          redraws the one for invites to a syndicate (join/og.jpg)
// Only public members, and only what a signed-out visitor sees (the link_previews database function): never dollars.
// Pages for people who go private or change their name disappear on the next run.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = 'https://folioanalyzer.com', MAX_MEMBERS = 3000; // about 250 MB of pictures; GitHub Pages allows 1 GB
const HERE = fileURLToPath(new URL('.', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
export const NAME = /^[a-z0-9_-]{1,40}$/;
const sha = (...parts) => { const h = createHash('sha256'); parts.forEach(p => h.update(p)); return h.digest('hex').slice(0, 16); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const sign = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%`;
const RANGES = [['1Y', 'past year', 365], ['ALL', 'since the start', 1e5], ['YTD', 'this year', 0], ['3M', 'past 3 months', 91], ['1M', 'past month', 30]];
const STEPS = ['Numbers typed in by the member', 'Calculated by Folio', 'Tracked live by Folio', 'Matches their brokerage'];

// The return a preview leads with: the past year, or the first range that isn't down. A link never opens on a loss: when
// everything is down it shows the holdings, and the profile behind it still shows every range. Under a year of history has
// no past year (FULL_YEAR in src/app/28-showcase.js).
export function leadOf(m) {
  const r = m.returns || {}, days = m.series?.length > 1 ? (Date.parse(m.series.at(-1)[0]) - Date.parse(m.series[0][0])) / 864e5 : 365;
  const [key, words, span] = RANGES.find(([k]) => Number.isFinite(r[k]?.p) && r[k].p >= 0 && !(k === '1Y' && r.ALL && days < 0.98 * 365.25)) || [];
  if (key) return { p: r[key].p, b: Number.isFinite(r[key].b) ? r[key].b : null, words, key, days: span };
  return !m.returns && Number.isFinite(m.total) && m.total >= 0 ? { p: m.total, b: null, words: 'total return', key: 'ALL', days: 1e5 } : null;
}
export function describe(m) {
  const h = leadOf(m), parts = [];
  if (h) parts.push(`${sign(h.p)} ${h.words}${h.b != null && m.bench ? ` (${m.bench} ${sign(h.b)})` : ''}`);
  if (m.top?.length) parts.push(`Top holdings: ${m.top.map(t => t.t).join(', ')}`);
  if (m.trust && parts.length) parts.push(STEPS[m.trust.step - 1]);
  return parts.length ? `${parts.join('. ')}.` : 'See this member’s profile on Folio.';
}
export function pageHtml(m, picture) {
  const who = m.name ? `${m.name} (@${m.username})` : `@${m.username}`, title = esc(`${who} on Folio`), text = esc(describe(m)), url = `${SITE}/u/${m.username}/`, img = `${url}${picture}`; // GitHub Pages adds the last slash; without it here, Facebook and Messenger loop between the two and show nothing
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="robots" content="noindex">
<meta name="description" content="${text}">
<meta property="og:site_name" content="Folio">
<meta property="og:type" content="profile">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${text}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${title}. ${text}">
<meta name="twitter:card" content="summary_large_image">
<script>if (!/facebookexternalhit|bot\\b/i.test(navigator.userAgent)) location.replace('/' + (/[?&]friend=[a-z0-9]{8}(?=&|$)/i.exec(location.search) || [''])[0].replace(/^&/, '?') + '#/u/${m.username}');</script>
</head>
<body><p><a href="/#/u/${m.username}">Open ${esc(who)} on Folio</a></p></body>
</html>
`;
}

async function facts() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: key } = process.env, out = [], page = 500;
  if (process.env.PREVIEW_FACTS) return JSON.parse(readFileSync(process.env.PREVIEW_FACTS, 'utf8')); // for trying it without a database
  if (!SUPABASE_URL || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed');
  while (out.length < MAX_MEMBERS) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/link_previews`, { method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_limit: page, p_offset: out.length }), signal: AbortSignal.timeout(60e3) });
    if (r.status === 404) { console.log('::notice::Link previews are waiting for the latest database update (supabase/setup/all_migrations.sql).'); return []; }
    if (!r.ok) throw new Error(`link_previews answered ${r.status}`); // the body could name members, so it isn't printed
    const list = await r.json(); out.push(...list);
    if (list.length < page) break;
  }
  return out.slice(0, MAX_MEMBERS);
}

// A page with nothing on it but the card script, with the site's files served straight from the folder.
async function studio(site) {
  const { chromium } = createRequire(join(HERE, '../ci-ingest/package.json'))('playwright');
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
  const page = await browser.newPage(), root = resolve(site);
  await page.route('**/*', (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/') return route.fulfill({ contentType: 'text/html', body: `<style>@font-face{font-family:Inter;font-weight:100 900;src:url(/app/fonts/inter.woff2)}</style><script type="module" src="/card.js"></script>` });
    const file = p === '/card.js' ? join(HERE, 'card.js') : join(root, normalize(p));
    if ((p !== '/card.js' && !file.startsWith(root + sep)) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: TYPES[extname(file)] || 'application/octet-stream', body: readFileSync(file) });
  });
  await page.goto('http://previews.folio/'); await page.waitForFunction(() => window.previewCard, null, { timeout: 60e3 });
  return { draw: async (m) => Buffer.from((await page.evaluate(m => window.previewCard(m), m)).split(',')[1], 'base64'), close: () => browser.close(),
    shoot: async (html) => { await page.setViewportSize({ width: 1200, height: 630 }); await page.setContent(html, { waitUntil: 'networkidle' }); await page.evaluate(() => document.fonts.ready); return page.screenshot({ type: 'jpeg', quality: 92 }); } };
}

// Every invite to a syndicate has the same preview: private ones stay private, so the name and the people in it aren't on it.
const JOIN_CARD = `<style>@font-face{font-family:Inter;font-weight:100 900;src:url(/app/fonts/inter.woff2)} *{margin:0;box-sizing:border-box} body{width:1200px;height:630px;display:grid;grid-template-columns:760px 440px;font-family:Inter;color:#0f172a;background:#fff;overflow:hidden}
main{padding:52px 0 0 64px} header{display:flex;align-items:center;gap:12px;font-size:28px;font-weight:700} h1{margin-top:52px;font-size:66px;line-height:74px;font-weight:700} p{margin-top:22px;font-size:29px;line-height:40px;color:#64748b} p+p{margin-top:28px;font-size:18px;line-height:26px}
aside{position:relative;background:radial-gradient(circle at 50% 38%,#d6f6e7,#abe9ce)} aside::before{content:'';position:absolute;left:14px;right:-60px;bottom:58px;height:96px;border-radius:50%;background:#c9f6e1;box-shadow:0 10px 0 #a5e5c9} .foo{position:absolute;left:62px;top:54px;height:512px}
.crest{position:absolute;left:-104px;top:404px;display:grid;place-items:center;width:172px;height:172px;border-radius:30px;background:#fff;box-shadow:0 14px 34px rgba(6,78,59,.22)}</style>
<main><header><img src="/favicon.svg" width="40" height="40" alt="">Folio</header><h1>You’re invited<br>to a syndicate<br>on Folio.</h1><p>A private chat, a friendly board and<br>a shared watchlist for friends.</p><p>We never pool money.<br>Everyone invests on their own, in their own account.</p></main>
<aside><img class="foo" src="/avatar/poses/hello.webp" alt=""><div class="crest"><svg width="112" height="112" viewBox="0 0 48 48" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M24 3.5l17 5.8v12.9c0 11-7.2 18.6-17 22.3C14.2 40.8 7 33.2 7 22.2V9.3z" fill="#047857"/>
<path d="M24 3.5l17 5.8v12.9c0 11-7.2 18.6-17 22.3C14.2 40.8 7 33.2 7 22.2V9.3z" transform="translate(24 24) scale(.84) translate(-24 -24)" stroke="rgba(255,255,255,.38)" stroke-width="1.5"/><path d="M12 20v-8.5M12 11.5C12 7.8 9.5 5.5 5 5.5c0 4.3 2.6 6.4 7 6zM12 14.5c0-3 2.3-5.2 6.8-5.2 0 3.9-2.4 5.7-6.8 5.2z" transform="translate(11.5 11) scale(1.04)" stroke="#fff" stroke-width="1.9"/></svg></div></aside>`;

async function main() {
  const [site, a, b] = process.argv.slice(2);
  if (!site) throw new Error('Usage: node build.mjs <site folder> [picture cache folder]');
  if (a === '--join') { const s = await studio(site); writeFileSync(b, await s.shoot(JOIN_CARD)); return s.close(); }
  if (a === '--home') { const s = await studio(site); writeFileSync(b, await s.draw({ home: true, look: { hand: 'coffee_to_go', top: 'knit_cream', neck: 'scarf_red', scene: 'plain_mint' } })); return s.close(); }
  const cache = a || join(site, '../.previews'), out = join(site, 'u');
  const list = (await facts()).filter(m => NAME.test(m.username || '')), style = sha(readFileSync(join(HERE, 'card.js')), readFileSync(join(site, 'avatar/avatar3d.js')));
  mkdirSync(cache, { recursive: true }); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  let s = null, drawn = 0, failed = 0; const used = new Set(), seen = [];
  try {
    for (const x of list) {
      const m = { ...x, lead: leadOf(x) }, id = sha(style, JSON.stringify(m)), file = join(cache, `${id}.jpg`);
      try {
        if (!existsSync(file)) { s ||= await studio(site); writeFileSync(file, await s.draw(m)); drawn++; }
      } catch (err) { failed++; if (failed > 5) throw new Error(`Drawing keeps failing: ${String(err.message).split('\n')[0]}`); continue; } // that link still opens the profile
      used.add(`${id}.jpg`); mkdirSync(join(out, m.username)); // a new picture gets a new name, so chat apps don't show an old one
      writeFileSync(join(out, m.username, `${id}.jpg`), readFileSync(file)); writeFileSync(join(out, m.username, 'index.html'), pageHtml(m, `${id}.jpg`)); seen.push(`${m.username}:${id}`);
    }
  } finally { await s?.close(); }
  for (const f of readdirSync(cache)) if (!used.has(f)) rmSync(join(cache, f));
  writeFileSync(join(out, 'version.txt'), `${sha(seen.sort().join('\n'), readFileSync(fileURLToPath(import.meta.url)))}\n`); // lets the hourly run skip publishing when nothing changed
  console.log(`${seen.length} previews, ${drawn} drawn, ${failed} failed`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });
