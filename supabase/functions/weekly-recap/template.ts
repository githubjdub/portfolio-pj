// The weekly recap email: Foo, how the week went against the S&P 500, each day, and what else is new. The sums and the main words
// come from _shared/recap.mjs, so it says what the recap on the Overview says. Percentages only, never an amount of money.
// Plain tables and inline styles, so it reads well in Gmail, Outlook and Apple Mail, with and without pictures.
import { says, lineOf, spanOf, signPct, plus } from '../_shared/recap.mjs';

export interface Recap {
  whole: boolean; from: string; p: number; b: number;                // weekOf() in _shared/recap.mjs
  days: { d: string; p?: number; b?: number; off?: boolean }[];
  best: { t: string; p: number } | null;
  without: string[];
  name?: string | null;                                              // the portfolio, for members with more than one
  place?: number; total?: number; month?: string;                    // this month's leaderboard: "2026-12"
  stocks?: number; follows?: number; followers?: number; check_in?: number;   // since Monday; check_in: the Coins waiting
}
export interface RecapReader { email: string; offUrl: string }
export interface RecapSite { siteUrl: string; postalAddress: string | null; canReply: boolean }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const INK = '#0f172a', BODY = '#334155', MUTED = '#64748b', LINE = '#e2e8f0', GREEN = '#059669', BG = '#f4f6f9', UP = '#10b981', DOWN = '#f43f5e';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Helvetica,Arial,sans-serif";
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], TALL = 46;   // px, the tallest bar
const FOO: Record<string, string> = { ahead: 'Foo holding up a trophy', up: 'Foo watering the garden', quiet: 'Foo with a cup of cocoa', down: 'Foo in a blanket with a teddy bear' };

const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
const names = (l: string[]) => l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more` : l.length === 3 ? `${l[0]}, ${l[1]} and ${l[2]}` : l.join(' and ');
const said = (day: Recap['days'][number]) => day.p != null ? signPct(day.p, 2) : day.off ? 'Closed' : '–';

// What's under the days: [label, value, page]. Only what there is.
function rowsOf(w: Recap): [string, string, string?][] {
  const list: [string, string, string?][] = [], n = (x?: number) => Number(x || 0).toLocaleString('en-US');
  if (w.best) list.push([w.best.p >= 0 ? 'Best holding' : 'Held up best', `${w.best.t} ${signPct(w.best.p)}`]);
  if (w.without?.length) list.push(['Left out, no prices', names(w.without)]);
  if (w.place && w.month) list.push([`${monthName(w.month)} leaderboard`, `#${n(w.place)} of ${n(w.total)}`, 'leaderboard']);
  if (w.stocks) list.push(['New trades in your stocks', n(w.stocks), 'alerts']);
  if (w.follows) list.push(['New from those you follow', n(w.follows), 'feed']);
  if (w.followers) list.push(['New followers', n(w.followers), 'profile']);
  if (w.check_in && w.month) list.push([`${monthName(w.month)} check-in`, `${n(w.check_in)} Coins waiting`, 'top-holdings']);
  return list;
}

