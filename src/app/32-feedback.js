// =========================================================================
// "TELL US WHAT'S CONFUSING": one short message from any page, read in Studio (send_feedback, admin_feedback)
// =========================================================================
const feedback = { busy: false, from: '', data: null, at: 0, missing: false };
const fbEl = (id) => document.getElementById(`feedback-${id}`);

// text: a first draft of the message, unless they have already typed one.
window.openFeedback = (text = '') => {
  // The first page and setup have no address of their own, so they are named.
  feedback.from = `/${['welcome', 'setup'].find(id => document.getElementById(id).getClientRects().length) || routeFor(state.activeTab).slice(2)}`;
  fbEl('form').classList.remove('hidden'); fbEl('sent').classList.add('hidden'); fbEl('msg').textContent = '';
  fbEl('who').textContent = accountPlan.user ? `We’ll see ${accountPlan.username ? `@${accountPlan.username}` : 'your account'} and the page you’re on.` : 'We’ll see which page you’re on, but not who you are.';
  if (text && !fbEl('body').value.trim()) fbEl('body').value = text;
  fbEl('modal').classList.remove('hidden');
};
const closeFeedback = () => fbEl('modal').classList.add('hidden');   // what was typed stays for next time
document.addEventListener('click', (e) => { if (e.target.closest('[data-feedback]')) window.openFeedback(); });
fbEl('modal').addEventListener('click', (e) => { if (e.target.id === 'feedback-modal' || e.target.closest('[data-feedback-close]')) closeFeedback(); });
fbEl('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = fbEl('body'), send = fbEl('send'), say = (t) => { fbEl('msg').textContent = t; };
  if (feedback.busy) return;
  if (body.value.trim().length < 3) { say('Write a few words first.'); body.focus(); return; }
  feedback.busy = true; send.disabled = true; send.textContent = 'Sending…'; say('');
  const { error } = await Promise.resolve(supabaseClient?.rpc('send_feedback', { p_body: body.value.trim(), p_page: feedback.from, p_device: deviceKind() })).then(r => r || { error: {} }, () => ({ error: {} }));
  feedback.busy = false; send.disabled = false; send.textContent = 'Send';
  if (error) return say(error.code === 'P0001' && error.hint ? error.hint : 'That didn’t send. Your message is still here, so please try again in a few minutes.');
  body.value = '';
  const has = myBadges.earned.bug_hunter;
  fbEl('sent').innerHTML = `${fooPic('hello')}<h3>Thank you!</h3><p>Your message is with the Folio team.</p>${accountPlan.user ? `<p class="fb-badge">${badgeArt('bug_hunter', { size: 34 })}<span>If it leads to a fix, you’ll earn ${has ? 'another level of Bug Hunter' : 'the Bug Hunter badge'}.</span></p>` : ''}<button type="button" data-feedback-close class="btn btn-main">Done</button>`;
  fbEl('form').classList.add('hidden'); fbEl('sent').classList.remove('hidden');
  fbEl('sent').querySelector('button').focus();
});

// Admins see how many messages are waiting, next to Studio.
function setFeedback(data) {
  if (data) Object.assign(feedback, { data, at: Date.now() });
  const n = Number(feedback.data?.open) || 0;
  document.querySelectorAll('[data-fb-open]').forEach(el => { el.textContent = fmtCount(n); el.classList.toggle('hidden', !n); });
}
async function loadFeedback(force = false) {
  if (!accountPlan.isAdmin || !supabaseClient || (!force && Date.now() - feedback.at < 120e3)) return;
  feedback.at = Date.now();
  const { data, error } = await supabaseClient.rpc('admin_feedback').then(r => r, (e) => ({ error: e }));
  feedback.missing = error?.code === 'PGRST202';
  setFeedback(data);
}
