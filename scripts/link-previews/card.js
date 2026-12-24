// Draws one 1200×630 link preview in the browser: the member's Foo on the right, their name and numbers on the left.
// Loaded by build.mjs with the site's own avatar engine and font, so it always matches the site. m.lead is leadOf(m) from there.
import { drawStill } from '/avatar/avatar3d.js';

const W = 1200, H = 630, P = 64, SPLIT = 760, INK = '#0f172a', SOFT = '#64748b', UP = '#047857', DOWN = '#e11d48';
const STEPS = ['Typed in', 'Calculated by Folio', 'Tracked live', 'Matches brokerage'];
const num = (v) => v != null && Number.isFinite(Number(v)) ? Number(v) : null;
export const signed = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
export const stepText = (t) => t ? STEPS[t.step - 1] + (t.step === 3 && t.since ? ` since ${new Date(`${t.since}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}` : '') : '';

function points(series, h) {
  const all = (Array.isArray(series) ? series : []).map(x => [Date.parse(`${x?.[0]}T12:00:00Z`), Number(x?.[1])]).filter(x => x[0] && x[1] > 0);
  if (all.length < 3 || !h) return [];
  const last = all.at(-1)[0], from = h.key === 'YTD' ? Date.UTC(new Date(last).getUTCFullYear(), 0, 1) : last - h.days * 864e5, i = all.findIndex(x => x[0] > from);
  return i < 0 ? [] : all.slice(Math.max(0, i - 1));
}

// The small card from the first page: your return against the S&P 500. A drawing, so it has no numbers.
function homeChart(x, font, text) {
  const l = SPLIT - 102, t = 422, w = 236, h = 158;
  x.save(); x.shadowColor = 'rgba(6,78,59,.22)'; x.shadowBlur = 34; x.shadowOffsetY = 14; x.fillStyle = '#fff'; x.beginPath(); x.roundRect(l, t, w, h, 22); x.fill(); x.restore();
  font(600, 21); text('Your return', l + 22, t + 36, INK);
  x.save(); x.translate(l + 22, t + 48); x.scale(1.72, 1.4); x.lineCap = 'round';
  const line = (d, color, width, dash) => { x.strokeStyle = color; x.lineWidth = width; x.setLineDash(dash); x.stroke(new Path2D(d)); };
  line('M2 39C18 38 26 33 42 34s34-7 68-13', '#94a3b8', 1.5, [4, 4]); line('M2 39C18 36 24 21 41 24s21 12 35 1S96 8 110 5', '#10b981', 2.6, []);
  x.restore();
  x.strokeStyle = '#94a3b8'; x.lineWidth = 2.5; x.setLineDash([7, 6]); x.beginPath(); x.moveTo(l + 24, t + h - 24); x.lineTo(l + 48, t + h - 24); x.stroke(); x.setLineDash([]);
  font(500, 18); text('S&P 500', l + 58, t + h - 18, SOFT);
}

const logo = new Image(); logo.src = '/favicon.svg';
export async function drawCard(m) {
  await document.fonts.load('700 40px Inter'); await logo.decode();
  const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = W; c.height = H;
  const font = (w, s) => { x.font = `${w} ${s}px Inter, system-ui, sans-serif`; };
  const fit = (t, max) => { t = String(t ?? ''); if (x.measureText(t).width <= max) return t; const a = [...t]; while (a.length && x.measureText(`${a.join('').trimEnd()}…`).width > max) a.pop(); return `${a.join('').trimEnd()}…`; };
  const text = (t, px, py, color) => { x.fillStyle = color; x.fillText(t, px, py); return x.measureText(t).width; };
  const room = SPLIT - P - 48;

  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.drawImage(drawStill(m.look || {}, { size: H, width: W - SPLIT, view: 'full', zoom: 1.04, solid: true }), SPLIT, 0, W - SPLIT, H);
  x.drawImage(logo, P, 52, 40, 40); font(700, 28); text('Folio', P + 52, 82, INK);

  if (m.home) {
    font(700, 66); ['For investors', 'who care about', 'their returns.'].forEach((t, i) => text(t, P - 2, 212 + i * 74, INK));
    font(400, 29); text('Your real return next to the S&P 500,', P, 424, SOFT); text('and who’s actually beating it.', P, 464, SOFT);
    font(500, 24); text('folioanalyzer.com', P, H - 54, SOFT); homeChart(x, font, text); return c;
  }
  let s = 58; font(700, s); while (s > 40 && x.measureText(m.name || `@${m.username}`).width > room) font(700, s -= 2);
  text(fit(m.name || `@${m.username}`, room), P, 180, INK);
  if (m.name) { font(500, 26); text(fit(`@${m.username}`, room), P, 220, SOFT); }

  const h = m.lead, pts = points(m.series, h), top = (m.top || []).filter(t => t?.t), n = num(m.positions);
  if (h) {
    const color = h.p >= 0 ? UP : DOWN; let z = 92; font(700, z); while (z > 56 && x.measureText(signed(h.p)).width > room - 220) font(700, z -= 4);
    const w = text(signed(h.p), P - 3, 338, color) + 22, bench = h.b != null && m.bench ? `${m.bench} ${signed(h.b)}` : '';
    font(600, 26); text(h.words, P + w, bench ? 302 : 336, INK); if (bench) { font(400, 24); text(fit(bench, room - w), P + w, 336, SOFT); }
    if (pts.length) {
      const y0 = 372, hh = top.length ? 76 : 120, lo = Math.min(...pts.map(q => q[1])), hi = Math.max(...pts.map(q => q[1])), t0 = pts[0][0], t1 = pts.at(-1)[0];
      x.beginPath(); pts.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](P + (q[0] - t0) / (t1 - t0 || 1) * room, y0 + (1 - (q[1] - lo) / (hi - lo || 1)) * hh));
      x.strokeStyle = color; x.lineWidth = 4; x.lineJoin = x.lineCap = 'round'; x.stroke();
    }
  } else if (n) { font(700, 84); const w = text(String(n), P - 3, 338, INK); font(600, 28); text(n === 1 ? 'position' : 'positions', P + w + 18, 336, INK); }
  else { font(400, 30); text('Investing in the open on Folio.', P, 300, SOFT); }

  if (top.length) {
    let cx = P; const y = 480;
    for (const t of top) {
      font(600, 23); const a = x.measureText(t.t).width, pct = num(t.w) != null ? ` ${num(t.w)}%` : ''; font(400, 23); const w = a + x.measureText(pct).width + 28;
      if (cx + w > P + room) break;
      x.fillStyle = '#f1f5f9'; x.beginPath(); x.roundRect(cx, y, w, 42, 10); x.fill(); font(600, 23); text(t.t, cx + 14, y + 29, INK); font(400, 23); text(pct, cx + 14 + a, y + 29, SOFT); cx += w + 10;
    }
  }
  let bx = P;
  if (m.trust) {
    for (let i = 0; i < 4; i++) { x.fillStyle = m.trust.step === 4 ? UP : INK; x.globalAlpha = i < m.trust.step ? 1 : .2; x.beginPath(); x.roundRect(bx + i * 8, H - 60 - i * 5, 5.5, 7 + i * 5, 2); x.fill(); }
    x.globalAlpha = 1; bx += 44; font(600, 24); bx += text(stepText(m.trust), bx, H - 54, INK) + 16; font(400, 24); text('·', bx, H - 54, SOFT); bx += 20;
  }
  font(400, 24); text('folioanalyzer.com', bx, H - 54, SOFT);
  return c;
}
window.previewCard = async (m) => (await drawCard(m)).toDataURL('image/jpeg', .9);
