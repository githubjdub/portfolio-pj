// ---- Studio: email subscribers (newsletter edge function renders, tests and sends) ----
const NEWSLETTER_URL = `${SUPABASE_URL}/functions/v1/newsletter`;
const MAIL_DRAFT_KEY = 'folio-newsletter-draft';
const MAIL_FIELDS = { subject: 'mail-subject', preheader: 'mail-preheader', body: 'mail-body', ctaLabel: 'mail-cta-label', ctaUrl: 'mail-cta-url' };
let studioMail = { status: null, loading: false, error: '', busy: '', confirming: false, previewTimer: 0, previewSeq: 0, sending: null };

async function newsletterCall(action, payload = {}) {
  const session = (await supabaseClient.auth.getSession()).data.session;
  if (!session) throw new Error('Sign in again.');
  let res;
  try {
    res = await fetch(NEWSLETTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_KEY },
      body: JSON.stringify({ action, ...payload })
    });
  } catch { throw new Error("Couldn't reach the email tools. Deploy the newsletter function: supabase functions deploy newsletter"); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(out.error || (res.status === 404 ? 'Deploy the newsletter function first: supabase functions deploy newsletter' : `Request failed (${res.status}).`)); e.data = out; throw e; }
  return out;
}

const mailDraft = () => Object.fromEntries(Object.entries(MAIL_FIELDS).map(([k, id]) => [k, document.getElementById(id).value]));
function saveMailDraft() { try { localStorage.setItem(MAIL_DRAFT_KEY, JSON.stringify(mailDraft())); } catch (_) {} }
function restoreMailDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(MAIL_DRAFT_KEY) || 'null'); } catch (_) {}
  Object.entries(MAIL_FIELDS).forEach(([k, id]) => { document.getElementById(id).value = typeof d?.[k] === 'string' ? d[k] : ''; });
}

function setMailMsg(text, tone = 'muted') {
  const el = document.getElementById('studio-mail-msg');
  el.textContent = text || '';
  el.className = `min-h-[1rem] ${tone === 'error' ? 'text-rose-600 dark:text-rose-400' : tone === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'fx-muted'}`;
}

