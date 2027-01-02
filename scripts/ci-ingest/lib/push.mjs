// Sends alerts to members' phones and browsers with the Web Push standard (VAPID).
import { createHash } from 'node:crypto';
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
  const byUser = new Map(), people = '/#/feed';
  for (const a of alerts) (byUser.get(a.user_id) || byUser.set(a.user_id, []).get(a.user_id)).push(a);
  // Where it opens: that stock's trades. Without a stock it's about someone they follow.
  const page = (a) => a.url || (a.ticker ? `/#/alerts?t=${encodeURIComponent(a.ticker)}` : people);
  const kind = (list) => ['Congress', 'insider'].find(k => list.every(a => a.source === k.toLowerCase())) || 'Congress & insider';
  return [...byUser.entries()].map(([user, list]) => {
    const [first] = list, follows = list.every(a => page(a) === people);
    return { user, payload: list.length === 1 ? { title: first.title, body: first.body, url: page(first), tag: `ci-${first.alert_id}` }
      : { title: follows ? `${list.length} updates from people you follow` : `${list.length} new ${kind(list)} trades`, body: list.slice(0, 3).map(a => a.title).join(' · ') + (list.length > 3 ? ' …' : ''),
        url: follows ? people : list.every(a => a.ticker && a.ticker === first.ticker) ? page(first) : '/#/alerts', tag: `ci-batch-${first.alert_id}` } };
  });
}

/** Private messages: one notification per member that says who wrote to them, never what. rows: what dm_to_push() returns, one per conversation.
 *  A tag also travels outside the encrypted part, so it holds a code instead of the name. */
const names3 = (names) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
export function messagePushes(rows) {
  const byUser = new Map(), code = (name) => createHash('sha256').update(name).digest('hex').slice(0, 16);
  for (const r of rows) (byUser.get(r.user_id) || byUser.set(r.user_id, []).get(r.user_id)).push(r);
  return [...byUser.entries()].map(([user, list]) => {
    const [first] = list, names = list.map(r => r.name || `@${r.username}`);
    return { user, payload: list.length === 1 ? { title: `${names[0]} sent you ${first.n === 1 ? 'a message' : `${first.n} messages`}`, body: 'It’s in your Folio Inbox.', url: `/#/messages/${encodeURIComponent(first.username)}`, tag: `dm-${code(first.username)}` }
      : { title: `${list.length} people sent you messages`, body: names3(names), url: '/#/messages', tag: 'dm' } };
  });
}

/** Someone asks to follow a member who approves their followers, or said yes. rows: what follow_to_push() returns. Names stay out of the tags here too. */
export function followPushes(rows) {
  return rows.map(({ user_id: user, kind, who, n }) => { const names = who.map(p => p.name);
    return { user, payload: { tag: `follow-${kind}`, ...(kind === 'ask' ? { title: n === 1 ? `${names[0]} wants to follow you` : `${n} people want to follow you`, body: n === 1 ? 'Say yes or no in your Inbox.' : names3(names), url: '/#/inbox' }
      : { title: n === 1 ? `${names[0]} said yes` : `${n} people said yes`, body: n === 1 ? 'You follow them now.' : `You follow them now: ${names3(names)}`, url: n === 1 ? `/#/u/${encodeURIComponent(who[0].u)}` : '/#/feed' }) } }; });
}

/** Syndicates: someone is let in, asks to join, or wrote in the chat. rows: what syndicate_to_push() returns. Names stay out of the tags here too. */
export function syndicatePushes(rows) {
  return rows.map(({ user_id: user, kind, name, who, n }) => ({ user, payload: { tag: `syndicate-${kind}`, url: kind === 'ask' ? '/#/syndicate/people' : '/#/syndicate',
    ...(kind === 'in' ? { title: `You’re in ${name}`, body: 'Say hi in the chat.' }
      : kind === 'ask' ? { title: n === 1 ? `${who[0]} asks to join ${name}` : `${n} people ask to join ${name}`, body: n === 1 ? 'You decide who comes in.' : names3(who) }
      : { title: `${n === 1 ? 'A new message' : `${n} new messages`} in ${name}`, body: `From ${names3(who)}` }) } }));
}
