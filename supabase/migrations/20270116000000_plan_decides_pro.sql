-- The plan alone decides Pro. Admin unlocks staff tools (Studio, moderation), not Pro features,
-- so an admin on Free sees exactly what a Free member sees and leaving Pro always means Free.
-- Expired free-Pro promos count as Free right away (end_expired_promos tidies the row within 15 minutes).

create or replace function public.portfolio_limits(p_user uuid)
returns table (max_portfolios integer, max_securities integer)
language sql stable security definer set search_path = public as $$
  select case when pro then 50 else 1 end, case when pro then 500 else 20 end
  from (select coalesce((select public.has_pro(p) from public.profiles p where p.id = p_user), false) as pro) x;
$$;

create or replace function public.ci_is_pro(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.has_pro(p) from public.profiles p where p.id = p_user), false);
$$;
revoke all on function public.ci_is_pro(uuid) from public, anon;

create or replace function public.arena_members(p_period text default '1Y', p_tier text default 'pro')
returns table (username text, display_name text, ret numeric, updated_at timestamptz, is_me boolean, radar jsonb)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, (s.snapshot -> 'returns' -> p_period ->> 'p')::numeric,
         s.updated_at, p.id = auth.uid(),
         case when jsonb_typeof(s.snapshot -> 'radar') = 'object' then s.snapshot -> 'radar' end
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p_period in ('3M', 'YTD', '1Y', '3Y')
    and auth.uid() is not null
    and (
      (p_tier = 'free' and not public.has_pro(p))
      or (p_tier = 'pro' and public.has_pro(p) and public.ci_is_pro(auth.uid()))
    )
    and p.is_public and p.username is not null
    and s.enabled and s.show_performance
    and s.updated_at > now() - interval '30 days'
    and jsonb_typeof(s.snapshot -> 'returns' -> p_period -> 'p') = 'number'
  order by 3 desc
  limit 2000;
$$;
revoke execute on function public.arena_members(text, text) from public, anon;
grant execute on function public.arena_members(text, text) to authenticated, service_role;

create or replace function public.arena_summary(p_period text default '1Y')
returns table (kind text, n integer, p10 numeric, p25 numeric, p50 numeric, p75 numeric, p90 numeric, as_of date)
language sql stable security definer set search_path = public as $$
  with vals as (
    select a.kind, a.est as v, a.as_of from public.arena_perf a where a.period = p_period
    union all
    select 'users', (s.snapshot -> 'returns' -> p_period ->> 'p')::numeric, s.updated_at::date
    from public.profiles p
    join public.profile_showcase s on s.user_id = p.id
    where p.is_public and p.username is not null
      and public.has_pro(p)
      and s.enabled and s.show_performance
      and s.updated_at > now() - interval '30 days'
      and jsonb_typeof(s.snapshot -> 'returns' -> p_period -> 'p') = 'number'
  )
  select v.kind, count(*)::int,
         percentile_cont(0.10) within group (order by v.v)::numeric,
         percentile_cont(0.25) within group (order by v.v)::numeric,
         percentile_cont(0.50) within group (order by v.v)::numeric,
         percentile_cont(0.75) within group (order by v.v)::numeric,
         percentile_cont(0.90) within group (order by v.v)::numeric,
         max(v.as_of)
  from vals v
  where p_period in ('3M', 'YTD', '1Y')
  group by v.kind;
$$;
revoke execute on function public.arena_summary(text) from public;
grant execute on function public.arena_summary(text) to anon, authenticated, service_role;
