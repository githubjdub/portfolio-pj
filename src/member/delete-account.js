// =========================================================================
// DELETE MY ACCOUNT (Profile > Account): says what goes, asks for the password, then the delete-account function
// does it. Afterwards nothing of the account stays in this browser either.
// =========================================================================
const DELETE_ACCOUNT_URL = `${SUPABASE_URL}/functions/v1/delete-account`;

// What deleting does to a plan they pay for (HTML). Free Pro needs no word: nothing was paid.
function deletePlanNote() {
  if (!PAYING_STATUSES.has(accountPlan.subStatus || '')) return '';
  const end = accountPlan.subStatus === 'active' && new Date(accountPlan.periodEnd) > new Date() ? escapeHtml(fmtShortDate(accountPlan.periodEnd)) : '';
  if (end && accountPlan.cancelAtPeriodEnd) return `Pro ends today instead of ${end}, and you won’t be charged again.`;
  return `Pro ends today and you won’t be charged again.${end ? ` To use the time you’ve paid for, <button type="button" data-page="membership" class="fx-link !text-sm">cancel Pro</button> first and delete your account after ${end}.` : ''}`;
}

window.openDeleteAccount = function openDeleteAccount() {
  if (document.getElementById('del-title')) return; // already open
  const d = document.createElement('dialog'), staff = accountPlan.isAdmin, note = deletePlanNote();
  let busy = false, gone = false;
  d.className = 'av-dialog max-w-md overflow-y-auto';
  d.setAttribute('aria-labelledby', 'del-title');
  d.innerHTML = `<form class="p-5 sm:p-6 text-sm text-slate-700 dark:text-slate-300" novalidate>
    <h2 id="del-title" class="sec-title">Delete your account?</h2>
    <p class="mt-1">This can’t be undone. You’ll lose:</p>
    <ul class="mt-3 pl-4 space-y-1.5 list-disc marker:text-slate-400 [text-wrap:pretty]">
      <li>Your portfolios, trades and notes, and the copy in this browser</li>
      <li>Your profile, followers, posts and comments</li>
      <li>Your Cred, badges, Coins and Foo</li>
    </ul>
    ${note ? `<p class="mt-4 p-3 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white">${note}</p>` : ''}
    <p class="mt-4">Want to keep your trades? <button type="button" data-del="copy" class="fx-link !text-sm">Download a copy</button></p>
    ${staff ? '<p class="mt-4 p-3 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white">Your account runs Studio, so it can’t be deleted here. Members see a password box and a delete button in this spot.</p>' : `
    <input type="text" autocomplete="username" value="${escapeHtml(accountPlan.user?.email || '')}" readonly tabindex="-1" aria-hidden="true" class="sr-only">
    <div class="mt-5 mb-1.5 flex items-baseline justify-between gap-3"><label for="del-pw" class="font-semibold text-slate-900 dark:text-white">Your password</label><button type="button" data-del="help" class="fx-link">Forgot it?</button></div>
    <input id="del-pw" type="password" autocomplete="current-password" class="fx-input !text-base sm:!text-sm" aria-describedby="del-msg">
    <p id="del-msg" role="alert" class="mt-2 text-rose-600 dark:text-rose-400 empty:hidden"></p>`}
    <div class="mt-5 flex flex-wrap justify-end gap-2">
      <button type="button" data-del="close" class="btn">${staff ? 'Close' : 'Keep my account'}</button>
      ${staff ? '' : '<button type="submit" class="btn btn-main btn-danger">Delete my account</button>'}
    </div></form>`;
  const $ = (sel) => d.querySelector(sel);

  // Without the password, or if this doesn't work, we do it for them.
  function askUs(text) {
    d.close(); window.openFeedback();
    const box = document.getElementById('feedback-body');
    if (!box.value.trim()) box.value = text;
  }
  function say(text, code = '') {
    const ask = !/^(password|sign_in)$/.test(code);
    $('#del-msg').innerHTML = `${escapeHtml(text)}${ask ? ' <button type="button" data-del="stuck" class="fx-link !text-sm">Or ask us to do it</button>' : ''}`;
    if (code === 'password') { $('#del-pw').focus(); $('#del-pw').select(); }
  }
  function done(proCanceled) {
    gone = true; busy = false;
    if (!d.open) return startOver();
    d.innerHTML = `<div class="blank-note">${fooPic('quiet')}<h2 id="del-title">Your account is deleted</h2>
      <p>Thank you for trying Folio.${proCanceled ? ' Pro is canceled, and you won’t be charged again.' : ''}</p>
      <p>Used Folio on another phone or computer? Clear it there too: go to Profile, then Account, and choose “Clear everything in this browser”.</p>
      <button type="button" data-del="close" class="btn btn-main mt-3">Done</button></div>`;
    $('[data-del="close"]').focus();
  }
  async function send(e) {
    e.preventDefault();
    const pw = $('#del-pw'), go = $('[type="submit"]'), keep = $('[data-del="close"]');
    if (busy || staff) return;
    if (!pw.value) return say('Type your password first.', 'password');
    const lock = (on) => { busy = on; go.disabled = keep.disabled = pw.readOnly = on; go.textContent = on ? 'Deleting…' : 'Delete my account'; };
    lock(true); $('#del-msg').textContent = '';
    try {
      const { data: { session } } = await supabaseClient.auth.getSession();
      const res = await fetch(DELETE_ACCOUNT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}`, apikey: SUPABASE_KEY }, body: JSON.stringify({ password: pw.value }) });
      const out = await res.json().catch(() => ({}));
      // An earlier try may have worked with its answer lost on the way: then the login no longer exists.
      const already = out.code === 'sign_in' && (await supabaseClient.auth.getUser()).error?.code === 'user_not_found';
      if (out.ok || already) { await forgetAccountHere(); return done(out.proCanceled); }
      lock(false);
      say(out.error || 'That didn’t go through. Please try again in a few minutes.', out.code);
    } catch {
      lock(false);
      say('That didn’t go through. Check your connection and try again.');
    }
  }

  d.addEventListener('submit', send);
  d.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  d.addEventListener('close', () => { d.remove(); if (gone) startOver(); });
  d.addEventListener('click', (e) => {
    if (busy) return;
    const act = e.target === d ? 'close' : e.target.closest('[data-del]')?.dataset.del;
    if (act === 'close' || e.target.closest('[data-page]')) d.close();
    if (act === 'copy') downloadBackup();
    if (act === 'help') askUs('Please delete my account. I don’t remember my password.');
    if (act === 'stuck') askUs('Please delete my account. The button on my Profile page didn’t work.');
  });
  document.body.append(d); d.showModal(); $('[data-del="close"]').focus({ preventScroll: true });
};

// Signs out here and in other open tabs, then removes everything Folio keeps in this browser except light or dark.
// This page still holds the old portfolio until it reloads, so it may not save again.
async function forgetAccountHere() {
  StorageEngine.save = () => {};
  await supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {});
  const wipe = () => {
    try { [localStorage, sessionStorage].forEach(s => Object.keys(s).filter(k => /^(folio|sb-)/.test(k) && k !== 'folio_theme').forEach(k => s.removeItem(k))); } catch (_) {}
  };
  wipe(); window.addEventListener('pagehide', wipe);
}
function startOver() {
  history.replaceState(null, '', location.pathname);
  location.reload();
}
