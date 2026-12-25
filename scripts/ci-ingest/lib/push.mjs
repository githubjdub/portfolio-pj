// Sends alerts to members' phones and browsers with the Web Push standard (VAPID).
import webpush from 'web-push';

export function pushSender({ publicKey, privateKey, subject }) {
  if (!publicKey || !privateKey) return null;
  webpush.setVapidDetails(subject || 'https://folioanalyzer.com', publicKey, privateKey);
  /** Returns 'ok', 'gone' (the subscription no longer exists) or 'failed'. ttl: for how many seconds a phone that's off can still get it. */
  return async (sub, payload, ttl = 6 * 3600) => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: ttl, urgency: 'normal', topic: payload.tag?.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, '') || undefined });
      return 'ok';
    } catch (e) {
      return e.statusCode === 404 || e.statusCode === 410 ? 'gone' : 'failed';
    }
  };
}

/** Sends members their notification on each device they turned on, and forgets devices that are gone. A device can be for the weekly recap only
 *  (alerts: false): then nothing else goes there. Returns how many devices each member was reached on. */
export async function pushToMembers({ db, send, messages, ttl, recap = false }) {
  const reached = new Map(), users = [...new Set(messages.map(m => m.user))], subs = [];
  if (!send) return reached;
  for (let i = 0; i < users.length; i += 100) subs.push(...await db.select('push_subscriptions', `user_id=in.(${users.slice(i, i + 100).join(',')})&select=*`));
  for (const { user, payload } of messages) {
    for (const s of subs.filter(x => x.user_id === user && (recap || x.alerts !== false))) {
      const res = await send(s, payload, ttl), q = `endpoint=eq.${encodeURIComponent(s.endpoint)}`;
      if (res === 'ok') { reached.set(user, (reached.get(user) || 0) + 1); await db.update('push_subscriptions', q, { last_ok_at: new Date().toISOString(), fail_count: 0 }); }
      else if (res === 'gone' || s.fail_count >= 20) await db.remove('push_subscriptions', q);
      else await db.update('push_subscriptions', q, { fail_count: s.fail_count + 1 });
    }
  }
  return reached;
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
