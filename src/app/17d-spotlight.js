// ---- First page: one Pro member's past year next to the typical fund and member of Congress Folio tracks ----
// Every number is live. Without a member who qualifies (or before the database has spotlight()), the section stays as it was.
const spotlight = { asked: false };
async function loadSpotlight() {
  if (spotlight.asked || !supabaseClient) return; spotlight.asked = true;
  const ask = (name, args) => supabaseClient.rpc(name, args).then(r => r.error ? null : r.data, () => null);
  const [m, sums] = await Promise.all([ask('spotlight'), ask('arena_summary', { p_period: '1Y' })]);
  const el = document.getElementById('wl-spot'); if (!el || !m?.username) return;
  const old = m.as_of && Date.now() - Date.parse(`${m.as_of}T12:00:00`) > 8 * 864e5;   // a quarterly or delayed profile shows an earlier year
  const typical = (kind) => { const r = (sums || []).find(x => x.kind === kind); return r && Number(r.n) >= 10 && Number.isFinite(Number(r.p50)) ? Number(r.p50) : null; };
  const rows = [['Typical hedge fund we track', typical('fund')], ['Typical member of Congress', typical('congress')]].filter(([, v]) => v !== null);
  el.innerHTML = `<button type="button" data-spot="${escapeHtml(m.username)}" ${m.trades ? 'data-spot-trades' : ''}>${avatarImg(m.username, 'w-10 h-10')}
      <span class="min-w-0 flex-1"><b class="truncate">${escapeHtml(m.name || `@${m.username}`)}</b><small>${[m.top ? 'Top Pro member' : 'Pro member', m.creator ? 'Creator of Folio' : ''].filter(Boolean).join(' · ')}</small></span><strong>${signPct(Number(m.value))}</strong></button>
    ${rows.length ? `<dl>${rows.map(([t, v]) => `<div><dt>${t}</dt><dd>${signPct(v)}</dd></div>`).join('')}</dl>` : ''}
    <small>${old ? `Member: the year to ${escapeHtml(fmtShortDate(`${m.as_of}T12:00:00`))}.` : 'Past year.'}${rows.length ? ' Funds and Congress are estimates from public filings.' : ''} Past returns don’t predict future ones.</small>
    <a href="#/u/${escapeHtml(m.username)}" data-spot="${escapeHtml(m.username)}" ${m.trades ? 'data-spot-trades' : ''} class="fx-link">${m.trades ? 'See their trades' : 'See their profile'}</a>`;
  el.classList.remove('hidden');
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-spot]'); if (b) { e.preventDefault(); window.openMember(b.dataset.spot, { tab: 'spotTrades' in b.dataset ? 'changes' : 'performance' }); window.scrollTo(0, 0); } });
