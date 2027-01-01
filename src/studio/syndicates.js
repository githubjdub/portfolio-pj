// ---- Studio: syndicates ----
// What someone reported is on Overview, where things wait. How many there are, and the closed ones, are under Members. That's all admins see:
// a syndicate's chat can't be opened from here.
const studioSyns = { data: null, loading: false, at: 0, missing: false, busy: false };
async function loadStudioSyns(force = false) {
  if (studioSyns.loading || (!force && (studioSyns.missing || (studioSyns.data && Date.now() - studioSyns.at < 60e3)))) return;
  studioSyns.loading = true;
  const { data } = await window.folioDM.rpc('admin_syndicates');
  studioSyns.loading = false; studioSyns.missing = !data;   // its database part isn't there yet, or it didn't load: Refresh asks again
  if (data) Object.assign(studioSyns, { data, at: Date.now() });
  renderStudioSyns(); renderStudioSynList();
}
const synsBtn = (act, label, attrs, red = false) => `<button type="button" data-syns="${act}" ${attrs} ${studioSyns.busy ? 'disabled' : ''} class="fx-chip ${red ? '!text-rose-600 dark:!text-rose-400' : ''}">${label}</button>`;
// Studio redraws often; the buttons stay as they are until there's something new.
function synsPut(el, html) { const key = JSON.stringify([studioSyns.data, studioSyns.busy]); if (el.dataset.key === key) return; el.dataset.key = key; el.innerHTML = html(studioSyns.data); }

function renderStudioSyns() {
  const el = document.getElementById('studio-syns');
  el.classList.toggle('hidden', !accountPlan.isAdmin || !studioSyns.data?.reports.length);
  if (!accountPlan.isAdmin) return;
  loadStudioSyns(); renderStudioTodo();
  if (studioSyns.data) synsPut(el, (d) => `<div class="fx-card p-5 text-xs"><div class="flex flex-wrap items-baseline justify-between gap-2"><h2 class="sec-title">Reported syndicates</h2><span class="fx-muted">You see what was reported, nothing else</span></div>
    <ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${d.reports.map(synsReport).join('')}</ul></div>`);
}
// A message, a whole syndicate with what was written last, or an invite to one, which comes without messages.
function synsReport(r) {
  const about = r.about || {}, id = `data-r="${Number(r.id)}"`, strong = (t) => `<span class="font-semibold text-slate-900 dark:text-white">${t}</span>`, name = escapeHtml(about.name || 'A syndicate'), said = r.messages || [], one = Boolean(r.u);
  const list = said.length ? `<ul class="st-said">${said.map(m => `<li><p>${[escapeHtml(m.text || ''), escapeHtml(dmShared(m.share))].filter(Boolean).join('<br>')}</p><time datetime="${escapeHtml(m.at)}">${one ? '' : `@${escapeHtml(m.u || 'deleted')} · `}${escapeHtml(fmtWhen(m.at))}</time></li>`).join('')}</ul>` : '';
  const state = [one && !r.here ? 'Account deleted' : '', r.open ? '' : r.now ? 'Already closed' : 'It doesn’t exist anymore'].filter(Boolean).join(' · '), renamed = r.now && r.now.name !== about.name ? ` · now called ${escapeHtml(r.now.name)}` : '';
  return `<li class="py-3 flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0 flex-1 basis-64"><div class="fx-muted">${one ? `${strong(`@${escapeHtml(r.u)}`)} in ` : ''}${strong(name)}${renamed} · ${countOf(r.now?.people ?? about.people ?? 0, 'person', 'people')} · ${escapeHtml(timeAgo(r.at))} · ${escapeHtml(DM_WHY[r.reason] || r.reason)} · reported by @${escapeHtml(r.by || 'deleted')}${
      r.others ? ` · <span class="font-semibold text-amber-700 dark:text-amber-300">${countOf(r.others, 'other person', 'others')} reported this syndicate too</span>` : ''}</div>
      ${about.bio ? `<p class="mt-1 text-sm text-slate-700 dark:text-slate-200 break-words">Its description: “${escapeHtml(about.bio)}”</p>` : ''}${r.note ? `<p class="mt-1 text-sm fx-muted break-words">They wrote: “${escapeHtml(r.note)}”</p>` : ''}
      ${one ? list : list && `<details class="mt-2"><summary class="cursor-pointer fx-muted">${said.length === 1 ? 'The last message' : `The last ${said.length} messages`}</summary>${list}</details>`}</div>
    <div class="flex flex-wrap items-center gap-1.5">${state ? `<span class="fx-muted">${state}</span>` : ''}${synsBtn('none', r.open || (one && r.here) ? 'No problem' : 'Done', id)}${one && r.here ? synsBtn('stop', 'Turn off their messages', `${id} data-u="${escapeHtml(r.u)}"`, true) : ''}${r.open ? synsBtn('close', 'Close the syndicate', `${id} data-name="${name}"`, true) : ''}</div></li>`;
}

