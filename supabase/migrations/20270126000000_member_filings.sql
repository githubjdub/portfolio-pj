-- Member filings, a directory of member portfolios, and portfolio size as a range.
--
-- Filings: every quarterly snapshot a member publishes (delay 90, see 20270125) is kept per quarter,
-- like a fund's 13F history, so visitors can step back through past quarters and see what changed.
-- What a visitor sees always follows the owner's current choices: turning holdings or dollar amounts
-- off, going private, or hiding a ticker applies to past filings too.
--
-- Size: show_size shares the portfolio's size as a range ("$100K–$250K") instead of an exact amount.
-- The page puts it in snapshot.size; it's removed here unless the owner turned it on.

alter table public.profile_showcase add column if not exists show_size boolean not null default false;
grant insert (show_size) on public.profile_showcase to authenticated;
grant update (show_size) on public.profile_showcase to authenticated;

-- Runs after the publish trigger (triggers on a table fire in name order), so it sees the final snapshot.
create or replace function public.profile_showcase_size()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.show_size and jsonb_typeof(new.snapshot) = 'object' then new.snapshot := new.snapshot - 'size'; end if;
  return new;
end $$;
drop trigger if exists profile_showcase_zsize on public.profile_showcase;
create trigger profile_showcase_zsize before insert or update on public.profile_showcase
  for each row execute function public.profile_showcase_size();

-- ---------------------------------------------------------------------------------------------------
-- Filings
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.profile_filings (
  user_id    uuid not null references auth.users (id) on delete cascade,
  period     date not null,              -- the quarter end the holdings are as of
  snapshot   jsonb not null,             -- holdings, positions, total, value/size as published
  filed_at   timestamptz not null default now(),
  amended_at timestamptz,                -- set when the owner's edits changed a filed quarter
  primary key (user_id, period)
);
alter table public.profile_filings enable row level security;
revoke all on public.profile_filings from anon, authenticated;
grant all on public.profile_filings to service_role;

create or replace function public.profile_showcase_file()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  snap jsonb := new.snapshot;
  per date;
begin
  if new.delay_days <> 90 or not new.enabled or jsonb_typeof(snap) <> 'object'
     or jsonb_typeof(snap -> 'holdings') <> 'array' or coalesce(snap ->> 'asOf', '') !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  per := (snap ->> 'asOf')::date;
  if per > public.showcase_report_date() then return null; end if;
  snap := snap - 'series' - 'trades' - 'radar' - 'returns' - 'bench';
  insert into public.profile_filings (user_id, period, snapshot) values (new.user_id, per, snap)
  on conflict (user_id, period) do update
    set snapshot = excluded.snapshot,
        amended_at = case when profile_filings.snapshot -> 'holdings' is distinct from excluded.snapshot -> 'holdings' then now() else profile_filings.amended_at end;
  return null;
end $$;
drop trigger if exists profile_showcase_file on public.profile_showcase;
create trigger profile_showcase_file after insert or update of snapshot, delay_days, enabled on public.profile_showcase
  for each row execute function public.profile_showcase_file();

-- Holdings as a visitor may see them now: trimmed to the owner's choices, hidden tickers removed.
create or replace function public.visible_holdings(p_user uuid, snap jsonb, s public.profile_showcase)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when jsonb_typeof(t -> 'holdings') = 'array' then jsonb_set(t, '{holdings}',
           coalesce((select jsonb_agg(h order by n) from jsonb_array_elements(t -> 'holdings') with ordinality q(h, n)
                     where not exists (select 1 from holding_hidden hh where hh.user_id = p_user and hh.ticker = upper(h ->> 't'))), '[]'::jsonb))
         else t end
  from (select case when s.show_size then x else x - 'size' end as t
        from (select public.showcase_trim(snap, s.show_performance, s.holdings, s.show_values) as x) y) z;
$$;
revoke execute on function public.visible_holdings(uuid, jsonb, public.profile_showcase) from public, anon, authenticated;

