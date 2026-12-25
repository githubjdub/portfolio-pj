// ---- Brokerage verification (Pro): Plaid links a brokerage read-only; the database checks the typed-in
// portfolio against it. Access tokens never reach the page; it only sees Plaid's one-time link token.
const PLAID_URL = `${SUPABASE_URL}/functions/v1/plaid`;
const PLAID_SCRIPT = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
const broker = { status: 'idle', uid: null, items: [], hidden: new Set(), check: null, mfa: null, access: null, busy: '', msg: '', tone: '', missing: false, autoSynced: false, prompted: false };
const BROKER_STATUS = {
  verified: { label: 'Matches', cls: 'text-emerald-700 dark:text-emerald-400', tip: 'Shares and buy dates match your brokerage.' },
  shares_differ: { label: 'Shares differ', cls: 'text-amber-700 dark:text-amber-400', tip: 'Folio and your brokerage show a different number of shares. Fix the trades in Folio.' },
  dates_differ: { label: 'Buy dates differ', cls: 'text-amber-700 dark:text-amber-400', tip: 'At least one buy date in Folio has no matching buy at your brokerage within 3 days.' },
  not_at_broker: { label: 'Not at linked brokerages', cls: 'text-rose-600 dark:text-rose-400', tip: 'Folio shows this holding but none of your linked brokerages hold it. Link the account that holds it, or remove it from Folio.' },
  missing: { label: 'Only at your brokerage', cls: 'text-slate-700 dark:text-slate-300', tip: 'Your brokerage holds this but Folio doesn’t. Add it to Folio, or hide it.' }
};

// ---- Two-step verification. Plaid requires it before members link financial accounts, so linking or managing a
// brokerage, and seeing its data once one is linked, need a sign-in confirmed by an emailed code (two-step function)
// or an authenticator app (Supabase Auth's built-in TOTP, which upgrades the session to aal2).
const TWO_STEP_URL = `${SUPABASE_URL}/functions/v1/two-step`;
const twoStep = { factors: null, setup: null, busy: false, msg: '', tone: '' };

async function callTwoStep(action, extra = {}) {
  const session = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
  if (!session) throw new Error('Sign in first.');
  let res;
  try {
    res = await fetch(TWO_STEP_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY }, body: JSON.stringify({ action, ...extra }) });
  } catch { throw new Error("Couldn't reach Folio. Check your connection and try again."); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(out.error || (res.status === 404 ? 'Two-step verification isn’t switched on yet.' : 'Something went wrong. Try again.')); err.code = out.code || ''; err.status = res.status; throw err; }
  return out;
}

// Verified authenticator apps on this account (cached; refreshed after setup or removal).
async function appFactors(force = false) {
  if (twoStep.factors && !force) return twoStep.factors;
  const { data, error } = await supabaseClient.auth.mfa.listFactors().catch(e => ({ error: e }));
  twoStep.factors = error ? [] : (data?.totp || []).filter(f => f.status === 'verified');
  return twoStep.factors;
}
async function sessionIsAal2() {
  const { data } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel().catch(() => ({ data: null }));
  return data?.currentLevel === 'aal2';
}

const codeInput = (id) => `<input id="${id}" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*" placeholder="123456" aria-label="6-digit code" class="fx-input py-2.5 text-center text-lg font-mono tracking-[0.4em]" />`;

// What this log-in already did about its code. Phones often reload the page while the member is in their mail app, so it's
// kept in the browser: the window comes back with the box for the code, and no second email goes out.
const CODE_LIFE = 10 * 60_000;   // as long as the server accepts a code
const codeNote = {
  id: '', all: {},
  open(session) {   // a code only works in the log-in that asked for it, and so does its note
    try { this.id = JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id; } catch (_) { this.id = session?.user?.id || ''; }
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem('folio_code')); } catch (_) { /* storage is off */ }
    return this.all = kept?.id === this.id ? kept : { id: this.id };
  },
  set(more) { Object.assign(this.all, more); try { localStorage.setItem('folio_code', JSON.stringify(this.all)); } catch (_) { /* storage is off: a reload starts over */ } }
};
// When the window opens: stay away, show the box for a code that's on its way, email one, or offer a button that does.
const codeStep = (note, auto, now = Date.now()) => auto && note.off ? 'skip' : now - (note.at || 0) < CODE_LIFE ? 'box' : auto && note.at ? 'button' : 'send';
const maskedEmail = () => accountPlan.user?.email ? accountPlan.user.email.replace(/^(.).*@/, '$1•••@') : 'your email';