// Same checks the server makes, so mistakes show before a round trip.
function mailProblem(d) {
  if (!d.subject.trim()) return 'Add a subject line.';
  if (!d.body.trim()) return 'Write the message first.';
  if (d.ctaLabel.trim() && !/^(https?:\/\/|mailto:)\S+$/i.test(d.ctaUrl.trim())) return 'The button link must start with https://';
  return '';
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
  const wrap = document.getElementById('studio-mail');
  wrap.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  const fold = wrap.querySelector('details');
  if (!wrap.dataset.ready) {
    wrap.dataset.ready = '1'; restoreMailDraft();
    fold.addEventListener('toggle', () => { if (fold.open && !wrap.dataset.seen) { wrap.dataset.seen = '1'; schedulePreview(0); } });   // the preview is drawn by the server, so only once it's wanted
  }
  if (studioMail.sending) fold.open = true;
  if (studioMail.status === null && !studioMail.loading && !studioMail.error) { loadStudioMail(); return; }
  const st = studioMail.status;
  const n = st?.audience ?? null;
  document.getElementById('studio-mail-audience').textContent = n == null ? (studioMail.loading ? 'Loading…' : 'Write to everyone who asked for updates.') : `${fmtCount(n)} subscriber${n === 1 ? '' : 's'} with a confirmed email`;
  const last = st?.campaigns?.[0], paused = st?.campaigns?.some(c => c.status === 'paused');
  document.getElementById('studio-mail-last').textContent = `${paused ? ' · one is paused' : last ? ` · last one ${timeAgo(last.created_at)}` : ''}${Object.values(mailDraft()).some(v => v.trim()) ? ' · draft saved' : ''}`;
  const problems = [...(studioMail.error ? [studioMail.error] : []), ...(st?.problems || [])];
  const pb = document.getElementById('studio-mail-problems');
  pb.classList.toggle('hidden', !problems.length);
  pb.innerHTML = problems.length ? `<p class="font-semibold mb-1">Before you can send</p><ul class="list-disc pl-4 space-y-0.5">${problems.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul><p class="mt-1.5 opacity-80">Set secrets with <code>npx supabase secrets set NAME=value</code>, then press Refresh.</p>` : '';
  const d = mailDraft();
  document.getElementById('mail-subject-count').textContent = `${d.subject.length}/150`;
  const sending = Boolean(studioMail.sending);
  const sendBtn = document.getElementById('btn-mail-send');
  sendBtn.textContent = n ? `Send to ${fmtCount(n)} subscriber${n === 1 ? '' : 's'}` : 'Send to subscribers';
  sendBtn.disabled = sending || Boolean(studioMail.busy) || !n || Boolean(st?.problems?.length);
  document.getElementById('btn-mail-test').disabled = sending || Boolean(studioMail.busy);
  document.getElementById('btn-mail-test').textContent = studioMail.busy === 'test' ? 'Sending test…' : 'Send test to me';
  document.getElementById('studio-mail-confirm').classList.toggle('hidden', !studioMail.confirming || sending);
  document.getElementById('studio-mail-actions').classList.toggle('hidden', studioMail.confirming && !sending);
  document.querySelectorAll('#studio-mail-form input, #studio-mail-form textarea, [data-mail-fmt]').forEach(el => { el.disabled = sending; });
  document.getElementById('studio-mail-inbox').textContent = `From ${st?.from || 'Folio Team'}${st?.testTo ? ` · tests go to ${st.testTo}` : ''}`;

  const prog = document.getElementById('studio-mail-progress');
  prog.classList.toggle('hidden', !sending);
  if (sending) {
    const c = studioMail.sending;
    const done = (c.sent_count || 0) + (c.failed_count || 0);
    document.getElementById('studio-mail-progress-label').textContent = `Sending “${c.subject}”… keep this page open`;
    document.getElementById('studio-mail-progress-num').textContent = `${fmtCount(done)} of ${fmtCount(c.recipients)}`;
    document.getElementById('studio-mail-progress-bar').style.width = `${c.recipients ? Math.min(100, done / c.recipients * 100) : 0}%`;
  }

  const list = st?.campaigns || [];
  const statusChip = (c) => c.status === 'sent'
    ? '<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">Sent</span>'
    : c.status === 'paused'
      ? '<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">Paused</span>'
      : '<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">Sending</span>';
  document.getElementById('studio-mail-history').innerHTML = !list.length
    ? `<p class="py-4 text-center fx-muted">${studioMail.loading ? 'Loading…' : 'Nothing sent yet. Your first newsletter will show here.'}</p>`
    : `<div class="overflow-x-auto"><table class="w-full min-w-[560px]"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">Subject</th><th scope="col" class="pb-2 font-medium">Sent</th><th scope="col" class="pb-2 font-medium">By</th><th scope="col" class="pb-2 font-medium text-right">Delivered</th><th scope="col" class="pb-2 font-medium text-right">Status</th></tr></thead><tbody>
      ${list.map(c => `<tr class="border-t border-slate-100 dark:border-slate-800/80 align-top">
        <td class="py-2 pr-3 text-slate-800 dark:text-slate-100 max-w-[280px] truncate" title="${escapeHtml(c.subject)}">${escapeHtml(c.subject)}${c.last_error && c.status !== 'sent' ? `<div class="text-rose-600 dark:text-rose-400 whitespace-normal">${escapeHtml(c.last_error)}</div>` : ''}</td>
        <td class="py-2 pr-3 fx-muted whitespace-nowrap">${escapeHtml(fmtWhen(c.created_at))}</td>
        <td class="py-2 pr-3 fx-muted truncate max-w-[180px]">${escapeHtml(c.sent_by_email || '—')}</td>
        <td class="py-2 pr-3 font-mono text-right whitespace-nowrap">${fmtCount(c.sent_count)} / ${fmtCount(c.recipients)}${c.failed_count ? ` <span class="text-rose-600 dark:text-rose-400">· ${fmtCount(c.failed_count)} failed</span>` : ''}</td>
        <td class="py-2 text-right whitespace-nowrap">${statusChip(c)}${c.status === 'paused' && !sending ? ` <button type="button" data-mail-resume="${escapeHtml(c.id)}" class="fx-chip ml-1">Resume</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

function schedulePreview(delay = 500) {
  clearTimeout(studioMail.previewTimer);
  studioMail.previewTimer = setTimeout(renderMailPreview, delay);
}

async function renderMailPreview() {
  const d = mailDraft();
  const frame = document.getElementById('studio-mail-preview');
  const note = document.getElementById('studio-mail-preview-note');
  const seq = ++studioMail.previewSeq;
  if (!d.subject.trim() && !d.body.trim()) {
    frame.srcdoc = `<body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;font:13px -apple-system,Segoe UI,sans-serif;color:#64748b;background:#f4f6f9">Start writing and your email appears here.</body>`;
    note.textContent = '';
    return;
  }
  const problem = mailProblem({ ...d, subject: d.subject || ' ', body: d.body || ' ' });
  if (problem) { note.textContent = problem; return; }
  note.textContent = 'Updating preview…';
  try {
    const out = await newsletterCall('preview', { ...d, subject: d.subject.trim() || '(No subject)', body: d.body.trim() || ' ' });
    if (seq !== studioMail.previewSeq) return;
    frame.srcdoc = out.html;
    note.textContent = 'Each reader sees their own first name where you used {{first_name}}.';
  } catch (err) {
    if (seq === studioMail.previewSeq) note.textContent = err.message;
  }
}

