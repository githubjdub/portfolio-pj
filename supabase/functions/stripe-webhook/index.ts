// Supabase Edge Function: stripe-webhook
// Receives Stripe events and keeps public.profiles (plan, billing status) in step with each subscription.
// Also applies paid username changes ($10 one-time Checkout sessions with metadata.purpose = username_change).
//
// Secrets: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (whsec_..., from the Stripe webhook endpoint)
// Deploy:  supabase functions deploy stripe-webhook --no-verify-jwt
//          (Stripe can't send a Supabase token; the Stripe signature is checked instead.)
// Stripe:  Developers > Webhooks > Add endpoint
//          URL: https://<project-ref>.supabase.co/functions/v1/stripe-webhook
//          Events: checkout.session.completed, customer.subscription.created,
//                  customer.subscription.updated, customer.subscription.deleted

import { json, findProfile, updateProfile, stripeClient, Stripe, db, promoUntil } from '../_shared/server.ts';

const PRO_STATUSES = new Set(['active', 'trialing', 'past_due']); // past_due keeps Pro while Stripe retries the card
const cryptoProvider = Stripe.createSubtleCryptoProvider();

// Always re-reads the subscription from Stripe, so events that arrive out of order can't leave stale data.
async function syncSubscription(stripe: Stripe, subscriptionId: string): Promise<void> {
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const profile = sub.metadata?.user_id
    ? await findProfile(`id=eq.${encodeURIComponent(sub.metadata.user_id)}`)
    : await findProfile(`stripe_customer_id=eq.${encodeURIComponent(customerId)}`);
  if (!profile) { console.warn('No profile for subscription', sub.id); return; }

  // An older, ended subscription must not overwrite a newer one.
  const isCurrent = !profile.stripe_subscription_id || profile.stripe_subscription_id === sub.id;
  const pro = PRO_STATUSES.has(sub.status);
  if (!isCurrent && !pro) return;

  const item = sub.items.data[0];
  const periodEnd = item?.current_period_end;
  // Free Pro that hasn't ended yet survives a cancelled or failed subscription.
  const promoEnd = pro ? null : await promoUntil(profile.id);
  const promoRunning = Boolean(promoEnd && promoEnd.getTime() > Date.now());
  await updateProfile(profile.id, {
    plan: pro || promoRunning ? 'pro' : 'free',
    plan_interval: pro ? (item?.price.recurring?.interval === 'year' ? 'year' : 'month') : null,
    // Paying replaces the free time; the subscription's own trial carries the start date.
    ...(pro ? { promo_until: null } : {}),
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.id,
    subscription_status: sub.status,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    cancel_at_period_end: Boolean(sub.cancel_at_period_end),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  const signature = req.headers.get('Stripe-Signature');
  if (!secret || !Deno.env.get('STRIPE_SECRET_KEY')) return json({ error: 'Webhook is not set up.' }, 503);
  if (!signature) return json({ error: 'Missing signature.' }, 400);

  const stripe = stripeClient();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(await req.text(), signature, secret, undefined, cryptoProvider);
  } catch (err) {
    console.warn('Bad webhook signature', (err as Error).message);
    return json({ error: 'Invalid signature.' }, 400);
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const s = event.data.object;
        if (s.mode === 'subscription' && s.subscription) {
          await syncSubscription(stripe, typeof s.subscription === 'string' ? s.subscription : s.subscription.id);
        } else if (s.mode === 'payment' && s.metadata?.purpose === 'username_change' && s.payment_status === 'paid' && s.metadata.user_id) {
          // Adds one paid change and applies the requested name if it's still free. Safe to receive twice.
          const res = await db('rpc/grant_username_change', {
            method: 'POST',
            body: JSON.stringify({ p_session: s.id, p_user: s.metadata.user_id, p_desired: s.metadata.username ?? '', p_amount: s.amount_total ?? null }),
          });
          if (!res.ok) throw new Error(`grant_username_change: ${res.status} ${await res.text()}`);
          console.log('Username change', s.id, await res.json());
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await syncSubscription(stripe, event.data.object.id);
        break;
      default:
        break; // not subscribed to anything else; ignore quietly
    }
    return json({ received: true });
  } catch (err) {
    // A 500 makes Stripe retry the event later.
    console.error('Webhook handling failed', event.type, err);
    return json({ error: 'Handler failed.' }, 500);
  }
});
