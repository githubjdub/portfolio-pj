// ---- Studio: starting updates on time ----
// The database starts Folio's two jobs on GitHub (20270402000000_clock.sql). That takes a key, which an admin makes on GitHub and pastes here once.
// It stays in the database and never comes back to a page. There's a card while an admin has something to do; otherwise it's a line under "Outside data".
const studioClock = { data: null, loading: false, at: 0, missing: false, busy: false, open: false, saved: false, say: '', asked: 0, timer: 0 };
// The name, a year, and the one permission it needs are filled in. Which project it's for can't be: that's step 2.
const clockKeyPage = (c) => `https://github.com/settings/personal-access-tokens/new?name=Folio+clock&description=Starts+updates+on+time&target_name=${encodeURIComponent(c.repo.split('/')[0])}&expires_in=366&actions=write`;
const clockNeeds = () => { const c = studioClock.data; return Boolean(c && (!c.key || !c.ready || ['refused', 'stopped', 'soon'].includes(c.problem))); };
const clockDay = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

async function loadStudioClock(force = false) {
  if (studioClock.loading || studioClock.busy || (!force && (studioClock.missing || (studioClock.data && Date.now() - studioClock.at < 60e3)))) return;
  studioClock.loading = true;
  const { data } = await window.folioDM.rpc('admin_clock');
  studioClock.loading = false; studioClock.missing = !data;   // its database part isn't there yet, or it didn't load: Refresh asks again
  if (data) tookClock(data);
  renderStudioClock();
}
// GitHub answers a few seconds after it's asked, so the card looks again until it has.
function tookClock(data) {
  Object.assign(studioClock, { data, at: Date.now() }); clearTimeout(studioClock.timer);
  if (data.waiting && studioClock.asked && Date.now() - studioClock.asked < 60e3) studioClock.timer = setTimeout(() => loadStudioClock(true), 2000);
  else if (studioClock.asked && !data.waiting) { studioClock.asked = 0; if (data.status >= 200 && data.status < 300) window.showToast('Updates start on time from now on.', 'success'); }
}

// What's the matter, and what to do: the steps for a new key, or a button to ask again.
function clockSays(c) {
  const late = ' Until then, updates start late.', n = c.status;
  if (!c.ready) return { title: 'The database can’t start updates yet', text: 'In Supabase, open Database, then Extensions, and turn on pg_cron and pg_net. Then run the newest database file once more.' };
  if (c.waiting && studioClock.asked) return { title: 'Asking GitHub…', text: 'This takes a few seconds.' };
  if (!c.key) return { title: 'Start updates on time', text: 'News, filings and notifications come from a job on GitHub, which starts it hours late when it’s busy. With a key from GitHub, Folio starts it itself, every 20 minutes.', steps: true };
  if (c.problem === 'refused') return n === 401 ? { title: 'Folio needs a new key from GitHub', text: 'The one it has ran out or was deleted. Until there’s a new one, updates start late.', steps: true }
    : n === 403 || n === 404 ? { title: 'The key can’t start updates', text: `It isn’t allowed to run this project’s jobs. Make a new one, and mind step 2.${late}`, steps: true }
    : n === 422 ? { title: 'Updates are turned off on GitHub', text: `Open “Congress &amp; insider trades” and “Publish the site” there, press “Enable workflow” where you see it, then try again.`, again: true, jobs: true }
    : { title: 'GitHub didn’t start the updates', text: 'Folio asks again within the hour.', again: true };
  if (c.problem === 'stopped') return { title: 'The database stopped starting updates', text: `Run the newest database file once more, which sets this up again. If it comes back, turn on Cron under Integrations in Supabase.${late}`, again: true };
  if (studioClock.open) return { title: 'A new key from GitHub', text: 'It takes the place of the one Folio has.', steps: true, close: true };
  if (c.problem === 'soon') return { title: `The key from GitHub works until ${clockDay(c.until)}`, text: 'Make a new one before then, so updates keep starting on time.', steps: true };
  if (c.problem === 'silent' && studioClock.saved) return { title: 'Saved, but GitHub isn’t answering right now', text: 'Folio asks again every 5 minutes, so there’s nothing left to do.' };
  return null;
}
const clockSteps = (c) => `<ol class="st-steps">
    <li><span><a href="${clockKeyPage(c)}" target="_blank" rel="noopener noreferrer" class="fx-link">Open GitHub’s page for a new key</a>. It’s filled in already.</span></li>
    <li><span>Under <b>Repository access</b>, pick <b>Only select repositories</b>, then <b>${escapeHtml(c.repo.split('/')[1])}</b>. Permissions should say <b>Actions: Read and write</b>.</span></li>
    <li><span>Press <b>Generate token</b> at the bottom, and copy the key.</span></li>
    <li><form data-clock-form><label for="studio-clock-key">Paste it here</label>
      <span class="st-key"><input id="studio-clock-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" aria-describedby="studio-clock-err" class="fx-input" ${studioClock.busy ? 'disabled' : ''} /><button class="btn btn-main" ${studioClock.busy ? 'disabled' : ''}>${studioClock.busy ? 'Saving…' : 'Save and start'}</button></span>
      <span id="studio-clock-err" role="alert" class="st-err">${escapeHtml(studioClock.say)}</span></form></li>
  </ol><p class="fx-muted mt-3">The key can only run this project’s jobs on GitHub, not change its code. Folio keeps it in the database and never shows it again. To stop, delete it on GitHub.</p>`;
