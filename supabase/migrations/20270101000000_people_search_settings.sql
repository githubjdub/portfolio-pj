-- 1. People search: find public profiles by @username or name, from the search bar.
-- 2. Account settings: tool inputs, tax return, net worth, watchlist and preferences follow the account.
-- 3. Studio: visits over time for one country or US state (like Google Trends' location picker).

-- Public profiles only; private ones and accounts without a username never appear. Never returns email.
create or replace function public.search_profiles(q text)
returns table (username text, display_name text, is_pro boolean)
language sql stable security definer set search_path = public as $$
  with t as (select lower(btrim(regexp_replace(coalesce(q, ''), '^@', ''))) as s)
  select p.username, p.display_name, p.plan = 'pro'
  from public.profiles p, t
  where char_length(t.s) between 2 and 40
    and p.is_public and p.username is not null
    and (p.username like replace(replace(replace(t.s, '\', '\\'), '%', '\%'), '_', '\_') || '%'
         or lower(coalesce(p.display_name, '')) like '%' || replace(replace(replace(t.s, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  order by (p.username = t.s) desc, (p.username like t.s || '%') desc, p.username
  limit 6;
$$;
revoke execute on function public.search_profiles(text) from public;
grant execute on function public.search_profiles(text) to anon, authenticated;

-- One row of settings per account. Only its owner can read or change it.
create table if not exists public.user_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 262144),
  updated_at timestamptz not null default now()
);
alter table public.user_settings enable row level security;
do $$ begin
  create policy "own settings: read" on public.user_settings for select to authenticated using (user_id = auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "own settings: add" on public.user_settings for insert to authenticated with check (user_id = auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "own settings: change" on public.user_settings for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
exception when duplicate_object then null; end $$;
grant select, insert, update on public.user_settings to authenticated;
grant all on public.user_settings to service_role;

create or replace function public.user_settings_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists user_settings_touch on public.user_settings;
create trigger user_settings_touch before insert or update on public.user_settings for each row execute function public.user_settings_touch();

-- Visits over time, optionally for one country or US state.
drop function if exists public.admin_traffic(timestamptz, timestamptz, text, text);
create or replace function public.admin_traffic(p_from timestamptz default null, p_to timestamptz default null,
                                                p_bucket text default 'auto', p_tz text default 'UTC',
                                                p_country text default null, p_region text default null)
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
      and (p_country is null or country = upper(p_country)) and (p_region is null or region = upper(p_region))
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
    'from', t_from, 'to', t_to, 'bucket', bucket, 'tz', tz, 'country', upper(p_country), 'region', upper(p_region),
    'visitors', (select count(distinct visitor_id) from v),
    'views', (select count(*) from v),
    'series', coalesce((select jsonb_agg(jsonb_build_object('t', to_char(s.b, 'YYYY-MM-DD"T"HH24:MI'), 'visitors', coalesce(p.visitors, 0), 'views', coalesce(p.views, 0)) order by s.b)
                        from slots s left join per p using (b)), '[]'::jsonb),
    'heat', coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'hour', hour, 'visitors', visitors, 'views', views)) from heat), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke execute on function public.admin_traffic(timestamptz, timestamptz, text, text, text, text) from public, anon;
grant execute on function public.admin_traffic(timestamptz, timestamptz, text, text, text, text) to authenticated;
