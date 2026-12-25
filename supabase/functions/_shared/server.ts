// Helpers shared by Folio's edge functions (Supabase deploys _shared alongside each function).
import Stripe from 'npm:stripe@^23.3.0';

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
}

export interface SignedInUser { id: string; email: string }

// The caller's Supabase user, or null (the public anon key alone is not enough).
export async function signedInUser(req: Request): Promise<SignedInUser | null> {
  const auth = req.headers.get('Authorization') || '';
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!auth.startsWith('Bearer ') || !url || !anon) return null;
  const res = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  return typeof user?.id === 'string' ? { id: user.id, email: String(user.email || '') } : null;
}

// Claims of the caller's access token. Only use after signedInUser() has accepted the same token: this reads the
// token, it doesn't check its signature.
export function tokenClaims(req: Request): { session_id?: string; aal?: string } {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
  } catch { return {}; }
}

// Whether this sign-in passed two-step verification (authenticator app, or an emailed code for this session).
export async function sessionVerified(req: Request, userId: string): Promise<boolean> {
  const c = tokenClaims(req);
  if (c.aal === 'aal2') return true;
  const res = await db('rpc/session_verified_for', { method: 'POST', body: JSON.stringify({ p_user: userId, p_session: c.session_id ?? null, p_aal: c.aal ?? null }) });
  return res.ok && (await res.json()) === true;
}

// Headers for calls made with the service role. Older keys are JWTs and also go in Authorization;
// the newer sb_secret_ keys are not JWTs and only work in the apikey header.
export const keyHeaders = (key: string): Record<string, string> => key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
export const serviceHeaders = () => keyHeaders(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '');

// Database REST calls with the service role, so plan and billing fields stay out of users' reach.
export function db(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`, {
    ...init,
    headers: { ...serviceHeaders(), 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
}

export interface BillingProfile {
  id: string;
  email: string | null;
  plan: 'free' | 'pro';
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string | null;
}

const PROFILE_FIELDS = 'id,email,plan,stripe_customer_id,stripe_subscription_id,subscription_status';

export async function findProfile(filter: string): Promise<BillingProfile | null> {
  const res = await db(`profiles?${filter}&select=${PROFILE_FIELDS}&limit=1`);
  if (!res.ok) throw new Error(`profile lookup failed: ${res.status} ${await res.text()}`);
  const rows = await res.json();
  return rows?.[0] ?? null;
}

export async function updateProfile(userId: string, fields: Record<string, unknown>): Promise<void> {
  const res = await db(`profiles?id=eq.${encodeURIComponent(userId)}`, { method: 'PATCH', body: JSON.stringify(fields) });
  if (!res.ok) throw new Error(`profile update failed: ${res.status} ${await res.text()}`);
}

// When a member's free Pro ends (an admin grant or a promo code), or null.
// Returns null, too, on a database that doesn't have the promo column yet.
export async function promoUntil(userId: string): Promise<Date | null> {
  const res = await db(`profiles?id=eq.${encodeURIComponent(userId)}&select=promo_until`);
  if (!res.ok) return null;
  const value = (await res.json().catch(() => []))?.[0]?.promo_until;
  return value ? new Date(value) : null;
}

export function stripeClient(): Stripe {
  return new Stripe(Deno.env.get('STRIPE_SECRET_KEY') || '', { httpClient: Stripe.createFetchHttpClient() });
}

export { Stripe };
