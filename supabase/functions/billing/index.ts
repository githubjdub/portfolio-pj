// Supabase Edge Function: billing
// Starts Stripe Checkout for Folio Pro, or opens the Stripe customer portal to manage it.
//
// Secrets (supabase secrets set NAME=value):
//   STRIPE_SECRET_KEY      sk_live_... (or sk_test_... while testing)
//   STRIPE_PRICE_MONTHLY   price_... for $20 / month
//   STRIPE_PRICE_YEARLY    price_... for $200 / year
//   SITE_URL               optional, defaults to https://folioanalyzer.com
// Deploy: supabase functions deploy billing
//
// Request:  POST { action: "checkout", interval: "month" | "year" }  or  POST { action: "portal" }
//           Authorization: Bearer <the signed-in user's access token>
// Response: { url } to send the browser to.

import { json, CORS_HEADERS, signedInUser, findProfile, updateProfile, stripeClient, Stripe } from '../_shared/server.ts';

const ACTIVE = new Set(['active', 'trialing', 'past_due']);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const prices = { month: Deno.env.get('STRIPE_PRICE_MONTHLY'), year: Deno.env.get('STRIPE_PRICE_YEARLY') };
  if (!Deno.env.get('STRIPE_SECRET_KEY') || !prices.month || !prices.year || !Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) {
    return json({ error: 'Checkout is not set up on the server yet.' }, 503);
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

    if (body?.action !== 'checkout') return json({ error: 'Unknown action.' }, 400);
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

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: [{ price: prices[interval], quantity: 1 }],
      subscription_data: { metadata: { user_id: user.id } },
      allow_promotion_codes: true,
      success_url: `${site}/?checkout=success#/membership`,
      cancel_url: `${site}/?checkout=cancelled#/membership`,
    });
    if (!session.url) return json({ error: 'Stripe did not return a checkout page.' }, 502);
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