-- A member's filings, newest first (up to 12 quarters). Public profiles only, or your own.
create or replace function public.public_filings(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'period', f.period, 'filed_at', f.filed_at, 'amended_at', f.amended_at,
           'snapshot', public.visible_holdings(p.id, f.snapshot, s)) order by f.period desc), '[]'::jsonb)
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  join lateral (select * from public.profile_filings f where f.user_id = p.id order by f.period desc limit 12) f on true
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled and s.holdings <> 'none';
$$;
revoke execute on function public.public_filings(text) from public;
grant execute on function public.public_filings(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Directory: public members who share their holdings, for browsing like a list of funds.
-- p_sort: 'followers' (default), 'return' (1Y, members sharing performance first), 'recent'.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.member_portfolios(p_sort text default 'followers', p_limit int default 30, p_offset int default 0, p_quarterly boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (
    select p.username, p.display_name, p.plan = 'pro' as is_pro, s.delay_days, s.show_performance,
           coalesce(s.released_at, s.updated_at) as updated_at,
           public.visible_holdings(p.id, s.snapshot, s) as snap,
           (select count(*) from public.profile_follows f where f.followee = p.id)::int as followers,
           (select count(*) from public.profile_filings f where f.user_id = p.id)::int as filings
    from public.profiles p join public.profile_showcase s on s.user_id = p.id
    where p.is_public and p.username is not null and s.enabled and s.holdings <> 'none'
      and jsonb_typeof(s.snapshot -> 'holdings') = 'array' and jsonb_array_length(s.snapshot -> 'holdings') > 0
      and (not coalesce(p_quarterly, false) or s.delay_days = 90)
  ),
  r as (
    select m.*, case when m.show_performance and jsonb_typeof(m.snap -> 'returns' -> '1Y' -> 'p') = 'number' then (m.snap -> 'returns' -> '1Y' ->> 'p')::numeric end as ret_1y
    from m
  )
  select jsonb_build_object(
    'total', (select count(*) from r),
    'members', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object(
               'username', username, 'display_name', display_name, 'is_pro', is_pro, 'delay_days', delay_days,
               'as_of', snap ->> 'asOf', 'quarter', snap ->> 'quarter', 'updated_at', updated_at,
               'positions', snap -> 'positions', 'followers', followers, 'filings', filings, 'ret_1y', ret_1y,
               'total', case when show_performance then snap -> 'total' end,
               'size', snap -> 'size', 'value', snap -> 'value',
               'top', (select coalesce(jsonb_agg(jsonb_build_object('t', h -> 't', 'w', h -> 'w') order by n), '[]'::jsonb)
                       from jsonb_array_elements(snap -> 'holdings') with ordinality q(h, n) where n <= 5)) as x
      from r
      order by case when p_sort = 'return' then ret_1y end desc nulls last,
               case when p_sort = 'recent' then updated_at end desc nulls last,
               followers desc, updated_at desc
      limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) y), '[]'::jsonb));
$$;
revoke execute on function public.member_portfolios(text, int, int, boolean) from public;
grant execute on function public.member_portfolios(text, int, int, boolean) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Studio: device type of each visit (mobile, tablet or desktop), from the browser. No other details kept.
-- ---------------------------------------------------------------------------------------------------
alter table public.page_views add column if not exists device text;
do $$ begin
  alter table public.page_views add constraint page_views_device check (device is null or device in ('mobile', 'tablet', 'desktop'));
exception when duplicate_object then null; end $$;
grant insert (device) on public.page_views to anon, authenticated;

create or replace view public.counted_page_views as
  select v.* from public.page_views v
  where not exists (select 1 from public.staff_visitors s where s.visitor_id = v.visitor_id)
    and not exists (select 1 from public.profiles p where p.id = v.user_id and p.is_admin);
revoke all on public.counted_page_views from public, anon, authenticated;
grant select on public.counted_page_views to service_role;

-- Recent visitors, now with each visitor's device and a device split for the last p_days.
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
               (array_agg(v.device order by v.created_at desc) filter (where v.device is not null))[1] as device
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
