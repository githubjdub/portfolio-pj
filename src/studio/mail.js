// ---- Studio: email subscribers. Written in the page (mail-editor.js); the newsletter function tests and sends it. ----
const NEWSLETTER_URL = `${SUPABASE_URL}/functions/v1/newsletter`;
const MAIL_DRAFT_KEY = 'folio-newsletter-draft';
// cta: the button in the email. made: the ready-made email last started from, until it's changed.
let studioMail = { status: null, loading: false, error: '', busy: '', confirming: false, sending: null, cta: { label: '', url: '' }, made: '' };

async function newsletterCall(action, payload = {}, url = NEWSLETTER_URL) {
  const session = (await supabaseClient.auth.getSession()).data.session;
  if (!session) throw new Error('Sign in again.');
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY },
      body: JSON.stringify({ action, ...payload })
    });
  } catch { throw new Error('Couldn’t reach the email tools. Check your connection and try again.'); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(out.error || (res.status === 404 ? 'The email tools aren’t set up yet.' : `That didn’t go through (${res.status}). Please try again.`)); e.data = out; throw e; }
  return out;
}

// The email as the server takes it. The preview line in the inbox writes itself.
function mailDraft() {
  const body = mailMarks(mailBox()), { label, url } = studioMail.cta;
  return { subject: document.getElementById('mail-subject').value.trim(), preheader: mailTeaser(body), body, ctaLabel: label, ctaUrl: label ? url : '' };
}
function fillMail(d) {
  document.getElementById('mail-subject').value = String(d?.subject || '');
  studioMail.cta = { label: String(d?.ctaLabel || ''), url: String(d?.ctaUrl || '') };
  setMailBody(d?.body); paintMailButton(); closeMailLink();
}
function saveMailDraft() { const d = mailDraft(); try { d.subject || d.body ? localStorage.setItem(MAIL_DRAFT_KEY, JSON.stringify(d)) : localStorage.removeItem(MAIL_DRAFT_KEY); } catch (_) {} }
function restoreMailDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(MAIL_DRAFT_KEY) || 'null'); } catch (_) {}
  fillMail(d);
}

// After any change: keep the draft, and ask again before sending.
function mailChanged() { studioMail.confirming = false; saveMailDraft(); setMailMsg(''); renderStudioMail(); }

function setMailMsg(text, tone = 'muted') {
  const el = document.getElementById('studio-mail-msg');
  el.textContent = text || '';
  el.className = `empty:hidden ${tone === 'error' ? 'text-rose-600 dark:text-rose-400' : tone === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'fx-muted'}`;
}

// The email when it's ready to go. Otherwise says what's missing and puts the cursor there.
function readyMail() {
  const d = mailDraft(), stop = (msg, at) => { setMailMsg(msg, 'error'); at?.focus(); return null; };
  if (!d.subject) return stop('Add a subject first.', document.getElementById('mail-subject'));
  if (!d.body) return stop('Write the message first.', mailBox());
  if (d.body.length > 20000) return stop('That’s longer than one email can be. Shorten it a little.', mailBox());
  if (d.ctaLabel && !d.ctaUrl) { paintMailButton(true); return stop('The button needs an address.', document.querySelector('#mail-cta [data-mail-url]')); }
  return d;
}

async function loadStudioMail() {
  studioMail.loading = true; studioMail.error = '';
  renderStudioMail();
  try { studioMail.status = await newsletterCall('status'); }
  catch (err) { studioMail.error = err.message; }
  studioMail.loading = false;
  renderStudioMail();
  // A campaign left part-way (tab closed mid-send) is picked up again.
  const open = studioMail.status?.campaigns?.find(c => c.status === 'sending');
  if (open && !studioMail.sending) continueCampaign(open);
}

