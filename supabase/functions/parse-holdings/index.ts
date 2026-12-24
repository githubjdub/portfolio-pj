// Supabase Edge Function: parse-holdings
// Reads a brokerage screenshot (positions or trade history) with Claude and returns the rows as JSON.
// Only signed-in members can send one. Pro gets DAILY_LIMIT reads a day; everyone else gets FREE_READS to try it.
// Reads are counted per person, so the public key can't be used to run up the bill.
//
// 1. Run the migration in supabase/migrations (creates profiles and screenshot_imports).
// 2. Link project:   supabase link --project-ref ngfirkcsgpitfgfimitj
// 3. Store secret:   supabase secrets set ANTHROPIC_API_KEY="sk-ant-..."
// 4. Deploy:         supabase functions deploy parse-holdings --no-verify-jwt
//    (It checks the sign-in itself. Visitors can only ask how many free reads an account starts with.)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
//
// Request:  POST { image: "<base64, no data: prefix>", mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif" }
//           Authorization: Bearer <the signed-in user's access token>
// Response: { rows: ParsedRow[], notes: string, left: number }
// Request:  GET, how many reads this person has left. Works signed out too.
// Response: { left: number, free: number }

import Anthropic from 'npm:@anthropic-ai/sdk@^1.22.0';
import { zodOutputFormat } from 'npm:@anthropic-ai/sdk@^1.22.0/helpers/zod';
import { z } from 'npm:zod@^4.0.0';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
const MAX_BASE64_CHARS = 7_000_000; // ~5 MB image; the browser downsizes before sending
const DAILY_LIMIT = 50; // Pro: reads per person per rolling 24 hours
const FREE_READS = 3;   // Free: screenshots with holdings in them, per person, ever
const FREE_TRIES = 10;  // Free: pictures sent in all, because one with nothing in it doesn't use up a free read

const Row = z.object({
  ticker: z.string().describe('Exchange ticker in upper case, e.g. AAPL or BRK.B. Empty string if none is visible.'),
  name: z.string().nullable().describe('Security name as shown, if any'),
  action: z.enum(['Buy', 'Sell']).describe('Buy for a position or a purchase; Sell only for a sale in a trade history'),
  shares: z.number().describe('Number of shares or units, always positive'),
  price: z.number().nullable().describe('Average cost or trade price per share, if shown or derivable from a total cost basis'),
  date: z.string().nullable().describe('Trade or acquired date as YYYY-MM-DD, if shown'),
  account: z.string().nullable().describe('Account name shown for this row (e.g. Roth IRA), if any'),
});
const Result = z.object({
  rows: z.array(Row),
  notes: z.string().describe('One short sentence on anything that could not be read or was left out; empty if none'),
});

const SYSTEM = `You read screenshots from brokerage apps and websites and extract holdings or trades.
- Return one row per security position, or per trade if the image is a trade history.
- Skip cash, money market sweep funds, totals, headers and anything that is not a security.
- Use the per-share average cost when shown; otherwise divide a total cost basis by the share count. Never use the current market price as the cost.
- Copy numbers exactly as shown; do not guess values that are not visible. Use null when a field is missing.
- If the image is not a brokerage screen, return no rows and say so in notes.`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
}

// Returns the signed-in user's id, or null (the anon key alone is not enough).
async function signedInUserId(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization') || '';
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!auth.startsWith('Bearer ') || !url || !anon) return null;
  const res = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  return typeof user?.id === 'string' ? user.id : null;
}

// Database calls run with the service role so users can't change their plan or their usage count.
function db(path: string, init: RequestInit = {}): Promise<Response> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  return fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
}

const PAYING = new Set(['active', 'trialing', 'past_due']);

// Pro from free time counts only until it ends. Falls back to the plain plan on a database without the promo column.
async function planOf(userId: string): Promise<string | null> {
  let res = await db(`profiles?id=eq.${userId}&select=plan,promo_until,subscription_status`);
  if (!res.ok) res = await db(`profiles?id=eq.${userId}&select=plan`);
  if (!res.ok) return null;
  const row = (await res.json().catch(() => []))?.[0];
  if (!row) return 'free';
  const ended = row.promo_until && new Date(row.promo_until).getTime() <= Date.now() && !PAYING.has(row.subscription_status ?? '');
  return row.plan === 'pro' && !ended ? 'pro' : 'free';
}

async function countReads(userId: string, filter: string): Promise<number | null> {
  const res = await db(`screenshot_imports?user_id=eq.${userId}${filter}&select=id`, { method: 'HEAD', headers: { Prefer: 'count=exact' } });
  const total = Number(res.headers.get('content-range')?.split('/')[1]);
  return res.ok && Number.isFinite(total) ? total : null;
}

