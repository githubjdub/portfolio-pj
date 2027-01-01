// ---- Studio: admin log (every admin's actions; read through the admin edge function) ----
const AUDIT_LABELS = { view_account: 'Viewed account', edit_portfolio: 'Edited portfolio', set_plan: 'Changed plan', grant_promo: 'Gave free Pro', give_coins: 'Gave Coins', take_back_gift: 'Took back a gift', create_promo_code: 'Created promo code', set_username: 'Changed username', moderate_profile: 'Moderated profile', remove_comment: 'Removed comment', stop_messages: 'Turned off messages', allow_messages: 'Turned messages back on', close_syndicate: 'Closed a syndicate', open_syndicate: 'Opened a syndicate again', delete_user: 'Deleted account', self_delete: 'Deleted their own account', export_subscribers: 'Downloaded subscribers', send_newsletter: 'Sent newsletter' };
const planName = (plan, interval) => plan === 'pro' ? `Pro${interval === 'year' ? ' yearly' : interval === 'month' ? ' monthly' : ''}` : 'Free';
function auditDetail(e) {
  const d = e.detail || {};
  const parts = [];
  if (e.action === 'set_plan') parts.push(`${planName(d.from)} → ${planName(d.to, d.interval)}`);
  if (e.action === 'grant_promo' && d.until) parts.push(`until ${fmtShortDate(d.until)}`);
  if (/^(give_coins|take_back_gift)$/.test(e.action) && d.coins) parts.push(`${fmtCount(d.coins)} Coins`);
  if (e.action === 'create_promo_code' && d.code) parts.push(`${d.code} · ${d.days} days`);
  if (e.action === 'moderate_profile') parts.push([...(d.cleared || []).map(f => ({ bio: 'removed bio', links: 'removed social links' })[f] || 'removed display name'), d.made_private ? 'made private' : ''].filter(Boolean).join(', '));
  if (e.action === 'remove_comment' && d.text) parts.push(`“${d.text}”`);
  if (/_syndicate$/.test(e.action) && d.name) parts.push(d.name);
  if (/^(stop_messages|close_syndicate)$/.test(e.action) && d.reason) parts.push(`reported as ${DM_WHY[d.reason] || d.reason}`);
  if (e.action === 'set_username') parts.push(`${d.from ? `@${d.from}` : 'none'} → @${d.to}`);
  if (e.action === 'edit_portfolio' && d.trades_after != null) parts.push(`${fmtCount(d.trades_before)} → ${fmtCount(d.trades_after)} trades`);
  if (/^(delete_user|self_delete)$/.test(e.action) && d.subscription_canceled) parts.push('subscription canceled');
  if (e.action === 'export_subscribers' && d.count != null) parts.push(`${fmtCount(d.count)} emails`);
  if (e.action === 'send_newsletter') parts.push(`“${d.subject || ''}” to ${fmtCount(d.recipients || 0)} subscribers`);
  if (d.note) parts.push(`“${d.note}”`);
  return parts.join(' · ');
}
const fmtWhen = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); };
let studioAudit = { admin: 'all', kind: '', q: '', page: 0, list: null, total: 0, pageSize: 50, admins: [], me: null, loading: false, error: '' };

async function loadStudioAudit() {
  if (!document.getElementById('studio-audit').open) { studioAudit.list = null; return; } // folded away: read when it's opened
  studioAudit.loading = true; studioAudit.error = '';
  renderStudioAudit();
  try {
    const out = await adminCall('audit', { admin: studioAudit.admin, kind: studioAudit.kind, q: studioAudit.q, page: studioAudit.page });
    Object.assign(studioAudit, { list: out.entries, total: out.total, pageSize: out.pageSize, admins: out.admins || [], me: out.me });
  } catch (err) {
    studioAudit.error = /admin_email/.test(err.message) ? STUDIO_LATER : err.message;
    studioAudit.list = studioAudit.list || [];
  }
  studioAudit.loading = false;
  renderStudioAudit();
}

