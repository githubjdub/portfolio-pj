// ---- Phone and desktop notifications (Web Push through sw.js; on iPhone, after "Add to Home Screen") ----
window.folioPush = (() => {
  const P = { status: 'checking', busy: false, msg: '' };
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  const canRegister = () => location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  let reg = null;
  const b64ToBytes = (b64) => { const s = atob((b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };

  async function init() {
    if (!supported() || !canRegister()) { P.status = isIOS() && !standalone() ? 'ios-install' : 'unsupported'; return draw(); }
    try { reg = await navigator.serviceWorker.register('sw.js'); } catch (err) { console.warn('Service worker:', err); P.status = 'unsupported'; return draw(); }
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'folio-open' && e.data.url) { location.href = e.data.url; }
      if (e.data?.type === 'folio-resubscribe' && P.status === 'on') enable(true);
    });
    await refresh();
  }
  async function refresh() {
    if (!reg) return draw();
    if (Notification.permission === 'denied') P.status = 'denied';
    else P.status = (await reg.pushManager.getSubscription()) ? 'on' : 'off';
    draw();
  }
  async function enable(silent = false) {
    if (!accountPlan.user) return window.openAuthModal('signup');
    if (!window.folioCI.isPro()) { if (!silent) window.showToast('Phone notifications are part of Pro.', 'info', { label: 'See Pro', run: () => window.switchTab('membership') }); return; }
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
      const { error: e2 } = await supabaseClient.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_user_agent: navigator.userAgent.slice(0, 200) });
      if (e2) throw new Error(/10/.test(e2.message) ? 'You can turn on notifications on up to 10 devices. Turn one off first.' : 'Couldn\'t save this device. Try again.');
      P.status = 'on';
      if (!silent) window.showToast('Notifications are on for this device.');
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
      P.status = 'off';
    } catch (err) { P.msg = 'Couldn\'t turn notifications off. Try again.'; }
    finally { P.busy = false; draw(); }
  }
  async function test() {
    if (!reg) return;
    await reg.showNotification('NVDA: insider buy', { body: 'This is how a trade alert looks on this device.', icon: 'icon-192.png', tag: 'folio-test' });
  }

  function draw() {
    const el = document.getElementById('ci-push'); if (!el) return;
    const btn = (id, label, primary) => `<button type="button" data-push="${id}" ${P.busy ? 'disabled' : ''} class="${primary ? 'px-3 py-1.5 rounded-lg font-semibold bg-slate-900 hover:bg-slate-700 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-50' : 'fx-chip'}">${label}</button>`;
    const head = '<div class="flex items-center justify-between gap-2"><h3 class="text-sm font-semibold text-slate-900 dark:text-white">Phone notifications</h3>' + (P.status === 'on' ? '<span class="px-1.5 py-0.5 rounded text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">On for this device</span>' : '') + '</div>';
    const steps = (items) => `<ol class="list-decimal pl-4 space-y-1 fx-muted">${items.map(s => `<li>${s}</li>`).join('')}</ol>`;
    let body;
    if (P.status !== 'on' && !window.folioCI?.isPro()) body = `<p class="fx-muted">Phone notifications for trade alerts are part of Pro. On Free, trades in your stocks still show on this page and in your feed.</p><div>${btn('pro', 'See Pro', true)}</div>`;
    else if (P.status === 'ios-install') body = `<p class="fx-muted">On iPhone and iPad, notifications work once Folio is on your Home Screen (iOS 16.4 or later):</p>${steps(['Open folioanalyzer.com in Safari.', 'Tap the Share button, then <b>Add to Home Screen</b>.', 'Open Folio from your Home Screen, come back here and tap <b>Turn on notifications</b>.'])}`;
    else if (P.status === 'unsupported') body = '<p class="fx-muted">This browser can\'t show notifications. Try Chrome, Edge, Firefox or Safari, or add Folio to your phone\'s home screen.</p>';
    else if (P.status === 'denied') body = '<p class="fx-muted">Notifications are blocked for Folio in this browser. Allow them in your browser or phone settings for folioanalyzer.com, then come back.</p>';
    else if (P.status === 'checking') body = '<p class="fx-muted">Checking this device…</p>';
    else if (P.status === 'on') body = `<p class="fx-muted">You'll get a notification here whenever a stock or member you watch shows up in a new filing. They also appear in Alerts.</p><div class="flex flex-wrap gap-2">${btn('test', 'Send a test')}${btn('off', 'Turn off on this device')}</div>`;
    else body = `<p class="fx-muted">Get trade alerts on this device the moment a new filing comes in.${isIOS() ? '' : ' On a phone, add Folio to your home screen for an app-like experience.'}</p><div>${btn('on', P.busy ? 'Turning on…' : 'Turn on notifications', true)}</div>`;
    el.innerHTML = head + body + (P.msg ? `<p class="text-rose-600 dark:text-rose-400">${escapeHtml(P.msg)}</p>` : '') + '<p class="text-[11px] fx-muted">Text messages aren\'t offered: push notifications are free, instant and need no phone number.</p>';
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-push]'); if (!b) return;
    ({ on: () => enable(), off: disable, test, pro: () => window.switchTab('membership') })[b.dataset.push]?.();
  });
  // New alerts may have arrived by push while the page was in the background.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && accountPlan.user) window.folioCI.refreshAlerts(); });
  setInterval(() => { if (document.visibilityState === 'visible' && accountPlan.user) window.folioCI.loadAlerts(); }, 5 * 60_000);
  return { init, draw, refresh, enable };
})();
