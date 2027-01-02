// ---- Phone and desktop notifications (Web Push through sw.js; on iPhone, after "Add to Home Screen") ----
window.folioPush = (() => {
  // only: this device was turned on for the weekly recap and gets nothing else (push_subscriptions.alerts), until trade alerts are turned on here.
  const P = { status: 'checking', busy: false, msg: '', only: false, no: false }, ONLY = 'folio_push_recap', NO = 'folio_push_no';
  function setOnly(only) { P.only = only; try { if (only) localStorage.setItem(ONLY, '1'); else localStorage.removeItem(ONLY); } catch { /* storage is off */ } }
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const canRegister = () => location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  let reg = null;
  const b64ToBytes = (b64) => { const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };

  // Keeps the files this visit used, so the next one doesn't wait for them (see sw.js).
  async function keepFiles() {
    const { active } = await navigator.serviceWorker.ready, used = performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(`${location.origin}/`) && /\/(app|avatar)\/.*(\?v=|\.woff2$)/.test(u));
    active?.postMessage({ type: 'folio-keep', files: ['/', ...new Set(used)] });
  }

  async function init() {
    if ('serviceWorker' in navigator && canRegister()) navigator.serviceWorker.register('sw.js').then(() => setTimeout(() => keepFiles().catch(() => {}), 4000), () => {});
    if (!supported() || !canRegister()) { P.status = isIOS() && !onHomeScreen() ? 'ios-install' : 'unsupported'; return draw(); }
    try { reg = await navigator.serviceWorker.register('sw.js'); } catch (err) { console.warn('Service worker:', err); P.status = 'unsupported'; return draw(); }
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'folio-open' && e.data.url) { location.href = e.data.url; }
      if (e.data?.type === 'folio-resubscribe' && P.status === 'on') enable(true, P.only);
    });
    await refresh();
  }
  async function refresh() {
    if (!reg) return draw();
    if (Notification.permission === 'denied') P.status = 'denied';
    else P.status = (await reg.pushManager.getSubscription()) ? 'on' : 'off';
    try { P.only = P.status === 'on' && Boolean(localStorage.getItem(ONLY)); } catch { /* storage is off */ }
    draw();
  }
  // True once this device is on. only: for the weekly recap and nothing else.
  async function enable(silent = false, only = false) {
    if (!accountPlan.user) return window.openAuthModal('signup');
    if (!reg) return;
    P.busy = true; P.msg = ''; draw();
    try {
      const { data, error } = await supabaseClient.from('public_config').select('value').eq('key', 'vapid_public_key').maybeSingle();
      if (error || !data?.value) throw new Error('Notifications aren\'t switched on for Folio yet. Try again later.');
      if ((await Notification.requestPermission()) !== 'granted') { P.status = Notification.permission === 'denied' ? 'denied' : 'off'; return; }
      let sub = await reg.pushManager.getSubscription();
      const key = b64ToBytes(data.value);
      const sameKey = sub?.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).every((b, i) => b === key[i]);
      if (sub && !sameKey) { await sub.unsubscribe(); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const j = sub.toJSON();
      const { error: e2 } = await supabaseClient.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_user_agent: navigator.userAgent.slice(0, 200), ...(only ? { p_alerts: false } : {}) });
      if (e2) throw new Error(/10/.test(e2.message) ? 'You can turn on notifications on up to 10 devices. Turn one off first.' : 'Couldn\'t save this device. Try again.');
      P.status = 'on'; setOnly(only);
      if (!silent) window.showToast('Notifications are on for this device.');
      return true;
    } catch (err) {
      P.msg = err?.name === 'NotAllowedError' || err?.name === 'AbortError'
        ? 'This browser wouldn\'t allow notifications. Private or incognito windows can\'t receive them; try a normal window or the app on your home screen.'
        : err.message || 'Couldn\'t turn on notifications.';
    } finally { P.busy = false; draw(); }
  }
  async function disable() {
    if (!reg) return;
    P.busy = true; draw();
    try {
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await supabaseClient?.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
      P.status = 'off'; setOnly(false); window.folioRecap.load(true);
    } catch (err) { P.msg = 'Couldn\'t turn notifications off. Try again.'; }
    finally { P.busy = false; draw(); }
  }
  // For the weekly recap: turns this device on too, without trade alerts unless it gets those already. '' when that worked, or why it didn't.
  const CANT = {
    'ios-install': 'On iPhone and iPad, add Folio to your Home Screen first: tap Share, then Add to Home Screen, and open it from there.',
    unsupported: 'This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari.', denied: 'Notifications are blocked for Folio. Allow them in your browser or phone settings, then try again.',
    checking: 'Still checking this device. Try again in a moment.', off: 'Your browser asks for permission first. Choose Allow, then it’s on.'
  };
  async function forRecap() { return await enable(true, P.status !== 'on' || P.only) ? '' : P.msg || CANT[P.status] || CANT.off; }
  // For Home: null when this device gets trade alerts already, can't, or they said not now.
  function offer() {
    try { if (P.no || localStorage.getItem(NO)) return null; } catch { /* storage is off */ }
    const on = P.status === 'ios-install' ? 'install' : P.status === 'off' || (P.status === 'on' && P.only) ? (matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer') : '';
    return on ? { on, busy: P.busy, msg: P.msg } : null;
  }
  function noOffer() { P.no = true; try { localStorage.setItem(NO, '1'); } catch { /* storage is off */ } }
  async function test() {
    if (!reg) return;
    await reg.showNotification('NVDA: new trade', { body: 'This is how a trade alert looks on this device.', icon: 'icon-192.png', tag: 'folio-test' });
  }

  function draw() {
    if (state.activeTab === 'home') { keepFocus(renderFit); drawAlertNotes(); }
    const el = document.getElementById('ci-push'); if (!el) return;
    const btn = (id, label, primary) => `<button type="button" data-push="${id}" ${P.busy ? 'disabled' : ''} class="${primary ? 'btn btn-main' : 'btn'}">${label}</button>`;
    const head = '<div class="flex items-center justify-between gap-2"><h2 class="sec-title">On this device</h2>' + (P.status === 'on' ? '<span class="px-1.5 py-0.5 rounded text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">' + (P.only ? 'Weekly recap only' : 'On') + '</span>' : '') + '</div>';
    const steps = (items) => `<ol class="list-decimal pl-4 space-y-1 fx-muted">${items.map(s => `<li>${s}</li>`).join('')}</ol>`;
    let body;
    if (P.status === 'ios-install') body = `<p class="fx-muted">On iPhone and iPad, notifications work once Folio is on your Home Screen (iOS 16.4 or later):</p>${steps(['Open folioanalyzer.com in Safari.', 'Tap the Share button, then <b>Add to Home Screen</b>.', 'Open Folio from your Home Screen, come back here and tap <b>Turn on notifications</b>.'])}`;
    else if (P.status === 'unsupported') body = '<p class="fx-muted">This browser can\'t show notifications. Try Chrome, Edge, Firefox or Safari, or add Folio to your phone\'s home screen.</p>';
    else if (P.status === 'denied') body = '<p class="fx-muted">Notifications are blocked for Folio in this browser. Allow them in your browser or phone settings for folioanalyzer.com, then come back.</p>';
    else if (P.status === 'checking') body = '<p class="fx-muted">Checking this device…</p>';
    else if (P.status === 'on' && P.only) body = `<p class="fx-muted">Your weekly recap comes to this device. Trades can come here too, as soon as they’re reported.</p><div class="flex flex-wrap gap-2">${btn('on', P.busy ? 'Turning on…' : 'Turn on trade alerts', true)}${btn('off', 'Turn off on this device')}</div>`;
    else if (P.status === 'on') body = `<p class="fx-muted">You get a notification here for ${andMore(['new trades in your stocks', 'news from people you follow', window.folioAsks.on() && 'requests to follow you', window.folioDM.on() && 'messages'].filter(Boolean), 4)}. They’re ${window.folioDM.on() ? 'in Folio' : 'on Home'} too.</p><div class="flex flex-wrap gap-2">${btn('test', 'Send a test')}${btn('off', 'Turn off on this device')}</div>`;
    else body = `<p class="fx-muted">Get a notification here as soon as a new trade is reported.${isIOS() ? '' : ' On a phone, add Folio to your home screen so it opens like an app.'}</p><div>${btn('on', P.busy ? 'Turning on…' : 'Turn on notifications', true)}</div>`;
    el.innerHTML = head + body + (P.msg ? `<p class="text-rose-600 dark:text-rose-400">${escapeHtml(P.msg)}</p>` : '');
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-push]'); if (!b) return;
    ({ on: () => enable(), off: disable, test })[b.dataset.push]?.();
  });
  // New alerts may have arrived by push while the page was in the background.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && accountPlan.user) window.folioCI.refreshAlerts(); });
  setInterval(() => { if (document.visibilityState === 'visible' && accountPlan.user) { window.folioCI.loadAlerts(); window.folioFollowers.load(); } }, 5 * 60_000);
  return { init, draw, refresh, enable, forRecap, offer, noOffer };
})();