// Up days stand on the line and down days hang from it, each with its number. Sized like on the site: a quiet week looks quiet.
function bars(w: Recap): string {
  const top = Math.max(.75, ...w.days.map(x => Math.abs(x.p ?? 0))), high = (p: number) => Math.max(3, Math.round(Math.abs(p) / top * TALL));
  const label = (x: Recap['days'][number]) => `<div style="padding:4px 0;font-size:12px;line-height:16px;font-weight:600;color:${x.p != null ? INK : MUTED};white-space:nowrap;">${said(x)}</div>`;
  const bar = (p: number) => `<table role="presentation" align="center" width="30" cellpadding="0" cellspacing="0"><tr><td height="${high(p)}" bgcolor="${p >= 0 ? UP : DOWN}" style="height:${high(p)}px;font-size:0;line-height:0;background:${p >= 0 ? UP : DOWN};border-radius:${p >= 0 ? '4px 4px 0 0' : '0 0 4px 4px'};">&nbsp;</td></tr></table>`;
  const row = (side: (x: Recap['days'][number]) => string, valign: string) => `<tr>${w.days.map(x => `<td width="20%" align="center" valign="${valign}">${side(x)}</td>`).join('')}</tr>`;
  const below = w.days.some(x => (x.p ?? 0) < 0);
  return `<table role="img" aria-label="${w.days.map((x, i) => `${DAYS[i]} ${x.p != null ? signPct(x.p, 2) : x.off ? 'closed' : 'no return'}`).join(', ')}" width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 20px;table-layout:fixed;font-family:${FONT};">
          ${row(x => x.p != null && x.p < 0 ? '&nbsp;' : label(x) + (x.p != null ? bar(x.p) : ''), 'bottom')}
          <tr><td colspan="5" height="1" style="height:1px;font-size:0;line-height:0;background:${LINE};">&nbsp;</td></tr>
          ${below ? row(x => x.p != null && x.p < 0 ? bar(x.p) + label(x) : '&nbsp;', 'top') : ''}
          <tr>${DAYS.map(d => `<td align="center" style="padding-top:6px;font-size:12px;line-height:16px;color:${MUTED};">${d.slice(0, 3)}</td>`).join('')}</tr>
        </table>`;
}

