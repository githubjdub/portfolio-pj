-- Creator dashboard: anonymous page-view counting, an admin flag, and one stats function for admins.
-- Run after the earlier migrations. Safe to run again.
--
-- Make yourself an admin after you sign up:
--   update public.profiles set is_admin = true where email = 'you@example.com';

alter table public.profiles add column if not exists is_admin boolean not null default false;
grant select on public.profiles to authenticated; -- users can see their own flag, never change it

-- Profiles backfilled by the first migration got that day as their date; use the real sign-up date.
update public.profiles p set created_at = u.created_at
from auth.users u where u.id = p.id and u.created_at < p.created_at;

-- Page views. No IP address or device fingerprint: a random id kept in the visitor's browser.
create table if not exists public.page_views (
  id         bigint generated always as identity primary key,
  visitor_id text not null check (char_length(visitor_id) between 8 and 64),
  user_id    uuid references auth.users (id) on delete set null,
  path       text not null check (char_length(path) between 1 and 120),
  referrer   text check (char_length(referrer) <= 120),
  created_at timestamptz not null default now()
);
create index if not exists page_views_time_idx on public.page_views (created_at desc);

alter table public.page_views enable row level security;
drop policy if exists "Anyone can record a view" on public.page_views;
create policy "Anyone can record a view" on public.page_views
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
-- Nobody can read page views directly; admins see totals through admin_stats().
revoke all on public.page_views from anon, authenticated;
grant insert (visitor_id, user_id, path, referrer) on public.page_views to anon, authenticated;

-- Everything the creator dashboard shows, in one call. Only admins get an answer.
create or replace function public.admin_stats(days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := date_trunc('day', now()) - make_interval(days => greatest(1, least(days, 365)) - 1);
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  with
  days_series as (select generate_series(since, date_trunc('day', now()), interval '1 day') as day),
  views as (select * from page_views where created_at >= since),
  -- Net shares per ticker in each saved portfolio (holdings is the app's saved state).
  trades as (
    select p.user_id, upper(t->>'ticker') as ticker,
           case when t->>'action' = 'Sell' then -1 else 1 end
             * case when (t->>'shares') ~ '^-?[0-9]+(\.[0-9]+)?$' then (t->>'shares')::numeric else 0 end as qty
    from portfolios p,
         jsonb_array_elements(case jsonb_typeof(p.holdings::jsonb)
                                when 'array' then p.holdings::jsonb
                                when 'object' then coalesce(p.holdings::jsonb -> 'transactions', '[]'::jsonb)
                                else '[]'::jsonb end) as t
    where coalesce(t->>'ticker', '') <> ''
  ),
  positions as (select user_id, ticker from trades group by user_id, ticker having sum(qty) > 0.000001)
  select jsonb_build_object(
    'generated_at', now(),
    'days', days,
    'visits', jsonb_build_object(
      'views_today',     (select count(*) from views where created_at >= date_trunc('day', now())),
      'visitors_today',  (select count(distinct visitor_id) from views where created_at >= date_trunc('day', now())),
      'views',           (select count(*) from views),
      'visitors',        (select count(distinct visitor_id) from views),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date,
                  'views', (select count(*) from views v where date_trunc('day', v.created_at) = d.day),
                  'visitors', (select count(distinct visitor_id) from views v where date_trunc('day', v.created_at) = d.day)) order by d.day), '[]')
                from days_series d),
      'top_pages', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from
                     (select path, count(*) as views, count(distinct visitor_id) as visitors from views group by path order by 2 desc limit 10) x),
      'top_referrers', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from
                     (select referrer, count(*) as views from views where referrer is not null group by referrer order by 2 desc limit 8) x)
    ),
    'users', jsonb_build_object(
      'total',   (select count(*) from profiles),
      'new',     (select count(*) from profiles where created_at >= since),
      'pro',     (select count(*) from profiles where plan = 'pro'),
      'paying',  (select count(*) from profiles where subscription_status in ('active', 'trialing', 'past_due')),
      'canceling', (select count(*) from profiles where plan = 'pro' and cancel_at_period_end),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date,
                  'signups', (select count(*) from profiles pr where date_trunc('day', pr.created_at) = d.day)) order by d.day), '[]')
                from days_series d),
      'recent', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from
                  (select email, plan, created_at from profiles order by created_at desc limit 10) x)
    ),
    -- Monthly recurring revenue at list price ($20 a month, $200 a year).
    'mrr', (select coalesce(sum(case when plan_interval = 'year' then 200.0 / 12 else 20 end), 0)
            from profiles where subscription_status in ('active', 'trialing', 'past_due')),
    'portfolios', jsonb_build_object(
      'saved', (select count(*) from portfolios),
      'with_holdings', (select count(distinct user_id) from positions),
      'avg_positions', (select round(avg(n), 1) from (select count(*) as n from positions group by user_id) x),
      'top_tickers', (select coalesce(jsonb_agg(x order by x.holders desc, x.ticker), '[]') from
                       (select ticker, count(*) as holders from positions group by ticker order by 2 desc, 1 limit 15) x)
    ),
    'screenshots', jsonb_build_object(
      'reads', (select count(*) from screenshot_imports where created_at >= since),
      'people', (select count(distinct user_id) from screenshot_imports where created_at >= since),
      'rows', (select coalesce(sum(rows_found), 0) from screenshot_imports where created_at >= since)
    )
  ) into result;
  return result;
end $$;

revoke all on function public.admin_stats(int) from public, anon;
grant execute on function public.admin_stats(int) to authenticated;
