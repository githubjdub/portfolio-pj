// ---- First page: one Pro member's past year next to the typical fund and member of Congress Folio tracks ----
// Nobody is named here: names are on the leaderboard, which it opens. Every number is live. Without a member who qualifies (or before the database has spotlight()), the section stays as it was.
const spotlight = { asked: false };
async function loadSpotlight() {
  if (spotlight.asked || !supabaseClient) return; spotlight.asked = true;
  const ask = (name, args) => supabaseClient.rpc(name, args).then(r => r.error ? null : r.data, () => null);
  const [m, sums] = await Promise.all([ask('spotlight'), ask('arena_summary', { p_period: '1Y' })]);
  const el = document.getElementById('wl-spot'); if (!el || !(Number(m?.value) > 0)) return;
  const old = m.as_of && Date.now() - Date.parse(`${m.as_of}T12:00:00`) > 8 * 864e5;   // a quarterly or delayed profile shows an earlier year
  const typical = (kind) => { const r = (sums || []).find(x => x.kind === kind); return r && Number(r.n) >= 10 && Number.isFinite(Number(r.p50)) ? Number(r.p50) : null; };
  const rows = [['Typical hedge fund we track', typical('fund')], ['Typical member of Congress', typical('congress')]].filter(([, v]) => v !== null);
  el.innerHTML = `<button type="button" data-spot><span class="min-w-0 flex-1"><b>${m.top ? 'Top Pro member' : 'Pro member'}</b>${m.creator ? '<small>Creator of Folio</small>' : ''}</span><strong>${signPct(Number(m.value))}</strong></button>
    ${rows.length ? `<dl>${rows.map(([t, v]) => `<div><dt>${t}</dt><dd>${signPct(v)}</dd></div>`).join('')}</dl>` : ''}
    <small>${old ? `Member: the year to ${escapeHtml(fmtShortDate(`${m.as_of}T12:00:00`))}.` : 'Past year.'}${rows.length ? ' Funds and Congress are estimates from public filings.' : ''} Past returns don’t predict future ones.</small>`;
  el.classList.remove('hidden');
}
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-spot]')) { window.switchTab('leaderboard'); window.scrollTo(0, 0); } });
