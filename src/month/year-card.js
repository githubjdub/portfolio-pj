// ---- "My 2026 in Folio": the year on one picture to keep or share, drawn in this browser (17e-month.js opens it) ----
// Real closing prices only, percentages only: dollar amounts stay in the window, where nobody else sees them.
const YEAR_PARTS = [['ret', 'Return'], ['best', 'Best holding'], ['div', 'Dividends'], ['badges', 'Badges']];
const yearDay = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });

// Everything the year has to say. Null when there are no prices to work with.
async function yearFacts({ year, done }) {
  const M = window.folioMonth, line = await M.ownLine(); if (!line) return null;
  const start = `${year - 1}-12-31`, end = done ? `${year}-12-31` : TODAY_STR, begun = line.pts[0][0], from = begun > start ? begun : start;
  const span = M.over(line.pts, from, end), long = span && (Date.parse(span.to) - Date.parse(span.from)) / 864e5 >= 28;   // a few days aren't a year
  const p0 = span && line.pts.find(x => x[0] === span.from), pts = long ? line.pts.filter(x => x[0] >= span.from && x[0] <= span.to).map(x => ({ date: new Date(`${x[0]}T12:00:00Z`), p: (x[1] / p0[1] - 1) * 100, b: (x[2] / p0[2] - 1) * 100 })) : [];
  const by = new Map(), hide = window.folioBroker?.hidden || new Set(), on = (bars, day) => { let x = null; for (const b of bars) { if (b.date > day) break; x = b; } return x; };
  line.tx.filter(t => t.date && t.date <= end).sort((a, b) => a.date.localeCompare(b.date)).forEach(t => { const k = String(t.ticker || '').toUpperCase().trim(); by.set(k, [...(by.get(k) || []), t]); });
  let best = null; const div = { n: 0, usd: 0, from: new Set() };
  by.forEach((list, t) => {
    const data = line.prices[t]; if (!data || hide.has(t)) return;
    (data.dividends || []).filter(x => x.date > start && x.date <= end).forEach(x => { const sh = heldBefore(list, x.date); if (sh > 1e-9) { div.n++; div.usd += sh * x.amount; div.from.add(t); } });
    // The best return among what's still owned, from the start of the year or the day this position was opened.
    let held = 0, opened = ''; list.forEach(x => { const was = held; held = Math.max(0, held + (x.action === 'Sell' ? -1 : 1) * (Number(x.shares) || 0)); if (was <= 1e-9 && held > 1e-9) opened = x.date; });
    const a = held > 1e-9 && on(data.bars, opened > start ? opened : start), b = a && on(data.bars, end); if (!b || b.date <= a.date || !(a.adjClose > 0)) return;
    const p = (b.adjClose / a.adjClose - 1) * 100; if (p > 0 && !(best?.p >= p)) best = { t, p, since: opened > start ? opened : '' };
  });
  const badges = Object.entries(myBadges.earned).map(([id, v]) => ({ id, ...badgeInfo(v) })).filter(b => BADGE_BY_ID[b.id] && String(b.at).slice(0, 4) === String(year)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return {
    year, done, who: accountPlan.username ? `@${accountPlan.username}` : '', src: 'none', code: '',
    when: span ? `${yearDay(begun > start ? begun : `${year}-01-01`)} to ${yearDay(span.to)}` : '',
    ret: long ? { p: span.p, b: span.b } : null, pts, best, div: div.n ? { n: div.n, usd: div.usd, from: div.from.size } : null, badges: badges.length ? { n: badges.length, list: badges.slice(0, 4) } : null
  };
}
// Folio's server works the return out again from the saved trades (the proof function). When it agrees, the picture carries its
// word for it, and a code anyone can check once it's shared ('card'). Otherwise the return is marked as typed in.
async function yearCheck(f, action = 'preview') {
  const got = await callProof(action, { pid: state.activePortfolioId, bench: BENCHMARK_PROFILES.SPY.name, perf: true, holdings: 'none', values: false, range: String(f.year) });
  const snap = got.card?.snap || got.snap, r = snap?.returns?.[f.year], ok = Boolean(r && snap.checked) && Math.abs(r.p - f.ret.p) <= .5;   // more apart: changes that aren't saved yet
  Object.assign(f, ok ? { ret: { p: r.p, b: r.b }, src: snap.checked.src, code: got.code || '' } : { src: 'none', code: '' });
}

const yearImage = (src) => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
// Foo in what it's wearing and its own scene, drawn once per size. Without 3D, a ready-made picture.
const yearFoos = new Map();
async function yearFoo(w, h) {
  const look = await window.folioAvatars.mine(), key = `${w}x${h}|${JSON.stringify(look)}`;
  if (!yearFoos.has(key)) { yearFoos.clear(); yearFoos.set(key, window.folioAvatars.load().then(E => E.snapshot(look, { size: h, width: w, view: 'full', solid: true, type: 'image/png' })).then(b => yearImage(URL.createObjectURL(b))).catch(() => null)); }
  return await yearFoos.get(key) || yearImage('avatar/poses/hello.webp?v=13');
}
// A badge as an image. The founding badge is made of two drawings with foil and dark glass between them, so those are painted here.
async function yearBadge(x, b, px, py, s) {
  const t = document.createElement('template'); t.innerHTML = badgeArt(b.id, { size: s, level: b.level });
  const arts = await Promise.all([...t.content.querySelectorAll('svg')].map(v => { v.setAttribute('width', s * 2); v.setAttribute('height', s * 2); return yearImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(v))}`); }));
  if (arts[0]) x.drawImage(arts[0], px, py, s, s); if (!arts[1]) return;
  const cx = px + s / 2, cy = py + s / 2, disk = (r, fill) => { x.fillStyle = fill; x.beginPath(); x.arc(cx, cy, r * s, 0, Math.PI * 2); x.fill(); };
  const foil = x.createLinearGradient(px, py, px + s, py + s); ['#ff8fc7', '#ffd27a', '#b8ffb0', '#7fe3ff', '#d59bff'].forEach((c, i) => foil.addColorStop(i / 4, c));
  disk(.425, foil); disk(.35, '#14152e'); x.drawImage(arts[1], px, py, s, s);
}

// The picture, 1080×1350. on: which parts to show, a set of keys from YEAR_PARTS.
async function yearCanvas(f, on) {
  const W = 1080, H = 1350, P = 72, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), { font, fit, text } = canvasPen(x), has = (k) => on.has(k) && f[k], ret = has('ret') ? f.ret : null;
  const tiles = ['best', 'div', 'badges'].filter(has), top = 330, tall = tiles.length ? 566 : 830, foo = ret ? { x: 588, w: W - P - 588 } : { x: P, w: W - P * 2 };
  const [logo, pic] = await Promise.all([logoImg(), yearFoo(foo.w, tall), document.fonts?.ready]);
  const bg = x.createLinearGradient(0, 0, W * .6, H); bg.addColorStop(0, '#0f3a2e'); bg.addColorStop(.5, '#0b2229'); bg.addColorStop(1, '#080f1a'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  // A little confetti behind the title, always in the same places.
  let seed = f.year; const next = () => (seed = seed * 16807 % 2147483647) / 2147483647, tints = ['#34d399', '#fbbf24', '#7dd3fc', '#f9a8d4']; next();
  for (let i = 0; i < 56; i++) {
    const cx = (i + next()) * W / 56, cy = 24 + next() * 285, words = cy > 140 ? cx < 700 && cx > 50 : cy > 45 && (cx < 235 && cx > 50 || cx > 660 && f.who);   // not over the text
    if (words) continue;
    x.save(); x.translate(cx, cy); x.rotate(next() * 3); x.globalAlpha = .2 + next() * .35; x.fillStyle = tints[i % 4]; x.beginPath(); x.roundRect(-8, -4, 10 + next() * 9, 8, 4); x.fill(); x.restore();
  }

  if (logo) x.drawImage(logo, P, 62, 50, 50); font(700, 34); text('Folio', P + 64, 99, '#fff');
  font(500, 28); text(fit(f.who, 520), W - P, 98, '#c3d6ce', 'right');
  font(750, 74); text(`My ${f.year} in Folio`, P - 3, 222, '#fff'); font(500, 30); text(f.when, P, 272, '#a5bdb3');

  // Foo
  x.save(); x.beginPath(); x.roundRect(foo.x, top, foo.w, tall, 48); x.clip(); x.fillStyle = '#d9efe6'; x.fillRect(foo.x, top, foo.w, tall);
  if (pic) { const k = Math.max(foo.w / pic.width, tall / pic.height), w = pic.width * k, h = pic.height * k; x.drawImage(pic, foo.x + (foo.w - w) / 2, top + (tall - h) / 2, w, h); }
  x.restore();

  if (ret) {
    const room = foo.x - P - 36, up = ret.p >= 0, color = up ? '#34d399' : '#e2e8f0', big = signPct(ret.p); let s = 128;
    font(500, 30); text('My return', P, top + 44, '#a5bdb3'); font(750, s); while (x.measureText(big).width > room) font(750, s -= 4); text(big, P - 5, top + 168, color);
    font(500, 30); text('S&P 500', P, top + 228, '#a5bdb3'); font(650, 30); text(signPct(ret.b), P + 138, top + 228, '#fff');
    const gap = r1(r1(ret.p) - r1(ret.b)); if (gap > 0) { font(650, 26); const say = `${gap.toFixed(1)} points ahead`, w = x.measureText(say).width + 40; x.fillStyle = 'rgba(52,211,153,.18)'; x.beginPath(); x.roundRect(P, top + 256, w, 50, 25); x.fill(); text(say, P + 20, top + 290, '#a7f3d0'); }
    const h = 170, y = top + tall - h - 8, sp = sparkPath(f.pts, room, h, 8); x.save(); x.translate(P, y);
    const fill = x.createLinearGradient(0, 0, 0, h); fill.addColorStop(0, `${color}44`); fill.addColorStop(1, `${color}00`); x.fillStyle = fill; x.fill(new Path2D(sp.area)); x.lineJoin = 'round';
    if (sp.bench) { x.setLineDash([7, 8]); x.strokeStyle = 'rgba(195,214,206,.6)'; x.lineWidth = 2.5; x.stroke(new Path2D(sp.bench)); x.setLineDash([]); } x.strokeStyle = color; x.lineWidth = 5; x.stroke(new Path2D(sp.line)); x.restore();
  }

  const y = top + tall + 36, g = 24, w = (W - P * 2 - g * (tiles.length - 1)) / Math.max(1, tiles.length), pad = 30;
  for (const [i, k] of tiles.entries()) {
    const tx = P + i * (w + g), put = (label, value, under, tint = '#c3d6ce') => { font(500, 26); text(label, tx + pad, y + 56, '#a5bdb3'); font(750, 60); text(fit(value, w - pad * 2), tx + pad - 2, y + 129, '#fff'); font(600, 26); text(fit(under, w - pad * 2), tx + pad, y + 179, tint); };
    x.fillStyle = 'rgba(255,255,255,.07)'; x.beginPath(); x.roundRect(tx, y, w, 238, 36); x.fill();
    if (k === 'best') { put('Best holding', f.best.t, signPct(f.best.p), '#34d399'); if (f.best.since) { font(500, 22); text(`since ${yearDay(f.best.since)}`, tx + pad, y + 212, '#a5bdb3'); } }
    if (k === 'div') put(f.div.n === 1 ? 'Dividend' : 'Dividends', fmtCount(f.div.n), `from ${fmtCount(f.div.from)} holding${f.div.from === 1 ? '' : 's'}`);
    if (k === 'badges') { put(f.badges.n === 1 ? 'Badge earned' : 'Badges earned', fmtCount(f.badges.n), ''); const s = 56, step = Math.min(s + 8, (w - pad * 2 - s) / Math.max(1, f.badges.list.length - 1)); for (const [j, b] of f.badges.list.entries()) await yearBadge(x, b, tx + pad + j * step, y + 154, s); }
  }

  const src = ret && CARD_SOURCE[f.src] ? f.src : ret ? 'none' : ''; let sx = P;
  if (src && src !== 'none') { x.strokeStyle = src === 'broker' ? '#34d399' : '#a5bdb3'; x.lineWidth = 3.5; x.lineCap = 'round'; x.lineJoin = 'round'; x.beginPath(); x.moveTo(P + 2, H - 76); x.lineTo(P + 9, H - 69); x.lineTo(P + 22, H - 84); x.stroke(); sx += 34; }
  font(500, 26); if (src) text(CARD_SOURCE[src], sx, H - 67, src === 'broker' ? '#a7f3d0' : '#a5bdb3'); text(src && f.code ? `${SHARE_SITE}/v/${cardCodeText(f.code)}` : SHARE_SITE, src ? W - P : P, H - 67, '#e2e8f0', src ? 'right' : 'left');
  return c;
}
const yearText = (f, on) => [`My ${f.year} in Folio${on.has('ret') && f.ret ? `: ${signPct(f.ret.p)} (S&P 500 ${signPct(f.ret.b)})` : ''}`, on.has('best') && f.best ? `best holding ${f.best.t} ${signPct(f.best.p)}` : '', on.has('div') && f.div ? `${fmtCount(f.div.n)} dividend${f.div.n === 1 ? '' : 's'}` : '', on.has('badges') && f.badges ? `${fmtCount(f.badges.n)} badge${f.badges.n === 1 ? '' : 's'} earned` : ''].filter(Boolean).join(', ') + (on.has('ret') && f.code ? ` · check it: https://${SHARE_SITE}/v/${cardCodeText(f.code)}` : '');

async function openYearCard({ year, done }) {
  const d = monthDialog(`Your ${year} in Folio`, `<div class="yc"><div data-yc-pic class="yc-pic"><span class="yc-wait"></span></div><div class="yc-side">
      <h2 class="mo-h">Your ${year} in Folio</h2><p class="mo-p">${done ? 'What a year. Keep it, or show it off.' : 'So far. The finished card is ready on January&nbsp;1.'}</p>
      <div data-yc-opts class="yc-opts"></div><div class="mo-acts"><button type="button" data-yc="share" class="btn btn-main btn-md" disabled>Share</button><button type="button" data-yc="save" class="btn btn-md" disabled>Save picture</button></div>
      <p class="fx-muted">Only percentages go on the picture. Your balance and dollar amounts stay with you.</p><button type="button" data-yc="foo" class="fx-link">Dress up Foo first</button><p data-yc-say role="status" class="ck-say"></p></div></div>`, 'is-wide');
  const $ = (k) => d.querySelector(`[data-yc-${k}]`), acts = [...d.querySelectorAll('[data-yc="share"], [data-yc="save"]')], on = new Set(YEAR_PARTS.map(p => p[0]));
  if (typeof navigator.share !== 'function') acts[0].remove(), acts[1].classList.add('btn-main');
  let f = null, turn = 0, canvas = null;
  const draw = async () => {
    const mine = ++turn, c = await yearCanvas(f, on); if (mine !== turn || !d.open) return;
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', yearText(f, on)); canvas = c; $('pic').replaceChildren(c); acts.forEach(b => { b.disabled = false; });
  };
  d.addEventListener('change', (e) => { const k = e.target.dataset.ycOn; if (!k) return; e.target.checked ? on.add(k) : on.delete(k); draw(); });
  let checked = null;
  d.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-yc]')?.dataset.yc; if (!act) return;
    if (act === 'foo') { d.close(); return window.switchTab('avatar'); }
    if (act === 'again') { d.close(); return openYearCard({ year, done }); }
    acts.forEach(b => { b.disabled = true; }); $('say').textContent = '';
    try {
      await checked;
      if (on.has('ret') && f.src !== 'none' && !f.code) { await yearCheck(f, 'card').catch((err) => { f.src = 'none'; $('say').textContent = `${err.message} The return is marked “Typed in”.`; }); await draw(); acts.forEach(b => { b.disabled = true; }); }
      const blob = await new Promise(ok => canvas.toBlob(ok, 'image/png')), name = `folio-${year}.png`; if (!blob) throw new Error('no picture');
      if (act === 'save') { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); $('say').textContent ||= 'Saved to your downloads.'; }
      else {
        const file = new File([blob], name, { type: 'image/png' }), data = { title: `My ${year} in Folio`, text: yearText(f, on), url: accountPlan.isPublic && accountPlan.username ? profileLink(accountPlan.username) : `https://${SHARE_SITE}` };
        await navigator.share(navigator.canShare?.({ files: [file] }) ? { ...data, files: [file] } : data);
      }
    } catch (err) { if (err?.name !== 'AbortError') $('say').textContent = act === 'save' ? 'The picture couldn’t be made in this browser.' : 'Your card is ready. Tap Share once more, or save the picture.'; }   // some phones only share right after a tap
    acts.forEach(b => { b.disabled = false; });
  });
  f = await yearFacts({ year, done }).catch((err) => { console.warn('Year card:', err); return null; }); if (!d.open) return;
  if (!f) { $('pic').innerHTML = `<div class="yc-none">${fooPic('quiet')}<p>Prices aren’t available right now.</p><button type="button" data-yc="again" class="btn">Try again</button></div>`; return; }
  $('opts').innerHTML = YEAR_PARTS.filter(([k]) => f[k]).map(([k, t]) => `<label><span>${t}${k === 'div' ? `<small>${fmtUSD(f.div.usd)}, only you see this</small>` : ''}</span><input type="checkbox" role="switch" data-yc-on="${k}" checked class="fx-switch" /></label>`).join('');
  await draw(); if (f.ret && canCheck()) checked = yearCheck(f).then(() => draw(), () => {});
}
