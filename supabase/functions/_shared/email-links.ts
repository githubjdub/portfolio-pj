// Signed one-click links for email preferences, so a link only works for the person it was sent to.
// Uses the EMAIL_LINK_SECRET secret; changing it turns off every link already sent.

export type EmailChoice = 'in' | 'out';

function toBase64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signature(text: string): Promise<string> {
  const secret = Deno.env.get('EMAIL_LINK_SECRET') || '';
  if (secret.length < 16) throw new Error('EMAIL_LINK_SECRET is missing or too short');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toBase64Url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}

async function matches(text: string, token: string): Promise<boolean> {
  const expected = await signature(text);
  if (expected.length !== token.length) return false;
  let diff = 0; // compare in constant time
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

export async function preferenceLink(userId: string, choice: EmailChoice): Promise<string> {
  const base = `${Deno.env.get('SUPABASE_URL')}/functions/v1/email-preferences`;
  return `${base}?u=${encodeURIComponent(userId)}&a=${choice}&t=${await signature(`email-pref:${userId}:${choice}`)}`;
}

export async function verifyPreferenceLink(userId: string, choice: string, token: string): Promise<boolean> {
  return (choice === 'in' || choice === 'out') && await matches(`email-pref:${userId}:${choice}`, token);
}

// Turns the weekly recap email off, and nothing else. `page` is for people: the site switches it off and says so. `api` is for mail
// apps with their own unsubscribe button (weekly-recap/index.ts answers it).
export async function recapOffLinks(userId: string, siteUrl: string): Promise<{ page: string; api: string }> {
  const token = await signature(`recap-off:${userId}`);
  return { page: `${siteUrl}/?recap-off=${userId}.${token}#/profile`, api: `${Deno.env.get('SUPABASE_URL')}/functions/v1/weekly-recap?u=${userId}&t=${token}` };
}
export const verifyRecapOff = (userId: string, token: string) => matches(`recap-off:${userId}`, token);
