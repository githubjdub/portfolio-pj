// Supabase Edge Function: billing
// Starts Stripe Checkout for Folio Pro, opens the Stripe customer portal to manage it,
// or takes a one-time $10 payment to change a username.
//
// Secrets (supabase secrets set NAME=value):
//   STRIPE_SECRET_KEY      sk_live_... (or sk_test_... while testing)
//   STRIPE_PRICE_MONTHLY   price_... for $20 / month
//   STRIPE_PRICE_YEARLY    price_... for $200 / year
//   STRIPE_PRICE_USERNAME  optional price_... for a username change; without it the $10 is set here
//   SITE_URL               optional, defaults to https://folioanalyzer.com
// Deploy: supabase functions deploy billing
//
// Request:  POST { action: "checkout", interval: "month" | "year" }  or  POST { action: "portal" }
//           or POST { action: "username", username: "new_name" }
//           Authorization: Bearer <the signed-in user's access token>
// Response: { url } to send the browser to.

import { json, CORS_HEADERS, signedInUser, findProfile, updateProfile, stripeClient, Stripe, db, promoUntil } from '../_shared/server.ts';

const ACTIVE = new Set(['active', 'trialing', 'past_due']);
const USERNAME_CHANGE_CENTS = 1000;

const USERNAME_ERRORS: Record<string, string> = {
  invalid: 'Use 3-20 lowercase letters, numbers or underscores.',
  reserved: 'That username is reserved.',
  inappropriate: "That username isn't allowed. Pick another.",
  taken: 'That username is taken.',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const prices = { month: Deno.env.get('STRIPE_PRICE_MONTHLY'), year: Deno.env.get('STRIPE_PRICE_YEARLY') };
  if (!Deno.env.get('STRIPE_SECRET_KEY') || !Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) {
    return json({ error: 'Checkout isn’t available right now. Please try again later.' }, 503);
  }

  const user = await signedInUser(req);
  if (!user) return json({ error: 'Sign in to manage your plan.', code: 'sign_in' }, 401);
  const body = await req.json().catch(() => ({}));
  const site = (Deno.env.get('SITE_URL') || 'https://folioanalyzer.com').replace(/\/$/, '');
  const stripe = stripeClient();

  try {
    const profile = await findProfile(`id=eq.${user.id}`);
    if (!profile) return json({ error: 'Your account is still being set up. Try again in a moment.' }, 409);

    if (body?.action === 'portal') {
      if (!profile.stripe_customer_id) return json({ error: 'There is no billing history for this account yet.', code: 'no_customer' }, 404);
      const portal = await stripe.billingPortal.sessions.create({ customer: profile.stripe_customer_id, return_url: `${site}/#/membership` });
      return json({ url: portal.url });
    }

    if (body?.action === 'username') {
      const wanted = String(body?.username ?? '').trim().toLowerCase();
      const [current] = await (await db(`profiles?id=eq.${user.id}&select=username,username_credits`)).json();
      if (!current?.username) return json({ error: 'Your first username is free. Set it on your profile.', code: 'free' }, 409);
      if (current.username === wanted) return json({ error: 'That is already your username.', code: 'unchanged' }, 409);
      if (current.username_credits > 0) return json({ error: 'You already have a paid change. Set your new username on your profile.', code: 'has_credit' }, 409);
      // Check before taking money; the webhook checks again and keeps the credit if the name was taken meanwhile.
      const statusRes = await db('rpc/username_status', { method: 'POST', body: JSON.stringify({ name: wanted }) });
      if (!statusRes.ok) throw new Error(`username_status: ${statusRes.status} ${await statusRes.text()}`);
      const status = await statusRes.json();
      if (status !== 'ok') return json({ error: USERNAME_ERRORS[status] || 'Pick a different username.', code: status }, 400);

      let customer = profile.stripe_customer_id;
      if (!customer) {
        const created = await stripe.customers.create({ email: user.email || undefined, metadata: { user_id: user.id } });
        customer = created.id;
        await updateProfile(user.id, { stripe_customer_id: customer });
      }
      const priceId = Deno.env.get('STRIPE_PRICE_USERNAME');
      const metadata = { purpose: 'username_change', user_id: user.id, username: wanted };
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        customer,
        client_reference_id: user.id,
        line_items: [priceId
          ? { price: priceId, quantity: 1 }
          : { quantity: 1, price_data: { currency: 'usd', unit_amount: USERNAME_CHANGE_CENTS, product_data: { name: 'Folio username change', description: `New username: @${wanted}` } } }],
        metadata,
        payment_intent_data: { metadata },
        success_url: `${site}/?username=paid#/profile`,
        cancel_url: `${site}/?username=cancelled#/profile`,
      });
      if (!session.url) return json({ error: 'The checkout page didn’t open. Please try again.' }, 502);
      return json({ url: session.url });
    }

    if (body?.action !== 'checkout') return json({ error: 'Unknown action.' }, 400);
    if (!prices.month || !prices.year) return json({ error: 'Checkout isn’t available right now. Please try again later.' }, 503);
    const interval = body?.interval === 'year' ? 'year' : 'month';
    if (profile.plan === 'pro' && profile.subscription_status && ACTIVE.has(profile.subscription_status)) {
      return json({ error: 'You already have Pro. Use Manage billing to change it.', code: 'already_pro' }, 409);
    }

    let customer = profile.stripe_customer_id;
    if (!customer) {
      const created = await stripe.customers.create({ email: user.email || undefined, metadata: { user_id: user.id } });
      customer = created.id;
      await updateProfile(user.id, { stripe_customer_id: customer });
    }

    // During free Pro, the subscription starts now but the first charge waits until the free time ends.
    // Stripe needs a trial end at least 48 hours away; closer than that, billing just starts today.
    const promoEnd = await promoUntil(user.id);
    const trialEnd = promoEnd && promoEnd.getTime() - Date.now() > 48 * 3_600_000 ? Math.floor(promoEnd.getTime() / 1000) : undefined;

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: [{ price: prices[interval]!, quantity: 1 }],
      subscription_data: { metadata: { user_id: user.id }, ...(trialEnd ? { trial_end: trialEnd } : {}) },
      allow_promotion_codes: true,
      success_url: `${site}/?checkout=success#/membership`,
      cancel_url: `${site}/?checkout=cancelled#/membership`,
    });
    if (!session.url) return json({ error: 'The checkout page didn’t open. Please try again.' }, 502);
    return json({ url: session.url });
  } catch (err) {
    if (err instanceof Stripe.errors.StripeError) {
      console.error('Stripe error', err.type, err.message);
      return json({ error: 'The payment service had a problem. Try again.' }, 502);
    }
    console.error('billing failed', err);
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
});
