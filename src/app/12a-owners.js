// ---- Members who own a stock (stock page) ----
// Only what members already show on their profiles: the database applies each member's sharing choices and the
// Pro limit (stock_members). The card stays hidden until the database update has run.
const stockOwners = { map: new Map(), off: false }; // ticker → { data, at } or { busy }
async function loadStockOwners(sym) {
  const have = stockOwners.map.get(sym), who = `${accountPlan.user?.id || ''}|${isPro()}`;
  if (!supabaseClient || stockOwners.off || have?.busy === who || (have?.who === who && Date.now() - have.at < 5 * 60e3)) return;
  stockOwners.map.set(sym, { ...(have?.who === who ? have : {}), busy: who });
  const { data, error } = await supabaseClient.rpc('stock_members', { p_ticker: sym }).then(r => r, (e) => ({ error: e }));
  if (error && (error.code === 'PGRST202' || error.code === '42883')) stockOwners.off = true;
  stockOwners.map.set(sym, { who, at: error ? 0 : Date.now(), data: Array.isArray(data?.members) ? data : null, error: Boolean(error) });
  if (stockOwners.map.size > 60) stockOwners.map.delete(stockOwners.map.keys().next().value);
  if (RS.sym === sym && state.activeTab === 'research') drawStockOwners(sym);
}
function drawStockOwners(sym) {
  const el = document.getElementById('rs-owners'); if (!el) return;
  const s = stockOwners.map.get(sym), d = s?.data;
  el.classList.toggle('hidden', !supabaseClient || stockOwners.off || Boolean(s?.error));
  const head = (note = '') => `<div class="flex items-baseline justify-between gap-3"><h3 class="text-sm font-bold text-slate-900 dark:text-white">Members who own ${escapeHtml(sym)}</h3>${note}</div>`;
  if (!d) { el.innerHTML = `${head()}${skeletonHtml('people', 3)}`; return; }
  const total = Number(d.total) || 0, moves = d.moves || {}, movers = Number(moves.members) || 0, rest = total - d.members.length;
  const link = 'font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current';
  const nameOf = (m) => escapeHtml(m.display_name || `@${m.username}`);
  const row = (m) => `<li class="flex items-center gap-3 py-2.5">
      <button type="button" data-owner-open="${escapeHtml(m.username)}" class="min-w-0 flex-1 flex items-center gap-3 text-left group">${avatarImg(m.username, 'w-9 h-9')}
        <span class="min-w-0"><span class="block font-semibold text-slate-900 dark:text-white truncate group-hover:underline">${nameOf(m)}${m.tier ? ` ${credTierChip(m.tier)}` : ''}</span>
        <span class="block fx-muted truncate">${escapeHtml([m.display_name ? `@${m.username}` : '', m.followed ? 'following' : '', m.delay_days ? m.delay_days === 90 ? 'reports quarterly' : `delayed ${DELAY_WORDS[m.delay_days] || `${m.delay_days} days`}` : ''].filter(Boolean).join(' · '))}</span></span></button>
      ${trustTag(m.username, 'icon')}
      ${Number.isFinite(Number(m.w)) && m.w != null ? `<span class="text-right shrink-0"><span class="block font-mono font-semibold text-slate-900 dark:text-white">${Number(m.w)}%</span><span class="block text-[11px] fx-muted">of portfolio</span></span>` : ''}</li>`;
  const did = (m) => m.side === 'sell' ? (m.all ? 'sold all of it' : 'sold some') : m.new ? 'started a position' : 'bought more';
  const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const moveList = (moves.list || []).map(m => `<li class="flex items-center justify-between gap-3 py-1.5"><span class="min-w-0 flex gap-1"><button type="button" data-owner-open="${escapeHtml(m.username)}" class="min-w-0 truncate font-semibold text-slate-900 dark:text-white hover:underline">${nameOf(m)}</button><span class="shrink-0">${did(m)}</span></span><span class="fx-muted shrink-0">${escapeHtml(day(m.d))}</span></li>`).join('');
  const more = d.pro ? '' : [rest > 0 ? `${fmtCount(rest)} more own it` : '', movers ? `${fmtCount(movers)} bought or sold in the last 90 days` : ''].filter(Boolean).join(', and ');
  el.innerHTML = `${head(total ? `<span class="fx-muted">${fmtCount(total)} member${total === 1 ? '' : 's'}</span>` : '')}
    ${total ? `<ul class="divide-y divide-slate-100 dark:divide-slate-800">${d.members.map(row).join('')}</ul>${d.pro && rest > 0 ? `<p class="fx-muted">Showing ${fmtCount(d.members.length)} of ${fmtCount(total)}.</p>` : ''}`
      : `<p class="fx-muted">No other member who shares their holdings owns ${escapeHtml(sym)} right now.</p>`}
    ${moveList ? `<div class="pt-3 border-t border-slate-100 dark:border-slate-800"><h4 class="font-semibold text-slate-900 dark:text-white">Bought or sold in the last 90 days</h4><ul class="mt-1 text-slate-700 dark:text-slate-300">${moveList}</ul></div>` : ''}
    ${more ? `<p class="text-slate-700 dark:text-slate-300">${more[0].toUpperCase()}${more.slice(1)}. <button type="button" data-page="membership" class="${link}">See them with Pro</button></p>` : ''}
    ${total || moveList ? '<p class="text-[11px] fx-muted">These members chose to make their holdings public. It’s a look at what they own, not advice.</p>' : ''}`;
}
document.addEventListener('click', (e) => { const u = e.target.closest?.('[data-owner-open]')?.dataset.ownerOpen; if (u) window.openMember(u); });
