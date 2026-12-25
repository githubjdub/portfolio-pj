// The email a member gets when an admin gives them Folio Pro free for a while.
// It says when the free time ends and that they can keep Pro at the regular price from that day.
// Plain tables and inline styles, so it looks right in Gmail, Outlook and Apple Mail.

export interface PromoEmailInput {
  name: string | null;
  until: Date;
  siteUrl: string;
  note: string | null;   // the admin's optional message
  monthly: string;       // e.g. "$20 a month"
  yearly: string;        // e.g. "$200 a year"
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const INK = '#0f172a', BODY = '#334155', MUTED = '#64748b', LINE = '#e2e8f0', GREEN = '#059669', BG = '#f4f6f9';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Helvetica,Arial,sans-serif";

export const longDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function promoEmail(i: PromoEmailInput): { subject: string; html: string; text: string } {
  const first = (i.name || '').trim().split(/\s+/)[0];
  const when = longDate(i.until);
  const subject = `You have Folio Pro free until ${when}`;
  const preheader = `Pro is on us until ${when}. Keep it after that for ${i.monthly}, only if you want to.`;
  const membership = `${i.siteUrl}/#/membership?from=email`;   // tells the page what brought them (src/app/24-visits.js)
  const perks = [
    ['What hedge funds did', 'See which funds bought more of your stocks last quarter, and which ones cut back.'],
    ['Alerts', 'Hear about it in Folio, and on your phone if you like, when a member you follow trades or a hedge fund you follow reports.'],
    ['Screenshot import', 'Upload a screenshot of your positions and Folio fills in the trades.'],
    ['Room to grow', 'Save up to 50 portfolios with up to 500 securities each.'],
  ];
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${BG};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:16px;">
      <tr><td style="padding:32px 32px 8px;font-family:${FONT};">
        <img src="${esc(i.siteUrl)}/icon.png" width="36" height="36" alt="Folio" style="display:block;border:0;border-radius:9px;">
        <h1 style="margin:22px 0 8px;font-size:22px;line-height:30px;color:${INK};">${first ? `${esc(first)}, Folio Pro` : 'Folio Pro'} is on us</h1>
        <p style="margin:0;font-size:15px;line-height:24px;color:${BODY};">You have every Pro feature, free, until <strong style="color:${INK};">${esc(when)}</strong>. No card needed.</p>
        ${i.note ? `<p style="margin:16px 0 0;padding:12px 14px;background:#f8fafc;border-left:3px solid ${GREEN};font-size:14px;line-height:22px;color:${BODY};">${esc(i.note)}</p>` : ''}
      </td></tr>
      <tr><td style="padding:20px 32px 4px;font-family:${FONT};">
        ${perks.map(([t, d]) => `<p style="margin:0 0 12px;font-size:14px;line-height:22px;color:${BODY};"><strong style="color:${INK};">${esc(t)}.</strong> ${esc(d)}</p>`).join('')}
      </td></tr>
      <tr><td style="padding:8px 32px 28px;font-family:${FONT};">
        <p style="margin:0 0 6px;font-size:15px;font-weight:600;color:${INK};">On ${esc(when)}</p>
        <p style="margin:0 0 18px;font-size:14px;line-height:22px;color:${BODY};">Your account goes back to Free, and nothing is charged. To keep Pro, subscribe any time before then for ${esc(i.monthly)} or ${esc(i.yearly)}. Your first payment is on ${esc(when)}, when the free time ends.</p>
        <a href="${esc(membership)}" style="background:${GREEN};color:#ffffff;border:1px solid ${GREEN};display:inline-block;padding:12px 22px;border-radius:10px;font-size:14px;font-weight:600;text-decoration:none;">Keep Pro after ${esc(when)}</a>
      </td></tr>
      <tr><td style="padding:18px 32px 26px;border-top:1px solid ${LINE};font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};">
        You're getting this because of a change to your Folio account. It isn't a marketing email.
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
  const text = [
    `${first ? `${first}, Folio Pro` : 'Folio Pro'} is on us`,
    '',
    `You have every Pro feature, free, until ${when}. No card needed.`,
    ...(i.note ? ['', i.note] : []),
    '',
    `On ${when} your account goes back to Free, and nothing is charged. To keep Pro, subscribe before then for ${i.monthly} or ${i.yearly}. Your first payment is on ${when}, when the free time ends.`,
    '',
    `Keep Pro: ${membership}`,
  ].join('\n');
  return { subject, html, text };
}
