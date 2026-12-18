-- US states for Studio's visitor map. The visitor-geo edge function looks the visitor's IP address up
-- (at ipinfo.io) and the page records only the result: a two-letter state code. No IP address is stored.
alter table public.page_views add column if not exists region text;
do $$ begin
  alter table public.page_views add constraint page_views_region_format check (region is null or region ~ '^[A-Z]{2}$');
exception when duplicate_object then null; end $$;
grant insert (region) on public.page_views to anon, authenticated;
create index if not exists page_views_country_region_time_idx on public.page_views (country, region, created_at);

-- Studio: visitors by state (or other region) within one country, and each top region's daily visitors. Admins only.
create or replace function public.admin_geo_regions(days int default 30, p_country text default 'US')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  n int := greatest(1, least(days, 365));
  since timestamptz := date_trunc('day', now()) - make_interval(days => n - 1);
  result jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  with v as (select region, visitor_id, created_at from page_views where created_at >= since and country = upper(p_country)),
  by_region as (
    select region, count(*)::int as views, count(distinct visitor_id)::int as visitors
    from v where region is not null group by region
  ),
  top as (select region from by_region order by visitors desc, views desc limit 10),
  daily as (
    select v.region, date_trunc('day', v.created_at) as day, count(distinct v.visitor_id)::int as visitors, count(*)::int as views
    from v join top using (region) group by 1, 2
  )
  select jsonb_build_object(
    'days', n,
    'since', since,
    'country', upper(p_country),
    'regions', coalesce((select jsonb_agg(jsonb_build_object('region', region, 'views', views, 'visitors', visitors) order by visitors desc, views desc) from by_region), '[]'::jsonb),
    'unknown', (select jsonb_build_object('views', count(*), 'visitors', count(distinct visitor_id)) from v where region is null),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('region', region, 'day', to_char(day, 'YYYY-MM-DD'), 'visitors', visitors, 'views', views) order by day) from daily), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_geo_regions(int, text) from public, anon;
grant execute on function public.admin_geo_regions(int, text) to authenticated;