// "Confirm it's you": an app code when the member set one up, else an emailed code. Resolves true once verified.
// `auto`: it opened by itself after logging in. "Not now" then holds until the next log-in.
let twoStepOpen = null;
function askTwoStep({ reason = '', auto = false } = {}) {
  if (twoStepOpen) return twoStepOpen;
  twoStepOpen = (async () => {
    const note = codeNote.open((await supabaseClient.auth.getSession()).data.session), step = codeStep(note, auto);
    if (step === 'skip') { twoStepOpen = null; return false; }
    const apps = await appFactors();
    return new Promise(resolve => {
      let mode = apps.length ? 'app' : 'email', sentTo = step === 'box' ? note.to : '', busy = false, failed = false;
      const prev = document.activeElement;
      const wrap = document.createElement('div');
      wrap.className = 'fixed inset-0 z-[300] flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm';
      const draw = (msg = '', tone = '') => {
        wrap.innerHTML = `<div role="dialog" aria-modal="true" aria-labelledby="ts-title" class="w-full max-w-sm rounded-2xl bg-white dark:bg-folio-darkCard border border-slate-200 dark:border-slate-700 shadow-2xl p-5 text-xs text-slate-700 dark:text-slate-200">
          <div class="flex items-center gap-3"><span class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">${shieldIcon('w-5 h-5')}</span>
            <h2 id="ts-title" class="sec-title">Confirm it’s you</h2></div>
          <p class="mt-3 leading-relaxed">${reason ? `${escapeHtml(reason)} ` : ''}${mode === 'app' ? 'Enter the 6-digit code from your authenticator app.' : sentTo ? `We emailed a 6-digit code to <strong class="text-slate-900 dark:text-white">${escapeHtml(sentTo)}</strong> at ${new Date(note.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}. It works for 10 minutes.` : 'We’ll email a 6-digit code to the address you sign in with.'}</p>
          <form data-ts-form class="mt-4 space-y-3">
            ${mode === 'app' || sentTo ? codeInput('ts-code') : ''}
            ${msg ? `<p role="${tone === 'error' ? 'alert' : 'status'}" class="${tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(msg)}</p>` : ''}
            <button type="submit" ${busy ? 'disabled' : ''} class="btn btn-main btn-md w-full">${busy ? 'One moment…' : mode === 'email' && !sentTo ? 'Email me a code' : 'Confirm'}</button>
            ${mode === 'email' && sentTo ? '<p class="fx-muted">Nothing after a minute? Look for “Folio code” in your spam folder, then send a new one.</p>' : ''}
          </form>
          <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
            ${mode === 'app' ? '<button type="button" data-ts="email" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Email me a code instead</button>'
              : sentTo ? `<button type="button" data-ts="resend" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Send a new code</button>${apps.length ? '<button type="button" data-ts="app" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Use my app</button>' : ''}` : apps.length ? '<button type="button" data-ts="app" class="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-slate-600 underline-offset-4 hover:decoration-current">Use my app</button>' : '<span></span>'}
            <button type="button" data-ts="cancel" class="fx-muted hover:text-slate-800 dark:hover:text-white">Not now</button>
          </div></div>`;
        const inp = wrap.querySelector('#ts-code');
        (inp || wrap.querySelector('[type=submit]'))?.focus();
        inp?.addEventListener('input', () => { inp.value = inp.value.replace(/\D/g, '').slice(0, 6); if (inp.value.length === 6) submit(); });
      };
      const done = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey, true); twoStepOpen = null; try { prev?.focus?.({ preventScroll: true }); } catch (_) {} resolve(v); };
      const later = () => { codeNote.set({ off: true }); done(false); };
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); later(); } };
      const send = async () => {
        busy = true; draw();
        let msg = '';
        try { const out = await callTwoStep('send'); sentTo = out.email || maskedEmail(); failed = false; codeNote.set({ at: Date.now(), to: sentTo }); }
        catch (err) {
          if (err.code === 'wait' && !failed) { sentTo = sentTo || maskedEmail(); codeNote.set({ at: note.at || Date.now(), to: sentTo }); msg = 'That code is still on its way. Give it a minute.'; }   // one every 30 seconds
          else { failed = err.status >= 500 || failed; msg = failed ? 'We couldn’t send the email just now. The rest of Folio works without it, so you can try again later.' : err.message; }
        }
        busy = false; draw(msg, 'error');
      };
      const submit = async () => {
        if (busy) return;
        if (mode === 'email' && !sentTo) return send();
        const code = wrap.querySelector('#ts-code')?.value || '';
        if (code.length !== 6) return draw('Enter the 6-digit code.', 'error');
        busy = true; draw();
        try {
          if (mode === 'app') {
            const { error } = await supabaseClient.auth.mfa.challengeAndVerify({ factorId: apps[0].id, code });
            if (error) throw new Error(/invalid|expired/i.test(error.message || '') ? 'That code isn’t right. Check your app and try again.' : error.message);
          } else await callTwoStep('verify', { code });
          codeNote.set({ at: 0, off: false });
          done(true);
        } catch (err) { busy = false; draw(err.message, 'error'); }
      };
      wrap.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
      wrap.addEventListener('click', (e) => {
        const b = e.target.closest('[data-ts]');
        if (!b || busy) return;
        const a = b.dataset.ts;
        if (a === 'cancel') return later();
        if (a === 'app') { mode = 'app'; return draw(); }
        if (a === 'email' || a === 'resend') { mode = 'email'; return send(); }
      });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(wrap);
      draw();
      if (mode === 'email' && step === 'send') send(); // save a click: the code is on its way as the dialog opens
    });
  })();
  return twoStepOpen;
}

// Authenticator-app setup inside the profile's two-step section.
async function startAppSetup() {
  twoStep.busy = true; twoStep.msg = ''; renderTwoStep();
  try {
    // Drop half-finished setups first; Supabase refuses a second unverified app with the same name.
    const { data: all } = await supabaseClient.auth.mfa.listFactors();
    for (const f of (all?.all || []).filter(f => f.factor_type === 'totp' && f.status !== 'verified')) await supabaseClient.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabaseClient.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Folio', issuer: 'Folio' });
    if (error) throw error;
    // supabase-js returns "data:image/svg+xml;utf-8,<svg …>" unencoded; '#' in its colors would cut the URL short.
    const raw = String(data.totp?.qr_code || '');
    const svg = raw.replace(/^data:image\/svg\+xml;[^,]*,/, '');
    const qr = svg.trim().startsWith('<') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : raw;
    twoStep.setup = { id: data.id, qr, secret: data.totp?.secret || '' };
  } catch (err) { twoStep.msg = /mfa|factor|disabled/i.test(err.message || '') ? 'Authenticator apps aren’t switched on for Folio yet. Use email codes for now.' : (err.message || 'Couldn’t start setup.'); twoStep.tone = 'error'; }
  twoStep.busy = false; renderTwoStep();
}
async function finishAppSetup(code) {
  if (!twoStep.setup) return;
  twoStep.busy = true; renderTwoStep();
  const { error } = await supabaseClient.auth.mfa.challengeAndVerify({ factorId: twoStep.setup.id, code });
  twoStep.busy = false;
  if (error) { twoStep.msg = 'That code isn’t right. Check your app and try again.'; twoStep.tone = 'error'; return renderTwoStep(); }
  twoStep.setup = null; twoStep.msg = 'Authenticator app added. Folio will ask for its code from now on.'; twoStep.tone = 'ok';
  await appFactors(true); renderTwoStep(); loadBroker();
}
async function removeApp() {
  const apps = await appFactors();
  if (!apps.length) return;
  const ok = await window.folioAsk({ title: 'Remove your authenticator app?', body: '<p>Folio will email you a code instead when it needs to confirm it’s you.</p>', confirm: 'Remove', cancel: 'Keep it', tone: 'warn' });
  if (!ok) return;
  // Supabase only removes a verified app from a sign-in that used it.
  if (!(await sessionIsAal2())) {
    const code = await new Promise(resolve => { twoStep.pendingRemove = resolve; twoStep.msg = 'Enter a code from the app to remove it.'; twoStep.tone = 'ok'; renderTwoStep(); });
    if (!code) return;
    const v = await supabaseClient.auth.mfa.challengeAndVerify({ factorId: apps[0].id, code });
    if (v.error) { twoStep.msg = 'That code isn’t right.'; twoStep.tone = 'error'; return renderTwoStep(); }
  }
  const { error } = await supabaseClient.auth.mfa.unenroll({ factorId: apps[0].id });
  twoStep.msg = error ? (error.message || 'Couldn’t remove it.') : 'Authenticator app removed. Folio will email you codes.'; twoStep.tone = error ? 'error' : 'ok';
  await appFactors(true); renderTwoStep();
}

// The "Two-step verification" section shown inside the brokerage card for Pro members.
function twoStepSection() {
  const apps = twoStep.factors || [];
  const verified = broker.mfa?.verified;
  const s = twoStep.setup;
  const msg = twoStep.msg ? `<p role="status" class="mt-2 ${twoStep.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(twoStep.msg)}</p>` : '';
  const removing = twoStep.pendingRemove ? `<form data-ts-remove class="mt-2 flex gap-2 max-w-xs">${codeInput('ts-remove-code')}<button type="submit" class="btn btn-main shrink-0">Remove</button></form>` : '';
  return `<div id="two-step-section" class="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
    <div class="flex flex-wrap items-start justify-between gap-2"><div><h3 class="font-semibold text-slate-900 dark:text-white">Two-step verification</h3>
      <p class="fx-muted mt-0.5">Needed to link or manage a brokerage, and each time you sign in once one is linked.${verified ? ' <span class="text-emerald-700 dark:text-emerald-400 font-medium">This sign-in is confirmed.</span>' : ''}</p></div>
      ${verified || !broker.items.length ? '' : '<button type="button" data-ts-act="confirm" class="fx-chip">Confirm it’s me</button>'}</div>
    <ul class="mt-3 space-y-2">
      <li class="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700"><span><span class="font-semibold text-slate-800 dark:text-slate-100">Email code</span><span class="fx-muted"> · always on, sent to ${escapeHtml(maskedEmail())}</span></span><span class="text-emerald-700 dark:text-emerald-400 font-semibold">On</span></li>
      <li class="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700"><div class="flex flex-wrap items-center justify-between gap-2"><span><span class="font-semibold text-slate-800 dark:text-slate-100">Authenticator app</span><span class="fx-muted"> · ${apps.length ? 'Folio asks for its code first' : 'stronger than email; works with Google Authenticator, 1Password, Authy'}</span></span>
        ${apps.length ? '<button type="button" data-ts-act="remove" class="fx-chip">Remove</button>' : s ? '' : `<button type="button" data-ts-act="setup" ${twoStep.busy ? 'disabled' : ''} class="fx-chip">${twoStep.busy ? 'Starting…' : 'Set up'}</button>`}</div>
        ${s ? `<div class="mt-3 flex flex-wrap gap-4 items-start">${s.qr ? `<img src="${escapeHtml(s.qr)}" alt="QR code to scan with your authenticator app" class="w-36 h-36 rounded-lg bg-white p-1.5 border border-slate-200" />` : ''}
          <div class="flex-1 min-w-[200px] space-y-2"><p>1. Scan the code with your authenticator app${s.secret ? `, or enter this key: <span class="font-mono break-all select-all text-slate-900 dark:text-white">${escapeHtml(s.secret)}</span>` : ''}.</p><p>2. Enter the 6-digit code it shows.</p>
          <form data-ts-setup class="flex gap-2 max-w-xs">${codeInput('ts-setup-code')}<button type="submit" ${twoStep.busy ? 'disabled' : ''} class="btn btn-main">Add</button></form>
          <button type="button" data-ts-act="setup-cancel" class="fx-muted hover:underline">Cancel</button></div></div>` : ''}${removing}</li>
    </ul>${msg}</div>`;
}
function renderTwoStep() {
  const el = document.getElementById('two-step-section');
  if (el) el.outerHTML = twoStepSection(); else renderProfileBroker();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ts-act]'); if (!b || b.disabled) return;
  const a = b.dataset.tsAct;
  if (a === 'setup') startAppSetup();
  else if (a === 'setup-cancel') { const id = twoStep.setup?.id; twoStep.setup = null; renderTwoStep(); if (id) supabaseClient.auth.mfa.unenroll({ factorId: id }).catch(() => {}); }
  else if (a === 'remove') removeApp();
  else if (a === 'confirm') askTwoStep().then(ok => { if (ok) loadBroker({ sync: true }); });
});
document.addEventListener('submit', (e) => {
  if (e.target.matches('[data-ts-setup]')) { e.preventDefault(); finishAppSetup(e.target.querySelector('input').value.replace(/\D/g, '')); }
  if (e.target.matches('[data-ts-remove]')) { e.preventDefault(); const r = twoStep.pendingRemove; twoStep.pendingRemove = null; twoStep.msg = ''; r?.(e.target.querySelector('input').value.replace(/\D/g, '')); }
});

// Runs fn once this sign-in is confirmed, asking first when it isn't. Returns false if the member backs out.
async function withTwoStep(reason) {
  if (broker.mfa?.verified) return true;
  const ok = await askTwoStep({ reason });
  if (ok) { broker.mfa = { ...(broker.mfa || {}), verified: true }; }
  return ok;
}

async function callPlaid(action, extra = {}, retry = true) {
  const session = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
  if (!session) throw new Error('Sign in first.');
  let res;
  try {
    res = await fetch(PLAID_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY }, body: JSON.stringify({ action, ...extra }) });
  } catch { throw new Error("Couldn't reach Folio. Check your connection and try again."); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(out.error || (res.status === 404 ? 'Brokerage linking is not set up yet.' : 'Something went wrong. Try again.'));
    err.code = out.code || (res.status === 404 ? 'not_configured' : '');
    // The server wants a confirmed sign-in: ask, then try once more.
    if (err.code === 'two_step' && retry && await askTwoStep({ reason: 'Plaid asks for a second step before Folio talks to your brokerage.' })) return callPlaid(action, extra, false);
    throw err;
  }
  return out;
}

async function loadBroker({ sync = false } = {}) {
  const uid = accountPlan.user?.id;
  if (!uid || !supabaseClient || broker.missing) return;
  if (broker.uid !== uid) { Object.assign(broker, { uid, status: 'loading', items: [], hidden: new Set(), check: null, mfa: null, access: null, msg: '', autoSynced: false, prompted: false }); twoStep.factors = null; twoStep.setup = null; }
  const { data, error } = await supabaseClient.rpc('my_broker');
  if (accountPlan.user?.id !== uid) return;
  if (error) { if (/my_broker|function|schema cache/i.test(error.message || '')) broker.missing = true; broker.status = 'error'; return renderProfileBroker(); }
  Object.assign(broker, { status: 'ready', items: data?.items || [], hidden: new Set(data?.hidden || []), check: data?.check || null, mfa: data?.mfa || { verified: true, required: false } });
  // Whether linking is open: with Plaid's sandbox keys only admins can link (to test).
  if (!broker.access && (isPro() || accountPlan.isAdmin)) {
    broker.access = { env: null, open: false, loading: true };
    callPlaid('status').then(a => { broker.access = { env: a.env, open: Boolean(a.open) }; }, () => { broker.access = { env: null, open: false }; }).then(() => renderProfileBroker());
  }
  if (twoStep.factors === null && isPro()) appFactors().then(() => renderProfileBroker()).catch(() => {});
  renderProfileBroker();
  // Brokerage linked but this sign-in isn't confirmed yet: ask once after signing in.
  if (broker.mfa.required && !broker.mfa.verified) {
    if (sync && !broker.prompted) {
      broker.prompted = true;
      if (await askTwoStep({ auto: true, reason: 'You’re already logged in. This extra step only opens your linked brokerage.' })) loadBroker({ sync: true });
    }
    return;
  }
  // Keep the check fresh: visitors only see Verified while Folio has checked in the last 7 days.
  const stale = broker.items.some(i => i.status === 'ok' && (!i.synced_at || Date.now() - Date.parse(i.synced_at) > 12 * 3600_000));
  if (sync && stale && isPro() && broker.mfa?.verified && !broker.autoSynced) { broker.autoSynced = true; syncBroker({ quiet: true }); }
}

function brokerSay(msg, tone = 'ok') { broker.msg = msg; broker.tone = tone; renderProfileBroker(); }

async function syncBroker({ quiet = false } = {}) {
  if (broker.busy) return;
  if (!quiet && !(await withTwoStep('Syncing your brokerage needs a second step.'))) return;
  broker.busy = 'sync'; if (!quiet) brokerSay('');
  try {
    const out = await callPlaid('sync');
    broker.busy = '';
    await loadBroker();
    if (out.errors?.length) brokerSay(out.errors[0], 'error');
    else if (!quiet) brokerSay(out.synced ? 'Synced with your brokerage.' : 'Already up to date. You can sync again in an hour.');
  } catch (err) { broker.busy = ''; if (!quiet) brokerSay(err.message, 'error'); else renderProfileBroker(); }
}

let plaidScript = null;
function loadPlaidScript() {
  if (window.Plaid) return Promise.resolve();
  plaidScript ||= new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = PLAID_SCRIPT; s.async = true;
    s.onload = () => resolve(); s.onerror = () => { plaidScript = null; reject(new Error("Couldn't load Plaid. Check your connection or ad blocker and try again.")); };
    document.head.appendChild(s);
  });
  return plaidScript;
}

