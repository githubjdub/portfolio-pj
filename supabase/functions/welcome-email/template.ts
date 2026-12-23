// The welcome email new Folio members get once they confirm their address.
// Plain tables and inline styles, so it looks right in Gmail, Outlook and Apple Mail.

export interface WelcomeEmailInput {
  name: string | null;
  email: string;
  optedIn: boolean;
  siteUrl: string;
  optInUrl: string;
  optOutUrl: string;
  canReply: boolean;
  postalAddress: string | null;
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const INK = '#0f172a', BODY = '#334155', MUTED = '#64748b', LINE = '#e2e8f0', GREEN = '#059669', BG = '#f4f6f9';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Helvetica,Arial,sans-serif";

const STEPS: [string, string][] = [
  // The 3 is FREE_READS in parse-holdings: change both together.
  ['Add what you own', 'Type in a few trades, import a CSV from your broker, or just upload a screenshot of your positions. Your first 3 screenshots are free.'],
  ['See the whole picture', 'The Overview shows a map of your holdings, your sector mix, and what changed this quarter.'],
  ['Know how you are really doing', 'Performance compares you with the S&P 500 and rates your risk with Sharpe and Sortino ratios.'],
];

function button(href: string, label: string, solid: boolean): string {
  const style = solid
    ? `background:${GREEN};color:#ffffff;border:1px solid ${GREEN};`
    : `background:#ffffff;color:${GREEN};border:1px solid ${GREEN};`;
  return `<a href="${esc(href)}" style="${style}display:inline-block;padding:12px 22px;border-radius:10px;font-family:${FONT};font-size:14px;font-weight:600;text-decoration:none;">${esc(label)}</a>`;
}

export function welcomeEmail(i: WelcomeEmailInput): { subject: string; html: string; text: string } {
  const first = (i.name || '').trim().split(/\s+/)[0];
  const hello = first ? `Welcome to Folio, ${first}` : 'Welcome to Folio';
  const subject = 'Welcome to Folio';
  const preheader = 'Your investments, all in one clear view. Here is how to get started.';

  const updates = i.optedIn
    ? `<p style="margin:0 0 6px;font-size:15px;font-weight:600;color:${INK};">You're on the list</p>
       <p style="margin:0;font-size:14px;line-height:22px;color:${BODY};">Thanks for signing up for Folio updates. We'll only write when there's something worth your time: new features, investing tools and the occasional member offer. Changed your mind? <a href="${esc(i.optOutUrl)}" style="color:${GREEN};">Unsubscribe</a>.</p>`
    : `<p style="margin:0 0 6px;font-size:15px;font-weight:600;color:${INK};">Want to hear what's new?</p>
       <p style="margin:0 0 16px;font-size:14px;line-height:22px;color:${BODY};">Get the occasional email about new features, investing tools and member offers. No spam, and you can unsubscribe anytime.</p>
       ${button(i.optInUrl, 'Yes, keep me posted', false)}`;

  const steps = STEPS.map(([title, text], n) => `
    <tr>
      <td valign="top" style="padding:0 14px 18px 0;width:28px;">
        <div style="width:28px;height:28px;border-radius:14px;background:#ecfdf5;color:${GREEN};font-family:${FONT};font-size:13px;font-weight:700;line-height:28px;text-align:center;">${n + 1}</div>
      </td>
      <td valign="top" style="padding:0 0 18px;font-family:${FONT};">
        <p style="margin:3px 0 2px;font-size:15px;font-weight:600;color:${INK};">${esc(title)}</p>
        <p style="margin:0;font-size:14px;line-height:22px;color:${BODY};">${esc(text)}</p>
      </td>
    </tr>`).join('');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${BG};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 4px 20px;font-family:${FONT};">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="padding-right:10px;"><img src="${esc(i.siteUrl)}/icon.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:9px;"></td>
          <td style="font-size:18px;font-weight:700;color:${INK};letter-spacing:-0.2px;">Folio</td>
        </tr></table>
      </td></tr>
      <tr><td style="background:#ffffff;border:1px solid ${LINE};border-radius:16px;padding:36px 32px;font-family:${FONT};">
        <h1 style="margin:0 0 12px;font-size:24px;line-height:30px;font-weight:700;color:${INK};letter-spacing:-0.3px;">${esc(hello)}</h1>
        <p style="margin:0 0 28px;font-size:15px;line-height:24px;color:${BODY};">Thanks for joining. Folio brings your investments together in one place, so you can see what you own, how it's doing and where you might be taking on too much risk, without a spreadsheet.</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${steps}</table>
        <div style="padding:6px 0 30px;">${button(i.siteUrl, 'Open your portfolio', true)}</div>
        <div style="border-top:1px solid ${LINE};padding-top:26px;">${updates}</div>
        <p style="margin:30px 0 0;font-size:14px;line-height:22px;color:${BODY};">Happy investing,<br><strong style="color:${INK};">The Folio Team</strong></p>
        ${i.canReply ? `<p style="margin:14px 0 0;font-size:13px;line-height:20px;color:${MUTED};">Questions or ideas? Just reply to this email.</p>` : ''}
      </td></tr>
      <tr><td style="padding:22px 8px 0;font-family:${FONT};font-size:12px;line-height:19px;color:${MUTED};text-align:center;">
        You're receiving this because you created a Folio account with ${esc(i.email)}.<br>
        Folio is for information only and isn't investment, tax or legal advice.
        ${i.optedIn ? `<br><a href="${esc(i.optOutUrl)}" style="color:${MUTED};">Unsubscribe from updates</a>` : ''}
        ${i.postalAddress ? `<br>${esc(i.postalAddress)}` : ''}
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  const text = [
    `${hello}`,
    '',
    "Thanks for joining. Folio brings your investments together in one place, so you can see what you own, how it's doing and where you might be taking on too much risk, without a spreadsheet.",
    '',
    ...STEPS.map(([t, d], n) => `${n + 1}. ${t}: ${d}`),
    '',
    `Open your portfolio: ${i.siteUrl}`,
    '',
    i.optedIn
      ? `You're on the list for Folio updates. Unsubscribe anytime: ${i.optOutUrl}`
      : `Want the occasional email about new features and member offers? Keep me posted: ${i.optInUrl}`,
    '',
    'Happy investing,',
    'The Folio Team',
    ...(i.canReply ? ['', 'Questions or ideas? Just reply to this email.'] : []),
    '',
    `You're receiving this because you created a Folio account with ${i.email}. Folio is for information only and isn't investment, tax or legal advice.`,
    ...(i.postalAddress ? [i.postalAddress] : []),
  ].join('\n');

  return { subject, html, text };
}
