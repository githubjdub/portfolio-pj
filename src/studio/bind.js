// Buttons and forms on the Studio page. Runs once, when this file loads.
(function bindStudio() {
  document.querySelectorAll('[data-studio-days]').forEach(b => b.addEventListener('click', () => {
    studioDays = Number(b.dataset.studioDays); studioError = ''; studioTraffic.range = `${studioDays}d`; // one choice for the whole page
    renderStudio();
  }));
  document.getElementById('btn-studio-refresh').addEventListener('click', refreshStudio);
  document.getElementById('panel-studio').addEventListener('click', (e) => { const area = e.target.closest('[data-studio-area]')?.dataset.studioArea; if (area) openStudioArea(area); if (e.target.closest('[data-studio-profile]')) { window.switchTab('profile'); window.scrollTo(0, 0); } });
  document.getElementById('studio-audit').addEventListener('toggle', renderStudioAudit);
  // Email writer
  const mail = document.getElementById('studio-mail-form'), body = document.getElementById('mail-body'), own = (el) => { const mine = !el.querySelector('[data-mail-goes]').value; el.querySelector('[data-mail-own]').classList.toggle('hidden', !mine); return mine; };
  mail.addEventListener('submit', (e) => e.preventDefault());
  mail.addEventListener('input', (e) => {
    const t = e.target, cta = t.closest('#mail-cta'), picked = t.matches('[data-mail-goes]');
    if (picked && own(t.closest('.me-pop'))) t.closest('.me-pop').querySelector('[data-mail-url]').focus();
    if (t.closest('#mail-link')) return setMailMsg('');
    if (t === body) mailTyped();
    if (cta) { studioMail.cta = { label: cta.querySelector('[data-mail-label]').value.trim(), url: mailGoesTo(cta) }; cta.querySelector('.me-cta').textContent = studioMail.cta.label || 'Button'; }
    mailChanged();
  });
  mail.addEventListener('mousedown', (e) => { if (e.target.closest('[data-mail-fmt]')) e.preventDefault(); });   // the text stays selected
  mail.addEventListener('click', (e) => {
    const { mailFmt, mailStart, mailCta, mailLink } = e.target.closest('button')?.dataset || {};
    if (mailFmt) mailFormat(mailFmt);
    else if (mailStart) startMail(mailStart);
    else if (mailLink) setMailLink(mailLink);
    else if (e.target.closest('#mail-title')) document.getElementById('mail-subject').focus();
    else if (mailCta) {
      const c = studioMail.cta, open = mailCta === 'open' && !document.querySelector('#mail-cta .me-pop');
      if (open && !c.label) studioMail.cta = { label: 'Open Folio', url: mailPage('top-holdings') };
      if (mailCta === 'off' || (!open && !c.label)) studioMail.cta = { label: '', url: '' };
      if (mailCta === 'done' && c.label && !c.url) { setMailMsg('That address doesn’t look right.', 'error'); return document.querySelector('#mail-cta [data-mail-url]').focus(); }
      paintMailButton(open); mailChanged();
    }
  });
  mail.addEventListener('keydown', (e) => {
    const inPop = e.target.closest('.me-pop'); if (e.key === 'Escape' && inPop?.id === 'mail-link') { e.stopPropagation(); setMailLink('close'); }
    if (e.key === 'Enter' && e.target.matches('.me-pop input')) { e.preventDefault(); inPop.querySelector('.btn-main').click(); }
    if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && e.target === body) { e.preventDefault(); e.stopPropagation(); openMailLink(); }
  });
  body.addEventListener('focus', () => mailDo('defaultParagraphSeparator', 'p'));
  body.addEventListener('blur', () => { mailSettle(); saveMailDraft(); });
  body.addEventListener('paste', mailPaste); body.addEventListener('drop', (e) => e.preventDefault());
  document.addEventListener('selectionchange', () => { if (document.activeElement === body) mailCursor(); });
  document.getElementById('btn-mail-test').addEventListener('click', sendMailTest);
  document.getElementById('btn-mail-send').addEventListener('click', askToSend);
  document.getElementById('btn-mail-cancel').addEventListener('click', () => { studioMail.confirming = false; renderStudioMail(); });
  document.getElementById('btn-mail-confirm').addEventListener('click', sendMailNow);
  document.getElementById('studio-recap').addEventListener('click', (e) => { if (e.target.closest('[data-recap-example]')) sendRecapExample(); });
  document.getElementById('studio-mail-history').addEventListener('click', (e) => {
    const id = e.target.closest('[data-mail-resume]')?.dataset.mailResume;
    const c = id && studioMail.status?.campaigns?.find(x => x.id === id);
    if (c && !studioMail.sending) continueCampaign(c);
  });
  document.getElementById('studio-audit-filters').addEventListener('submit', (e) => {
    e.preventDefault();
    Object.assign(studioAudit, { admin: document.getElementById('studio-audit-admin').value, kind: document.getElementById('studio-audit-kind').value, q: document.getElementById('studio-audit-q').value.trim(), page: 0 });
    loadStudioAudit();
  });
  ['studio-audit-admin', 'studio-audit-kind'].forEach(id => document.getElementById(id).addEventListener('change', () => document.getElementById('studio-audit-filters').requestSubmit()));
  document.getElementById('studio-audit').addEventListener('click', (e) => {
    const open = e.target.closest('[data-open-user]')?.dataset.openUser;
    if (open) return openStudioUser(open);
    const step = e.target.closest('[data-audit-page]')?.dataset.auditPage;
    if (step) { studioAudit.page = Math.max(0, studioAudit.page + Number(step)); loadStudioAudit(); }
  });
  document.getElementById('btn-studio-export').addEventListener('click', exportSubscribers);
  document.getElementById('btn-studio-me').addEventListener('click', () => { if (accountPlan.user?.id) openStudioUser(accountPlan.user.id); });
  document.getElementById('btn-studio-flagged').addEventListener('click', () => { studioUser = null; studioUsers.flagged = true; loadStudioUsers(); });
  document.getElementById('studio-user-search').addEventListener('submit', (e) => {
    e.preventDefault();
    studioUsers.q = document.getElementById('studio-user-q').value.trim(); studioUsers.page = 0; studioUsers.flagged = false;
    loadStudioUsers();
  });
  document.getElementById('studio-users').addEventListener('click', (e) => {
    const open = e.target.closest('[data-open-user]')?.dataset.openUser;
    if (open) return openStudioUser(open);
    if (e.target.closest('[data-user-flagged="off"]')) { studioUsers.flagged = false; studioUsers.page = 0; return loadStudioUsers(); }
    const step = e.target.closest('[data-user-page]')?.dataset.userPage;
    if (step) { studioUsers.page = Math.max(0, studioUsers.page + Number(step)); return loadStudioUsers(); }
    if (e.target.closest('[data-user-back]')) {
      if (studioUser?.dirty && !window.confirm('Leave without saving your changes to this portfolio?')) return;
      studioUser = null; return renderStudioUsers();
    }
    const rm = e.target.closest('[data-tx-remove]')?.dataset.txRemove;
    if (rm != null && studioUser) { studioUser.draft.splice(Number(rm), 1); studioUser.dirty = true; return renderStudioUserDetail(); }
    const actEl = e.target.closest('[data-user-act]');
    if (actEl) studioUserAction(actEl.dataset.userAct, actEl);
  });
  document.getElementById('studio-users').addEventListener('change', (e) => {
    if (e.target.id === 'studio-promo-len') { document.getElementById('studio-promo-date-wrap').classList.toggle('hidden', e.target.value !== 'date'); return; }
    if (e.target.id !== 'studio-user-pf' || !studioUser) return;
    if (studioUser.dirty && !window.confirm('Switch portfolios without saving your changes to this one?')) { e.target.value = studioUser.data.portfolioId; return; }
    openStudioUser(studioUser.id, e.target.value);
  });
  // Edit trades in place without redrawing the table on every keystroke.
  document.getElementById('studio-users').addEventListener('input', (e) => {
    const i = e.target.dataset.tx, f = e.target.dataset.f;
    if (e.target.id === 'studio-user-note' && studioUser) { studioUser.note = e.target.value; return; }
    if (i == null || !studioUser?.draft[i]) return;
    const v = e.target.value;
    studioUser.draft[i][f] = f === 'shares' || f === 'price' ? (v === '' ? '' : Number(v)) : f === 'ticker' ? v.toUpperCase() : (f === 'account' && !v ? undefined : v);
    if (!studioUser.dirty) { studioUser.dirty = true; document.querySelector('[data-user-act="save"]').disabled = false; }
  });
  document.getElementById('studio-held').addEventListener('click', (e) => { const sym = e.target.closest('[data-studio-sym]')?.dataset.studioSym; if (sym) window.openStock(sym); });
  const trafficEl = document.getElementById('studio-traffic');
  trafficEl.addEventListener('click', (e) => {
    const metric = e.target.closest('[data-traffic-metric]')?.dataset.trafficMetric;
    if (metric) { studioTraffic.metric = metric; renderStudioTraffic(); }
  });
  trafficEl.addEventListener('change', (e) => {
    if (e.target.id === 'studio-traffic-place') { studioTraffic.place = e.target.value; studioTraffic.drawn = ''; return renderStudioTraffic(); }
    if (e.target.id === 'studio-traffic-range') {
      studioTraffic.range = e.target.value;
      if (e.target.value === 'custom' && !studioTraffic.from) {
        const iso = (dt) => new Date(dt - dt.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
        studioTraffic.to = iso(new Date()); studioTraffic.from = iso(new Date(Date.now() - 13 * 86_400_000));
      }
      studioTraffic.drawn = ''; return renderStudioTraffic();
    }
    if (e.target.id === 'studio-traffic-from' || e.target.id === 'studio-traffic-to') {
      const from = document.getElementById('studio-traffic-from').value, to = document.getElementById('studio-traffic-to').value;
      if (!from || !to) return;
      [studioTraffic.from, studioTraffic.to] = from <= to ? [from, to] : [to, from];
      e.target.blur(); studioTraffic.drawn = ''; renderStudioTraffic();
    }
  });
  document.getElementById('studio-geo').addEventListener('click', (e) => {
    const scope = e.target.closest('[data-geo-scope]')?.dataset.geoScope;
    if (scope) { studioGeo.scope = scope; return renderStudioGeo(); }
    const metric = e.target.closest('[data-geo-metric]')?.dataset.geoMetric;
    if (metric) { studioGeo.metric = metric; return renderStudioGeo(); }
    const cc = e.target.closest('[data-geo-cc]')?.dataset.geoCc;
    if (cc) { studioGeo.selected[studioGeo.scope] = cc; renderStudioGeo(); }
  });
  const promosEl = document.getElementById('studio-promos');
  promosEl.addEventListener('submit', (e) => { if (e.target.id === 'studio-promo-form') { e.preventDefault(); createStudioPromo(e.target); } });
  promosEl.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-promo-copy]')?.dataset.promoCopy;
    if (copy) {
      try { await navigator.clipboard.writeText(promoLink(copy)); window.showToast('Link copied. Anyone who opens it can redeem the code.'); }
      catch { window.prompt('Copy this link:', promoLink(copy)); }
      return;
    }
    const btn = e.target.closest('[data-promo-toggle]');
    if (!btn) return;
    const code = btn.dataset.promoToggle, active = btn.dataset.active !== 'true';
    btn.disabled = true;
    try { await adminCall('set_promo_code', { code, active }); const c = studioPromos.list.find(x => x.code === code); if (c) c.active = active; studioPromos.msg = ''; }
    catch (err) { studioPromos.msg = err.message; studioPromos.tone = 'error'; }
    renderStudioPromos();
  });
})();