function applyMailFormat(kind) {
  const ta = document.getElementById('mail-body');
  const { selectionStart: a, selectionEnd: b, value } = ta;
  const sel = value.slice(a, b);
  const lineStart = value.lastIndexOf('\n', a - 1) + 1;
  const block = (text) => (a > 0 && value[a - 1] !== '\n' ? '\n\n' : (a > 1 && value[a - 2] !== '\n' && a !== 0 ? '\n' : '')) + text + '\n\n';
  let insert, from = a, to = b, cursor = null;
  switch (kind) {
    case 'b': insert = `**${sel || 'bold text'}**`; break;
    case 'i': insert = `*${sel || 'italic text'}*`; break;
    case 'link': insert = `[${sel || 'link text'}](https://)`; cursor = from + insert.length - 1; break;
    case 'name': insert = '{{first_name}}'; break;
    case 'hr': insert = block('---'); break;
    case 'h': from = lineStart; insert = `## ${value.slice(lineStart, b).replace(/^#+\s*/, '') || 'Section heading'}`; break;
    case 'quote': insert = block(`> ${sel || 'A tip or highlight'}`); break;
    case 'ul': insert = sel ? sel.split('\n').map(l => l.replace(/^\s*[-*]\s*/, '- ')).join('\n') : block('- First point\n- Second point'); break;
    default: return;
  }
  ta.focus();
  ta.setRangeText(insert, from, to, 'end');
  if (cursor != null) ta.setSelectionRange(cursor - 8, cursor);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

async function sendMailTest() {
  const d = mailDraft();
  const problem = mailProblem(d);
  if (problem) return setMailMsg(problem, 'error');
  studioMail.busy = 'test'; setMailMsg(''); renderStudioMail();
  try {
    const out = await newsletterCall('test', d);
    setMailMsg(`Test sent to ${out.sentTo}. Check how it looks in your inbox.`, 'ok');
  } catch (err) { setMailMsg(err.message, 'error'); }
  studioMail.busy = ''; renderStudioMail();
}

function askToSend() {
  const d = mailDraft();
  const problem = mailProblem(d);
  if (problem) return setMailMsg(problem, 'error');
  const n = studioMail.status?.audience || 0;
  document.getElementById('studio-mail-confirm-text').innerHTML = `Send <strong>“${escapeHtml(d.subject.trim())}”</strong> to <strong>${fmtCount(n)} subscriber${n === 1 ? '' : 's'}</strong>? Emails can't be recalled once they go out.`;
  studioMail.confirming = true; setMailMsg(''); renderStudioMail();
  document.getElementById('btn-mail-confirm').focus();
}

async function sendMailNow() {
  const d = mailDraft();
  studioMail.confirming = false; studioMail.busy = 'send'; renderStudioMail();
  try {
    const out = await newsletterCall('send', { ...d, confirm: studioMail.status?.audience || 0 });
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
    catch (err) { setMailMsg(`${err.message} Sending paused; press Resume below to carry on.`, 'error'); result = null; break; }
    if (result.campaign) studioMail.sending = result.campaign;
    renderStudioMail();
  }
  const c = studioMail.sending;
  studioMail.sending = null;
  if (result?.done) {
    setMailMsg(`Sent to ${fmtCount(c.sent_count)} subscriber${c.sent_count === 1 ? '' : 's'}${c.failed_count ? ` (${fmtCount(c.failed_count)} couldn't be delivered)` : ''}.`, 'ok');
    window.showToast('Newsletter sent.');
    try { localStorage.removeItem(MAIL_DRAFT_KEY); } catch (_) {}
    restoreMailDraft(); schedulePreview(0);
  } else if (result?.stuck) {
    setMailMsg(`Sending paused: ${c.last_error || 'the email service refused the request'}. Fix it, then press Resume.`, 'error');
  }
  loadStudioMail();
  if (studioAudit.list) loadStudioAudit();
}

function continueCampaign(c) {
  setMailMsg('');
  followCampaign({ campaign: c, done: false });
}
