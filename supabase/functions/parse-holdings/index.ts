// Supabase Edge Function: parse-holdings
// Reads a brokerage screenshot (positions or trade history) with Claude and returns the rows as JSON.
// Only signed-in Folio users can call it, so the public anon key can't be used to run up the bill.
//
// 1. Link project:   supabase link --project-ref ngfirkcsgpitfgfimitj
// 2. Store secret:   supabase secrets set ANTHROPIC_API_KEY="sk-ant-..."
// 3. Deploy:         supabase functions deploy parse-holdings
//
// Request:  POST { image: "<base64, no data: prefix>", mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif" }
//           Authorization: Bearer <the signed-in user's access token>
// Response: { rows: ParsedRow[], notes: string }

import Anthropic from 'npm:@anthropic-ai/sdk@^1.22.0';
import { zodOutputFormat } from 'npm:@anthropic-ai/sdk@^1.22.0/helpers/zod';
import { z } from 'npm:zod@^4.0.0';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
const MAX_BASE64_CHARS = 7_000_000; // ~5 MB image; the browser downsizes before sending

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

// Confirms the caller is a signed-in user of this project (the anon key alone is not enough).
async function isSignedIn(req: Request): Promise<boolean> {
  const auth = req.headers.get('Authorization') || '';
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!auth.startsWith('Bearer ') || !url || !anon) return false;
  const res = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
  if (!res.ok) return false;
  const user = await res.json().catch(() => null);
  return Boolean(user?.id);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'Screenshot reading is not set up on the server yet.' }, 503);
  if (!(await isSignedIn(req))) return json({ error: 'Sign in to import from a screenshot.' }, 401);

  const body = await req.json().catch(() => null);
  const image = typeof body?.image === 'string' ? body.image : '';
  const mediaType = MEDIA_TYPES.find(t => t === body?.mediaType);
  if (!image || !mediaType) return json({ error: 'Send a PNG, JPEG, WebP or GIF image.' }, 400);
  if (image.length > MAX_BASE64_CHARS) return json({ error: 'That image is too large. Try a smaller screenshot.' }, 413);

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
    return json(parsed);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'Busy right now. Try again in a minute.' }, 429);
    if (err instanceof Anthropic.APIError) {
      console.error('Anthropic API error', err.status, err.message);
      return json({ error: 'The screenshot reader had a problem. Try again.' }, 502);
    }
    console.error('parse-holdings failed', err);
    return json({ error: 'The screenshot reader had a problem. Try again.' }, 500);
  }
});
