// ---- Studio: messages from "Tell us what's confusing" ----
let feedbackAll = false, feedbackBusy = 0;
function renderStudioFeedback() {
  const el = document.getElementById('studio-feedback'); el.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  if (Date.now() - feedback.at > 120e3) loadFeedback().then(renderStudioFeedback);
  const d = feedback.data, list = d?.list || [], rows = feedbackAll ? list : list.slice(0, 4), dis = feedbackBusy ? 'disabled' : '';
  const key = JSON.stringify([d, feedbackAll, feedbackBusy, feedback.missing]);
  if (el.dataset.key === key) return; // Studio redraws often; keep the buttons still
  el.dataset.key = key;
  el.innerHTML = `<div class="fx-card p-5 text-xs"><div class="flex items-baseline justify-between gap-3"><h2 class="sec-title">Messages</h2>${Number(d?.open) ? `<span class="fx-muted">${fmtCount(d.open)} waiting</span>` : ''}</div>
    ${feedback.missing ? '<p class="mt-1 fx-muted">Run the latest database setup to receive messages.</p>'
    : !rows.length ? `<p class="mt-1 fx-muted">${d ? 'Nothing waiting. Messages come from “Tell us what’s confusing” at the bottom of every page.' : 'Loading…'}</p>`
    : `<ul class="mt-1 divide-y divide-slate-100 dark:divide-slate-800">${rows.map(f => `<li class="py-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div class="min-w-0 flex-1 basis-72"><div class="fx-muted">${f.user ? `<button type="button" data-open-user="${escapeHtml(f.user)}" class="font-semibold text-slate-900 dark:text-white hover:underline">${f.u ? `@${escapeHtml(f.u)}` : 'Member'}</button>` : 'Visitor'} · ${escapeHtml(pageName(f.page))}${DEVICE_WORDS[f.device] ? ` · ${DEVICE_WORDS[f.device]}` : ''} · ${escapeHtml(timeAgo(f.at))}</div>
          <p class="mt-1 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line break-words">${escapeHtml(f.body)}</p></div>
        <div class="flex gap-1.5">${f.user ? `<button type="button" data-fb-done="badge" data-f="${Number(f.id)}" ${dis} class="fx-chip">Fixed, give Bug Hunter</button>` : ''}<button type="button" data-fb-done="done" data-f="${Number(f.id)}" ${dis} class="fx-chip">Done</button></div></li>`).join('')}</ul>
      ${list.length > rows.length ? '<button type="button" data-fb-all class="fx-link mt-2">Show more</button>' : ''}`}</div>`;
}
async function settleFeedback(id, p_done, p_badge) {
  feedbackBusy = id; renderStudioFeedback();
  const { data, error } = await supabaseClient.rpc('admin_feedback_done', { p_id: id, p_done, p_badge }).then(r => r, (e) => ({ error: e }));
  feedbackBusy = 0; if (!error) setFeedback(data);
  renderStudioFeedback();
  return error ? error.hint || 'That didn’t save. Please try again.' : '';
}
document.getElementById('studio-feedback').addEventListener('click', async (e) => {
  const user = e.target.closest('[data-open-user]')?.dataset.openUser; if (user) return openStudioUser(user);
  if (e.target.closest('[data-fb-all]')) { feedbackAll = true; return renderStudioFeedback(); }
  const b = e.target.closest('[data-fb-done]'); if (!b || feedbackBusy) return;
  const id = Number(b.dataset.f), badge = b.dataset.fbDone === 'badge', f = feedback.data.list.find(x => Number(x.id) === id), err = await settleFeedback(id, true, badge);
  if (err) window.showToast(err, 'error');
  else if (badge) { studioAudit.list = null; window.showToast(`${f?.u ? `@${f.u}` : 'They'} now ${f?.u ? 'has' : 'have'} Bug Hunter, level ${(Number(f?.bugs) || 0) + 1}.`, 'success'); }
  else window.showToast('Done.', 'success', { label: 'Undo', run: async () => { const back = await settleFeedback(id, false, false); if (back) window.showToast(back, 'error'); } });
});
