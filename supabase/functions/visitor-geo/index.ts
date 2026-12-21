// Supabase Edge Function: visitor-geo
// Tells the browser which country, US state and city a visit comes from, so Studio can show where
// visitors are. It looks the caller's IP address up at ipinfo.io and returns only
// { country, region, city }. The IP address is not stored or returned. The city is approximate
// (often the visitor's internet provider's city).
//
// Secret:  IPINFO_TOKEN (free account at ipinfo.io; its free API allows about 50,000 lookups a month)
// Deploy:  supabase functions deploy visitor-geo --no-verify-jwt
//          (the site's publishable key is not a JWT; nothing here is private)
// The site asks at most once a day per browser, so the free allowance covers roughly that many daily visitors.

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// ipinfo gives US states by full name; Folio stores the two-letter postal code.
const US_STATES: Record<string, string> = {
  'Alabama': 'AL', 'Alaska': 'AK', 'Arizona': 'AZ', 'Arkansas': 'AR', 'California': 'CA', 'Colorado': 'CO',
  'Connecticut': 'CT', 'Delaware': 'DE', 'District of Columbia': 'DC', 'Washington, D.C.': 'DC', 'Florida': 'FL',
  'Georgia': 'GA', 'Hawaii': 'HI', 'Idaho': 'ID', 'Illinois': 'IL', 'Indiana': 'IN', 'Iowa': 'IA', 'Kansas': 'KS',
  'Kentucky': 'KY', 'Louisiana': 'LA', 'Maine': 'ME', 'Maryland': 'MD', 'Massachusetts': 'MA', 'Michigan': 'MI',
  'Minnesota': 'MN', 'Mississippi': 'MS', 'Missouri': 'MO', 'Montana': 'MT', 'Nebraska': 'NE', 'Nevada': 'NV',
  'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC',
  'North Dakota': 'ND', 'Ohio': 'OH', 'Oklahoma': 'OK', 'Oregon': 'OR', 'Pennsylvania': 'PA', 'Rhode Island': 'RI',
  'South Carolina': 'SC', 'South Dakota': 'SD', 'Tennessee': 'TN', 'Texas': 'TX', 'Utah': 'UT', 'Vermont': 'VT',
  'Virginia': 'VA', 'Washington': 'WA', 'West Virginia': 'WV', 'Wisconsin': 'WI', 'Wyoming': 'WY',
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// The first address in x-forwarded-for is the visitor. It can be faked, which only matters for analytics here.
function clientIp(req: Request): string | null {
  const first = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  return /^[0-9a-fA-F:.]{3,45}$/.test(first) ? first : null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  const token = Deno.env.get('IPINFO_TOKEN');
  const ip = clientIp(req);
  if (!token || !ip) return reply({ country: null, region: null, city: null });
  try {
    const res = await fetch(`https://ipinfo.io/${encodeURIComponent(ip)}/json?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) {
      // 429 means this month's free lookups are used up; the site falls back to the time zone.
      console.warn('ipinfo lookup failed', res.status);
      return reply({ country: null, region: null, city: null });
    }
    const info = await res.json();
    const country = typeof info?.country === 'string' && /^[A-Z]{2}$/.test(info.country) ? info.country : null;
    const region = country === 'US' ? US_STATES[String(info?.region || '')] ?? null : null;
    const rawCity = typeof info?.city === 'string' ? info.city.trim() : '';
    const city = country && rawCity && rawCity.length <= 60 && !/[\u0000-\u001f<>]/.test(rawCity) ? rawCity : null;
    return reply({ country, region, city });
  } catch (err) {
    console.warn('ipinfo lookup failed', (err as Error).message);
    return reply({ country: null, region: null, city: null });
  }
});
