// ---- Studio: the weekly recap. Who gets it, how the last one went, and an example for your own inbox ----
// Members turn it on themselves (17i-recap.js) and a scheduled job sends it on Saturdays. Asking the server whether its emails are ready also
// opens the email choice to members, so the first look at this card after setting it up is what switches it on.
const RECAP_URL = `${SUPABASE_URL}/functions/v1/weekly-recap`;
const studioRecap = { at: 0, loading: false, sending: false, data: null, mail: null, error: '', said: '' };
async function loadStudioRecap(force = false) {
  if (studioRecap.loading || (!force && Date.now() - studioRecap.at < 60_000)) return;
  studioRecap.loading = true;
  const [{ data, error }, mail] = await Promise.all([studioRpc('admin_recap', {}).then(r => r, e => ({ error: e || {} })), newsletterCall('status', {}, RECAP_URL).catch(() => null)]);
  Object.assign(studioRecap, { loading: false, at: Date.now(), data: data || null, mail, error: !error ? '' : error.code === 'PGRST202' ? STUDIO_LATER : 'This didn’t load. Press Refresh to try again.' });
  if (state.activeTab === 'studio' && studioArea === 'emails') renderStudioRecap();
}
function renderStudioRecap() {
  loadStudioRecap(); const { data: d, mail, error, sending, said } = studioRecap, el = document.getElementById('studio-recap');
  const last = d?.last, monday = last?.week, went = last && [[last.sent, 'emails sent', 'email sent'], [last.failed, 'couldn’t be delivered'], [last.waiting, 'still to go out'], [last.missed, 'couldn’t go out in time'], [last.phones, 'members got a notification', 'member got a notification']]
    .filter(([n]) => n).map(([n, many, one]) => `${fmtCount(n)} ${n === 1 && one || many}`).join(' · ');
  const rows = d && [['By email', countOf(d.email, 'member')], ['As a notification', countOf(d.push, 'member')], ['Last one', last ? `${weekSpan(monday, shiftDate(monday, { days: 4 }))}<span class="block fx-muted font-normal">${went || 'Nobody was due'}</span>` : 'None sent yet']];
  const html = `<div class="flex flex-wrap items-start justify-between gap-3"><div class="min-w-0"><h2 class="sec-title">Weekly recap</h2><p class="fx-muted mt-0.5">Goes out by itself on Saturday mornings, to members who turned it on.</p></div>
      ${mail?.ready ? `<button type="button" data-recap-example class="fx-chip shrink-0"${sending ? ' disabled' : ''}>${sending ? 'Sending…' : 'Send me an example'}</button>` : ''}</div>
    <p role="status" class="mt-2 empty:hidden">${escapeHtml(said)}</p>
    ${!d ? `<p class="mt-3 fx-muted">${error || 'Loading…'}</p>` : `${mail?.ready ? '' : `<div class="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-amber-800 dark:text-amber-200"><p class="font-semibold">Emails aren’t ready, so members can only choose a notification</p>${mail?.problems?.length ? `<ul class="list-disc pl-4 mt-1 space-y-0.5">${mail.problems.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>` : '<p class="mt-0.5">The part that sends them isn’t answering. Press Refresh once it’s set up.</p>'}</div>`}
    <ul class="mt-2 divide-y divide-slate-100 dark:divide-slate-800">${rows.map(([name, value]) => `<li class="flex justify-between gap-4 py-2.5"><span class="fx-muted shrink-0">${name}</span><span class="text-right font-medium text-slate-800 dark:text-slate-100">${value}</span></li>`).join('')}</ul>`}`;
  if (el.dataset.now !== html) { el.innerHTML = html; el.dataset.now = html; }
}
async function sendRecapExample() {
  Object.assign(studioRecap, { sending: true, said: '' }); renderStudioRecap();
  try { const { sentTo } = await newsletterCall('example', {}, RECAP_URL); studioRecap.said = `On its way to ${sentTo}. The numbers in it are made up.`; }
  catch (err) { studioRecap.said = err.message; }
  studioRecap.sending = false; renderStudioRecap();
}
