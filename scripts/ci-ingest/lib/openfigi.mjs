// CUSIP to ticker through OpenFIGI (free; an API key raises the rate limit).
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export function figiMapper({ apiKey = '', log = () => {} } = {}) {
  const per = apiKey ? 100 : 10;            // jobs per request
  const gap = apiKey ? 250 : 2600;          // ms between requests (25 a minute without a key)
  let last = 0;
  /** Returns a Map of cusip to { ticker, name } (ticker null when OpenFIGI has none). */
  return async function map(cusips) {
    const out = new Map();
    for (let i = 0; i < cusips.length; i += per) {
      const chunk = cusips.slice(i, i + per);
      const wait = last + gap - Date.now(); if (wait > 0) await sleep(wait);
      last = Date.now();
      const r = await fetch('https://api.openfigi.com/v3/mapping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { 'X-OPENFIGI-APIKEY': apiKey } : {}) },
        body: JSON.stringify(chunk.map(c => ({ idType: 'ID_CUSIP', idValue: c, exchCode: 'US' })))
      });
      if (r.status === 429) { await sleep(60_000); i -= per; continue; }
      if (!r.ok) { log(`openfigi: ${r.status}`); continue; }
      const res = await r.json();
      chunk.forEach((c, k) => {
        const hit = (res[k]?.data || []).find(d => d.ticker && /^(Common Stock|ETP|REIT|ADR|Depositary Receipt|Closed-End Fund)/i.test(d.securityType2 || d.securityType || 'Common Stock')) || res[k]?.data?.[0];
        out.set(c, { ticker: hit?.ticker ? String(hit.ticker).toUpperCase().replace('/', '.') : null, name: hit?.name || null });
      });
    }
    return out;
  };
}