// Opens Plaid Link to add a brokerage, or (with itemId) to sign in to one again.
async function linkBrokerage(itemId = null) {
  if (broker.busy) return;
  if (!isPro() && !(accountPlan.isAdmin && broker.access?.env === 'sandbox')) return window.switchTab('membership');
  if (broker.access && !broker.access.open) return brokerSay('Brokerage linking opens soon.', 'error');
  if (!(await withTwoStep(itemId ? 'Signing in to your brokerage again needs a second step.' : 'Plaid asks for a second step before you link a brokerage.'))) return;
  broker.busy = itemId ? `fix:${itemId}` : 'link'; brokerSay('');
  try {
    const [{ link_token }] = await Promise.all([callPlaid('link_token', itemId ? { item: itemId } : {}), loadPlaidScript()]);
    const handler = window.Plaid.create({
      token: link_token,
      onSuccess: async (publicToken, meta) => {
        try {
          let warn = '';
          broker.busy = 'link'; brokerSay(itemId ? 'Syncing your brokerage…' : 'Checking your holdings against Folio…');
          if (itemId) warn = (await callPlaid('sync')).errors?.[0] || '';
          else {
            const out = await callPlaid('exchange', { public_token: publicToken, institution: meta?.institution ? { name: meta.institution.name, institution_id: meta.institution.institution_id } : null });
            warn = out.warning || '';
          }
          broker.busy = '';
          await loadBroker();
          brokerSay(warn || (itemId ? 'Signed in again and synced.' : 'Brokerage linked. Here’s how your portfolio checks out.'), warn ? 'error' : 'ok');
          window.folioShowcase?.republish?.();
        } catch (err) { broker.busy = ''; brokerSay(err.message, 'error'); }
      },
      // Closing Plaid without linking: clear the busy state (onSuccess handles its own).
      onExit: (err) => { broker.busy = ''; brokerSay(err?.display_message || err?.error_message || ''); }
    });
    handler.open();
  } catch (err) {
    broker.busy = '';
    brokerSay(err.code === 'pro' ? 'Linking a brokerage is part of Folio Pro.' : err.code === 'not_configured' ? 'Brokerage linking is coming soon. It isn’t switched on yet.' : err.message, 'error');
  }
}