export function recapEmail(w: Recap, r: RecapReader, site: RecapSite, { example = false } = {}): { subject: string; html: string; text: string } {
  const { mood, title } = says(w), friday = w.days[4].d, link = (page: string) => `${site.siteUrl}/#/${page}?from=recap`;
  const name = (w.name || '').trim(), week = `${w.whole ? 'Your week' : 'Your first week'}${name ? ` in ${name.length > 32 ? `${name.slice(0, 31).trimEnd()}…` : name}` : ''}`;
  const span = spanOf(w.whole ? plus(friday, -4) : w.from, friday), when = `${week}, ${span}`;
  const both = `You ${signPct(w.p, 2)}, S&P 500 ${signPct(w.b, 2)}`, rows = rowsOf(w), subject = `${example ? '[Example] ' : ''}${lineOf(w)}`;
  const note = mood === 'down' ? 'One week says very little. The longer view says more.' : mood === 'quiet' ? 'Not much moved, and that’s a fine week too.' : '';
  const go = mood === 'down' ? ['See the longer view', link('performance')] : ['See your week', link('top-holdings')], also = mood === 'down' ? ['See your week', link('top-holdings')] : null;
  const why = `You’re getting this because you turned on the weekly recap for ${r.email}.`, legal = 'Past returns don’t predict future ones. For information only, not investment, tax or legal advice.';
  const sample = 'This is an example with made-up numbers, sent from Studio.';

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>
<style>@media (max-width:480px){.card{padding:24px 20px!important}.foo{width:104px!important;height:auto!important}.big{font-size:23px!important;line-height:28px!important}.both{font-size:14px!important}}</style></head>
<body style="margin:0;padding:0;background:${BG};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(`${both}. ${when}.`)}${'&#8199;&#65279;&#847;'.repeat(30)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 4px 20px;font-family:${FONT};">
        <a href="${esc(link('top-holdings'))}" style="text-decoration:none;"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="padding-right:10px;"><img src="${esc(site.siteUrl)}/icon.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:9px;"></td>
          <td style="font-size:18px;font-weight:700;color:${INK};letter-spacing:-0.2px;">Folio</td>
        </tr></table></a>
      </td></tr>
      <tr><td class="card" style="background:#ffffff;border:1px solid ${LINE};border-radius:16px;padding:32px;font-family:${FONT};">
        ${example ? `<p style="margin:0 0 20px;padding:10px 14px;background:${BG};border-radius:10px;font-size:13px;line-height:19px;color:${BODY};">${sample}</p>` : ''}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          <td width="1" valign="middle" style="padding-right:18px;"><img class="foo" src="${esc(site.siteUrl)}/avatar/poses/recap-${mood}.png" width="132" height="150" alt="${FOO[mood]}" style="display:block;border:0;font-size:12px;line-height:17px;color:${MUTED};"></td>
          <td valign="middle">
            <div style="font-size:13px;line-height:19px;font-weight:600;color:${MUTED};">${esc(week)}, <span style="white-space:nowrap;">${span}</span></div>
            <h1 class="big" style="margin:3px 0 6px;font-size:27px;line-height:32px;font-weight:700;color:${INK};letter-spacing:-0.4px;">${esc(title)}</h1>
            <div class="both" style="font-size:15px;line-height:22px;color:${BODY};"><span style="white-space:nowrap;">You ${signPct(w.p, 2)},</span> <span style="white-space:nowrap;">S&amp;P 500 ${signPct(w.b, 2)}</span></div>
          </td>
        </tr></table>
        ${bars(w)}
        ${note ? `<p style="margin:0 0 18px;font-size:15px;line-height:23px;color:${BODY};">${esc(note)}</p>` : ''}
        ${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">${rows.map(([label, value, page]) => `
          <tr><td style="padding:11px 12px 11px 0;border-top:1px solid ${LINE};font-size:14px;line-height:20px;color:${MUTED};">${esc(label)}</td><td align="right" style="padding:11px 0;border-top:1px solid ${LINE};font-size:14px;line-height:20px;font-weight:600;color:${INK};${value.length < 20 ? 'white-space:nowrap;' : ''}">${page ? `<a href="${esc(link(page))}" style="color:${GREEN};text-decoration:none;">${esc(value)}</a>` : esc(value)}</td></tr>`).join('')}
        </table>` : ''}
        <a href="${esc(go[1])}" style="background:${GREEN};color:#ffffff;border:1px solid ${GREEN};display:inline-block;padding:12px 22px;border-radius:10px;font-size:14px;line-height:20px;font-weight:600;text-decoration:none;">${go[0]}</a>${also ? ` &nbsp; <a href="${esc(also[1])}" style="display:inline-block;padding:12px 4px;font-size:14px;line-height:20px;font-weight:600;color:${GREEN};text-decoration:none;">${also[0]}</a>` : ''}
      </td></tr>
      <tr><td style="padding:22px 8px 0;font-family:${FONT};font-size:12px;line-height:19px;color:${MUTED};text-align:center;">
        ${esc(why)}<br>
        <a href="${esc(r.offUrl)}" style="color:${MUTED};">Turn it off</a> &nbsp;&middot;&nbsp; <a href="${esc(link('profile'))}" style="color:${MUTED};">Email settings</a><br>
        ${legal}
        ${site.postalAddress ? `<br>${esc(site.postalAddress)}` : ''}
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  const text = [
    ...(example ? [sample, ''] : []),
    when, title, both, '',
    ...w.days.map((x, i) => `${DAYS[i]}: ${said(x)}`),
    ...(note ? ['', note] : []),
    ...(rows.length ? ['', ...rows.map(([label, value]) => `${label}: ${value}`)] : []),
    '', `${go[0]}: ${go[1]}`, ...(also ? [`${also[0]}: ${also[1]}`] : []),
    '', why, `Turn it off: ${r.offUrl}`, legal, ...(site.postalAddress ? [site.postalAddress] : []),
  ].join('\n').replace(/\u00a0/g, ' ');

  return { subject, html, text };
}

/** Made-up numbers for the example an admin can send themselves from Studio. */
export const EXAMPLE = (monday: string): Recap => ({
  whole: true, from: monday, p: 1.84, b: 0.53, name: null,
  days: [[.62, .21], [-.34, -.18], [.91, .4], [.12, .15], [.52, -.05]].map(([p, b], i) => ({ d: plus(monday, i), p, b })),
  best: { t: 'KO', p: 3.4 }, without: [], place: 6, total: 24, month: monday.slice(0, 7), stocks: 3, follows: 2, followers: 1, check_in: 25,
});
