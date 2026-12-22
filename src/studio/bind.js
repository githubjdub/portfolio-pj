// Buttons and forms on the Studio page. Runs once, when this file loads.
(function bindStudio() {
  document.querySelectorAll('[data-studio-days]').forEach(b => b.addEventListener('click', () => { studioDays = Number(b.dataset.studioDays); studioError = ''; renderStudio(); }));
  document.getElementById('btn-studio-refresh').addEventListener('click', () => { loadDataHealth(true); loadStudio(true); loadStudioTraffic(); loadStudioGeo(); loadStudioRecent(); if (PROMO_CODES_ENABLED) loadStudioPromos(); loadStudioUsers(); loadStudioAudit(); loadStudioGifts(); if (!studioMail.sending) loadStudioMail(); });
  // Newsletter composer
  document.getElementById('studio-mail-form').addEventListener('input', () => { saveMailDraft(); setMailMsg(''); renderStudioMail(); schedulePreview(); });
  document.getElementById('studio-mail-form').addEventListener('submit', (e) => e.preventDefault());
  document.querySelectorAll('[data-mail-fmt]').forEach(b => b.addEventListener('click', () => applyMailFormat(b.dataset.mailFmt)));
  document.querySelectorAll('[data-mail-width]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-mail-width]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    document.getElementById('studio-mail-preview').style.maxWidth = b.dataset.mailWidth === 'mobile' ? '375px' : '100%';
  }));
  document.getElementById('btn-mail-test').addEventListener('click', sendMailTest);
  document.getElementById('btn-mail-send').addEventListener('click', askToSend);
  document.getElementById('btn-mail-cancel').addEventListener('click', () => { studioMail.confirming = false; renderStudioMail(); });
  document.getElementById('btn-mail-confirm').addEventListener('click', sendMailNow);
  document.getElementById('btn-mail-clear').addEventListener('click', () => {
    if (!Object.values(mailDraft()).some(v => v.trim()) || window.confirm('Clear this draft?')) {
      try { localStorage.removeItem(MAIL_DRAFT_KEY); } catch (_) {}
      restoreMailDraft(); setMailMsg(''); renderStudioMail(); schedulePreview(0);
    }
  });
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
  document.getElementById('studio-body').addEventListener('click', (e) => { const sym = e.target.closest('[data-studio-sym]')?.dataset.studioSym; if (sym) window.openStock(sym); });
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
