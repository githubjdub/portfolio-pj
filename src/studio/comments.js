// ---- Studio: comments members reported ----
const studioComments = { data: null, loading: false, at: 0, missing: false, busy: 0 };
async function loadStudioComments(force = false) {
  if (studioComments.loading || studioComments.missing || (!force && studioComments.data && Date.now() - studioComments.at < 60e3)) return;
  studioComments.loading = true;
  const { data, error } = await supabaseClient.rpc('admin_comment_reports').then(r => r, (err) => ({ error: err }));
  studioComments.loading = false;
  if (error || !data) { studioComments.missing = true; return; } // database update not run yet, or not an admin
  Object.assign(studioComments, { data, at: Date.now() });
  renderStudioComments();
}
const COMMENT_WHY = { spam: 'spam', abuse: 'mean or hateful', scam: 'scam', other: 'other' };
function renderStudioComments() {
  const el = document.getElementById('studio-comments'); if (!el) return;
  const d = studioComments.data;
  el.classList.toggle('hidden', !accountPlan.isAdmin || !d);
  if (!accountPlan.isAdmin) return;
  loadStudioComments();
  if (!d) return;
  const key = JSON.stringify([d, studioComments.busy]);
  if (el.dataset.key === key) return; // Studio redraws often; keep the buttons still
  el.dataset.key = key;
  const list = d.list || [], dis = studioComments.busy ? 'disabled' : '';
  el.innerHTML = `<div class="fx-card p-5 text-xs"><div class="flex flex-wrap items-baseline justify-between gap-2"><h2 class="text-sm font-semibold text-slate-900 dark:text-white">Reported comments</h2><span class="fx-muted">${fmtCount(d.week)} comment${Number(d.week) === 1 ? '' : 's'} from ${fmtCount(d.people)} ${Number(d.people) === 1 ? 'person' : 'people'} this week</span></div>
    ${list.length ? `<ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${list.map(c => `<li class="py-3 flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 flex-1"><div class="fx-muted"><span class="font-semibold text-slate-900 dark:text-white">@${escapeHtml(c.u || 'deleted')}</span> · ${escapeHtml(timeAgo(c.at))} · ${fmtCount(c.reports)} report${Number(c.reports) === 1 ? '' : 's'}: ${escapeHtml((c.reasons || []).map(r => COMMENT_WHY[r] || r).join(', '))}${c.hidden ? ' · <span class="font-semibold text-amber-700 dark:text-amber-300">hidden for now</span>' : ''}</div>
          <p class="mt-1 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line break-words">${escapeHtml(c.body)}</p></div>
        <div class="flex gap-1.5"><button type="button" data-post-open="${Number(c.post)}" class="fx-chip">See post</button><button type="button" data-studio-comment="keep" data-c="${Number(c.id)}" ${dis} class="fx-chip">Keep</button><button type="button" data-studio-comment="remove" data-c="${Number(c.id)}" ${dis} class="fx-chip !text-rose-600 dark:!text-rose-400">Remove</button></div></li>`).join('')}</ul>`
    : '<p class="mt-2 fx-muted">Nothing to look at. Reports from members land here.</p>'}</div>`;
}
document.getElementById('studio-comments')?.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-studio-comment]'); if (!b || studioComments.busy) return;
  studioComments.busy = 1; renderStudioComments();
  const id = Number(b.dataset.c);
  const { error } = await supabaseClient.rpc(b.dataset.studioComment === 'keep' ? 'admin_comment_keep' : 'comment_remove', { p_id: id }).then(r => r, (err) => ({ error: err }));
  studioComments.busy = 0;
  window.showToast(error ? error.hint || error.message : b.dataset.studioComment === 'keep' ? 'Kept. It’s visible again.' : 'Removed.', error ? 'error' : 'success');
  await loadStudioComments(true); renderStudioComments();
});