// How many reads this person has left, leaving out read `mine` (the one being taken now). Null when it couldn't be checked.
async function readsLeft(userId: string, plan: string, mine = 0): Promise<number | null> {
  const others = `&id=neq.${mine}`;
  if (plan === 'pro') {
    const used = await countReads(userId, `${others}&created_at=gte.${new Date(Date.now() - 86_400_000).toISOString()}`);
    return used === null ? null : Math.max(0, DAILY_LIMIT - used);
  }
  const [found, sent] = await Promise.all([countReads(userId, `${others}&rows_found=gt.0`), countReads(userId, others)]);
  return found === null || sent === null ? null : Math.max(0, Math.min(FREE_READS - found, FREE_TRIES - sent));
}

async function takeRead(userId: string): Promise<number | null> {
  const res = await db('screenshot_imports?select=id', {
    method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ user_id: userId }),
  });
  const row = res.ok ? (await res.json().catch(() => []))?.[0] : null;
  return typeof row?.id === 'number' ? row.id : null;
}

async function giveBack(id: number): Promise<void> {
  const res = await db(`screenshot_imports?id=eq.${id}`, { method: 'DELETE' }).catch(() => null);
  if (!res?.ok) console.error('could not give a read back', id);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST' && req.method !== 'GET') return json({ error: 'Use POST.' }, 405);
  if (!Deno.env.get('ANTHROPIC_API_KEY') || !Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) {
    return json({ error: 'Reading screenshots isn’t available right now. Please try again later, or type your holdings in.' }, 503);
  }
  const asking = req.method === 'GET';
  const userId = await signedInUserId(req);
  if (!userId) return asking ? json({ left: FREE_READS, free: FREE_READS }) : json({ error: 'Sign in to import from a screenshot.', code: 'sign_in' }, 401);
  const plan = await planOf(userId);
  if (plan === null) return json({ error: 'Could not check your plan. Try again.' }, 503);
  if (asking) {
    const left = await readsLeft(userId, plan);
    return left === null ? json({ error: 'Could not check your usage. Try again.' }, 503) : json({ left, free: FREE_READS });
  }

  const body = await req.json().catch(() => null);
  const image = typeof body?.image === 'string' ? body.image : '';
  const mediaType = MEDIA_TYPES.find(t => t === body?.mediaType);
  if (!image || !mediaType) return json({ error: 'Send a PNG, JPEG, WebP or GIF image.' }, 400);
  if (image.length > MAX_BASE64_CHARS) return json({ error: 'That image is too large. Try a smaller screenshot.' }, 413);

  // The read is counted before the picture is sent, so several at once can't get past the limit.
  const readId = await takeRead(userId);
  if (readId === null) return json({ error: 'Could not check your usage. Try again.' }, 503);
  const left = await readsLeft(userId, plan, readId);
  if (!left) {
    await giveBack(readId);
    if (left === null) return json({ error: 'Could not check your usage. Try again.' }, 503);
    return plan === 'pro'
      ? json({ error: `You've used all ${DAILY_LIMIT} screenshot reads for today. Try again tomorrow.`, code: 'daily_limit' }, 429)
      : json({ error: `You've used your ${FREE_READS} free screenshots. Pro reads up to ${DAILY_LIMIT} a day.`, code: 'free_used' }, 403);
  }

  const client = new Anthropic(); // reads ANTHROPIC_API_KEY
  try {
    const response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      output_config: { effort: 'medium', format: zodOutputFormat(Result) },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
          { type: 'text', text: 'Extract every holding or trade in this screenshot.' },
        ],
      }],
    });
    if (response.stop_reason === 'refusal') return json({ error: 'This image could not be read.' }, 422);
    const parsed = response.parsed_output;
    if (!parsed) return json({ error: 'Could not read any holdings from that image.' }, 422);
    // Trouble noting how many rows were found shouldn't cost the member their result.
    await db(`screenshot_imports?id=eq.${readId}`, { method: 'PATCH', body: JSON.stringify({ rows_found: parsed.rows.length }) })
      .catch(err => console.error('could not save rows_found', err));
    return json({ ...parsed, left: await readsLeft(userId, plan).catch(() => null) });
  } catch (err) {
    await giveBack(readId); // our trouble, so it doesn't count
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'Busy right now. Try again in a minute.' }, 429);
    if (err instanceof Anthropic.APIError) {
      console.error('Anthropic API error', err.status, err.message);
      return json({ error: 'The screenshot reader had a problem. Try again.' }, 502);
    }
    console.error('parse-holdings failed', err);
    return json({ error: 'The screenshot reader had a problem. Try again.' }, 500);
  }
});