async function unlinkBrokerage(itemId) {
  const it = broker.items.find(i => i.id === itemId);
  const ok = await window.folioAsk({
    title: `Unlink ${it?.institution || 'this brokerage'}?`,
    body: '<p>Folio deletes its copy of this brokerage’s holdings and trades, and Plaid stops sharing them. Your portfolio in Folio doesn’t change.</p><p class="mt-2">If it was your only brokerage, your profile stops showing <strong>Verified</strong>.</p>',
    confirm: 'Unlink', cancel: 'Keep it linked', tone: 'warn'
  });
  if (!ok || !(await withTwoStep('Unlinking a brokerage needs a second step.'))) return;
  broker.busy = `unlink:${itemId}`; brokerSay('');
  try { await callPlaid('unlink', { item: itemId }); broker.busy = ''; await loadBroker(); brokerSay('Brokerage unlinked.'); }
  catch (err) { broker.busy = ''; brokerSay(err.message, 'error'); }
}

async function setHidden(ticker, hide) {
  if (broker.mfa?.required && !(await withTwoStep('Changing what your profile shows needs a second step.'))) return;
  const had = broker.hidden.has(ticker);
  if (had === hide) return;
  hide ? broker.hidden.add(ticker) : broker.hidden.delete(ticker);
  renderProfileBroker();
  const { error } = await supabaseClient.rpc('set_holding_hidden', { p_ticker: ticker, p_hidden: hide });
  if (error) { hide ? broker.hidden.delete(ticker) : broker.hidden.add(ticker); return brokerSay("Couldn't save that. Try again.", 'error'); }
  await loadBroker();
  window.folioShowcase?.republish?.();
  window.showToast(hide ? `${ticker} is hidden from your profile. Visitors see that you hid ${broker.hidden.size === 1 ? 'a security' : `${broker.hidden.size} securities`}, not which.` : `${ticker} shows on your profile again.`, 'success');
}

