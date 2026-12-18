-- Free Pro for a set time, promo codes, and visitor countries for Studio.
--
-- Free Pro ("promo"): profiles.promo_until is when it ends. Until then the member has Pro without
-- paying. When it ends, they go back to Free unless they started a paid subscription. If they
-- subscribe during the promo, the first charge is on promo_until (handled by the billing function).
-- Ending promos runs every 15 minutes with pg_cron where available, and also when the member
-- opens Folio (refresh_my_plan), so it works even without pg_cron.

alter table public.profiles add column if not exists promo_until timestamptz;
alter table public.profiles add column if not exists promo_source text;  -- 'admin' or the promo code

-- Pro means a paid subscription, a plan set by hand with no end date, or a promo that hasn't ended.
create or replace function public.has_pro(p public.profiles)
returns boolean language sql stable as $$
  select p.plan = 'pro' and (p.promo_until is null or p.promo_until > now()
    or coalesce(p.subscription_status, '') in ('active', 'trialing', 'past_due'));
$$;

create or replace function public.end_expired_promos()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.profiles p set plan = 'free', plan_interval = null
  where p.plan = 'pro' and p.promo_until is not null and p.promo_until <= now()
    and coalesce(p.subscription_status, '') not in ('active', 'trialing', 'past_due');
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.end_expired_promos() from public, anon, authenticated;
grant execute on function public.end_expired_promos() to service_role;

-- The signed-in member's own promo, ended if its time is up. Called when Folio opens.
create or replace function public.refresh_my_plan()
returns text language plpgsql security definer set search_path = public as $$
declare result text;
begin
  update public.profiles p set plan = 'free', plan_interval = null
  where p.id = auth.uid() and p.plan = 'pro' and p.promo_until is not null and p.promo_until <= now()
    and coalesce(p.subscription_status, '') not in ('active', 'trialing', 'past_due');
  select plan into result from public.profiles where id = auth.uid();
  return result;
end $$;
revoke execute on function public.refresh_my_plan() from public, anon;
grant execute on function public.refresh_my_plan() to authenticated;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('folio-end-promos', '*/15 * * * *', 'select public.end_expired_promos()');
  end if;
exception when others then
  raise notice 'pg_cron is not available here (%); promos end when members open Folio instead.', sqlerrm;
end $$;

-- Saved-portfolio limits follow the same rule.
create or replace function public.portfolio_limits(p_user uuid)
returns table (max_portfolios integer, max_securities integer)
language sql stable security definer set search_path = public as $$
  select case when pro then 50 else 1 end, case when pro then 500 else 20 end
  from (select coalesce((select public.has_pro(p) or coalesce(p.is_admin, false) from public.profiles p where p.id = p_user), false) as pro) x;
$$;

-- Promo codes: created in Studio, shared in newsletters, redeemed once per member.
create table if not exists public.promo_codes (
  code        text primary key check (code ~ '^[A-Z0-9-]{4,32}$'),
  days        integer not null check (days between 1 and 730),
  max_uses    integer check (max_uses is null or max_uses > 0),
  uses        integer not null default 0,
  expires_at  timestamptz,
  active      boolean not null default true,
  note        text check (char_length(note) <= 200),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create table if not exists public.promo_redemptions (
  code        text not null references public.promo_codes (code) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  primary key (code, user_id)
);
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
revoke all on public.promo_codes, public.promo_redemptions from anon, authenticated;
grant all on public.promo_codes, public.promo_redemptions to service_role;

-- Redeem a code: Pro free for its number of days, added after any free time already left.
create or replace function public.redeem_promo(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.promo_codes;
  me public.profiles;
  until timestamptz;
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001'; end if;
  select * into c from public.promo_codes where code = upper(btrim(coalesce(p_code, ''))) for update;
  if not found or not c.active or (c.expires_at is not null and c.expires_at <= now()) then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;
  if c.max_uses is not null and c.uses >= c.max_uses then raise exception 'used_up' using errcode = 'P0001'; end if;
  if exists (select 1 from public.promo_redemptions r where r.code = c.code and r.user_id = auth.uid()) then
    raise exception 'already_redeemed' using errcode = 'P0001';
  end if;
  select * into me from public.profiles where id = auth.uid() for update;
  if coalesce(me.subscription_status, '') in ('active', 'trialing', 'past_due') then
    raise exception 'already_paying' using errcode = 'P0001';
  end if;
  if me.plan = 'pro' and me.promo_until is null then raise exception 'already_pro' using errcode = 'P0001'; end if;
  until := greatest(now(), coalesce(me.promo_until, now())) + make_interval(days => c.days);
  update public.profiles set plan = 'pro', plan_interval = null, promo_until = until, promo_source = c.code where id = auth.uid();
  update public.promo_codes set uses = uses + 1 where code = c.code;
  insert into public.promo_redemptions (code, user_id) values (c.code, auth.uid());
  return jsonb_build_object('promo_until', until, 'days', c.days);
end $$;
revoke execute on function public.redeem_promo(text) from public, anon;
grant execute on function public.redeem_promo(text) to authenticated;

-- Visitor countries. The page works the country out from the visitor's time zone (no IP lookups).
alter table public.page_views add column if not exists country text;
do $$ begin
  alter table public.page_views add constraint page_views_country_format check (country is null or country ~ '^[A-Z]{2}$');
exception when duplicate_object then null; end $$;
grant insert (country) on public.page_views to anon, authenticated;
create index if not exists page_views_country_time_idx on public.page_views (country, created_at);

-- Studio: visitors by country, and each top country's daily visitors. Admins only.
create or replace function public.admin_geo(days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := date_trunc('day', now()) - make_interval(days => greatest(1, least(days, 365)) - 1);
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  with v as (select country, visitor_id, created_at from page_views where created_at >= since),
  by_country as (
    select country, count(*)::int as views, count(distinct visitor_id)::int as visitors
    from v where country is not null group by country
  ),
  top as (select country from by_country order by visitors desc, views desc limit 10),
  daily as (
    select v.country, date_trunc('day', v.created_at) as day, count(distinct v.visitor_id)::int as visitors, count(*)::int as views
    from v join top using (country) group by 1, 2
  )
  select jsonb_build_object(
    'days', greatest(1, least(days, 365)),
    'since', since,
    'countries', coalesce((select jsonb_agg(jsonb_build_object('country', country, 'views', views, 'visitors', visitors) order by visitors desc, views desc) from by_country), '[]'::jsonb),
    'unknown', (select jsonb_build_object('views', count(*), 'visitors', count(distinct visitor_id)) from v where country is null),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('country', country, 'day', to_char(day, 'YYYY-MM-DD'), 'visitors', visitors, 'views', views) order by day) from daily), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_geo(int) from public, anon;
grant execute on function public.admin_geo(int) to authenticated;
