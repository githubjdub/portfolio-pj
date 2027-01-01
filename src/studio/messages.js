// ---- Studio: private messages members reported ----
// Admins see what someone reported and nothing else: a conversation can't be opened from here. The rest are totals.
const studioDms = { data: null, loading: false, at: 0, missing: false, busy: false };
async function loadStudioDms(force = false) {
  if (studioDms.loading || (!force && (studioDms.missing || (studioDms.data && Date.now() - studioDms.at < 60e3)))) return;
  studioDms.loading = true;
  const { data } = await window.folioDM.rpc('admin_dm_reports');
  studioDms.loading = false; studioDms.missing = !data;   // its database part isn't there yet, or it didn't load: Refresh asks again
  if (data) Object.assign(studioDms, { data, at: Date.now() });
  renderStudioDms();
}
const DM_WHY = { money: 'pools money, or asks for it', spam: 'spam', abuse: 'hateful or harassing', scam: 'a scam', other: 'something else' };
const dmShared = (s) => !s ? '' : s.k === 'trade' ? `Shared a trade: ${s.s === 'sell' ? 'sold' : 'bought'} ${s.t}` : `Shared ${s.t}`;
function renderStudioDms() {
  const el = document.getElementById('studio-dms'), d = studioDms.data, list = d?.list || [], off = d?.stopped || [];
  el.classList.toggle('hidden', !accountPlan.isAdmin || (!list.length && !off.length));
  if (!accountPlan.isAdmin) return;
  loadStudioDms(); renderStudioTodo();
  if (!d) return;
  const key = JSON.stringify([d, studioDms.busy]);
  if (el.dataset.key === key) return; // Studio redraws often; keep the buttons still
  el.dataset.key = key;
  const btn = (act, label, attrs, tone = '') => `<button type="button" data-dms="${act}" ${attrs} ${studioDms.busy ? 'disabled' : ''} class="fx-chip ${tone}">${label}</button>`, strong = (u) => `<span class="font-semibold text-slate-900 dark:text-white">@${escapeHtml(u || 'deleted')}</span>`;
  el.innerHTML = `<div class="fx-card p-5 text-xs"><div class="flex flex-wrap items-baseline justify-between gap-2"><h2 class="sec-title">Reported messages</h2><span class="fx-muted">You see what was reported, nothing else</span></div>
    ${list.length ? `<ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${list.map(r => `<li class="py-3 flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1 basis-64"><div class="fx-muted">${strong(r.u)} · ${escapeHtml(timeAgo(r.at))} · ${escapeHtml(DM_WHY[r.reason] || r.reason)} · reported by @${escapeHtml(r.by || 'deleted')}${r.others ? ` · <span class="font-semibold text-amber-700 dark:text-amber-300">${fmtCount(r.others)} other${Number(r.others) === 1 ? ' person' : 's'} reported them too</span>` : ''}</div>
          ${r.note ? `<p class="mt-1 text-sm fx-muted break-words">“${escapeHtml(r.note)}”</p>` : ''}
          <ul class="st-said">${(r.messages || []).map(m => `<li><p>${[escapeHtml(m.text || ''), escapeHtml(dmShared(m.share))].filter(Boolean).join('<br>')}</p><time datetime="${escapeHtml(m.at)}">${escapeHtml(fmtWhen(m.at))}</time></li>`).join('')}</ul></div>
        <div class="flex flex-wrap items-center gap-1.5">${r.here && !r.stopped ? '' : `<span class="fx-muted">${r.here ? 'Messages already off' : 'Account deleted'}</span>`}${btn('ok', r.here && !r.stopped ? 'No problem' : 'Done', `data-r="${Number(r.id)}"`)}${r.here && !r.stopped ? btn('stop', 'Turn off their messages', `data-r="${Number(r.id)}" data-u="${escapeHtml(r.u)}"`, '!text-rose-600 dark:!text-rose-400') : ''}</div></li>`).join('')}</ul>` : ''}
    ${off.length ? `<details class="mt-2 ${list.length ? 'pt-3 border-t border-slate-100 dark:border-slate-800' : ''}"><summary class="cursor-pointer fx-muted">Messages are off for ${fmtCount(off.length)} member${off.length === 1 ? '' : 's'}</summary>
      <ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${off.map(s => `<li class="py-2 flex items-center justify-between gap-3"><span class="fx-muted">${strong(s.u)} · since ${escapeHtml(nearDay(s.at.slice(0, 10)))}</span>${btn('allow', 'Turn back on', `data-u="${escapeHtml(s.u || '')}"`)}</li>`).join('')}</ul></details>` : ''}</div>`;
}
document.getElementById('studio-dms').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-dms]'); if (!b || studioDms.busy) return;
  const D = window.folioDM, { dms: act, u, r } = b.dataset, name = escapeHtml(u || '');
  if (act === 'stop' && !await window.folioAsk({ title: `Turn off messages for @${name}?`, body: '<p>They can’t write to anyone until you turn it back on here. Folio tells them in their Inbox, without saying who reported them.</p>', confirm: 'Turn off', tone: 'danger' })) return;
  studioDms.busy = true; renderStudioDms();
  const { data, error } = await (act === 'allow' ? D.rpc('admin_dm_allow', { p_name: u }) : D.rpc('admin_dm_decide', { p_id: Number(r), p_stop: act === 'stop' }));
  studioDms.busy = false;
  if (data) { Object.assign(studioDms, { data, at: Date.now() }); if (act !== 'ok') studioAudit.list = null; }
  renderStudioDms();
  window.showToast(error ? D.why(error) : act === 'stop' ? `@${u} can’t send messages anymore.` : act === 'allow' ? `@${u} can send messages again.` : 'Closed. Nothing changed for them.', error ? 'error' : 'success');
});
