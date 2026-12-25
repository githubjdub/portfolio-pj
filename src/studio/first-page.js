// ---- Why the first page shows no result from Pro members ----
// A line on Overview, there only while newcomers don't see one (admin_first_page() in 20270318000000_first_page.sql).
const studioFirst = { why: undefined, loading: false, at: 0 };
const FIRST_WHY = {   // the reason, and whether the admin can settle it on their own profile
  pro: ['Nobody has Pro yet.'],
  share: ['No Pro member shares their returns yet. The switch is “Returns”, under “What visitors see” on the Profile page.', true],
  public: ['No Pro member who shares their returns has a public profile yet.', true],
  board: ['No Pro member who shares their returns is on the leaderboard. The switch is “Show me on the leaderboard” on the Profile page.', true],
  check: ['Folio is still working out Pro members’ numbers. The next scheduled update finishes them.'],
  year: ['No Pro member who shares their returns has a full year of them yet.'],
  down: ['Pro members’ past year is below zero, so it stays off the page.']
};
async function loadStudioFirst(force = false) {
  if (studioFirst.loading || (!force && studioFirst.at)) return;
  studioFirst.loading = true;
  const { data, error } = await supabaseClient.rpc('admin_first_page').then(r => r, (err) => ({ error: err }));
  Object.assign(studioFirst, { loading: false, at: Date.now(), why: error ? null : data });   // an error: the database update hasn't run yet
  renderStudioFirst();
}
function renderStudioFirst() {
  loadStudioFirst();
  const el = document.getElementById('studio-first'), [why, own] = FIRST_WHY[studioFirst.why] || [];
  el.classList.toggle('hidden', !why);
  el.innerHTML = why ? `<div class="st-note"><span><b>No Pro result on the first page.</b> ${why}</span>${own ? '<button type="button" data-studio-profile class="fx-link">Open my profile</button>' : ''}</div>` : '';
}
