// Folio service worker: shows trade alerts as phone/desktop notifications.
// It deliberately does not cache pages, so every visit gets the latest site from GitHub Pages.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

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
  const target = new URL(event.notification.data?.url || '/#/alerts', self.location.origin).href;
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
