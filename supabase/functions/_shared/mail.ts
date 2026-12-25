// Sending email, shared by Studio's emails and the weekly recap: the sender's settings, what still has to be set up, and
// Resend's API with its limits.
// Secrets: RESEND_API_KEY, EMAIL_LINK_SECRET, COMPANY_POSTAL_ADDRESS, optional EMAIL_FROM, EMAIL_REPLY_TO, SITE_URL.

export const MAIL_BATCH = 100;   // Resend's limit per batch call

export function mailSettings() {
  const replyTo = Deno.env.get('EMAIL_REPLY_TO') || '';
  return {
    siteUrl: (Deno.env.get('SITE_URL') || 'https://folioanalyzer.com').replace(/\/$/, ''),
    postalAddress: Deno.env.get('COMPANY_POSTAL_ADDRESS') || null,
    canReply: Boolean(replyTo),
    replyTo,
    from: Deno.env.get('EMAIL_FROM') || 'Folio Team <hello@folioanalyzer.com>',
  };
}

// What still has to be set up before emails can go out, in words an admin can act on.
export function mailProblems(forSubscribers: boolean): string[] {
  const out: string[] = [];
  if (!Deno.env.get('RESEND_API_KEY')) out.push('RESEND_API_KEY is not set, so no email can be sent.');
  if ((Deno.env.get('EMAIL_LINK_SECRET') || '').length < 16) out.push('EMAIL_LINK_SECRET is missing, so unsubscribe links cannot be made.');
  if (forSubscribers && !Deno.env.get('COMPANY_POSTAL_ADDRESS')) out.push('COMPANY_POSTAL_ADDRESS is not set. US law (CAN-SPAM) requires a postal address in every newsletter.');
  return out;
}

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// POST to Resend, waiting and retrying when it asks us to slow down.
export async function resend(path: string, payload: unknown, idempotencyKey?: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://api.resend.com/${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(payload),
    });
    if ((res.status !== 429 && res.status < 500) || attempt >= 3) return res;
    await res.body?.cancel();
    await sleep(Math.min(8000, (Number(res.headers.get('retry-after')) || 1) * 1000 * (attempt + 1)));
  }
}
