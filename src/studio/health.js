// Studio: is the outside data (insiders, Congress, hedge funds, leaderboard results) still coming in, and are live prices?
// A problem is a card at the top of Overview; when all is well it's one line at the bottom, with the details folded away.
const healthTrouble = (d) => Boolean(d && (healthStopped(d) || d.problems?.length || priceCheck.main === false));

// Asks both price services for one real price. The second only steps in when the first doesn't answer, so it isn't a
// problem by itself.
const priceCheck = { at: 0, busy: false, main: null, backup: null };
async function checkPrices(force = false) {
  if (priceCheck.busy || (!force && Date.now() - priceCheck.at < 5 * 60e3)) return;
  priceCheck.busy = true;
  const headers = MarketClient.getAuthHeaders(), token = (await supabaseClient?.auth.getSession().catch(() => null))?.data?.session?.access_token;
  if (token) headers.Authorization = `Bearer ${token}`;
  const ask = (url, body) => fetch(url, { method: 'POST', headers, body: JSON.stringify(body) }).then(r => r.json()).then(a => Number(a.quotes?.SPY?.price) > 0).catch(() => false);
  const [main, backup] = await Promise.all([ask(MARKET_DATA_FUNCTION_URL, { action: 'quotes', symbols: ['SPY'] }), ask(STOCK_QUOTES_FUNCTION_URL, { tickers: ['SPY'] })]);
  Object.assign(priceCheck, { at: Date.now(), busy: false, main, backup });
  renderStudioHealth();
}
function renderStudioHealth() {
  const d = dataHealth.data, bad = healthTrouble(d), el = document.getElementById(bad ? 'studio-health' : 'studio-health-ok');
  ['studio-health', 'studio-health-ok'].forEach(id => document.getElementById(id).classList.toggle('hidden', id !== el.id || !accountPlan.isAdmin || !(d || dataHealth.missing)));
  if (!accountPlan.isAdmin) return;
  checkPrices(); renderStudioTodo();
  if (dataHealth.missing) { el.innerHTML = `<div class="fx-card p-5 text-xs"><h2 class="sec-title">Outside data</h2><p class="fx-muted mt-1">${STUDIO_LATER}</p></div>`; return; }
  if (!d) return;
  const problems = [...(priceCheck.main === false ? [{ name: 'Stock prices', text: priceCheck.backup ? 'The price service isn’t answering. The backup is filling in.' : 'Neither price service is answering, so members see the last prices that loaded.' }] : []), ...(d.problems || [])], when = (iso) => iso ? timeAgo(iso) : 'never', open = el.querySelector('details')?.open;
  const checked = d.checked_at ? `Checked ${escapeHtml(when(d.checked_at))}.` : 'The first check runs with the next scheduled update.';
  const order = ['sec', 'house', 'senate', 'arena', 'members', 'returns', 'board', 'recap', 'news'], rows = (d.sources || []).slice().sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  const live = (name, ok) => `<tr><td class="py-2 pr-3 text-slate-800 dark:text-slate-100">${name}</td><td class="py-2 px-3 text-right whitespace-nowrap ${ok === false ? 'text-amber-700 dark:text-amber-300' : ''}">${ok == null ? 'Checking…' : ok ? 'Working now' : 'Not answering'}</td><td class="py-2 px-3 text-right">—</td><td class="py-2 pl-3 text-right">—</td></tr>`;
  const table = `<div class="mt-4 overflow-x-auto"><table class="w-full text-left"><thead class="fx-muted"><tr><th class="py-1.5 pr-3 font-medium">Source</th><th class="py-1.5 px-3 font-medium text-right">Last update</th><th class="py-1.5 px-3 font-medium text-right">Newest record</th><th class="py-1.5 pl-3 font-medium text-right">Couldn’t be read</th></tr></thead>
    <tbody class="divide-y divide-slate-100 dark:divide-slate-800">${rows.map(s => `<tr><td class="py-2 pr-3 text-slate-800 dark:text-slate-100">${HEALTH_NAMES[s.source] || escapeHtml(s.source)}</td><td class="py-2 px-3 text-right whitespace-nowrap">${escapeHtml(when(s.last_ok))}</td><td class="py-2 px-3 text-right whitespace-nowrap">${s.newest ? escapeHtml(fmtShortDate(String(s.newest).length === 10 ? `${s.newest}T12:00:00` : s.newest)) : '—'}</td><td class="py-2 pl-3 text-right tabular-nums">${['members', 'arena', 'board'].includes(s.source) ? '—' : fmtCount(s.unread || 0)}</td></tr>`).join('')}${live('Stock prices', priceCheck.main)}${live('Backup for stock prices', priceCheck.backup)}</tbody></table></div>`;
  el.innerHTML = bad ? `<div class="fx-card p-5 text-xs">
      <div class="flex flex-wrap items-start justify-between gap-3"><div><h2 class="sec-title">Outside data</h2><p class="fx-muted mt-0.5">Prices, and insider, Congress and hedge fund filings. ${checked}</p></div>
        <span class="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300"><span class="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true"></span>Needs a look</span></div>
      ${healthStopped(d) ? '<p class="mt-3 text-slate-700 dark:text-slate-200">Updates have stopped. They run as a scheduled job on GitHub, which pauses it after 60 days without a code change. To turn it back on: Actions, then “Congress &amp; insider trades”.</p>' : ''}
      ${problems.length ? `<ul class="mt-3 space-y-1.5">${problems.map(p => `<li class="text-slate-700 dark:text-slate-200"><strong class="text-slate-900 dark:text-white">${p.name || HEALTH_NAMES[p.source] || escapeHtml(p.source)}:</strong> ${escapeHtml(p.text || '')}${p.since ? ` <span class="fx-muted">Since ${escapeHtml(fmtShortDate(p.since))}</span>` : ''}</li>`).join('')}</ul>` : ''}${table}${clockLine()}</div>`
    : `<details class="sg-more fx-card p-5 text-xs"${open ? ' open' : ''}><summary><span class="min-w-0"><b>${d.checked_at ? 'Outside data is up to date' : 'Outside data'}</b><span class="block fx-muted">Prices, and insider, Congress and hedge fund filings. ${checked}</span></span><span class="fx-link shrink-0 sg-shut">Details</span><span class="fx-link shrink-0 sg-open">Close</span></summary>${table}${clockLine()}</details>`;
}
dataHealth.studio = renderStudioHealth;
queueMicrotask(renderStudioHealth); // after the whole file: it draws with parts that come further down
