// Studio: is the outside data (insiders, Congress, hedge funds) still coming in?
function renderStudioHealth() {
  const el = document.getElementById('studio-health'); if (!el) return;
  const d = dataHealth.data, on = Boolean(accountPlan.isAdmin && (d || dataHealth.missing)); el.classList.toggle('hidden', !on); if (!on) return;
  const h = '<h2 class="text-sm font-semibold text-slate-900 dark:text-white">Outside data</h2>';
  if (dataHealth.missing) { el.innerHTML = `<div class="fx-card p-5 text-xs">${h}<p class="fx-muted mt-1">Run the latest database setup (all_migrations.sql) to see whether the data is up to date.</p></div>`; return; }
  const stopped = healthStopped(d), problems = d.problems || [], when = (iso) => iso ? timeAgo(iso) : 'never';
  const state = stopped || problems.length ? ['Needs a look', 'text-amber-700 dark:text-amber-300', 'bg-amber-500'] : d.checked_at ? ['Healthy', 'text-emerald-700 dark:text-emerald-400', 'bg-emerald-500'] : ['Not checked yet', 'fx-muted', 'bg-slate-400'];
  const order = ['sec', 'house', 'senate', 'arena', 'members'], rows = (d.sources || []).slice().sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  el.innerHTML = `<div class="fx-card p-5 text-xs">
    <div class="flex flex-wrap items-start justify-between gap-3"><div>${h}<p class="fx-muted mt-0.5">Insider, Congress and hedge fund filings. ${d.checked_at ? `Checked ${escapeHtml(when(d.checked_at))}.` : 'The first check runs with the next scheduled load.'}</p></div>
      <span class="inline-flex items-center gap-1.5 font-semibold ${state[1]}"><span class="w-2 h-2 rounded-full ${state[2]}" aria-hidden="true"></span>${state[0]}</span></div>
    ${stopped ? '<p class="mt-3 text-slate-700 dark:text-slate-200">The scheduled job has stopped. Open GitHub → Actions → Congress &amp; insider trades and turn it back on. GitHub pauses it after 60 days without a code change.</p>' : ''}
    ${problems.length ? `<ul class="mt-3 space-y-1.5">${problems.map(p => `<li class="text-slate-700 dark:text-slate-200"><strong class="text-slate-900 dark:text-white">${HEALTH_NAMES[p.source] || escapeHtml(p.source)}:</strong> ${escapeHtml(p.text || '')} <span class="fx-muted">Since ${escapeHtml(fmtShortDate(p.since))}</span></li>`).join('')}</ul>` : ''}
    <div class="mt-4 overflow-x-auto"><table class="w-full text-left"><thead class="fx-muted"><tr><th class="py-1.5 pr-3 font-medium">Source</th><th class="py-1.5 px-3 font-medium text-right">Last success</th><th class="py-1.5 px-3 font-medium text-right">Newest filing</th><th class="py-1.5 pl-3 font-medium text-right">Unreadable</th></tr></thead>
      <tbody class="divide-y divide-slate-100 dark:divide-slate-800">${rows.map(s => `<tr><td class="py-2 pr-3 text-slate-800 dark:text-slate-100">${HEALTH_NAMES[s.source] || escapeHtml(s.source)}</td><td class="py-2 px-3 text-right whitespace-nowrap">${escapeHtml(when(s.last_ok))}</td><td class="py-2 px-3 text-right whitespace-nowrap">${s.newest ? escapeHtml(fmtShortDate(String(s.newest).length === 10 ? `${s.newest}T12:00:00` : s.newest)) : '—'}</td><td class="py-2 pl-3 text-right tabular-nums">${s.source === 'members' || s.source === 'arena' ? '—' : fmtCount(s.unread || 0)}</td></tr>`).join('')}</tbody></table></div>
  </div>`;
}
dataHealth.studio = renderStudioHealth;
renderStudioHealth();
