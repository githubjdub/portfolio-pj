-- Member reports: time on each page for Studio, and a roomier free follow limit.

-- ---------------------------------------------------------------------------------------------------
-- Time on page. The browser makes a random id for each page view, then reports how long the page was
-- actually on screen (hidden tabs don't count) when the visitor leaves it. Only that number is kept.
-- ---------------------------------------------------------------------------------------------------
alter table public.page_views add column if not exists view_id uuid;
alter table public.page_views add column if not exists seconds int;
do $$ begin
  alter table public.page_views add constraint page_views_seconds check (seconds is null or seconds between 0 and 1800);
exception when duplicate_object then null; end $$;
create unique index if not exists page_views_view_id_idx on public.page_views (view_id) where view_id is not null;
grant insert (view_id) on public.page_views to anon, authenticated;

create or replace view public.counted_page_views as
  select v.* from public.page_views v
  where not exists (select 1 from public.staff_visitors s where s.visitor_id = v.visitor_id)
    and not exists (select 1 from public.profiles p where p.id = v.user_id and p.is_admin);
revoke all on public.counted_page_views from public, anon, authenticated;
grant select on public.counted_page_views to service_role;

-- Sets (or raises) the time for one recent view. The visitor id must match the one that recorded it, the
-- view must be under 6 hours old, and time is capped at 30 minutes, so a stray call can't skew much.
create or replace function public.record_view_time(p_view uuid, p_visitor text, p_seconds int)
returns void language sql volatile security definer set search_path = public as $$
  update public.page_views
     set seconds = greatest(coalesce(seconds, 0), least(greatest(coalesce(p_seconds, 0), 0), 1800))
   where view_id = p_view and visitor_id = p_visitor and created_at > now() - interval '6 hours';
$$;
revoke all on function public.record_view_time(uuid, text, int) from public;
grant execute on function public.record_view_time(uuid, text, int) to anon, authenticated;

-- Average and total time per page for Studio, last `days` days. Views without a time (older ones, or
-- the visitor closed the browser before it could report) are left out of the averages.
create or replace function public.admin_page_time(days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(days, 30), 365)));
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'avg', avg_s, 'median', med_s, 'total', total_s, 'timed', timed) order by total_s desc)
      from (select path, round(avg(seconds))::int as avg_s,
                   (percentile_cont(0.5) within group (order by seconds))::int as med_s,
                   sum(seconds)::int as total_s, count(*)::int as timed
            from counted_page_views where created_at >= since and seconds is not null
            group by path order by sum(seconds) desc limit 30) x), '[]'::jsonb),
    'per_visit', (select round(avg(s))::int from (
        select sum(seconds) as s from counted_page_views
        where created_at >= since and seconds is not null group by visitor_id, (created_at at time zone 'UTC')::date) y),
    'timed', (select count(*)::int from counted_page_views where created_at >= since and seconds is not null),
    'views', (select count(*)::int from counted_page_views where created_at >= since));
end $$;
revoke execute on function public.admin_page_time(int) from public, anon;
grant execute on function public.admin_page_time(int) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Following people: free members can follow up to 200 (was 10); Pro stays at 250.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.follow_limit(uid uuid)
returns integer language sql stable security definer set search_path = public as $$
  select case when (select plan from public.profiles where id = uid) = 'pro' then 250 else 200 end;
$$;
revoke execute on function public.follow_limit(uuid) from public, anon, authenticated;
grant execute on function public.follow_limit(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Recent visitors, now with time on site per visitor.
create or replace function public.admin_recent_visitors(p_limit int default 25, p_tz text default 'UTC', p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  tz text := safe_tz(p_tz);
  n int := greatest(1, least(coalesce(p_limit, 25), 200));
  d int := greatest(1, least(coalesce(p_days, 30), 365));
  since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'visitors', coalesce((
      with recent as (
        select visitor_id, max(created_at) as last_ts from counted_page_views
        group by visitor_id order by max(created_at) desc limit n
      ),
      steps as (
        select v.visitor_id, v.path, v.created_at,
               lag(v.path) over (partition by v.visitor_id order by v.created_at) as prev
        from counted_page_views v join recent r using (visitor_id)
      )
      select jsonb_agg(jsonb_build_object(
               'visitor', upper(substr(md5(r.visitor_id), 1, 6)),
               'last_at', to_char(r.last_ts at time zone tz, 'YYYY-MM-DD"T"HH24:MI'),
               'first_seen', a.first_seen, 'member', a.member, 'views', a.views, 'days', a.days,
               'country', a.country, 'region', a.region, 'city', a.city, 'referrer', a.referrer, 'device', a.device,
               'seconds', a.seconds, 'timed', a.timed,
               'paths', (select jsonb_agg(path order by created_at desc) from (
                           select path, created_at from steps s
                           where s.visitor_id = r.visitor_id and s.prev is distinct from s.path
                           order by created_at desc limit 8) p))
             order by r.last_ts desc)
      from recent r
      cross join lateral (
        select to_char(min(v.created_at) at time zone tz, 'YYYY-MM-DD') as first_seen,
               bool_or(v.user_id is not null) as member,
               count(*)::int as views,
               count(distinct (v.created_at at time zone tz)::date)::int as days,
               (array_agg(v.country order by v.created_at desc) filter (where v.country is not null))[1] as country,
               (array_agg(v.region order by v.created_at desc) filter (where v.region is not null))[1] as region,
               (array_agg(v.city order by v.created_at desc) filter (where v.city is not null))[1] as city,
               (array_agg(v.referrer order by v.created_at) filter (where v.referrer is not null))[1] as referrer,
               (array_agg(v.device order by v.created_at desc) filter (where v.device is not null))[1] as device,
               coalesce(sum(v.seconds), 0)::int as seconds,
               count(v.seconds)::int as timed
        from counted_page_views v where v.visitor_id = r.visitor_id
      ) a), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object('city', city, 'region', region, 'country', country, 'visitors', visitors) order by visitors desc, city)
      from (
        select city, region, country, count(distinct visitor_id)::int as visitors
        from counted_page_views
        where created_at >= since and city is not null
        group by city, region, country
        order by visitors desc, city limit 12
      ) c), '[]'::jsonb),
    'unknown_city', (select count(distinct visitor_id)::int from counted_page_views where created_at >= since and city is null),
    'devices', (select coalesce(jsonb_object_agg(k, cnt), '{}'::jsonb) from (
        select coalesce(device, 'unknown') as k, count(distinct visitor_id)::int as cnt
        from counted_page_views where created_at >= since group by 1) dv),
    'days', d
  );
end $$;
revoke execute on function public.admin_recent_visitors(int, text, int) from public, anon;
grant execute on function public.admin_recent_visitors(int, text, int) to authenticated;
