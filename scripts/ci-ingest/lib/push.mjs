// Sends alerts to members' phones and browsers with the Web Push standard (VAPID).
import webpush from 'web-push';

export function pushSender({ publicKey, privateKey, subject }) {
  if (!publicKey || !privateKey) return null;
  webpush.setVapidDetails(subject || 'https://folioanalyzer.com', publicKey, privateKey);
  /** Returns 'ok', 'gone' (the subscription no longer exists) or 'failed'. */
  return async (sub, payload) => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 6 * 3600, urgency: 'normal', topic: payload.tag?.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, '') || undefined });
      return 'ok';
    } catch (e) {
      return e.statusCode === 404 || e.statusCode === 410 ? 'gone' : 'failed';
    }
  };
}

/** Groups new alerts per member and sends one notification each (a summary when several arrive at once). */
export function buildPushes(alerts) {
  const byUser = new Map();
  for (const a of alerts) (byUser.get(a.user_id) || byUser.set(a.user_id, []).get(a.user_id)).push(a);
  const kind = (list) => ['Congress', 'insider'].find(k => list.every(a => a.source === k.toLowerCase())) || 'Congress & insider';
  return [...byUser.entries()].map(([user, list]) => list.length === 1
    ? { user, payload: { title: list[0].title, body: list[0].body, url: list[0].url || (list[0].ticker ? `/#/congress-insiders?t=${encodeURIComponent(list[0].ticker)}` : '/#/alerts'), tag: `ci-${list[0].alert_id}` } }
    : { user, payload: { title: list.every(a => a.url === '/#/feed') ? `${list.length} updates from people you follow` : `${list.length} new ${kind(list)} trades`, body: list.slice(0, 3).map(a => a.title).join(' · ') + (list.length > 3 ? ' …' : ''), url: list.every(a => a.url === '/#/feed') ? '/#/feed' : '/#/alerts', tag: `ci-batch-${list[0].alert_id}` } });
}
