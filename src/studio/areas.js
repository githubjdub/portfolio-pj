// ---- Studio's sections ----
// One is open at a time, so an admin only sees, and only loads, what they came for. Which one is part of the address
// (studioArea, in src/app/12-research.js). draw: what's in it. load: what Refresh reads again, as promises.
const STUDIO_PANES = {
  overview: { draw: [renderStudioHealth, renderStudioFeedback, renderStudioComments, renderStudioTodo, renderStudioNext, renderStudioFirst, renderStudioOverview],
    load: () => [loadStudioGifts(), loadDataHealth(true), checkPrices(true), loadFeedback(true).then(renderStudioFeedback), loadStudioComments(true), loadStudio(true), loadStudioStay(true), loadStudioFirst(true), !studioMail.sending && loadStudioMail()] },
  members: { draw: [renderStudioUsers, renderStudioHeld, renderStudioAudit], load: () => [loadStudioUsers(), loadStudio(true), loadStudioAudit()] },
  retention: { draw: [renderStudioStay], load: () => [loadStudioStay(true)] },
  rewards: { draw: [renderStudioGifts, renderStudioPromos, renderStudioCoins, renderStudioCred],
    load: () => [loadStudioGifts(), loadStudioCoins(true), loadStudioCred(true), PROMO_CODES_ENABLED && loadStudioPromos()] },
  celebrations: { draw: [renderStudioCelebrations], load: () => [loadStudioGifts()] },
  emails: { draw: [renderStudioMail, renderStudioRecap], load: () => [loadStudioGifts(), !studioMail.sending && loadStudioMail(), loadStudioRecap(true)] },
  visitors: { draw: [renderStudioTraffic, renderStudioPages, renderStudioGeo, renderStudioRecent], load: () => [loadStudioTraffic(), loadStudio(true), loadStudioGeo(), loadStudioRecent()] }
};
const STUDIO_LATER = 'This starts with the next database update.'; // shown where the database doesn't have a feature yet

function renderStudio() {
  const ok = Boolean(accountPlan.isAdmin), gate = document.getElementById('studio-gate');
  gate.classList.toggle('hidden', ok);
  gate.textContent = accountPlan.status === 'loading' ? 'Checking access…' : !accountPlan.user ? 'Log in with an admin account to see this page.' : 'This page isn’t available for this account.';
  ['studio-bar', 'btn-studio-refresh'].forEach(id => document.getElementById(id).classList.toggle('hidden', !ok));
  document.getElementById('studio-range').classList.toggle('hidden', !['overview', 'visitors'].includes(studioArea));
  document.querySelectorAll('[data-studio-days]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.studioDays) === studioDays)));
  document.querySelectorAll('#studio-bar [data-studio-area]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.studioArea === studioArea)));
  // Shown before they're drawn: the charts measure the space they have.
  document.querySelectorAll('[data-studio-pane]').forEach(p => p.classList.toggle('hidden', !ok || p.dataset.studioPane !== studioArea));
  if (ok) STUDIO_PANES[studioArea].draw.forEach(draw => draw());
}
async function refreshStudio() {
  const b = document.getElementById('btn-studio-refresh');
  b.disabled = true; b.textContent = 'Refreshing…';
  await Promise.allSettled(STUDIO_PANES[studioArea].load());
  b.disabled = false; b.textContent = 'Refresh';
}
function openStudioArea(area) {
  if (studioArea === area) return;
  studioArea = area; writeRoute('studio', true); renderStudio();
}

// Messages, reported comments and data problems have their own cards at the top of Overview, there only when something is
// waiting. The number on the Overview button counts them all.
function renderStudioTodo() {
  const el = document.getElementById('studio-todo'), count = document.getElementById('studio-waiting'), d = dataHealth.data, week = studioComments.data;
  if (studioMail.status === null && !studioMail.loading && !studioMail.error) loadStudioMail(); // also carries on with an email that was part-way
  const paused = studioMail.status?.campaigns?.some(c => c.status === 'paused') ? 1 : 0;
  const n = (Number(feedback.data?.open) || 0) + (studioComments.data?.list?.length || 0) + (healthTrouble(d) ? 1 : 0) + paused;
  count.textContent = n > 99 ? '99+' : n; count.classList.toggle('hidden', !n); count.title = n ? `${fmtCount(n)} waiting for you` : '';
  const known = feedback.data || feedback.missing ? (studioComments.data || studioComments.missing) && (d || dataHealth.missing) : false;
  const html = paused ? '<div class="st-note"><span>An email stopped before it reached everyone.</span><button type="button" data-studio-area="emails" class="fx-link">Finish sending</button></div>'
    : !known ? '<div class="st-note fx-muted">Checking what needs you…</div>'
    : n ? '' : `<div class="st-note st-ok"><span><b>You’re all caught up.</b> Messages from members, reported comments and data problems show up here.${Number(week?.week) ? ` Members wrote ${fmtCount(week.week)} comment${Number(week.week) === 1 ? '' : 's'} this week.` : ''}</span></div>`;
  if (el.innerHTML !== html) el.innerHTML = html;
}