const brokerAgo = (iso) => {
  if (!iso) return 'not yet';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 2 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
const shieldIcon = (cls = 'w-4 h-4') => `<svg class="${cls}" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6z"/><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4"/></svg>`;

function renderProfileBroker() {
  const el = document.getElementById('profile-broker-card'); if (!el) return;
  const signedIn = Boolean(accountPlan.user);
  el.classList.toggle('hidden', !signedIn || broker.missing);
  if (!signedIn || broker.missing) return;
  const head = (extra = '') => `<div class="flex flex-wrap items-start justify-between gap-3"><div class="flex items-start gap-3 min-w-0">
      <span class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">${shieldIcon('w-5 h-5')}</span>
      <div><h2 class="sec-title flex items-center gap-2">Verify with your brokerage <span class="px-1.5 py-px rounded-md text-[11px] font-semibold bg-slate-900/[.06] dark:bg-white/10 text-slate-700 dark:text-slate-200">Pro</span></h2>
      <p class="fx-muted mt-0.5 max-w-xl">Link your brokerage and Folio checks each holding and buy date you entered against it. When everything matches, your profile shows <strong class="text-slate-700 dark:text-slate-200">Verified</strong>.</p></div></div>${extra}</div>`;
  const msg = broker.msg ? `<p role="status" class="mt-3 ${broker.tone === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}">${escapeHtml(broker.msg)}</p>` : '';
  const safety = '<p class="mt-3 flex items-start gap-1.5 fx-muted"><svg class="w-3.5 h-3.5 mt-px shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path stroke-linecap="round" d="M8 11V8a4 4 0 018 0v3"/></svg><span>Read-only, through Plaid. Folio never sees your brokerage password and can’t place trades or move money. Unlink any time.</span></p>';

  const tester = accountPlan.isAdmin && broker.access?.env === 'sandbox';
  if (!isPro() && !tester) {
    el.innerHTML = `${head()}<ul class="mt-4 grid sm:grid-cols-3 gap-2">${[
      ['Holdings', 'Shares in Folio match your account'], ['Buy dates', 'Each buy matches a real trade within 3 days'], ['Verified', 'A check mark on your profile visitors can trust']
    ].map(([t, d]) => `<li class="p-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/30"><div class="font-semibold text-slate-700 dark:text-slate-200">${t}</div><div class="fx-muted mt-0.5">${d}</div></li>`).join('')}</ul>
      <div class="mt-4 flex flex-wrap items-center gap-3"><button type="button" data-page="membership" class="btn btn-main">See Pro</button><span class="fx-muted">Brokerage verification is part of Folio Pro.</span></div>`;
    return;
  }
  if (broker.status !== 'ready') { el.innerHTML = `${head()}<p class="fx-muted mt-3">${broker.status === 'error' ? 'Couldn’t load your brokerage links. Try again later.' : 'Loading…'}</p>`; return; }

  if (broker.mfa?.required && !broker.mfa.verified) {
    el.innerHTML = `${head()}<div class="mt-4 flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/30">
        <div><div class="font-semibold text-slate-800 dark:text-slate-100">${fmtCount(broker.mfa.linked || 1)} brokerage${broker.mfa.linked === 1 ? '' : 's'} linked</div><div class="fx-muted mt-0.5">Confirm it’s you to see how your portfolio checks out. Your Verified status on your profile isn’t affected.</div></div>
        <button type="button" data-ts-act="confirm" class="btn btn-main">Confirm it’s me</button></div>${twoStepSection()}`;
    return;
  }
  const busy = broker.busy;
  const closed = !broker.access || !broker.access.open;
  const testBanner = tester ? '<div class="mt-4 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-white/5 text-slate-800 dark:text-slate-100"><span class="font-semibold">Test mode (Plaid sandbox).</span> Only admins can link right now, and members see “Coming soon”. Pick any test bank and sign in with <span class="font-mono font-semibold">user_good</span> / <span class="font-mono font-semibold">pass_good</span>. Test links never count toward Verified.</div>' : '';
  const linkBtn = (label = 'Link a brokerage') => closed
    ? `<button type="button" disabled class="px-3 py-2 rounded-xl font-semibold bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed">${broker.access?.loading ? 'Checking…' : 'Coming soon'}</button>${broker.access?.loading ? '' : '<span class="ml-3 fx-muted">Brokerage linking opens soon.</span>'}`
    : `<button type="button" data-broker-act="link" ${busy ? 'disabled' : ''} class="btn btn-main">${busy === 'link' ? 'Opening Plaid…' : label}</button>`;
  if (!broker.items.length) {
    el.innerHTML = `${head()}<ol class="mt-4 grid sm:grid-cols-3 gap-2">${[
      ['Link', 'Pick your brokerage and sign in with Plaid.'], ['Check', 'Folio compares every holding and buy date.'], ['Fix or hide', 'Fix what’s off, or hide holdings you’d rather keep private.']
    ].map(([t, d], i) => `<li class="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-folio-darkSurface"><div class="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100"><span class="w-5 h-5 rounded-full bg-slate-900/[.06] dark:bg-white/10 text-[11px] font-bold flex items-center justify-center">${i + 1}</span>${t}</div><div class="fx-muted mt-1">${d}</div></li>`).join('')}</ol>
      ${testBanner}<div class="mt-4">${linkBtn()}</div>${safety}${msg}${twoStepSection()}`;
    return;
  }

  const c = broker.check;
  const items = broker.items.map(i => {
    const accts = (i.accounts || []).map(a => `${escapeHtml(a.name || a.subtype || 'Account')}${a.mask ? ` ••${escapeHtml(a.mask)}` : ''}`).join(', ');
    const needsLogin = i.status === 'login_required';
    return `<li class="flex flex-wrap items-center justify-between gap-2 py-2.5">
      <div class="min-w-0"><div class="font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(i.institution || 'Brokerage')}</div>
        <div class="fx-muted truncate">${accts || 'Investment accounts'} · ${needsLogin ? '<span class="text-amber-700 dark:text-amber-400 font-medium">Needs you to sign in again</span>' : i.status === 'error' ? `<span class="text-rose-600 dark:text-rose-400">${escapeHtml(i.error || 'Sync failed')}</span>` : `synced ${escapeHtml(brokerAgo(i.synced_at))}`}</div></div>
      <div class="flex gap-2">${needsLogin ? `<button type="button" data-broker-act="fix" data-broker-item="${escapeHtml(i.id)}" ${busy ? 'disabled' : ''} class="px-2.5 py-1.5 rounded-lg font-semibold bg-amber-500 hover:bg-amber-400 text-white disabled:opacity-60">${busy === `fix:${i.id}` ? 'Opening…' : 'Sign in again'}</button>` : ''}
        <button type="button" data-broker-act="unlink" data-broker-item="${escapeHtml(i.id)}" ${busy ? 'disabled' : ''} class="fx-chip">${busy === `unlink:${i.id}` ? 'Unlinking…' : 'Unlink'}</button></div></li>`;
  }).join('');

  let verdict = '', table = '';
  if (c) {
    const s = c.summary || {};
    const issues = Number(s.issues) || 0;
    verdict = c.sandbox && !issues && (Number(s.total) || 0) > 0
      ? `<div class="mt-4 p-3 rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"><div class="font-semibold">All ${fmtCount(s.total)} holdings match this test connection</div><div class="opacity-80 mt-0.5">This is Plaid’s sandbox with made-up accounts, so your profile doesn’t show Verified. Real brokerages count once Folio is approved for production.</div></div>`
      : c.verified
      ? `<div class="mt-4 flex items-start gap-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30"><span class="fx-up">${shieldIcon('w-5 h-5')}</span><div><div class="font-semibold text-emerald-800 dark:text-emerald-200">Verified</div><div class="text-emerald-800/80 dark:text-emerald-200/80">All ${fmtCount(s.total)} holdings in “${escapeHtml(c.portfolio || 'your portfolio')}” match your brokerage. Your profile shows a Verified check.</div></div></div>`
      : `<div class="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30"><div class="font-semibold text-amber-900 dark:text-amber-200">${fmtCount(s.verified)} of ${fmtCount(s.total)} holdings check out${issues ? ` · ${fmtCount(issues)} to fix` : ''}</div><div class="text-amber-900/80 dark:text-amber-200/80 mt-0.5">${(Number(s.total) || 0) === 0 ? 'Add your holdings to Folio, then sync.' : c.synced_at && Date.now() - Date.parse(c.synced_at) > 7 * 86400_000 ? 'Your last sync is over a week old. Sync to check again.' : 'Fix the rows below in Folio, or hide holdings that are only at your brokerage. Your profile shows Verified once every row matches.'}</div></div>`;
    const rows = [...(c.rows || [])].sort((a, b) => (a.status === 'verified') - (b.status === 'verified') || String(a.ticker).localeCompare(b.ticker));
    const num = (v) => v == null ? '<span class="fx-muted">—</span>' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 4 });
    table = `<div class="mt-4 overflow-x-auto pl-box"><table class="pl w-full text-left">
      <thead class="text-[11px] fx-muted"><tr><th class="py-1.5 pr-3 font-semibold">Holding</th><th class="py-1.5 pr-3 font-semibold text-right">In Folio</th><th class="py-1.5 pr-3 font-semibold text-right">At brokerage</th><th class="py-1.5 pr-3 font-semibold">Buy dates</th><th class="py-1.5 pr-3 font-semibold">Check</th><th class="py-1.5 font-semibold text-right">On profile</th></tr></thead>
      <tbody class="divide-y divide-slate-100 dark:divide-slate-800">${rows.map(r => {
        const st = BROKER_STATUS[r.status] || BROKER_STATUS.not_at_broker;
        const hidden = broker.hidden.has(r.ticker);
        const dates = r.lots ? `${fmtCount(Math.min(r.lots, r.dates_ok + r.dates_old))} of ${fmtCount(r.lots)} match${r.dates_old ? ` <span class="fx-muted" title="Bought before your brokerage’s trade history starts${c.history_from ? ` (${escapeHtml(c.history_from)})` : ''}. These pass when the brokerage already held that many shares then.">(${fmtCount(r.dates_old)} older)</span>` : ''}` : '<span class="fx-muted">—</span>';
        return `<tr class="${hidden ? 'opacity-60' : ''}">
          <td class="pl-a py-2 pr-3 font-ticker font-semibold text-slate-800 dark:text-slate-100">${escapeHtml(r.ticker)}</td>
          <td class="pl-f py-2 pr-3 text-right font-mono" data-l="In Folio">${num(r.folio)}</td><td class="pl-f py-2 pr-3 text-right font-mono" data-l="At brokerage">${num(r.broker)}</td>
          <td class="${r.lots ? 'pl-f' : 'pl-gone'} py-2 pr-3" data-l="Buy dates">${dates}</td>
          <td class="pl-b py-2 pr-3"><span class="inline-flex items-center gap-1 font-semibold ${st.cls}" title="${escapeHtml(st.tip)}">${r.status === 'verified' ? '✓' : '•'} ${st.label}</span></td>
          <td class="pl-f max-sm:ml-auto py-2 text-right"><button type="button" data-broker-hide="${escapeHtml(r.ticker)}" aria-pressed="${!hidden}" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold ${hidden ? 'border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400' : 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300'}" title="${hidden ? 'Hidden from visitors. Click to show it again.' : 'Shown to visitors. Click to hide it from your profile.'}">${hidden ? 'Hidden' : 'Shown'}</button></td></tr>`;
      }).join('')}</tbody></table></div>
      <p class="mt-3 fx-muted">Hidden holdings stay in your portfolio and are still checked; your returns don’t change. Visitors don’t see which ones you hid, only how many${broker.hidden.size ? ` (now ${fmtCount(broker.hidden.size)})` : ''}.</p>`;
  } else {
    verdict = '<p class="mt-4 fx-muted">Save a portfolio with trades to your account and Folio checks it here. The portfolio on your public profile is the one checked.</p>';
  }

  el.innerHTML = `${head(`<div class="flex flex-wrap gap-2"><button type="button" data-broker-act="sync" ${busy ? 'disabled' : ''} class="fx-chip">${busy === 'sync' ? 'Syncing…' : 'Sync now'}</button>${broker.items.length < 5 && !closed ? `<button type="button" data-broker-act="link" ${busy ? 'disabled' : ''} class="fx-chip">${busy === 'link' ? 'Opening Plaid…' : 'Add another'}</button>` : ''}</div>`)}
    ${testBanner}<ul class="mt-3 divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-100 dark:border-slate-800">${items}</ul>
    ${msg}${verdict}${table}${safety}${twoStepSection()}`;
}

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-broker-act]');
  if (act && !act.disabled) {
    const a = act.dataset.brokerAct, id = act.dataset.brokerItem;
    if (a === 'link') linkBrokerage();
    else if (a === 'fix') linkBrokerage(id);
    else if (a === 'sync') syncBroker();
    else if (a === 'unlink') unlinkBrokerage(id);
    return;
  }
  const hide = e.target.closest('[data-broker-hide]');
  if (hide) setHidden(hide.dataset.brokerHide, hide.getAttribute('aria-pressed') === 'true');
});
window.folioBroker = { load: loadBroker, get hidden() { return broker.hidden; } };



// Segmented controls get a thumb that slides to the chosen option, including across redraws: the last
// position is remembered per control (data-seg-key or aria-label) and the new thumb starts there.
(function fxSegThumbs() {
  const last = new Map(), seen = new WeakSet();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => entries.forEach(e => place(e.target, false))) : null;
  function place(seg, animate = true) {
    let thumb = seg.querySelector(':scope > .fx-seg-thumb');
    const on = seg.querySelector(':scope > button[aria-pressed="true"]');
    if (!thumb) {
      thumb = document.createElement('span'); thumb.className = 'fx-seg-thumb'; thumb.setAttribute('aria-hidden', 'true');
      seg.prepend(thumb); seg.classList.add('has-thumb');
    }
    if (!seen.has(seg)) { seen.add(seg); ro?.observe(seg); }
    if (!on || !on.offsetWidth) { thumb.style.opacity = '0'; return; }
    const pos = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    const key = seg.dataset.segKey || seg.getAttribute('aria-label') || '';
    const prev = thumb._move || (key && last.get(key));
    // Where the thumb is right now. A redraw mid-slide replaces the element, so estimate how far the
    // old one got and carry on from there instead of jumping.
    let from = null, left = DUR;
    if (prev) {
      const k = Math.min(1, (performance.now() - prev.t0) / prev.dur);
      from = k >= 1 ? prev.to : lerp(prev.from, prev.to, ease(k));
      if (k < 1 && same(prev.to, pos)) left = Math.max(120, prev.dur * (1 - k));
    }
    const set = (p) => { thumb.style.transform = `translate(${p.x}px, ${p.y}px)`; thumb.style.width = `${p.w}px`; thumb.style.height = `${p.h}px`; thumb.style.opacity = '1'; };
    if (animate && from && !same(from, pos)) {
      thumb.classList.remove('fx-moving'); set(from);
      thumb.getBoundingClientRect(); // commit the start position before moving
      thumb.style.transitionDuration = `${Math.round(left)}ms`;
      thumb.classList.add('fx-moving'); set(pos);
      thumb._move = { from, to: pos, t0: performance.now(), dur: left };
    } else {
      if (!thumb._move || !same(thumb._move.to, pos) || thumb.style.opacity !== '1') { thumb.classList.remove('fx-moving'); set(pos); }
      thumb._move = thumb._move && same(thumb._move.to, pos) ? thumb._move : { from: pos, to: pos, t0: 0, dur: 1 };
    }
    if (key) last.set(key, thumb._move);
  }
  const DUR = 380;
  const same = (a, b) => a && b && Math.abs(a.x - b.x) < .5 && Math.abs(a.y - b.y) < .5 && Math.abs(a.w - b.w) < .5 && Math.abs(a.h - b.h) < .5;
  const lerp = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k });
  const ease = (k) => 1 - Math.pow(1 - k, 3); // close enough to the CSS curve to pick up where it left off
  let queued = false;
  const all = () => { queued = false; document.querySelectorAll('.fx-seg').forEach(seg => place(seg)); };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(all); } };
  new MutationObserver(muts => { if (muts.some(m => m.type === 'childList' ? [...m.addedNodes].some(n => n.nodeType === 1 && !n.classList?.contains('fx-seg-thumb')) : true)) queue(); })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });
  window.addEventListener('resize', queue);
  queue();
})();