function renderStudioAudit() {
  const wrap = document.getElementById('studio-audit');
  wrap.classList.toggle('hidden', !accountPlan.isAdmin);
  if (!accountPlan.isAdmin) return;
  if (studioAudit.list === null && !studioAudit.loading && !studioAudit.error) { loadStudioAudit(); return; }
  // Admin filter: "All", "Only me", then every other admin by email.
  const sel = document.getElementById('studio-audit-admin');
  const others = studioAudit.admins.filter(a => a.id !== studioAudit.me);
  sel.innerHTML = `<option value="all">All admins</option><option value="me">Only me</option>${others.map(a => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.email || a.display_name || a.id)}</option>`).join('')}`;
  sel.value = [...sel.options].some(o => o.value === studioAudit.admin) ? studioAudit.admin : 'all';
  const kinds = document.getElementById('studio-audit-kind');
  if (kinds.options.length < 2) kinds.insertAdjacentHTML('beforeend', Object.entries(AUDIT_LABELS).map(([k, t]) => `<option value="${k}">${t}</option>`).join(''));
  kinds.value = studioAudit.kind;

  const list = studioAudit.list || [];
  const who = (e) => e.action === 'self_delete' ? 'A member' : e.admin_id === studioAudit.me ? '<span class="font-semibold text-slate-800 dark:text-slate-100">You</span>' : escapeHtml(e.admin_email || 'Removed admin');
  const target = (e) => {
    if (e.action === 'export_subscribers' || e.action === 'send_newsletter') return '<span class="fx-muted">Newsletter list</span>';
    const email = escapeHtml(e.target_email || '—');
    return e.target_user_id && e.action !== 'delete_user' ? `<button type="button" data-open-user="${escapeHtml(e.target_user_id)}" class="text-left hover:text-slate-900 dark:hover:text-white underline decoration-dotted underline-offset-2 truncate max-w-[220px]">${email}</button>` : `<span class="truncate max-w-[220px]">${email}</span>`;
  };
  document.getElementById('studio-audit-rows').innerHTML = studioAudit.error ? `<p class="py-6 text-center text-rose-600 dark:text-rose-400">${escapeHtml(studioAudit.error)}</p>`
    : studioAudit.loading && !list.length ? '<p class="py-6 text-center fx-muted">Loading the log…</p>'
    : !list.length ? '<p class="py-6 text-center fx-muted">No admin activity matches.</p>'
    : `<div class="overflow-x-auto"><table class="w-full min-w-[640px]"><thead><tr class="text-left fx-muted text-[11px]"><th scope="col" class="pb-2 font-medium">When</th><th scope="col" class="pb-2 font-medium">Admin</th><th scope="col" class="pb-2 font-medium">Action</th><th scope="col" class="pb-2 font-medium">Account</th><th scope="col" class="pb-2 font-medium">Details</th></tr></thead><tbody>
      ${list.map(e => `<tr class="border-t border-slate-100 dark:border-slate-800/80 align-top">
        <td class="py-2 pr-3 fx-muted whitespace-nowrap">${escapeHtml(fmtWhen(e.created_at))}</td>
        <td class="py-2 pr-3 truncate max-w-[200px]">${who(e)}</td>
        <td class="py-2 pr-3 whitespace-nowrap text-slate-800 dark:text-slate-100">${escapeHtml(AUDIT_LABELS[e.action] || e.action)}</td>
        <td class="py-2 pr-3">${target(e)}</td>
        <td class="py-2 fx-muted">${escapeHtml(auditDetail(e) || '—')}</td></tr>`).join('')}</tbody></table></div>`;
  const pages = Math.max(1, Math.ceil(studioAudit.total / studioAudit.pageSize));
  document.getElementById('studio-audit-pager').innerHTML = list.length ? `<span>${fmtCount(studioAudit.total)} entr${studioAudit.total === 1 ? 'y' : 'ies'}</span>
    <span class="flex items-center gap-2"><button type="button" data-audit-page="-1" class="fx-chip" ${studioAudit.page ? '' : 'disabled'}>Previous</button><span>Page ${studioAudit.page + 1} of ${pages}</span><button type="button" data-audit-page="1" class="fx-chip" ${studioAudit.page + 1 < pages ? '' : 'disabled'}>Next</button></span>` : '';
}