function renderStudioClock() {
  const el = document.getElementById('studio-clock'), c = studioClock.data, s = c && clockSays(c);
  el.classList.toggle('hidden', !accountPlan.isAdmin || !s);
  if (!accountPlan.isAdmin) return;
  loadStudioClock(); renderStudioTodo(); renderStudioHealth();
  const key = JSON.stringify([s, studioClock.busy, studioClock.say]); if (!s || el.dataset.key === key) return;   // what they're typing stays
  el.dataset.key = key;
  el.innerHTML = `<div class="fx-card p-5 text-xs"><h2 class="sec-title">${s.title}</h2><p class="mt-1 text-sm text-slate-700 dark:text-slate-200">${s.text}</p>
    ${c.said && s.title !== 'Asking GitHub…' ? `<p class="fx-muted mt-1">GitHub’s answer: “${escapeHtml(c.said)}”</p>` : ''}${s.steps ? clockSteps(c) : ''}
    ${s.again || s.close ? `<div class="mt-3 flex flex-wrap items-center gap-2">${s.jobs ? `<a href="https://github.com/${escapeHtml(c.repo)}/actions" target="_blank" rel="noopener noreferrer" class="btn">Open GitHub</a>` : ''}${s.again ? `<button type="button" data-clock="again" class="btn" ${studioClock.busy ? 'disabled' : ''}>Try again</button>` : ''}${s.close ? '<button type="button" data-clock="close" class="fx-link">Keep the one it has</button>' : ''}</div>` : ''}</div>`;
}
// Under "Outside data", when all is well.
function clockLine() {
  const c = studioClock.data; if (!c?.key || clockNeeds()) return '';
  return `<p class="mt-4 fx-muted">${c.last ? `Folio starts these updates itself, every 20 minutes. Last one ${escapeHtml(timeAgo(c.last))}.` : 'Folio starts these updates itself.'}${c.problem === 'silent' ? ' GitHub isn’t answering right now, so they may start late.' : ''}${c.until ? ` Its key from GitHub works until ${clockDay(c.until)}.` : ''} <button type="button" data-clock="open" class="fx-link">Use a new key</button></p>`;
}

async function askClock(args) {
  Object.assign(studioClock, { busy: true, say: '' }); renderStudioClock();
  const { data, error } = await window.folioDM.rpc('admin_clock', args);
  studioClock.busy = false;
  if (data) { Object.assign(studioClock, { asked: Date.now(), saved: true, open: false }); tookClock(data); } else studioClock.say = window.folioDM.why(error);
  renderStudioClock();
  const field = document.getElementById('studio-clock-key'); if (data) return;
  if (field && args.p_key) { field.value = args.p_key; field.focus(); } else window.showToast(studioClock.say, 'error');
}
document.getElementById('studio-clock').addEventListener('submit', (e) => {
  e.preventDefault(); const field = e.target.querySelector('input'), key = field.value.trim(); if (studioClock.busy) return;
  if (!key) { field.focus(); return; }
  askClock({ p_key: key });
});
document.querySelector('[data-studio-pane="overview"]').addEventListener('click', (e) => {
  const act = e.target.closest('[data-clock]')?.dataset.clock; if (!act || studioClock.busy) return;
  if (act === 'again') return askClock({ p_again: true });
  Object.assign(studioClock, { open: act === 'open', say: '' }); renderStudioClock();
  if (act === 'open') { const el = document.getElementById('studio-clock'); el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el.querySelector('a')?.focus({ preventScroll: true }); }
});
