// The Folio newsletter email. Admins write the body in plain text with a few simple marks:
//   ## Heading            a section heading
//   - item / 1. item      a bulleted or numbered list
//   > text                a highlighted note
//   ---                   a divider line
//   **bold**  *italic*  [link text](https://...)
//   {{first_name}}        the reader's first name ("there" when we don't know it)
// Blank lines separate paragraphs. Plain tables and inline styles, so it reads well in Gmail, Outlook and Apple Mail.

export interface NewsletterContent {
  subject: string;
  preheader: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
}

export interface NewsletterReader {
  name: string | null;
  email: string;
  unsubscribeUrl: string;
}

export interface NewsletterSite {
  siteUrl: string;
  postalAddress: string | null;
  canReply: boolean;
}

export const LIMITS = { subject: 150, preheader: 200, body: 20000, ctaLabel: 40, ctaUrl: 500 };

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const INK = '#0f172a', BODY = '#334155', MUTED = '#64748b', LINE = '#e2e8f0', GREEN = '#059669', BG = '#f4f6f9', TINT = '#ecfdf5';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Helvetica,Arial,sans-serif";

export function firstName(name: string | null): string {
  const first = (name || '').trim().split(/\s+/)[0] || '';
  return first.length > 40 ? '' : first;
}

const merge = (s: string, name: string) => s.replace(/\{\{\s*first_name\s*\}\}/gi, name || 'there');

export function safeUrl(url: string): string | null {
  const u = url.trim();
  return /^(https?:\/\/|mailto:)[^\s"'<>]+$/i.test(u) ? u : null;
}

// Bold, italics and links on text that is already escaped.
function inline(escaped: string): string {
  return escaped
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, label, href) => {
      const url = safeUrl(href.replace(/&amp;/g, '&'));
      return url ? `<a href="${esc(url)}" style="color:${GREEN};text-decoration:underline;">${label}</a>` : whole;
    })
    .replace(/\*\*([^*]+)\*\*/g, `<strong style="color:${INK};">$1</strong>`)
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s][^_]*)_/g, '$1<em>$2</em>');
}

function plainInline(s: string): string {
  return s
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_w, label, href) => `${label} (${href})`)
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1$2')
    .replace(/(^|[\s(])_([^_\s][^_]*)_/g, '$1$2');
}

type Block =
  | { kind: 'h'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'hr' }
  | { kind: 'p'; lines: string[] };

