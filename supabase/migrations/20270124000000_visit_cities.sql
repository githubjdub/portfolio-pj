-- Cities for Studio's recent visits, and a simpler list: one row per visitor instead of one per page view.
--
-- The visitor-geo function now also returns the city from the same IP lookup (approximate: it is
-- usually the city of the visitor's internet provider). The page records only the city name; no IP
-- address is stored. Visits recorded before this have a state but no city.

alter table public.page_views add column if not exists city text;
do $$ begin
  alter table public.page_views add constraint page_views_city_format
    check (city is null or (char_length(city) between 1 and 60 and city !~ '[[:cntrl:]<>]'));
exception when duplicate_object then null; end $$;
grant insert (city) on public.page_views to anon, authenticated;

-- v.* is expanded when a view is created, so recreate it to pick up the new column.
create or replace view public.counted_page_views as
  select v.* from public.page_views v
  where not exists (select 1 from public.staff_visitors s where s.visitor_id = v.visitor_id)
    and not exists (select 1 from public.profiles p where p.id = v.user_id and p.is_admin);
revoke all on public.counted_page_views from public, anon, authenticated;
grant select on public.counted_page_views to service_role;

-- The most recently active visitors, newest first, plus the top cities of the last p_days. Admins only.
-- Each visitor shows as a short tag (never their id), where they were last seen, how they first arrived,
-- and the pages they opened most recently (up to 8, newest first, a page repeated in a row shown once).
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
               'country', a.country, 'region', a.region, 'city', a.city, 'referrer', a.referrer,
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
               (array_agg(v.referrer order by v.created_at) filter (where v.referrer is not null))[1] as referrer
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
    'days', d
  );
end $$;
revoke execute on function public.admin_recent_visitors(int, text, int) from public, anon;
grant execute on function public.admin_recent_visitors(int, text, int) to authenticated;
