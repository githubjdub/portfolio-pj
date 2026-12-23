// =========================================================================
// PASSWORDS: choose a new one after opening an emailed link (see openEmailLink), or change it on the Profile page.
// Supabase logs every other device out when a password changes.
// =========================================================================
window.openPassword = function openPassword() {
  if (document.getElementById('pw-title')) return; // already open
  const d = document.createElement('dialog'), fromLink = Boolean(resetNote);
  let key = resetNote.startsWith('user:') ? '' : resetNote; // the one-time key of Folio's own link
  let email = key ? '' : accountPlan.user?.email || '';     // with a key, whose account it is only shows once it's used
  let busy = false, needCode = false, provenWith = null, unanswered = null;
  const row = (id, label, act, actLabel) => `<div class="mt-5 mb-1.5 flex items-baseline justify-between gap-3"><label for="${id}" class="font-semibold text-slate-900 dark:text-white">${label}</label><button type="button" data-pw="${act}" class="fx-link">${actLabel}</button></div>`;
  d.className = 'av-dialog max-w-md overflow-y-auto';
  d.setAttribute('aria-labelledby', 'pw-title');
  d.innerHTML = `<form class="p-5 sm:p-6 text-sm text-slate-700 dark:text-slate-300" novalidate>
    <h2 id="pw-title" class="sec-title">${fromLink ? 'Choose a new password' : 'Change your password'}</h2>
    ${email ? `<p class="mt-0.5 [overflow-wrap:anywhere]">For ${escapeHtml(email)}</p>` : ''}
    <input type="text" autocomplete="username" value="${escapeHtml(email)}" readonly tabindex="-1" aria-hidden="true" class="sr-only">
    ${fromLink ? '' : `${row('pw-now', 'Current password', 'forgot', 'Forgot it?')}
    <input id="pw-now" type="password" autocomplete="current-password" class="fx-input !text-base sm:!text-sm" aria-describedby="pw-msg">`}
    ${row('pw-new', 'New password', 'show', 'Show')}
    <input id="pw-new" type="password" autocomplete="new-password" class="fx-input !text-base sm:!text-sm" aria-describedby="pw-hint pw-msg">
    <p id="pw-hint" class="mt-1.5 text-xs fx-muted">At least 6 characters</p>
    <div id="pw-code-row" class="hidden mt-5"><p class="mb-1.5 font-semibold text-slate-900 dark:text-white">Code from your authenticator app</p>${codeInput('pw-code')}
      <p class="mt-1.5 text-xs fx-muted">Your account asks for this before the new password is saved</p></div>
    <p id="pw-msg" role="alert" class="mt-3 text-rose-600 dark:text-rose-400 empty:hidden"></p>
    <div class="mt-5 flex flex-wrap justify-end gap-2">
      <button type="button" data-pw="close" class="btn">${fromLink ? 'Not now' : 'Cancel'}</button>
      <button type="submit" class="btn btn-main">Save new password</button>
    </div></form>`;
  const $ = (sel) => d.querySelector(sel);

  function say(text, field = '#pw-new', help = false) {
    $('#pw-msg').innerHTML = `${escapeHtml(text)}${help ? ' <button type="button" data-pw="help" class="fx-link !text-sm">Message us</button>' : ''}`;
    $(field).focus(); $(field).select();
  }

  // Saves it. Returns null, or what Supabase said was wrong.
  async function change(next) {
    const auth = supabaseClient.auth, now = $('#pw-now')?.value;
    if (key) {
      const { data, error } = await auth.verifyOtp({ token_hash: key, type: 'recovery' });
      if (error) return error;
      key = ''; email = data.user.email || ''; keepReset(`user:${data.user.id}`);
      $('[autocomplete="username"]').value = email;
      loadUserPortfolio(false);
    } else if (now && now !== provenWith) {
      // Logging in again proves the current password. It also counts as a recent sign-in, which Supabase can ask for.
      const { error } = await auth.signInWithPassword({ email, password: now });
      if (error) return error;
      provenWith = now;
    }
    if (needCode) {
      const app = (await appFactors(true))[0], { error } = await auth.mfa.challengeAndVerify({ factorId: app?.id || '', code: $('#pw-code').value });
      if (error) return error;
      askCode(false);
    }
    const { error } = await auth.updateUser({ password: next, ...(now ? { current_password: now } : {}) });
    if (error?.code === 'same_password' && next === unanswered) return null; // an earlier try did arrive; only its answer got lost
    unanswered = error && !error.status ? next : null;
    return error;
  }
  function askCode(on) { needCode = on; $('#pw-code-row').classList.toggle('hidden', !on); $('#pw-code').value = ''; }

  function explain(error) {
    const code = error.code || '';
    if (error.name === 'AuthSessionMissingError' || /^(otp_expired|session_expired|bad_jwt|no_authorization|user_not_found|reauthentication_needed|refresh_token_not_found)$/.test(code)) {
      d.close(); window.openAuthModal(fromLink ? 'reset' : 'login');
      return window.setAuthMessage(fromLink ? LINK_IS_OVER : 'You’ve been logged out. Log in, then try again.');
    }
    if (code === 'insufficient_aal') { askCode(true); return $('#pw-code').focus(); }
    if (/^mfa_/.test(code)) return say('That code isn’t right. Check your app and try again.', '#pw-code', true);
    if (/^(invalid_credentials|current_password_(mismatch|required))$/.test(code) && !fromLink) return say('That’s not your current password.', '#pw-now');
    if (code === 'same_password') return say('That’s the password you already have. Choose a different one.');
    const { text, step } = authProblem(error);
    say(text, '#pw-new', step?.[0] === 'help');
  }

  function done() {
    keepReset('');
    d.innerHTML = `<div class="blank-note">${fooPic('hello')}<h2 id="pw-title">Your new password is saved</h2>
      <p>${fromLink ? `You’re logged in as <b class="text-slate-900 dark:text-white [overflow-wrap:anywhere]">${escapeHtml(email)}</b>. ` : ''}Your other devices will ask for the new password.</p>
      <button type="button" data-pw="close" class="btn btn-main mt-3">Done</button></div>`;
    $('[data-pw="close"]').focus();
  }

  d.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const next = $('#pw-new').value, go = $('[type="submit"]');
    if ($('#pw-now')?.value === '') return say('Type your current password first.', '#pw-now');
    if ([...next].length < 6) return say(next ? 'Use at least 6 characters.' : 'Type a new password first.');
    if (needCode && !/^\d{6}$/.test($('#pw-code').value)) return say('Type the 6-digit code from your authenticator app.', '#pw-code');
    const lock = (on) => { busy = on; d.querySelectorAll('button').forEach(b => { b.disabled = on; }); d.querySelectorAll('input[id]').forEach(i => { i.readOnly = on; }); go.textContent = on ? 'Saving…' : 'Save new password'; };
    lock(true); $('#pw-msg').textContent = '';
    const bad = await change(next).catch((err) => err);
    lock(false);
    if (!d.open) return;
    if (bad) explain(bad); else done();
  });
  d.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  d.addEventListener('close', () => { d.remove(); if (fromLink) keepReset(''); });
  d.addEventListener('click', (e) => {
    const act = e.target.closest('[data-pw]')?.dataset.pw;
    if (busy || !act) return;
    if (act === 'show') {
      const on = $('#pw-new').type === 'password';
      d.querySelectorAll('#pw-now, #pw-new').forEach(i => { i.type = on ? 'text' : 'password'; });
      e.target.textContent = on ? 'Hide' : 'Show';
      return;
    }
    d.close();
    if (act === 'forgot') window.openAuthModal('reset');
    if (act === 'help') window.openFeedback(`I can’t change my password.${email ? ` My email is ${email}` : ''}`);
  });
  document.body.append(d); d.showModal(); $('#pw-now, #pw-new').focus();
};
