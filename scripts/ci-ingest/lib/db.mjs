// Minimal Supabase REST client using the service role key (only ever in the scheduled job's secrets).
export function db({ url, key }) {
  const base = url.replace(/\/$/, '') + '/rest/v1';
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  async function call(path, init = {}) {
    const r = await fetch(base + path, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    const body = await r.text();
    if (!r.ok) throw new Error(`Supabase ${init.method || 'GET'} ${path.split('?')[0]}: ${r.status} ${body.slice(0, 300)}`);
    return body ? JSON.parse(body) : null;
  }
  return {
    select: (table, query = '') => call(`/${table}?${query}`),
    /** Inserts rows, skipping ones that already exist; returns only the new rows. */
    insertNew: async (table, rows, conflict = 'id') => {
      const out = [];
      for (let i = 0; i < rows.length; i += 500) {
        out.push(...await call(`/${table}?on_conflict=${conflict}`, { method: 'POST', body: JSON.stringify(rows.slice(i, i + 500)), headers: { Prefer: 'resolution=ignore-duplicates,return=representation' } }));
      }
      return out;
    },
    upsert: (table, rows, conflict) => call(`/${table}?on_conflict=${conflict}`, { method: 'POST', body: JSON.stringify(rows), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } }),
    update: (table, query, patch) => call(`/${table}?${query}`, { method: 'PATCH', body: JSON.stringify(patch), headers: { Prefer: 'return=minimal' } }),
    remove: (table, query) => call(`/${table}?${query}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }),
    rpc: (fn, args) => call(`/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) })
  };
}
