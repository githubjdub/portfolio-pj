// Signed one-click links for email preferences, so a link only works for the person it was sent to.
// Uses the EMAIL_LINK_SECRET secret; changing it turns off every link already sent.

export type EmailChoice = 'in' | 'out';

function toBase64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sign(userId: string, choice: EmailChoice): Promise<string> {
  const secret = Deno.env.get('EMAIL_LINK_SECRET') || '';
  if (secret.length < 16) throw new Error('EMAIL_LINK_SECRET is missing or too short');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toBase64Url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`email-pref:${userId}:${choice}`)));
}

export async function preferenceLink(userId: string, choice: EmailChoice): Promise<string> {
  const base = `${Deno.env.get('SUPABASE_URL')}/functions/v1/email-preferences`;
  return `${base}?u=${encodeURIComponent(userId)}&a=${choice}&t=${await sign(userId, choice)}`;
}

export async function verifyPreferenceLink(userId: string, choice: string, token: string): Promise<boolean> {
  if (choice !== 'in' && choice !== 'out') return false;
  const expected = await sign(userId, choice);
  if (expected.length !== token.length) return false;
  let diff = 0; // compare in constant time
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}
