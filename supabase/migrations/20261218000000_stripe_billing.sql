-- Stripe billing fields on profiles. Run after 20261217000000_accounts_and_plans.sql. Safe to run again.
-- The stripe-webhook function keeps these in step with Stripe; users can read but not change them.

alter table public.profiles
  add column if not exists stripe_customer_id     text unique,
  add column if not exists stripe_subscription_id text,
  add column if not exists subscription_status    text,
  add column if not exists current_period_end     timestamptz,
  add column if not exists cancel_at_period_end   boolean not null default false;

-- Column grants from the first migration still apply: select for the owner, update of display_name only.
grant select on public.profiles to authenticated;
