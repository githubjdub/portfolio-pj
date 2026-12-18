-- 1. Admins' own visits stop counting, including earlier ones.
--    The page tells the database which browser (visitor id) an admin uses; Studio's numbers then leave
--    out every visit from that browser, signed in or not, past or future.
-- 2. Studio's days follow the admin's own time zone instead of UTC.
-- 3. Studio: a list of recent visits.

create table if not exists public.staff_visitors (
  visitor_id text primary key check (char_length(visitor_id) between 8 and 64),
  user_id    uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.staff_visitors enable row level security; -- no policies: only the functions below touch it
grant all on public.staff_visitors to service_role;

create or replace function public.mark_staff_visitor(p_visitor text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then return; end if;
  if p_visitor is null or char_length(p_visitor) not between 8 and 64 then return; end if;
  insert into staff_visitors (visitor_id, user_id) values (p_visitor, auth.uid()) on conflict (visitor_id) do nothing;
end $$;
revoke execute on function public.mark_staff_visitor(text) from public, anon;
grant execute on function public.mark_staff_visitor(text) to authenticated;

-- Visits that count: everything except admins' browsers and visits made while signed in as an admin.
create or replace view public.counted_page_views as
  select v.* from public.page_views v
  where not exists (select 1 from public.staff_visitors s where s.visitor_id = v.visitor_id)
    and not exists (select 1 from public.profiles p where p.id = v.user_id and p.is_admin);
revoke all on public.counted_page_views from public, anon, authenticated;
grant select on public.counted_page_views to service_role;

-- A time zone name the database knows, or UTC.
create or replace function public.safe_tz(p_tz text) returns text language sql stable set search_path = public as $$
  select case when exists (select 1 from pg_timezone_names where name = p_tz) then p_tz else 'UTC' end
$$;

-- Creator dashboard, now in the admin's time zone and without admins' own visits.
drop function if exists public.admin_stats(int);
create or replace function public.admin_stats(days int default 30, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz text := safe_tz(p_tz);
  n int := greatest(1, least(days, 365));
  today date := (now() at time zone tz)::date;
  first_day date := today - (n - 1);
  since timestamptz := first_day::timestamp at time zone tz;
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;

  with
  days_series as (select generate_series(first_day, today, interval '1 day')::date as day),
  views as (select *, (created_at at time zone tz)::date as d from counted_page_views where created_at >= since),
  trades as (
    select p.user_id, upper(t->>'ticker') as ticker,
           case when t->>'action' = 'Sell' then -1 else 1 end
             * case when (t->>'shares') ~ '^-?[0-9]+(\.[0-9]+)?$' then (t->>'shares')::numeric else 0 end as qty
    from saved_portfolios p,
         jsonb_array_elements(case jsonb_typeof(p.data -> 'transactions') when 'array' then p.data -> 'transactions' else '[]'::jsonb end) as t
    where coalesce(t->>'ticker', '') <> ''
  ),
  positions as (select user_id, ticker from trades group by user_id, ticker having sum(qty) > 0.000001)
  select jsonb_build_object(
    'generated_at', now(),
    'days', days,
    'tz', tz,
    'visits', jsonb_build_object(
      'views_today',     (select count(*) from views where d = today),
      'visitors_today',  (select count(distinct visitor_id) from views where d = today),
      'views',           (select count(*) from views),
      'visitors',        (select count(distinct visitor_id) from views),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', ds.day,
                  'views', (select count(*) from views v where v.d = ds.day),
                  'visitors', (select count(distinct visitor_id) from views v where v.d = ds.day)) order by ds.day), '[]')
                from days_series ds),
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
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', ds.day,
                  'signups', (select count(*) from profiles pr where (pr.created_at at time zone tz)::date = ds.day)) order by ds.day), '[]')
                from days_series ds),
      'recent', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from
                  (select email, plan, created_at from profiles order by created_at desc limit 10) x)
    ),
    'mrr', (select coalesce(sum(case when plan_interval = 'year' then 200.0 / 12 else 20 end), 0)
            from profiles where subscription_status in ('active', 'trialing', 'past_due')),
    'portfolios', jsonb_build_object(
      'saved', (select count(*) from saved_portfolios),
      'with_holdings', (select count(distinct user_id) from positions),
      'avg_positions', (select round(avg(n2), 1) from (select count(*) as n2 from positions group by user_id) x),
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
revoke all on function public.admin_stats(int, text) from public, anon;
grant execute on function public.admin_stats(int, text) to authenticated;

-- Visitors by country, in the admin's time zone; 'since' is the first day as a date.
drop function if exists public.admin_geo(int);
create or replace function public.admin_geo(days int default 30, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz text := safe_tz(p_tz);
  n int := greatest(1, least(days, 365));
  first_day date := (now() at time zone tz)::date - (n - 1);
  since timestamptz := first_day::timestamp at time zone tz;
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  with v as (select country, visitor_id, (created_at at time zone tz)::date as d from counted_page_views where created_at >= since),
  by_country as (select country, count(*)::int as views, count(distinct visitor_id)::int as visitors from v where country is not null group by country),
  top as (select country from by_country order by visitors desc, views desc limit 10),
  daily as (select v.country, v.d as day, count(distinct v.visitor_id)::int as visitors, count(*)::int as views from v join top using (country) group by 1, 2)
  select jsonb_build_object(
    'days', n, 'since', to_char(first_day, 'YYYY-MM-DD'), 'tz', tz,
    'countries', coalesce((select jsonb_agg(jsonb_build_object('country', country, 'views', views, 'visitors', visitors) order by visitors desc, views desc) from by_country), '[]'::jsonb),
    'unknown', (select jsonb_build_object('views', count(*), 'visitors', count(distinct visitor_id)) from v where country is null),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('country', country, 'day', to_char(day, 'YYYY-MM-DD'), 'visitors', visitors, 'views', views) order by day) from daily), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_geo(int, text) from public, anon;
grant execute on function public.admin_geo(int, text) to authenticated;

drop function if exists public.admin_geo_regions(int, text);
create or replace function public.admin_geo_regions(days int default 30, p_country text default 'US', p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz text := safe_tz(p_tz);
  n int := greatest(1, least(days, 365));
  first_day date := (now() at time zone tz)::date - (n - 1);
  since timestamptz := first_day::timestamp at time zone tz;
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  with v as (select region, visitor_id, (created_at at time zone tz)::date as d from counted_page_views where created_at >= since and country = upper(p_country)),
  by_region as (select region, count(*)::int as views, count(distinct visitor_id)::int as visitors from v where region is not null group by region),
  top as (select region from by_region order by visitors desc, views desc limit 10),
  daily as (select v.region, v.d as day, count(distinct v.visitor_id)::int as visitors, count(*)::int as views from v join top using (region) group by 1, 2)
  select jsonb_build_object(
    'days', n, 'since', to_char(first_day, 'YYYY-MM-DD'), 'tz', tz, 'country', upper(p_country),
    'regions', coalesce((select jsonb_agg(jsonb_build_object('region', region, 'views', views, 'visitors', visitors) order by visitors desc, views desc) from by_region), '[]'::jsonb),
    'unknown', (select jsonb_build_object('views', count(*), 'visitors', count(distinct visitor_id)) from v where region is null),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('region', region, 'day', to_char(day, 'YYYY-MM-DD'), 'visitors', visitors, 'views', views) order by day) from daily), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_geo_regions(int, text, text) from public, anon;
grant execute on function public.admin_geo_regions(int, text, text) to authenticated;

-- Visits over time, without admins' own visits.
create or replace function public.admin_traffic(p_from timestamptz default null, p_to timestamptz default null,
                                                p_bucket text default 'auto', p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz text := case when exists (select 1 from pg_timezone_names where name = p_tz) then p_tz else 'UTC' end;
  t_to timestamptz := least(coalesce(p_to, now()), now());
  t_from timestamptz;
  bucket text := coalesce(p_bucket, 'auto');
  span interval;
  step interval;
  first_b timestamp;
  last_b timestamp;
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  t_from := coalesce(p_from, (select min(created_at) from counted_page_views), t_to - interval '1 day');
  if t_from >= t_to then t_from := t_to - interval '1 hour'; end if;
  span := t_to - t_from;
  if bucket = 'auto' then
    bucket := case when span <= interval '2 hours' then 'minute' when span <= interval '6 hours' then '5min'
                   when span <= interval '2 days' then '15min' when span <= interval '14 days' then 'hour'
                   when span <= interval '180 days' then 'day' when span <= interval '3 years' then 'week' else 'month' end;
  end if;
  step := case bucket when 'minute' then interval '1 minute' when '5min' then interval '5 minutes' when '15min' then interval '15 minutes'
               when 'hour' then interval '1 hour' when 'day' then interval '1 day' when 'week' then interval '1 week'
               when 'month' then interval '1 month' end;
  if step is null then raise exception 'bad_bucket' using errcode = '22023'; end if;
  -- Keep charts readable and the query light.
  if extract(epoch from span) / extract(epoch from step) > 3000 then raise exception 'too_many_points' using errcode = '22023'; end if;

  first_b := case when bucket in ('5min', '15min') then date_bin(step, t_from at time zone tz, timestamp '2000-01-03')
                  else date_trunc(case bucket when 'minute' then 'minute' else bucket end, t_from at time zone tz) end;
  last_b := case when bucket in ('5min', '15min') then date_bin(step, t_to at time zone tz, timestamp '2000-01-03')
                 else date_trunc(case bucket when 'minute' then 'minute' else bucket end, t_to at time zone tz) end;

  with v as (
    select visitor_id, created_at at time zone tz as lt from counted_page_views where created_at >= t_from and created_at < t_to
  ),
  binned as (
    select case when bucket in ('5min', '15min') then date_bin(step, lt, timestamp '2000-01-03')
                else date_trunc(case bucket when 'minute' then 'minute' else bucket end, lt) end as b, visitor_id
    from v
  ),
  per as (select b, count(distinct visitor_id)::int as visitors, count(*)::int as views from binned group by b),
  slots as (select generate_series(first_b, last_b, step) as b),
  heat as (
    select extract(isodow from lt)::int as dow, extract(hour from lt)::int as hour,
           count(distinct visitor_id)::int as visitors, count(*)::int as views
    from v group by 1, 2
  )
  select jsonb_build_object(
    'from', t_from, 'to', t_to, 'bucket', bucket, 'tz', tz,
    'visitors', (select count(distinct visitor_id) from v),
    'views', (select count(*) from v),
    'series', coalesce((select jsonb_agg(jsonb_build_object('t', to_char(s.b, 'YYYY-MM-DD"T"HH24:MI'), 'visitors', coalesce(p.visitors, 0), 'views', coalesce(p.views, 0)) order by s.b)
                        from slots s left join per p using (b)), '[]'::jsonb),
    'heat', coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'hour', hour, 'visitors', visitors, 'views', views)) from heat), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_traffic(timestamptz, timestamptz, text, text) from public, anon;
grant execute on function public.admin_traffic(timestamptz, timestamptz, text, text) to authenticated;

-- Recent visits, newest first, in the admin's time zone. Visitors are shown by a short tag, not their id.
create or replace function public.admin_recent_views(p_limit int default 40, p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz text := safe_tz(p_tz);
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by x.at desc) from (
      select to_char(v.created_at at time zone tz, 'YYYY-MM-DD"T"HH24:MI') as at, v.path, v.referrer, v.country, v.region,
             upper(substr(md5(v.visitor_id), 1, 6)) as visitor, (v.user_id is not null) as member,
             (select count(*) from counted_page_views w where w.visitor_id = v.visitor_id)::int as visitor_views,
             (select to_char(min(w.created_at) at time zone tz, 'YYYY-MM-DD') from counted_page_views w where w.visitor_id = v.visitor_id) as first_seen
      from counted_page_views v order by v.created_at desc limit greatest(1, least(p_limit, 200))
    ) x), '[]'::jsonb);
end $$;
revoke execute on function public.admin_recent_views(int, text) from public, anon;
grant execute on function public.admin_recent_views(int, text) to authenticated;