function renderStudioMail() {
  if (!accountPlan.isAdmin) return;
  const form = document.getElementById('studio-mail-form');
  if (!form.dataset.ready) { form.dataset.ready = '1'; restoreMailDraft(); }
  paintMailStarts(); renderStudioTodo();
  if (studioArea === 'emails' && !studioGifts.data && !studioGifts.error && !studioGifts.loading) loadStudioGifts(); // the ready-made emails quote these amounts
  if (studioMail.status === null && !studioMail.loading && !studioMail.error) { loadStudioMail(); return; }
  const st = studioMail.status;
  const n = st?.audience ?? null;
  document.getElementById('studio-mail-audience').textContent = n == null ? (studioMail.loading ? 'Loading…' : 'Write to everyone who asked for updates.') : `${fmtCount(n)} subscriber${n === 1 ? '' : 's'} with a confirmed email`;
  const d = mailDraft(), last = st?.campaigns?.[0], paused = st?.campaigns?.some(c => c.status === 'paused');
  document.getElementById('studio-mail-last').textContent = `${paused ? ' · one is paused' : last ? ` · last sent ${timeAgo(last.created_at)}` : ''}${d.subject || d.body ? ' · draft saved' : ''}`;
  const problems = [...(studioMail.error ? [studioMail.error] : []), ...(st?.problems || [])];
  const pb = document.getElementById('studio-mail-problems');
  pb.classList.toggle('hidden', !problems.length);
  pb.innerHTML = problems.length ? `<p class="font-semibold mb-1">Before you can send</p><ul class="list-disc pl-4 space-y-0.5">${problems.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul><p class="mt-1.5 opacity-80">These are settings on Folio’s server. Press Refresh once they’re in place.</p>` : '';
  const title = document.getElementById('mail-title'); title.innerHTML = escapeHtml(d.subject || 'Your subject').replace(/\{\{\s*first_name\s*\}\}/gi, MAIL_NAME); title.classList.toggle('no-text', !d.subject);
  document.getElementById('mail-to').innerHTML = n == null ? 'Subscribers' : `<b>${fmtCount(n)} subscriber${n === 1 ? '' : 's'}</b>`;
  const from = document.getElementById('mail-from'); from.textContent = st?.from ? `from ${st.from.replace(/\s*<.*>$/, '')}` : ''; from.title = st?.from || '';
  const sending = Boolean(studioMail.sending);
  const sendBtn = document.getElementById('btn-mail-send');
  sendBtn.textContent = n ? `Send to ${fmtCount(n)} subscriber${n === 1 ? '' : 's'}` : 'Send to subscribers';
  sendBtn.disabled = sending || Boolean(studioMail.busy) || !n || Boolean(st?.problems?.length);
  document.getElementById('btn-mail-test').disabled = sending || Boolean(studioMail.busy);
  document.getElementById('btn-mail-test').textContent = studioMail.busy === 'test' ? 'Sending test…' : 'Send test to me';
  document.getElementById('studio-mail-confirm').classList.toggle('hidden', !studioMail.confirming || sending);
  document.getElementById('studio-mail-actions').classList.toggle('hidden', studioMail.confirming && !sending);
  document.getElementById('mail-write').inert = sending;

  const prog = document.getElementById('studio-mail-progress');
  prog.classList.toggle('hidden', !sending);
  if (sending) {
    const c = studioMail.sending;
    const done = (c.sent_count || 0) + (c.failed_count || 0);
    document.getElementById('studio-mail-progress-label').textContent = `Sending “${c.subject}”… keep this page open`;
    document.getElementById('studio-mail-progress-num').textContent = `${fmtCount(done)} of ${fmtCount(c.recipients)}`;
    document.getElementById('studio-mail-progress-bar').style.width = `${c.recipients ? Math.min(100, done / c.recipients * 100) : 0}%`;
  }

  const list = st?.campaigns || [], people = (c) => c.status === 'sent' && !c.failed_count ? fmtCount(c.sent_count) : `${fmtCount(c.sent_count)} of ${fmtCount(c.recipients)}`;
  document.getElementById('studio-mail-history').innerHTML = !list.length
    ? `<p class="py-2 fx-muted">${studioMail.loading ? 'Loading…' : 'Nothing sent yet. Your first email will show here.'}</p>`
    : `<ul class="divide-y divide-slate-100 dark:divide-slate-800">${list.map(c => `<li class="flex items-center justify-between gap-3 py-2.5"><span class="min-w-0"><span class="block font-medium text-slate-800 dark:text-slate-100 truncate">${escapeHtml(c.subject)}</span>
        <span class="block fx-muted">${escapeHtml(fmtWhen(c.created_at))} · ${people(c)} ${c.recipients === 1 ? 'person' : 'people'}${c.failed_count ? ` · ${fmtCount(c.failed_count)} couldn’t be delivered` : ''}${c.sent_by_email && c.sent_by_email !== st.testTo ? ` · by ${escapeHtml(c.sent_by_email)}` : ''}</span>
        ${c.last_error && c.status !== 'sent' ? `<span class="block text-rose-600 dark:text-rose-400">${escapeHtml(c.last_error)}</span>` : ''}</span>
        ${c.status === 'sent' ? '' : c.status === 'paused' && !sending ? `<button type="button" data-mail-resume="${escapeHtml(c.id)}" class="fx-chip shrink-0">Finish sending</button>` : '<span class="shrink-0 fx-muted">Sending…</span>'}</li>`).join('')}</ul>`;
}