// How many there are, and the ones that were closed.
function renderStudioSynList() {
  const el = document.getElementById('studio-syn-list');
  el.classList.toggle('hidden', !accountPlan.isAdmin || !studioSyns.data);
  if (!accountPlan.isAdmin) return;
  loadStudioSyns();
  if (studioSyns.data) synsPut(el, (d) => `<div class="fx-card p-5 text-xs"><div class="flex flex-wrap items-baseline justify-between gap-2"><h2 class="sec-title">Syndicates</h2><span class="fx-muted">Totals only. What people write stays with them.</span></div>
    <p class="mt-2 text-sm text-slate-700 dark:text-slate-200">${d.total ? `${countOf(d.total, 'syndicate')} with ${countOf(d.people, 'person', 'people')}. ${d.active ? `${fmtCount(d.active)} ${d.active === 1 ? 'was' : 'were'} active in the past 7 days, with ${countOf(d.week, 'message')}.` : 'None was active in the past 7 days.'}` : 'Nobody is in one right now.'}</p>
    ${d.total ? `<p class="mt-1 fx-muted">${d.list ? `${fmtCount(d.list)} of them would like to be on a public list.` : 'None of them asked to be on a public list yet.'} A list is worth opening once about 10 would.</p>` : ''}
    ${d.closed.length ? `<details class="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800"><summary class="cursor-pointer fx-muted">${countOf(d.closed.length, 'syndicate')} closed by the team</summary>
      <ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${d.closed.map(s => `<li class="py-2 flex items-center justify-between gap-3"><span class="fx-muted"><span class="font-semibold text-slate-900 dark:text-white">${escapeHtml(s.name)}</span> · ${countOf(s.people, 'person', 'people')} · since ${escapeHtml(nearDay(s.at.slice(0, 10)))}</span>${synsBtn('open', 'Open it again', `data-s="${Number(s.id)}" data-name="${escapeHtml(s.name)}"`)}</li>`).join('')}</ul></details>` : ''}</div>`);
}

async function synsPress(e) {
  const b = e.target.closest('[data-syns]'); if (!b || studioSyns.busy) return;
  const D = window.folioDM, { syns: act, r, s, u, name } = b.dataset, again = act === 'open';
  const sure = { stop: { title: `Turn off messages for @${escapeHtml(u)}?`, body: '<p>They can’t write to anyone, in a syndicate or in private messages, until you turn it back on under Reported messages. Folio tells them in their Inbox, without saying who reported them.</p>', confirm: 'Turn off' },
    close: { title: `Close ${escapeHtml(name)}?`, body: '<p>Nobody in it can open it anymore, and whoever leads it can’t start another one. Folio tells them, without saying who reported it. You can open it again under Members.</p>', confirm: 'Close it' } }[act];
  if (sure && !await window.folioAsk({ ...sure, tone: 'danger' })) return;
  studioSyns.busy = true; renderStudioSyns(); renderStudioSynList();
  const { data, error } = await (again ? D.rpc('admin_syndicate_reopen', { p_id: Number(s) }) : D.rpc('admin_syndicate_decide', { p_id: Number(r), p_decision: act }));
  studioSyns.busy = false;
  if (data) { Object.assign(studioSyns, { data, at: Date.now() }); if (act !== 'none') studioAudit.list = null; if (act === 'stop') loadStudioDms(true); }   // those whose messages are off are in the card above
  renderStudioSyns(); renderStudioSynList();
  window.showToast(error ? D.why(error) : { stop: `@${u} can’t send messages anymore.`, close: `${name} is closed.`, open: `${name} is open again.`, none: 'Settled. Nothing changed for them.' }[act], error ? 'error' : 'success');
}
['studio-syns', 'studio-syn-list'].forEach(id => document.getElementById(id).addEventListener('click', synsPress));
