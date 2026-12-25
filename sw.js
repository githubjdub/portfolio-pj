// Folio service worker: keeps the site's files on this device, and shows trade alerts as phone and desktop notifications.
//   * A file with a version in its address (?v=…) never changes, so once here it isn't downloaded again.
//   * The page itself is always asked for first, so every visit gets the latest one. The kept copy only opens when there is
//     no connection or no answer within 4 seconds. Its files are kept with it, so the two always belong together.
//   * Members' data comes from another address and is never kept.
const KEPT = 'folio-1', HOME = '/';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('folio-') && name !== KEPT) await caches.delete(name);
  await self.registration.navigationPreload?.enable();
  await self.clients.claim();
})()));

// A code file says its own version near the top. Just after an update an old address can bring new code: don't keep that.
async function belongs(url, copy) {
  return !/^\/app\/.*\.(js|css)$/.test(url.pathname) || (await copy.text()).slice(0, 400).includes(url.searchParams.get('v'));
}
async function keep(url, copy) {
  try {
    if (!copy.ok || !await belongs(url, copy.clone())) return;
    const box = await caches.open(KEPT); await box.put(url.href, copy);
    // The newest two versions of a file stay: this page's, and the one a tab that is still open may need.
    const same = (await box.keys()).filter(r => new URL(r.url).pathname === url.pathname && new URL(r.url).search);
    for (const r of same.filter(r => r.url !== url.href).slice(0, -1)) await box.delete(r);
  } catch { /* the device is full: the site works without */ }
}
async function file(event, url) {
  const here = await caches.match(url.href);
  if (here) {   // pictures don't say their version, so once a week they are asked for again
    if (Date.now() - Date.parse(here.headers.get('date') || 0) > 7 * 864e5) event.waitUntil(fetch(url.href).then(r => keep(url, r)).catch(() => {}));
    return here;
  }
  const got = await fetch(event.request); event.waitUntil(keep(url, got.clone())); return got;
}
async function home(event) {
  const old = await caches.match(HOME), fresh = (async () => {
    const got = await event.preloadResponse || await fetch(event.request);
    if (got.ok) { const copy = got.clone(); event.waitUntil(caches.open(KEPT).then(box => box.put(HOME, copy)).catch(() => {})); }
    return got;
  })();
  if (!old) return fresh;
  event.waitUntil(fresh.catch(() => {}));
  return Promise.race([fresh.then(r => r.ok ? r : old, () => old), new Promise(done => setTimeout(done, 4000, old))]);
}
self.addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') { if (url.pathname === HOME) event.respondWith(home(event)); return; }
  if (/^\/(app|avatar)\//.test(url.pathname) && url.searchParams.get('v') || /^\/app\/fonts\/.*\.woff2$/.test(url.pathname)) event.respondWith(file(event, url));
});
// The first visit loads before this is running, so the page sends what it used. The browser still has those files at hand.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'folio-keep') return;
  event.waitUntil((async () => {
    for (const href of event.data.files.slice(0, 40)) { const url = new URL(href, self.location.origin); if (url.origin === self.location.origin && !await caches.match(url.href)) await fetch(url.href).then(r => url.pathname === HOME ? caches.open(KEPT).then(b => r.ok && b.put(HOME, r)) : keep(url, r)).catch(() => {}); }
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'Folio', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Folio';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || undefined,
    data: { url: data.url || '/#/alerts' }
  }));
});

// Opening a notification focuses an open Folio tab (or opens one) on the right page.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const page = event.notification.data?.url || '/#/alerts', target = new URL(/[?&]from=/.test(page) ? page : `${page}${page.includes('?') ? '&' : '?'}from=alert`, self.location.origin).href; // tells the page what brought them (24-visits.js)
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = tabs.find(c => new URL(c.url).origin === self.location.origin);
    if (open) { await open.focus(); return open.navigate ? open.navigate(target).catch(() => open.postMessage({ type: 'folio-open', url: target })) : open.postMessage({ type: 'folio-open', url: target }); }
    return self.clients.openWindow(target);
  })());
});

// The subscription can be replaced by the browser; tell open pages so they save the new one.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(tabs => tabs.forEach(c => c.postMessage({ type: 'folio-resubscribe' }))));
});