// On the way out, links back to Folio get an ending that says they came from an email, so Retention can tell what brings members back
// (24-visits.js). The draft stays as it was written.
function fromMail(url) {
  let to; try { to = new URL(url); } catch { return url; }
  if (to.hostname.replace(/^www\./, '') !== SHARE_SITE) return url;
  const [page, hash] = to.href.split('#'), mark = (s) => `${s}${s.includes('?') ? '&' : '?'}from=email`;
  return hash ? `${page}#${mark(hash)}` : mark(page);
}
const mailOut = (d) => ({ ...d, body: d.body.replace(/\]\((https?:[^)\s]+)\)/g, (all, url) => `](${fromMail(url)})`), ctaUrl: fromMail(d.ctaUrl) });

async function sendMailTest() {
  const d = readyMail(); if (!d) return;
  studioMail.busy = 'test'; setMailMsg(''); renderStudioMail();
  try {
    const out = await newsletterCall('test', mailOut(d));
    setMailMsg(`Test sent to ${out.sentTo}. Look for it in your inbox.`, 'ok');
  } catch (err) { setMailMsg(err.message, 'error'); }
  studioMail.busy = ''; renderStudioMail();
}

function askToSend() {
  const d = readyMail(); if (!d) return;
  const n = studioMail.status?.audience || 0;
  document.getElementById('studio-mail-confirm-text').innerHTML = `Send <strong>“${escapeHtml(d.subject)}”</strong> to <strong>${fmtCount(n)} subscriber${n === 1 ? '' : 's'}</strong>? You can’t take it back once it’s out.`;
  studioMail.confirming = true; setMailMsg(''); renderStudioMail();
  document.getElementById('btn-mail-confirm').focus();
}

async function sendMailNow() {
  const d = readyMail(); if (!d) { studioMail.confirming = false; return renderStudioMail(); }
  studioMail.confirming = false; studioMail.busy = 'send'; renderStudioMail();
  try {
    const out = await newsletterCall('send', { ...mailOut(d), confirm: studioMail.status?.audience || 0 });
    studioMail.busy = '';
    await followCampaign(out);
  } catch (err) {
    studioMail.busy = '';
    if (err.data?.audience != null && studioMail.status) studioMail.status.audience = err.data.audience;
    setMailMsg(err.message, 'error');
    renderStudioMail();
  }
}

// Keep calling "continue" until every subscriber has the email (the server sends a few hundred per call).
async function followCampaign(out) {
  let result = out;
  studioMail.sending = result.campaign;
  renderStudioMail();
  while (result && !result.done && !result.stuck) {
    await new Promise(r => setTimeout(r, result.busy ? 4000 : 300));
    try { result = await newsletterCall('continue', { campaignId: studioMail.sending.id }); }
    catch (err) { setMailMsg(`${err.message} Sending is paused. Press “Finish sending” below to carry on.`, 'error'); result = null; break; }
    if (result.campaign) studioMail.sending = result.campaign;
    renderStudioMail();
  }
  const c = studioMail.sending;
  studioMail.sending = null;
  if (result?.done) {
    setMailMsg(`Sent to ${fmtCount(c.sent_count)} subscriber${c.sent_count === 1 ? '' : 's'}${c.failed_count ? ` (${fmtCount(c.failed_count)} couldn't be delivered)` : ''}.`, 'ok');
    window.showToast('Your email is out.');
    if (mailDraft().subject.replace(/\s+/g, ' ') === c.subject) { fillMail(null); saveMailDraft(); }   // another draft in progress stays
  } else if (result?.stuck) {
    setMailMsg(`Sending is paused: ${c.last_error || 'the email service refused the request'}. Fix it, then press “Finish sending”.`, 'error');
  }
  loadStudioMail();
  if (studioAudit.list) loadStudioAudit();
}

function continueCampaign(c) {
  setMailMsg('');
  followCampaign({ campaign: c, done: false });
}