export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of body.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lines = chunk.split('\n').map(l => l.trimEnd()).filter(l => l.trim());
    if (!lines.length) continue;
    if (lines.length === 1 && /^\s*(-{3,}|\*{3,})\s*$/.test(lines[0])) { blocks.push({ kind: 'hr' }); continue; }
    if (lines.length === 1 && /^\s*#{1,3}\s+/.test(lines[0])) { blocks.push({ kind: 'h', text: lines[0].replace(/^\s*#{1,3}\s+/, '') }); continue; }
    if (lines.every(l => /^\s*[-*•]\s+/.test(l))) { blocks.push({ kind: 'ul', items: lines.map(l => l.replace(/^\s*[-*•]\s+/, '')) }); continue; }
    if (lines.every(l => /^\s*\d+[.)]\s+/.test(l))) { blocks.push({ kind: 'ol', items: lines.map(l => l.replace(/^\s*\d+[.)]\s+/, '')) }); continue; }
    if (lines.every(l => /^\s*>/.test(l))) { blocks.push({ kind: 'quote', text: lines.map(l => l.replace(/^\s*>\s?/, '')).join(' ') }); continue; }
    // A heading line directly above a paragraph still reads as a heading.
    if (lines.length > 1 && /^\s*#{1,3}\s+/.test(lines[0])) {
      blocks.push({ kind: 'h', text: lines[0].replace(/^\s*#{1,3}\s+/, '') });
      blocks.push({ kind: 'p', lines: lines.slice(1) });
      continue;
    }
    blocks.push({ kind: 'p', lines });
  }
  return blocks;
}

function blockHtml(b: Block, name: string): string {
  const t = (s: string) => inline(esc(merge(s, name)));
  switch (b.kind) {
    case 'h': return `<h2 style="margin:28px 0 10px;font-size:18px;line-height:26px;font-weight:700;color:${INK};letter-spacing:-0.2px;">${t(b.text)}</h2>`;
    case 'hr': return `<div style="border-top:1px solid ${LINE};margin:26px 0;"></div>`;
    case 'quote': return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;"><tr><td style="background:${TINT};border-left:3px solid ${GREEN};border-radius:8px;padding:14px 16px;font-size:15px;line-height:24px;color:${INK};">${t(b.text)}</td></tr></table>`;
    case 'ul':
    case 'ol': {
      const rows = b.items.map((item, n) => `<tr>
          <td valign="top" style="width:22px;padding:0 0 8px;font-size:15px;line-height:24px;color:${GREEN};font-weight:700;">${b.kind === 'ol' ? `${n + 1}.` : '&#8226;'}</td>
          <td valign="top" style="padding:0 0 8px;font-size:15px;line-height:24px;color:${BODY};">${t(item)}</td>
        </tr>`).join('');
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;">${rows}</table>`;
    }
    default: return `<p style="margin:0 0 18px;font-size:15px;line-height:24px;color:${BODY};">${b.lines.map(t).join('<br>')}</p>`;
  }
}

function blockText(b: Block, name: string): string {
  const t = (s: string) => plainInline(merge(s, name));
  switch (b.kind) {
    case 'h': return t(b.text).toUpperCase();
    case 'hr': return '----------';
    case 'quote': return `> ${t(b.text)}`;
    case 'ul': return b.items.map(i => `- ${t(i)}`).join('\n');
    case 'ol': return b.items.map((i, n) => `${n + 1}. ${t(i)}`).join('\n');
    default: return b.lines.map(t).join('\n');
  }
}

export function newsletterEmail(c: NewsletterContent, r: NewsletterReader, site: NewsletterSite): { subject: string; html: string; text: string } {
  const name = firstName(r.name);
  const subject = merge(c.subject, name).trim();
  const preheader = merge(c.preheader, name).trim();
  const blocks = parseBody(c.body);
  const ctaUrl = c.ctaLabel.trim() ? safeUrl(c.ctaUrl) : null;
  const cta = ctaUrl
    ? `<div style="padding:8px 0 6px;"><a href="${esc(ctaUrl)}" style="background:${GREEN};color:#ffffff;border:1px solid ${GREEN};display:inline-block;padding:12px 22px;border-radius:10px;font-family:${FONT};font-size:14px;font-weight:600;text-decoration:none;">${esc(c.ctaLabel.trim())}</a></div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${BG};">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}${'&#8199;&#65279;&#847;'.repeat(30)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};">
  <tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 4px 20px;font-family:${FONT};">
        <a href="${esc(site.siteUrl)}" style="text-decoration:none;"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="padding-right:10px;"><img src="${esc(site.siteUrl)}/icon.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:9px;"></td>
          <td style="font-size:18px;font-weight:700;color:${INK};letter-spacing:-0.2px;">Folio</td>
        </tr></table></a>
      </td></tr>
      <tr><td style="background:#ffffff;border:1px solid ${LINE};border-radius:16px;padding:36px 32px;font-family:${FONT};">
        <h1 style="margin:0 0 20px;font-size:24px;line-height:31px;font-weight:700;color:${INK};letter-spacing:-0.3px;">${esc(subject)}</h1>
        ${blocks.map(b => blockHtml(b, name)).join('\n        ')}
        ${cta}
        <p style="margin:26px 0 0;font-size:14px;line-height:22px;color:${BODY};">Happy investing,<br><strong style="color:${INK};">The Folio Team</strong></p>
        ${site.canReply ? `<p style="margin:14px 0 0;font-size:13px;line-height:20px;color:${MUTED};">Questions or ideas? Just reply to this email.</p>` : ''}
      </td></tr>
      <tr><td style="padding:22px 8px 0;font-family:${FONT};font-size:12px;line-height:19px;color:${MUTED};text-align:center;">
        You're receiving this because ${esc(r.email)} signed up for Folio updates.<br>
        <a href="${esc(r.unsubscribeUrl)}" style="color:${MUTED};">Unsubscribe</a> &nbsp;&middot;&nbsp; <a href="${esc(site.siteUrl)}/#/profile" style="color:${MUTED};">Email settings</a><br>
        Folio is for information only and isn't investment, tax or legal advice.
        ${site.postalAddress ? `<br>${esc(site.postalAddress)}` : ''}
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  const text = [
    subject,
    '',
    blocks.map(b => blockText(b, name)).join('\n\n'),
    ...(ctaUrl ? ['', `${c.ctaLabel.trim()}: ${ctaUrl}`] : []),
    '',
    'Happy investing,',
    'The Folio Team',
    ...(site.canReply ? ['', 'Questions or ideas? Just reply to this email.'] : []),
    '',
    `You're receiving this because ${r.email} signed up for Folio updates.`,
    `Unsubscribe: ${r.unsubscribeUrl}`,
    "Folio is for information only and isn't investment, tax or legal advice.",
    ...(site.postalAddress ? [site.postalAddress] : []),
  ].join('\n');

  return { subject, html, text };
}

// Checks what the admin wrote; returns the cleaned content or a message saying what to fix.
export function cleanContent(input: Record<string, unknown>): NewsletterContent | string {
  const str = (k: string) => String(input[k] ?? '').trim();
  const c: NewsletterContent = { subject: str('subject').replace(/\s+/g, ' '), preheader: str('preheader').replace(/\s+/g, ' '), body: str('body'), ctaLabel: str('ctaLabel'), ctaUrl: str('ctaUrl') };
  if (!c.subject) return 'Add a subject line.';
  if (!c.body) return 'Write the message first.';
  for (const [k, max] of Object.entries(LIMITS)) {
    if (c[k as keyof NewsletterContent].length > max) return `The ${k === 'ctaLabel' ? 'button label' : k === 'ctaUrl' ? 'button link' : k} is too long (${max} characters at most).`;
  }
  if (c.ctaLabel && !safeUrl(c.ctaUrl)) return 'The button link must start with https://';
  if (!c.ctaLabel) c.ctaUrl = '';
  return c;
}
